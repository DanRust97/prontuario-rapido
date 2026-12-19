import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { carimbar } from '../../scripts/versao-sw.mjs';
import { organizarResumo } from '../../js/ai.js';
import { abrirDia, textoDoDia } from '../../js/core/dias.js';
import { rascunhoEvolucao } from '../../js/core/evolucao.js';
import { gerarModelo } from '../../js/core/modelos.js';
import { alertasAlergiaTexto, checarAlergia, itensTasy, med, prescricaoPacote, prescricaoPos, revisarPrescricao, substituirAlergiasRx, textoPrescricao } from '../../js/core/prescricao.js';
import { extrairCabecalho, importarTextoTasy } from '../../js/core/resumo.js';
import { Store, adicionarHistorico, estadoVazio, novoPaciente, proximoPacienteVisita, removerHistorico } from '../../js/core/store.js';
import { temAlergia, textoAlergias } from '../../js/core/util.js';

const nomes = (rx) => rx.meds.map((m) => m.nome);

test('alergia reconhece variação de nome e nome comercial', () => {
  for (const [remedio, alergia] of [
    ['Ciprofloxacino', 'Ciprofloxacina'],
    ['Ciprofloxacina', 'quinolona'],
    ['Keflex', 'penicilina'],
    ['Cefoxitina', 'cefalosporina'],
    ['Lisador', 'Dipirona'],
    ['Voltaren', 'AINE'],
    ['Dimorf', 'Morfina'],
    ['Tylex', 'Paracetamol'],
    ['Tylex', 'Codeína'],
  ])
    assert.ok(checarAlergia(remedio, alergia).length, `${remedio} x ${alergia}`);
  assert.deepEqual(checarAlergia('Omeprazol', 'Dipirona, Penicilina, AINE'), []);
});

test('sw.js está carimbado com a versão atual (senão os celulares não atualizam)', () => {
  const sw = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(sw, carimbar(sw), 'Rode: npm run build:claude');
});

test('pacotes com antibiótico já começam contando D1/D2/D3', () => {
  const { rx } = prescricaoPacote('apendicectomia', {}, undefined, '2026-12-18');
  const ceft = rx.meds.find((m) => /ceftriaxona/i.test(m.nome));
  const metro = rx.meds.find((m) => /metronidazol/i.test(m.nome));
  assert.equal(ceft.dataInicio, '2026-12-18');
  assert.equal(metro.dataInicio, '2026-12-18');
  assert.match(textoPrescricao({ nome: 'X' }, rx, '2026-12-20'), /Ceftriaxona.*\(D3\)/);
  assert.match(textoPrescricao({ nome: 'X' }, rx, '2026-12-20'), /Metronidazol.*\(D3\)/);
  const dip = rx.meds.find((m) => /dipirona/i.test(m.nome));
  assert.equal(dip.dataInicio, '');
});

test('trocar alérgeno nunca duplica um analgésico que já está na prescrição', () => {
  const aine = prescricaoPacote('hernioplastia', { alergias: 'AINE' });
  assert.equal(nomes(aine.rx).filter((n) => /dipirona/i.test(n)).length, 1);
  assert.ok(!nomes(aine.rx).some((n) => /cetoprofeno/i.test(n)));
  assert.ok(aine.substituicoes.some((s) => /Cetoprofeno.*retirad/i.test(s)), aine.substituicoes.join());

  const ambas = prescricaoPacote('hernioplastia', { alergias: 'Cetoprofeno, Dipirona' });
  assert.equal(nomes(ambas.rx).filter((n) => /paracetamol/i.test(n)).length, 1);
});

test('item suspenso não volta como medicação ativa ao substituir alergia', () => {
  const rx = { meds: [med('Dipirona', '1 g', 'EV', '6/6h', { suspensa: true })] };
  const r = substituirAlergiasRx(rx, { alergias: 'Dipirona' });
  assert.deepEqual(r.trocas, []);
  assert.equal(r.rx.meds[0].suspensa, true);
});

