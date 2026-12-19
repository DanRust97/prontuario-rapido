// Defeitos achados no diagnóstico de 19/12/2026. Só pacientes fictícios.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { semNome } from '../../js/ai.js';
import { backupEmTexto, lerBackupTexto, quantosBackups } from '../../js/core/backup.js';
import { abrirDia, novaInternacao } from '../../js/core/dias.js';
import { encaminhamentoVazio } from '../../js/core/encaminhamento.js';
import { entradaEvolucao, identificacaoAntiga, rascunhoEvolucao } from '../../js/core/evolucao.js';
import { diferencasPrescricao, med, prescricaoPos, prescricaoVazia } from '../../js/core/prescricao.js';
import { extrairCabecalho } from '../../js/core/resumo.js';
import { CHAVE_STORAGE, Store, estadoVazio, novoPaciente, salvarDiario, storageSeguro } from '../../js/core/store.js';
import { paraTasy } from '../../js/core/util.js';

const HOJE = '2026-12-19';
const AMANHA = '2026-12-20';
const DEPOIS = '2026-12-21';

function cenario(dados = {}) {
  const e = estadoVazio();
  const p = novoPaciente({ id: 'p1', nome: 'FULANO FICTICIO', leito: '1', prescricao: prescricaoPos(), ...dados });
  e.pacientes.push(p);
  return { e, p };
}
const evoluir = (p, dia, obs) => (p.evolucao = { ...rascunhoEvolucao(dia, p), obs, mexido: true });
const enoxaparina = (rx) => rx.meds.find((m) => m.nome === 'Enoxaparina');

/** localStorage de mentira com limite de tamanho. */
function storageFalso(limite = Infinity, inicial = {}) {
  const m = new Map(Object.entries(inicial));
  const total = () => [...m].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    mapa: m,
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i],
    getItem: (k) => m.get(k) ?? null,
    removeItem: (k) => m.delete(k),
    setItem(k, v) {
      const antes = m.get(k);
      m.set(k, String(v));
      if (total() <= limite) return;
      if (antes === undefined) m.delete(k);
      else m.set(k, antes);
      throw new Error('QuotaExceededError');
    },
  };
}

test('espiar amanhã não traz de volta o remédio suspenso hoje', () => {
  const { e, p } = cenario();
  abrirDia(e, p, HOJE, HOJE);
  abrirDia(e, p, AMANHA, HOJE);
  abrirDia(e, p, HOJE, HOJE);
  enoxaparina(p.prescricao).suspensa = true;
  abrirDia(e, p, AMANHA, HOJE);
  assert.equal(enoxaparina(p.prescricao).suspensa, true, 'ao preparar amanhã de novo');
  abrirDia(e, p, HOJE, HOJE);
  abrirDia(e, p, AMANHA, AMANHA);
  assert.equal(enoxaparina(p.prescricao).suspensa, true, 'ao virar o dia');
});

test('prescrição de amanhã preparada de verdade continua guardada', () => {
  const { e, p } = cenario();
  abrirDia(e, p, HOJE, HOJE);
  abrirDia(e, p, AMANHA, HOJE);
  p.prescricao.dieta = 'Dieta branda';
  abrirDia(e, p, HOJE, HOJE);
  assert.notEqual(p.prescricao.dieta, 'Dieta branda');
  abrirDia(e, p, AMANHA, AMANHA);
  assert.equal(p.prescricao.dieta, 'Dieta branda');
});

test('evolução não salva nunca some na virada do dia', () => {
  const textos = (e) => e.historico.map((h) => h.texto).join('\n');

  const a = cenario();
  abrirDia(a.e, a.p, HOJE, HOJE);
  evoluir(a.p, HOJE, 'DOR EM FID');
  abrirDia(a.e, a.p, AMANHA, HOJE); // espiou amanhã e o dia virou
  abrirDia(a.e, a.p, AMANHA, AMANHA);
  assert.match(textos(a.e), /DOR EM FID/);

  const b = cenario();
  evoluir(b.p, HOJE, 'MANHA');
  salvarDiario(b.e, entradaEvolucao(b.p, b.p.evolucao));
  b.p.evolucao.obs = 'TARDE';
  abrirDia(b.e, b.p, AMANHA, AMANHA);
  assert.equal(b.e.historico.length, 2);
  assert.match(textos(b.e), /MANHA[\s\S]*TARDE/);

  const c = cenario();
  abrirDia(c.e, c.p, AMANHA, HOJE);
  evoluir(c.p, AMANHA, 'PREPARADA');
  abrirDia(c.e, c.p, HOJE, HOJE);
  abrirDia(c.e, c.p, DEPOIS, DEPOIS); // amanhã nunca foi aberto
  assert.match(textos(c.e), /PREPARADA/);
});

