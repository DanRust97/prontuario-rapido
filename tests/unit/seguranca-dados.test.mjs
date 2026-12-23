import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checarAlergia, prescricaoPos, revisarPrescricao } from '../../js/core/prescricao.js';
import {
  Store,
  adicionarHistorico,
  estadoVazio,
  migrar,
  moverParaLixeira,
  novoPaciente,
  purgarLixeira,
  restaurarDaLixeira,
  salvarDiario,
} from '../../js/core/store.js';
import { temAlergia } from '../../js/core/util.js';

test('alergia: direta, por classe e reação cruzada; sem falso positivo', () => {
  assert.deepEqual(checarAlergia('Dipirona 500 mg/mL', 'Dipirona'), [{ alergeno: 'Dipirona', tipo: 'direta' }]);
  assert.deepEqual(checarAlergia('Cetoprofeno', 'AINE'), [{ alergeno: 'AINE', tipo: 'classe' }]);
  assert.deepEqual(checarAlergia('Cefazolina (profilaxia)', 'Penicilina'), [{ alergeno: 'Penicilina', tipo: 'cruzada' }]);
  assert.deepEqual(checarAlergia('Sulfato de morfina', 'Sulfa'), []);
  assert.deepEqual(checarAlergia('Dipirona', 'Nega'), []);
  assert.equal(temAlergia('nega alergias'), false);
  assert.equal(temAlergia('Látex, iodo'), true);
});

test('revisão aponta alergia e enoxaparina + heparina juntas', () => {
  const rx = prescricaoPos();
  rx.meds.push({ id: 'x', nome: 'Heparina', dose: '5.000 UI', via: 'SC', freq: '8/8h' });
  const tipos = revisarPrescricao({ alergias: 'Dipirona', peso: '70', dataCirurgia: '2026-12-16' }, rx, '2026-12-17').map((a) => a.tipo);
  assert.ok(tipos.includes('alergia'));
  assert.ok(tipos.includes('duplicidade'));
});

test('lixeira apaga sozinha após 10 dias, junto com o histórico; antes disso, não', () => {
  const estado = estadoVazio();
  const velho = novoPaciente({ nome: 'A' });
  const recente = novoPaciente({ nome: 'B' });
  const ativo = novoPaciente({ nome: 'C' });
  estado.pacientes.push(velho, recente, ativo);
  moverParaLixeira(velho, new Date(2026, 11, 7, 23, 50));
  moverParaLixeira(recente, new Date(2026, 11, 8, 8, 0));
  adicionarHistorico(estado, { pacienteId: velho.id, tipo: 'evolucao', texto: 'x' });
  adicionarHistorico(estado, { pacienteId: ativo.id, tipo: 'evolucao', texto: 'y' });

  assert.equal(purgarLixeira(estado, '2026-12-17'), 1);
  assert.deepEqual(estado.pacientes.map((p) => p.nome), ['B', 'C']);
  assert.deepEqual(estado.historico.map((h) => h.texto), ['y']);

  restaurarDaLixeira(recente);
  assert.equal(recente.status, 'ativo');
});

test('restaurar da lixeira devolve paciente de alta para Históricos', () => {
  const p = novoPaciente({ status: 'alta' });
  moverParaLixeira(p);
  restaurarDaLixeira(p);
  assert.equal(p.status, 'alta');
});

test('salvar evolução de novo no mesmo dia atualiza a mesma entrada', () => {
  const estado = estadoVazio();
  const dia = new Date(2026, 11, 17, 9);
  salvarDiario(estado, { pacienteId: 'p1', tipo: 'evolucao', texto: 'v1' }, dia);
  const r = salvarDiario(estado, { pacienteId: 'p1', tipo: 'evolucao', texto: 'v2' }, new Date(2026, 11, 17, 15));
  salvarDiario(estado, { pacienteId: 'p1', tipo: 'evolucao', texto: 'amanhã' }, new Date(2026, 11, 18, 9));
  assert.equal(r.atualizado, true);
  assert.deepEqual(estado.historico.map((h) => [h.dia, h.texto]), [
    ['2026-12-17', 'v2'],
    ['2026-12-18', 'amanhã'],
  ]);
});

test('persistência: ida e volta pelo storage e migração tolerante sem perder dados', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const s1 = new Store({ storage });
  s1.carregar();
  s1.estado.pacientes.push(novoPaciente({ nome: 'Fictício', alergias: 'Dipirona' }));
  s1.estado.config.zoom = 130;
  assert.equal(s1.salvarAgora(), true);

  const s2 = new Store({ storage });
  assert.equal(s2.carregar().novo, false);
  assert.equal(s2.estado.pacientes[0].alergias, 'Dipirona');
  assert.equal(s2.estado.config.zoom, 130);

  const m = migrar({
    pacientes: [{ id: 'a', nome: 'X', status: '???' }, { semId: true }],
    historico: [{ id: 'h' }],
    config: { iaProvedor: 'desconhecido', iaModelo: 'claude-opus-5-5', iaModeloOpenAI: 'modelo-invalido' },
  });
  assert.equal(m.pacientes.length, 1);
  assert.equal(m.pacientes[0].status, 'ativo');
  assert.deepEqual(m.pacientes[0].pendencias, []);
  assert.equal(m.historico.length, 0);
  assert.equal(m.config.local, 'HP');
  assert.equal(m.config.iaProvedor, 'gemini');
  assert.equal(m.config.iaModelo, 'gemini-3.8-flash');
  assert.equal(m.config.iaModeloOpenAI, 'gpt-6.1-terra');

  const mDual = migrar({
    config: {
      iaProvedor: 'openai',
      iaChave: 'AIza1',
      iaChaveOpenAI: 'sk-1',
      iaModelo: 'gemini-4-hydrogen',
      iaModeloOpenAI: 'gpt-5.4',
    },
  });
  assert.equal(mDual.config.iaProvedor, 'openai');
  assert.equal(mDual.config.iaChave, 'AIza1');
  assert.equal(mDual.config.iaChaveOpenAI, 'sk-1');
  assert.equal(mDual.config.iaModelo, 'gemini-4-hydrogen');
  const aposentado = migrar({ pacientes: [], config: { iaModelo: 'gemini-4-argon' } });
  assert.equal(aposentado.config.iaModelo, 'gemini-3.8-flash', 'modelo que o Google aposentou volta ao padrão');
  assert.equal(mDual.config.iaModeloOpenAI, 'gpt-5.4');
});