test('alergia: qualquer remédio da classe avisa, e compostos com dipirona também', () => {
  for (const [remedio, alergia] of [
    ['Cetoprofeno', 'AAS'],
    ['Cetoprofeno', 'Aspirina'],
    ['Cetoprofeno', 'Nimesulida'],
    ['Cefazolina', 'Cefalotina'],
    ['Amoxicilina', 'Benzetacil'],
    ['Cefazolina', 'beta-lactâmicos'],
    ['Neosaldina', 'Dipirona'],
    ['Dorflex', 'Dipirona'],
    ['Buscopan composto', 'Dipirona'],
  ])
    assert.ok(checarAlergia(remedio, alergia).length, `${remedio} com alergia a ${alergia}`);
  assert.deepEqual(checarAlergia('Buscopan', 'Dipirona'), []);
  assert.deepEqual(checarAlergia('Paracetamol', 'AAS'), []);
});

test('frases que negam alergia não viram alerta vermelho; alergia de verdade continua', () => {
  for (const s of ['Nega', 'Nega.', 'Não', 'NKDA', 'Nega alergia medicamentosa', 'Nega alergias conhecidas', 'Sem alergias conhecidas', 'Alergia: nega', 'Não tem', 'Nega alergias medicamentosas ou alimentares']) {
    assert.equal(temAlergia(s), false, s);
    assert.equal(textoAlergias(s), 'Nega', s);
  }
  assert.equal(temAlergia('Desconhece'), false);
  assert.equal(textoAlergias('Desconhece'), 'Desconhece');
  assert.equal(textoAlergias('Dipirona, nega outras alergias'), 'Dipirona');
  // Na dúvida, avisa: aqui há um remédio citado.
  assert.equal(temAlergia('Nega alergia a dipirona'), true);
});

test('importar do Tasy lê a alergia certa e nunca apaga uma alergia real com "Nega"', () => {
  const casos = {
    'ALERGIAS: Dipirona': 'Dipirona',
    'ALERGIAS: Dipirona, Penicilina': 'Dipirona, Penicilina',
    'ALERGIAS: Nega': 'Nega',
    'Alergia: nega': 'Nega',
    'Alergia a dipirona. Nega outras alergias.': 'dipirona',
    'Alergia a dipirona, nega outras alergias': 'dipirona',
    'Nega alergia a penicilina. Alergia a dipirona.': 'dipirona',
    'Nega comorbidades, alergia a dipirona': 'dipirona',
    'Paciente alérgica a dipirona': 'dipirona',
    'Paciente alérgico à penicilina.': 'penicilina',
    'Alergia ao iodo': 'iodo',
    'Alergia amoxicilina': 'amoxicilina',
    'Alergias medicamentosas: Dipirona e AAS': 'Dipirona e AAS',
    'Nega alergias': 'Nega',
    'Nega comorbidades e alergias.': 'Nega',
    'Sem alergias medicamentosas': 'Nega',
    NKDA: 'Nega',
    'Nega alergia a penicilina': undefined,
    'ALERGIAS: <alergias>': undefined,
    'Dor em FID há 2 dias': undefined,
  };
  for (const [texto, esperado] of Object.entries(casos)) assert.equal(extrairCabecalho(texto).alergias, esperado, texto);
  assert.equal(extrairCabecalho('Paciente feminina, 34 anos').sexo, 'F');
});