test('mudar o leito depois de salvar não cria cópia da evolução na virada do dia', () => {
  const { e, p } = cenario();
  evoluir(p, HOJE, 'ok');
  salvarDiario(e, entradaEvolucao(p, p.evolucao));
  p.leito = '99';
  abrirDia(e, p, AMANHA, AMANHA);
  assert.equal(e.historico.length, 1);
});

test('texto salvo ou editado acusa quando nome, leito ou cirurgia mudam', () => {
  const { p } = cenario({ diagnostico: 'Apendicite' });
  const texto = entradaEvolucao(p, rascunhoEvolucao(HOJE, p)).texto;
  assert.equal(identificacaoAntiga(p, { texto }, HOJE), '');
  p.leito = '99';
  assert.match(identificacaoAntiga(p, { texto }, HOJE), /Leito 1 /);
  assert.equal(identificacaoAntiga(p, { texto: '' }, HOJE), '', 'texto automático já sai com os dados atuais');
});

test('nova internação começa sem o encaminhamento antigo, que vai para o histórico', () => {
  const { e, p } = cenario({ status: 'alta', altaEm: '2026-06-05T12:00:00Z', diagnostico: 'Apendicite', encaminhamento: { ...encaminhamentoVazio(), motivo: 'MOTIVO DE JUNHO' } });
  p.rascunhos.evolucao['2026-06-04'] = { ...rascunhoEvolucao('2026-06-04', p), obs: 'OBS DE JUNHO', mexido: true };
  novaInternacao(e, p, { dia: HOJE, outroProblema: true }, HOJE);
  assert.equal(p.encaminhamento, null);
  const enc = e.historico.find((h) => h.tipo === 'encaminhamento');
  assert.match(enc.texto, /MOTIVO DE JUNHO/);
  assert.match(enc.texto, /Apendicite/);
  assert.ok(e.historico.some((h) => h.tipo === 'evolucao' && /OBS DE JUNHO/.test(h.texto)));
  assert.ok(!e.historico.some((h) => ['evolucao', 'prescricao'].includes(h.tipo) && h.dia === HOJE));
});

test('expoente não vira outro número ao copiar para o Tasy', () => {
  assert.equal(paraTasy('Urocultura 10⁵ UFC/mL'), 'Urocultura 10^5 UFC/mL');
  assert.equal(paraTasy('250 x10³/mm³; 1,73 m²; Na⁺; SatO₂ 98%'), '250 x10^3/mm3; 1,73 m2; Na+; SatO2 98%');
});

test('comparação de prescrições mostra item retirado, soro, uso contínuo e recomendações', () => {
  const fixa = med('Dipirona', '1 g', 'EV', '6/6h');
  const sn = med('Dipirona', '1 g', 'EV', '6/6h', { sn: true, snMotivo: 'dor' });
  const antes = { ...prescricaoVazia(), hidratacao: 'SF 1000 mL', usoContinuo: 'Losartana', cuidados: ['Curativo'], meds: [fixa, sn] };
  const d = diferencasPrescricao({ ...antes, meds: [sn] }, antes, HOJE);
  assert.equal(d.suspensos.length, 1);
  assert.deepEqual([d.adicionados, d.alterados], [[], []]);
  const s = diferencasPrescricao({ ...antes, hidratacao: '', usoContinuo: '', cuidados: [] }, antes, HOJE);
  assert.deepEqual(s.suspensos, ['Soluções: SF 1000 mL', 'Uso contínuo: Losartana', 'Recomendações: Curativo']);
  assert.deepEqual(diferencasPrescricao(antes, antes, HOJE), { adicionados: [], suspensos: [], alterados: [] });
});

