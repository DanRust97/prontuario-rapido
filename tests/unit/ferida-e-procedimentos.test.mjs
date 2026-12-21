import test from 'node:test';
import assert from 'node:assert/strict';
import { acertarFerida, escolhasRepetidas, foPadrao, montarEvolucao, rascunhoEvolucao } from '../../js/core/evolucao.js';
import { juntarEstados } from '../../js/core/juntar.js';
import { novoPaciente } from '../../js/core/store.js';
import { textoDoDia } from '../../js/core/dias.js';

const HOJE = '2026-12-21';
const pac = (x = {}) => novoPaciente({ nome: 'Paciente Fictício', leito: '1', ...x });
const evoluir = (p, dia = HOJE) => montarEvolucao(p, rascunhoEvolucao(dia, p), { hoje: dia });

test('quem ainda não operou não sai com ferida operatória', () => {
  assert.doesNotMatch(evoluir(pac()), /ferida/i);
  assert.doesNotMatch(evoluir(pac({ cirurgia: 'Herniorrafia', dataCirurgia: '2026-12-23' })), /ferida/i);
  assert.match(evoluir(pac({ cirurgia: 'Herniorrafia', dataCirurgia: '2026-12-20' })), /Ferida operatória de bom aspecto, seca\./);
  assert.match(evoluir(pac({ cirurgia: 'Herniorrafia' })), /Ferida operatória de bom aspecto/);
  assert.equal(foPadrao({ avulso: true }, HOJE), 'boa');
});

test('ferida marcada pelo médico nunca muda sozinha; a não marcada acompanha o cadastro', () => {
  const p = pac();
  const ev = rascunhoEvolucao(HOJE, p);
  p.dataCirurgia = HOJE;
  acertarFerida(ev, p, HOJE);
  assert.equal(ev.escolhas.fo, 'boa');
  ev.escolhas.fo = 'sem';
  ev.foMarcada = true;
  acertarFerida(ev, p, HOJE);
  assert.equal(ev.escolhas.fo, 'sem');
  const naoOperou = pac();
  const marcada = rascunhoEvolucao(HOJE, naoOperou);
  Object.assign(marcada, { escolhas: { ...marcada.escolhas, fo: 'hiperemia' }, foMarcada: true });
  assert.match(montarEvolucao(naoOperou, marcada, { hoje: HOJE }), /hiperemia/);
});

test('rascunho salvo pela versão antiga com "bom aspecto" é corrigido em "Copiar tudo"', () => {
  const p = pac();
  p.evolucao = rascunhoEvolucao(HOJE, p);
  delete p.evolucao.foAuto;
  p.evolucao.escolhas.fo = 'boa';
  const { texto } = textoDoDia({ pacientes: [p], historico: [], config: {} }, p, HOJE, HOJE);
  assert.doesNotMatch(texto, /ferida operatória/i);
});

test('repetir evolução do pré-operatório em quem já operou traz a ferida', () => {
  const p = pac({ dataCirurgia: HOJE });
  const r = escolhasRepetidas(p, { escolhas: { fo: 'sem', deambulacao: 'nao' } }, '2026-12-20', HOJE);
  assert.equal(r.fo, 'boa');
  assert.equal(r.deambulacao, 'nao');
});

test('juntar: paciente novo de um lado e mudança do outro ficam os dois', () => {
  const base = { pacientes: [{ id: 'a', nome: 'A' }], historico: [], config: {} };
  const local = { ...base, pacientes: [{ id: 'a', nome: 'A', peso: '70' }] };
  const remoto = { ...base, pacientes: [{ id: 'a', nome: 'A' }, { id: 'b', nome: 'B' }] };
  const j = juntarEstados(base, local, remoto);
  assert.deepEqual(j.pacientes.map((p) => [p.id, p.peso]), [['a', '70'], ['b', undefined]]);
});