test('importar uma prescrição não joga a medicação da internação no uso contínuo', () => {
  const p = { nome: 'Fulano', leito: '12', alergias: 'Nega' };
  const rx = { ...prescricaoPos(), usoContinuo: 'Losartana 50 mg VO 12/12h\nMetformina 850 mg VO 12/12h' };
  assert.equal(importarTextoTasy(textoPrescricao(p, rx, '2026-12-18')).usoContinuo, 'Losartana 50 mg VO 12/12h\nMetformina 850 mg VO 12/12h');
  assert.equal(importarTextoTasy('Em uso: Losartana 50 mg VO 12/12h; AAS 100 mg.').usoContinuo, 'Losartana 50 mg VO 12/12h\nAAS 100 mg');
  assert.equal(importarTextoTasy('HAS, em uso de losartana 50 mg.').usoContinuo, 'losartana 50 mg');
  assert.equal(importarTextoTasy('MEDICAÇÕES EM USO:\n- Puran T4 88 mcg\n- Selozok\n\nAbdome flácido').usoContinuo, 'Puran T4 88 mcg\nSelozok');
  assert.equal(importarTextoTasy('MEDICAÇÕES EM USO:\nLOSARTANA 50 MG\n2- SELOZOK\nEXAMES: HB 12,1\nCREATININA 1,0').usoContinuo, 'LOSARTANA 50 MG\nSELOZOK');
  for (const nada of ['Em uso de ceftriaxona D3.', 'Nega uso contínuo de medicações', 'Medicações em uso: nega', 'Dreno em uso\nAbdome flácido', 'Dipirona 1 g EV 6/6h'])
    assert.equal(importarTextoTasy(nada).usoContinuo, '', nada);
});

test('modo visita segue a ordem dos leitos', () => {
  const e = estadoVazio();
  for (const leito of ['301', '20', '105']) e.pacientes.push(novoPaciente({ id: leito, nome: leito, leito }));
  assert.equal(proximoPacienteVisita(e, null).proximo.leito, '20');
  assert.equal(proximoPacienteVisita(e, '20').proximo.leito, '105');
});

test('copiar tudo sem abrir o paciente usa o exame físico no gênero certo', () => {
  const e = estadoVazio();
  const p = novoPaciente({ id: 'm', nome: 'Beltrano', sexo: 'M' });
  e.pacientes.push(p);
  const { texto } = textoDoDia(e, p, '2026-12-18', '2026-12-18');
  assert.match(texto, /lúcido, afebril/);
  assert.doesNotMatch(texto, /lúcida/);
});

test('modo Tasy conta o dia do antibiótico pela data que está sendo preparada', () => {
  const rx = { meds: [med('Ceftriaxona', '1 g', 'EV', '12/12h', { dataInicio: '2026-12-18' })] };
  assert.match(itensTasy(rx, '2026-12-20')[0].texto, /\(D3\)/);
});

test('dose com ponto decimal não vira dose dez vezes maior', () => {
  const doses = (dose) => revisarPrescricao({ peso: '70' }, { meds: [med('Dipirona', dose, 'EV', '6/6h')] }).filter((a) => a.tipo === 'dose');
  assert.equal(doses('0.5 g').length, 0);
  assert.equal(doses('1.000 mg').length, 0);
  assert.equal(doses('2.5 g').length, 1);
  assert.equal(doses('2,5 g').length, 1);
});

test('resumo de alta usa a data de internação cadastrada', () => {
  assert.match(gerarModelo('resumoAlta', { nome: 'X', dataInternacao: '2026-12-10' }), /Data da internação: 10\/12\/2026/);
  assert.match(gerarModelo('resumoAlta', { nome: 'X' }), /Data da internação: <data da internação>/);
});

test('receita de alta avisa quando cita remédio da alergia', () => {
  const receita = gerarModelo('altaApendicectomia', { nome: 'X', alergias: 'Dipirona, Penicilina' });
  const al = alertasAlergiaTexto(receita, 'Dipirona, Penicilina');
  assert.ok(al.some((x) => /Dipirona 1 g/.test(x)), al.join());
  assert.ok(al.some((x) => /Clavulin/.test(x)), al.join());
  assert.equal(al.length, 2, 'a linha "Alergias:" do texto não conta');
  assert.deepEqual(alertasAlergiaTexto(receita, 'Nega'), []);
});

