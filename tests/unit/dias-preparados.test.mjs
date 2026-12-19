// Mudança de hoje que precisa chegar ao dia já preparado. Só pacientes fictícios.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirDia, decidirMudancas, mudancasPara, novaInternacao } from '../../js/core/dias.js';
import { alertasRenais, med, prescricaoPos } from '../../js/core/prescricao.js';
import { estadoVazio, migrar, novoPaciente } from '../../js/core/store.js';

const HOJE = '2026-12-19';
const AMANHA = '2026-12-20';
const DEPOIS = '2026-12-21';

const achar = (rx, nome) => rx.meds.find((m) => m.nome === nome);
const ativo = (rx, nome) => rx.meds.some((m) => m.nome === nome && !m.suspensa);

/** Amanhã preparado com outra dieta; de volta a hoje. */
function amanhaPreparado(mudarAmanha = (rx) => (rx.dieta = 'Dieta branda')) {
  const e = estadoVazio();
  const p = novoPaciente({ id: 'p1', nome: 'FULANO FICTICIO', leito: '1', prescricao: prescricaoPos() });
  e.pacientes.push(p);
  abrirDia(e, p, HOJE, HOJE);
  abrirDia(e, p, AMANHA, HOJE);
  mudarAmanha(p.prescricao);
  abrirDia(e, p, HOJE, HOJE);
  return { e, p };
}

test('remédio suspenso hoje aparece como pendência do amanhã já preparado', () => {
  const { p } = amanhaPreparado();
  assert.equal(mudancasPara(p, AMANHA), null, 'nada mudou hoje ainda');
  achar(p.prescricao, 'Enoxaparina').suspensa = true;
  const m = mudancasPara(p, AMANHA);
  assert.equal(m.origem, HOJE);
  assert.equal(m.suspensos.length, 1);
  assert.match(m.suspensos[0], /Enoxaparina/);
  assert.deepEqual([m.adicionados, m.alterados, m.conflitos], [[], [], []]);
});

test('levar para amanhã suspende lá e mantém o que foi preparado', () => {
  const { e, p } = amanhaPreparado();
  achar(p.prescricao, 'Enoxaparina').suspensa = true;
  p.prescricao.meds.push(med('Ceftriaxona', '1 g', 'EV', '12/12h'));
  decidirMudancas(p, AMANHA, true);
  assert.equal(mudancasPara(p, AMANHA), null);
  abrirDia(e, p, AMANHA, AMANHA);
  assert.equal(ativo(p.prescricao, 'Enoxaparina'), false);
  assert.equal(ativo(p.prescricao, 'Ceftriaxona'), true);
  assert.equal(p.prescricao.dieta, 'Dieta branda');
  assert.equal(p.prescricao.dia, AMANHA);
});

test('manter amanhã como está não pergunta de novo, mas uma mudança nova pergunta', () => {
  const { p } = amanhaPreparado();
  achar(p.prescricao, 'Enoxaparina').suspensa = true;
  decidirMudancas(p, AMANHA, false);
  assert.equal(mudancasPara(p, AMANHA), null);
  assert.equal(ativo(p.rascunhos.prescricao[AMANHA], 'Enoxaparina'), true);
  p.prescricao.meds = p.prescricao.meds.filter((m) => m.nome !== 'Omeprazol');
  const m = mudancasPara(p, AMANHA);
  assert.equal(m.suspensos.length, 1);
  assert.match(m.suspensos[0], /Omeprazol/);
});

test('sem decidir, a pendência continua depois que o dia vira e o app é reaberto', () => {
  const { e, p } = amanhaPreparado();
  achar(p.prescricao, 'Enoxaparina').suspensa = true;
  const e2 = migrar(JSON.parse(JSON.stringify(e)));
  const p2 = e2.pacientes[0];
  abrirDia(e2, p2, AMANHA, AMANHA);
  assert.match(mudancasPara(p2, AMANHA).suspensos[0], /Enoxaparina/);
  decidirMudancas(p2, AMANHA, true);
  assert.equal(ativo(p2.prescricao, 'Enoxaparina'), false);
  assert.equal(mudancasPara(p2, AMANHA), null);
});

