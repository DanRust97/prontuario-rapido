import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as dias from '../../js/core/dias.js';
import { abrirDia, dataTrabalhoValida, rotuloDia } from '../../js/core/dias.js';
import { gerarRascunhoAlta } from '../../js/core/modelos.js';
import { prescricaoVazia } from '../../js/core/prescricao.js';
import { estadoVazio, migrar, salvarDiario, ultimoDoTipo } from '../../js/core/store.js';

test('data de trabalho expira quando o dia real muda e só aceita futuro', () => {
  const cfg = { dataTrabalho: { data: '2026-12-19', definidaEm: '2026-12-18' } };
  assert.equal(dataTrabalhoValida(cfg, '2026-12-18'), '2026-12-19');
  assert.equal(dataTrabalhoValida(cfg, '2026-12-19'), null);
  assert.equal(dataTrabalhoValida({ dataTrabalho: { data: '2026-12-17', definidaEm: '2026-12-18' } }, '2026-12-18'), null);
  assert.equal(dataTrabalhoValida({}, '2026-12-18'), null);
  assert.deepEqual(
    ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21'].map((d) => rotuloDia(d, '2026-12-18')),
    ['hoje', 'amanhã', 'depois de amanhã', '21/12'],
  );
});

test('rascunhos por dia: ida e volta não perde nada e prescrição herda o dia anterior', () => {
  const estado = estadoVazio();
  const p = migrar({ pacientes: [{ id: 'a', nome: 'T', prescricao: { ...prescricaoVazia(), dieta: 'D18' }, evolucao: { dia: '2026-12-18', texto: 'evo 18' } }] }).pacientes[0];
  assert.deepEqual(p.rascunhos, { evolucao: {}, prescricao: {} });
  const real = '2026-12-18';
  abrirDia(estado, p, '2026-12-19', real);
  assert.equal(p.prescricao.dia, '2026-12-19');
  assert.equal(p.prescricao.dieta, 'D18');
  assert.equal(p.evolucao, null);
  p.prescricao.dieta = 'D19';
  p.evolucao = { dia: '2026-12-19', texto: 'evo 19' };
  abrirDia(estado, p, '2026-12-20', real);
  assert.equal(p.prescricao.dieta, 'D19');
  p.prescricao.dieta = 'D20';
  abrirDia(estado, p, '2026-12-19', real);
  assert.equal(p.prescricao.dieta, 'D19');
  assert.equal(p.evolucao.texto, 'evo 19');
  abrirDia(estado, p, '2026-12-18', real);
  assert.equal(p.prescricao.dieta, 'D18');
  assert.equal(p.evolucao.texto, 'evo 18');
  abrirDia(estado, p, '2026-12-19', '2026-12-19');
  assert.equal(p.evolucao.texto, 'evo 19');
  assert.equal(p.prescricao.dieta, 'D19');
  assert.deepEqual(Object.keys(p.rascunhos.prescricao), ['2026-12-20']);
});

test('sem rascunho guardado, a evolução salva no histórico daquele dia volta como rascunho', () => {
  const estado = estadoVazio();
  const p = migrar({ pacientes: [{ id: 'b', nome: 'U' }] }).pacientes[0];
  salvarDiario(estado, { pacienteId: 'b', tipo: 'evolucao', texto: 'salva 19', dia: '2026-12-19', meta: { escolhas: { x: 1 }, incluirExame: true, exameFisico: 'EF', drenos: '' } });
  abrirDia(estado, p, '2026-12-19', '2026-12-19');
  assert.equal(p.evolucao.dia, '2026-12-19');
  assert.equal(p.evolucao.texto, 'salva 19');
  assert.equal(p.evolucao.exameFisico, 'EF');
});

test('paciente sem prescrição de dias anteriores herda a do dia mais próximo', () => {
  const estado = estadoVazio();
  const p = migrar({ pacientes: [{ id: 'c', nome: 'V', prescricao: { ...prescricaoVazia(), dia: '2026-12-19', dieta: 'D19' } }] }).pacientes[0];
  abrirDia(estado, p, '2026-12-18', '2026-12-18');
  assert.equal(p.prescricao.dia, '2026-12-18');
  assert.equal(p.prescricao.dieta, 'D19');
});