test('texto colado: peso, idade, nome e data da cirurgia certos', () => {
  const casos = {
    'Peso: 72,55 kg': { peso: '72,55' },
    'Perda de 12 kg em 3 meses. Peso: 64 kg': { peso: '64' },
    'Perdeu 12 kg em 3 meses': { peso: undefined },
    'Paciente com 80 kg': { peso: '80' },
    'Tabagista há 40 anos. José, 67 anos': { idade: '67' },
    'Nome: JOSE FICTICIO Leito: 12': { nome: 'JOSE FICTICIO', leito: '12' },
    'EVOLUÇÃO - CIRURGIA GERAL - 18/12/2026': { dataCirurgia: undefined },
    'Aguarda cirurgia. Retorno 20/01/2027': { dataCirurgia: undefined },
    'Cirurgia: Apendicectomia em 15/12/2026': { cirurgia: 'Apendicectomia', dataCirurgia: '2026-12-15' },
    'Submetido a colecistectomia dia 15.12.2026': { cirurgia: 'colecistectomia', dataCirurgia: '2026-12-15' },
    'HPP: HAS <comorbidades>': { comorbidades: undefined },
  };
  for (const [texto, esperado] of Object.entries(casos)) {
    const r = extrairCabecalho(texto);
    for (const [campo, v] of Object.entries(esperado)) assert.equal(r[campo], v, `${texto} -> ${campo}`);
  }
});

test('nome do paciente não vai para a IA nem em parte ou com outra grafia', () => {
  const p = { nome: 'Maria Aparecida Souza' };
  for (const t of ['MARIA APARECIDA DE SOUZA', 'Maria  Aparecida', 'Mária Aparecida Souza', 'D. Maria refere dor', 'Sra. Souza']) assert.doesNotMatch(semNome(t, p), /mari|m[áa]ria|souza/i, t);
  assert.equal(semNome('CPF 123.456.789-00, tel. (33) 99999-0000', null), 'CPF <cpf>, tel. <telefone>');
  // Não pode comer palavra clínica.
  assert.equal(semNome('Anamnese: dor na costa direita', { nome: 'Ana Costa' }), 'Anamnese: dor na costa direita');
  assert.equal(semNome('Leucócitos 9800-12000', p), 'Leucócitos 9800-12000');
});

test('armazenamento cheio: os pacientes continuam aparecendo', () => {
  const txt = JSON.stringify({ pacientes: [{ id: 'a', nome: 'FICTICIO' }] });
  const cheio = storageFalso(CHAVE_STORAGE.length + txt.length, { [CHAVE_STORAGE]: txt });
  const s = new Store({ storage: storageSeguro(cheio) });
  s.carregar();
  assert.equal(s.persistente, true);
  assert.equal(s.estado.pacientes[0].nome, 'FICTICIO');
});

test('dados ilegíveis com armazenamento cheio: abre e guarda a cópia', () => {
  const ruim = `{"pacientes":[${'x'.repeat(500)}`;
  const cheio = storageFalso(CHAVE_STORAGE.length + ruim.length, { [CHAVE_STORAGE]: ruim });
  assert.equal(new Store({ storage: cheio }).carregar().corrompido, true);
  assert.ok([...cheio.mapa.values()].includes(ruim));
});

test('restaurar backup dá para desfazer; se não couber, nada muda', () => {
  const s = new Store({ storage: storageFalso(20000) });
  s.estado.pacientes.push(novoPaciente({ id: 'atual', nome: 'ATUAL' }));
  s.salvarAgora();
  const outro = estadoVazio();
  outro.pacientes.push(novoPaciente({ id: 'velho', nome: 'DO BACKUP' }));
  assert.equal(s.substituir(outro), true);
  assert.equal(s.estado.pacientes[0].id, 'velho');
  assert.equal(s.desfazerSubstituicao(), true);
  assert.equal(s.estado.pacientes[0].id, 'atual');
  assert.equal(s.copiaAnterior(), null);

  const grande = estadoVazio();
  grande.pacientes.push(novoPaciente({ nome: 'G', resumo: { texto: 'z'.repeat(30000), organizado: '' } }));
  assert.equal(s.substituir(grande), false);
  assert.equal(s.estado.pacientes[0].id, 'atual');
  assert.match(s.storage.getItem(CHAVE_STORAGE), /ATUAL/);
});

test('backup leva a data em que foi feito; dois na mesma nota são percebidos', async () => {
  const texto = await backupEmTexto(estadoVazio());
  assert.ok(Date.now() - Date.parse((await lerBackupTexto(texto)).geradoEm) < 60000);
  assert.equal(quantosBackups(texto), 1);
  assert.equal(quantosBackups(`antigo\n${texto}\nnovo\n${texto}`), 2);
});