test('app aberto só dois dias depois ainda avisa do remédio suspenso', () => {
  const { e, p } = amanhaPreparado();
  achar(p.prescricao, 'Enoxaparina').suspensa = true;
  abrirDia(e, p, DEPOIS, DEPOIS); // amanhã nunca foi aberto
  assert.match(mudancasPara(p, DEPOIS).suspensos[0], /Enoxaparina/);
});

test('virada comum do dia não deixa pendência nem cópia guardada', () => {
  const e = estadoVazio();
  const p = novoPaciente({ id: 'p1', nome: 'FULANO FICTICIO', prescricao: prescricaoPos() });
  e.pacientes.push(p);
  abrirDia(e, p, HOJE, HOJE);
  achar(p.prescricao, 'Enoxaparina').suspensa = true;
  abrirDia(e, p, AMANHA, AMANHA);
  assert.equal(mudancasPara(p, AMANHA), null);
  assert.deepEqual(p.rascunhos.origens ?? {}, {});
});

test('o mesmo remédio mudado nos dois dias vira divergência, sem misturar dose e frequência', () => {
  const { p } = amanhaPreparado((rx) => (achar(rx, 'Enoxaparina').freq = '12/12h'));
  achar(p.prescricao, 'Enoxaparina').dose = '60 mg';
  const m = mudancasPara(p, AMANHA);
  assert.equal(m.conflitos.length, 1);
  assert.match(m.conflitos[0].origem, /60 mg/);
  assert.match(m.conflitos[0].aqui, /40 mg.*12\/12h/);
  decidirMudancas(p, AMANHA, true);
  const amanha = achar(p.rascunhos.prescricao[AMANHA], 'Enoxaparina');
  assert.deepEqual([amanha.dose, amanha.freq], ['40 mg', '12/12h']);
});

test('dieta mudada nos dois dias vira divergência e a de amanhã fica', () => {
  const { p } = amanhaPreparado();
  p.prescricao.dieta = 'Dieta zero';
  const m = mudancasPara(p, AMANHA);
  assert.deepEqual(m.conflitos, [{ item: 'Dieta', origem: 'Dieta zero', aqui: 'Dieta branda' }]);
  decidirMudancas(p, AMANHA, true);
  assert.equal(p.rascunhos.prescricao[AMANHA].dieta, 'Dieta branda');
  assert.equal(mudancasPara(p, AMANHA), null);
});

test('"Repetir a última prescrição" (mesmo conteúdo, cópias novas) não cria pendência', () => {
  const { p } = amanhaPreparado();
  p.prescricao = { ...p.prescricao, meds: p.prescricao.meds.map((m) => ({ ...m, id: `novo-${m.id}` })) };
  assert.equal(mudancasPara(p, AMANHA), null);
});

test('nova internação registra as pendências antigas e só mantém se for pedido', () => {
  const pendencias = [
    { id: 'a', texto: 'TC de junho', feita: false },
    { id: 'b', texto: 'Biópsia', feita: true },
  ];
  const abrir = (opcoes) => {
    const e = estadoVazio();
    const p = novoPaciente({ id: 'p1', nome: 'FULANO FICTICIO', status: 'alta', altaEm: '2026-06-05T12:00:00Z', pendencias: structuredClone(pendencias) });
    e.pacientes.push(p);
    novaInternacao(e, p, { dia: HOJE, ...opcoes }, HOJE);
    return { e, p };
  };
  const limpa = abrir({});
  assert.deepEqual(limpa.p.pendencias, []);
  assert.match(limpa.e.historico.find((h) => h.titulo === 'Nova internação').texto, /Pendências abertas.*TC de junho/);
  assert.doesNotMatch(limpa.e.historico.find((h) => h.titulo === 'Nova internação').texto, /Biópsia/);
  assert.deepEqual(abrir({ manterPendencias: true }).p.pendencias.map((x) => x.texto), ['TC de junho']);
});

test('piroxicam e celecoxibe também avisam sobre a função renal', () => {
  const p = { idade: '80', sexo: 'F', peso: '50', creatinina: '2', creatininaEm: HOJE };
  for (const nome of ['Piroxicam', 'Celecoxibe', 'Etoricoxibe', 'Arcoxia', 'Indometacina'])
    assert.match(alertasRenais(p, { meds: [med(nome, '20 mg', 'VO', '1x/dia')] })[0] ?? '', /anti-inflamatório/, nome);
});