test('última entrada salva ignora o que foi preparado para depois do dia aberto', () => {
  const estado = estadoVazio();
  salvarDiario(estado, { pacienteId: 'd', tipo: 'prescricao', texto: 'rx 18', dia: '2026-12-18' }, new Date('2026-12-18T08:00'));
  salvarDiario(estado, { pacienteId: 'd', tipo: 'prescricao', texto: 'rx 20', dia: '2026-12-20' }, new Date('2026-12-18T22:00'));
  assert.equal(ultimoDoTipo(estado, 'd', 'prescricao', { ateODia: '2026-12-19' }).texto, 'rx 18');
  assert.equal(ultimoDoTipo(estado, 'd', 'prescricao').texto, 'rx 20');
});

test('prescrição substituída (Pós-op, Repetir, favorita) fica no dia em que foi feita', () => {
  const estado = estadoVazio();
  const p = migrar({ pacientes: [{ id: 'e', nome: 'W', prescricao: { ...prescricaoVazia(), dia: '2026-12-18', dieta: 'HOJE' } }] }).pacientes[0];
  abrirDia(estado, p, '2026-12-19', '2026-12-18');
  p.prescricao = { ...prescricaoVazia(), dieta: 'POS-19' };
  abrirDia(estado, p, '2026-12-18', '2026-12-18');
  assert.equal(p.prescricao.dieta, 'HOJE');
  p.prescricao = { ...prescricaoVazia(), dia: '2026-12-10', dieta: 'REPETIDA-18' };
  abrirDia(estado, p, '2026-12-19', '2026-12-18');
  assert.equal(p.prescricao.dieta, 'POS-19');
  abrirDia(estado, p, '2026-12-18', '2026-12-18');
  assert.equal(p.prescricao.dieta, 'REPETIDA-18');
  assert.equal(p.prescricao.dia, '2026-12-18');
  const salvo = migrar(JSON.parse(JSON.stringify({ pacientes: [p] }))).pacientes[0];
  assert.equal(salvo.rascunhos.aberto, '2026-12-18');
});

test('texto do dia ("Copiar tudo") usa os rascunhos daquele dia, mesmo pela lista', () => {
  const estado = estadoVazio();
  const p = migrar({ pacientes: [{ id: 'g', nome: 'Y', prescricao: { ...prescricaoVazia(), dia: '2026-12-18', dieta: 'Dieta HOJE' }, evolucao: { dia: '2026-12-18', texto: 'EVO HOJE' } }] }).pacientes[0];
  abrirDia(estado, p, '2026-12-19', '2026-12-18');
  p.prescricao.dieta = 'Dieta AMANHA';
  p.evolucao = { dia: '2026-12-19', texto: 'EVO AMANHA' };
  salvarDiario(estado, { pacienteId: 'g', tipo: 'evolucao', texto: 'EVO AMANHA', dia: '2026-12-19' });
  const hoje = dias.textoDoDia(estado, p, '2026-12-18', '2026-12-18').texto;
  assert.ok(hoje.includes('EVO HOJE') && hoje.includes('Dieta HOJE'), hoje);
  assert.ok(!hoje.includes('AMANHA'), hoje);
  abrirDia(estado, p, '2026-12-19', '2026-12-19');
  p.evolucao.texto = 'EVO AMANHA + exame da manhã';
  const amanha = dias.textoDoDia(estado, p, '2026-12-19', '2026-12-19').texto;
  assert.ok(amanha.includes('exame da manhã') && amanha.includes('Dieta AMANHA'), amanha);
});

test('rascunho de alta não usa evolução preparada para depois de hoje', () => {
  const estado = estadoVazio();
  const p = migrar({ pacientes: [{ id: 'f', nome: 'X' }] }).pacientes[0];
  salvarDiario(estado, { pacienteId: 'f', tipo: 'evolucao', texto: 'a\nb\nEVO REAL 18', dia: '2026-12-18' }, new Date('2026-12-18T08:00'));
  salvarDiario(estado, { pacienteId: 'f', tipo: 'evolucao', texto: 'a\nb\nEVO PREPARADA 19', dia: '2026-12-19' }, new Date('2026-12-18T22:00'));
  const txt = gerarRascunhoAlta(p, estado, { hoje: '2026-12-18' });
  assert.ok(txt.includes('EVO REAL 18') && !txt.includes('PREPARADA'), txt);
});