test('apagar um exame do histórico tira o valor do comparativo', () => {
  const e = estadoVazio();
  const p = novoPaciente({ id: 'p1', labs: [{ id: 'a', dia: '2026-12-18', nome: 'Hb', valor: '1,14' }, { id: 'b', dia: '2026-12-18', nome: 'Hb', valor: '11,4' }, { id: 'c', dia: '2026-12-17', nome: 'PCR', valor: '90' }] });
  e.pacientes.push(p);
  const comVinculo = adicionarHistorico(e, { pacienteId: 'p1', tipo: 'exame_lab', dia: '2026-12-18', titulo: 'Hemograma', texto: 'x', meta: { labId: 'a' } });
  removerHistorico(e, comVinculo.id);
  assert.deepEqual(p.labs.map((l) => l.id), ['b', 'c']);
  // Registros antigos não têm o vínculo: casa por dia e "nome: valor".
  const antigo = adicionarHistorico(e, { pacienteId: 'p1', tipo: 'exame_lab', dia: '2026-12-17', titulo: 'PCR: 90', texto: 'PCR: 90 (17/12/2026)' });
  removerHistorico(e, antigo.id);
  assert.deepEqual(p.labs.map((l) => l.id), ['b']);
});

test('evolução escrita e não salva vai para o histórico quando o dia vira; rascunho intocado não', () => {
  const e = estadoVazio();
  const p = novoPaciente({ id: 'p1', nome: 'Fulano' });
  e.pacientes.push(p);
  p.evolucao = { ...rascunhoEvolucao('2026-12-18', p), obs: 'Dor leve', mexido: true };
  abrirDia(e, p, '2026-12-19', '2026-12-19');
  assert.equal(e.historico.length, 1);
  assert.equal(e.historico[0].dia, '2026-12-18');
  assert.match(e.historico[0].titulo, /não salv/);
  assert.match(e.historico[0].texto, /Obs\.: Dor leve/);
  assert.equal(e.historico[0].meta.obs, 'Dor leve');

  p.evolucao = rascunhoEvolucao('2026-12-19', p);
  abrirDia(e, p, '2026-12-20', '2026-12-20');
  assert.equal(e.historico.length, 1);
});

test('evolução já salva não é duplicada quando o dia vira', () => {
  const e = estadoVazio();
  const p = novoPaciente({ id: 'p1', nome: 'Fulano' });
  e.pacientes.push(p);
  adicionarHistorico(e, { pacienteId: 'p1', tipo: 'evolucao', dia: '2026-12-18', texto: 'salva' });
  p.evolucao = { ...rascunhoEvolucao('2026-12-18', p), mexido: true };
  abrirDia(e, p, '2026-12-19', '2026-12-19');
  assert.equal(e.historico.length, 1);
});

test('dados ilegíveis no navegador ficam guardados antes de começar do zero', () => {
  const mem = new Map([['k', '{"pacientes":[{"id":"1"']]);
  const s = new Store({ chave: 'k', storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) } });
  assert.equal(s.carregar().corrompido, true);
  assert.equal(mem.get('k:ilegivel'), '{"pacientes":[{"id":"1"');
});

test('organizar resumo com IA não envia o nome do paciente', async () => {
  const original = globalThis.fetch;
  let corpo = '';
  globalThis.fetch = async (_, { body }) => {
    corpo = body;
    const json = { secoes: { identificacao: ['<nome>, 62 anos'] }, faltando: [], cabecalho: { nome: '<nome>', idade: '62' } };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(json) }] } }] }) };
  };
  try {
    const cfg = { iaProvedor: 'gemini', iaChave: 'AIza-teste' };
    const r = await organizarResumo(cfg, { texto: 'Paciente: Ana Fictícia, 62 anos.\nAna Fictícia refere dor.', p: { nome: '' } });
    assert.ok(!corpo.includes('Ana Fictícia'));
    assert.equal(r.cabecalho.nome, 'Ana Fictícia');
    assert.deepEqual(r.secoes.identificacao, ['Ana Fictícia, 62 anos']);
    await organizarResumo(cfg, { texto: 'Beltrano Silva evolui bem', p: { nome: 'Beltrano Silva' } });
    assert.ok(!corpo.includes('Beltrano'));
  } finally {
    globalThis.fetch = original;
  }
});
