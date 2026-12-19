import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encaminhamentoVazio, montarEncaminhamento } from '../../js/core/encaminhamento.js';
import { diferencasEvolucao, labsTendencia, montarEvolucao, rascunhoEvolucao } from '../../js/core/evolucao.js';
import { aplicarCamposModelo, gerarModelo, gerarRascunhoAlta, textoReceitaEOrientacoes } from '../../js/core/modelos.js';
import { buscarAtalhos, diaATB, diferencasPrescricao, med, prescricaoPacote, prescricaoPos, revisarPrescricao, substituirAlergiasRx, textoPrescricao } from '../../js/core/prescricao.js';
import { importarTextoTasy } from '../../js/core/resumo.js';
import { alertasClinicos, diasInternacao, estadoVazio, migrar, novoPaciente, prescritoHoje, proximoPacienteVisita, salvarDiario } from '../../js/core/store.js';

test('pacotes por cirurgia adaptam alergia e peso automaticamente', () => {
  const { rx, substituicoes } = prescricaoPacote('colecistectomia', { alergias: 'Dipirona', peso: '75' });
  assert.ok(substituicoes.some((s) => s.includes('Paracetamol')));
  assert.ok(rx.meds.some((m) => m.nome === 'Paracetamol'));
  assert.ok(!rx.meds.some((m) => /dipirona/i.test(m.nome)));

  const { rx: rxObeso } = prescricaoPacote('laparotomia', { alergias: 'Nega', peso: '128' });
  const enox = rxObeso.meds.find((m) => m.nome === 'Enoxaparina');
  assert.ok(enox.obs.includes('128 kg'));

  const pos = prescricaoPos();
  const { rx: rxSegura, trocas } = substituirAlergiasRx(pos, { alergias: 'Dipirona' });
  assert.equal(trocas.length, 1);
  assert.ok(rxSegura.meds.some((m) => m.nome === 'Paracetamol'));
});

test('modelos personalizados interpolam marcadores sem inventar dados e receita + orientações junta blocos', () => {
  const out = aplicarCamposModelo('Paciente: {{nome}} | Leito {{leito}} | {{dpo}} | Alergias: {{alergias}}', { nome: 'Teste' }, { hoje: '2026-12-17' });
  assert.equal(out, 'Paciente: Teste | Leito <x> | <DPO> | Alergias: <alergias>');

  const junta = textoReceitaEOrientacoes(gerarModelo('receita', { nome: 'Teste' }, { hoje: '2026-12-17', local: 'HP' }), { nome: 'Teste' }, { hoje: '2026-12-17', local: 'HP' });
  assert.ok(junta.includes('RECEITUÁRIO'));
  assert.ok(junta.includes('ORIENTAÇÕES DE ALTA E SINAIS DE ALARME'));

  const apend = gerarModelo('altaApendicectomia', { nome: 'Teste' }, { hoje: '2026-12-17', local: 'HP' });
  assert.equal(textoReceitaEOrientacoes(apend, { nome: 'Teste' }), apend);
});

test('solicitação de parecer hospitalar gera texto específico', () => {
  const enc = { ...encaminhamentoVazio(), modo: 'parecer', prioridade: 'Urgente', motivo: 'Dor torácica', pedido: 'Avaliar ECG' };
  const txt = montarEncaminhamento({ nome: 'Teste', leito: '204', diagnostico: 'Abdome agudo' }, enc, { hoje: '2026-12-17', local: 'HP' });
  assert.ok(txt.includes('SOLICITAÇÃO DE PARECER HOSPITALAR - CARDIOLOGIA'));
  assert.ok(txt.includes('Leito 204'));
  assert.ok(txt.includes('Dúvida / solicitação pontual: Avaliar ECG'));
});

test('importarTextoTasy extrai cadastro, uso contínuo e resumo organizado', () => {
  const txt = [
    'Paciente: Ana Fictícia, 62 anos, sexo F, Leito 108, peso 70 kg.',
    'HD: Colelitíase sintomática.',
    'Comorbidades: HAS e DM2.',
    'Alergia: Dipirona.',
    'Em uso: Losartana 50 mg VO 12/12h; Metformina 850 mg VO 12/12h.',
  ].join('\n');
  const r = importarTextoTasy(txt);
  assert.equal(r.cabecalho.nome, 'Ana Fictícia');
  assert.equal(r.cabecalho.leito, '108');
  assert.equal(r.cabecalho.idade, '62');
  assert.equal(r.cabecalho.sexo, 'F');
  assert.equal(r.cabecalho.alergias, 'Dipirona');
  assert.ok(r.usoContinuo.includes('Losartana'));
  assert.ok(r.resumo.organizado.includes('DIAGNÓSTICO E HISTÓRIA'));
});

test('alertas clínicos, visita rápida por leito e migração de modelos pessoais', () => {
  const p = novoPaciente({
    nome: 'A',
    leito: '102',
    dataCirurgia: '2026-12-15',
    prescricao: { meds: [{ nome: 'Cefazolina (profilaxia)' }] },
    evolucao: { dia: '2026-12-17', escolhas: { evacuacao: 'ausente' } },
  });
  const alertas = alertasClinicos(p, '2026-12-17').map((a) => a.texto);
  assert.ok(alertas.some((t) => t.includes('Alergias não informadas')));
  assert.ok(alertas.some((t) => t.includes('Peso não informado')));
  assert.ok(alertas.some((t) => t.includes('ATB profilático em 2º DPO')));
  assert.ok(!alertas.some((t) => t.includes('sem evacuação')), 'no 2º DPO ainda não avisa');

  const pEvac = novoPaciente({ dataCirurgia: '2026-12-14', alergias: 'Nega', peso: '70', evolucao: { dia: '2026-12-17', escolhas: { evacuacao: 'ausente' } } });
  assert.ok(alertasClinicos(pEvac, '2026-12-17').some((a) => a.texto.includes('3º DPO sem evacuação')));

  const est = estadoVazio();
  const p1 = novoPaciente({ leito: '200' });
  const p2 = novoPaciente({ leito: '105' });
  const p3 = novoPaciente({ leito: '101' });
  est.pacientes.push(p1, p2, p3);
  salvarDiario(est, { pacienteId: p3.id, tipo: 'evolucao', texto: 'ok' }, new Date(2026, 11, 17));
  const vis = proximoPacienteVisita(est, p1.id, '2026-12-17');
  assert.equal(vis.proximo.id, p2.id);
  assert.equal(vis.faltam, 1);

  const m = migrar({ modelosUsuario: [{ id: 'c1', titulo: 'Meu', texto: 'Olá {{nome}}' }, { semTitulo: true }] });
  assert.equal(m.modelosUsuario.length, 1);
  assert.equal(m.modelosUsuario[0].titulo, 'Meu');
});

test('diff de evolução, flatos, tendência laboratorial e preservação de versões no mesmo dia', () => {
  const est = estadoVazio();
  const p = novoPaciente({ nome: 'Teste', dataInternacao: '2026-12-15', labs: [{ id: '1', dia: '2026-12-16', nome: 'Hb', valor: '10,2' }, { id: '2', dia: '2026-12-17', nome: 'Hb', valor: '11,5' }] });
  assert.equal(diasInternacao(p, '2026-12-17'), 3);
  assert.equal(labsTendencia(p)[0].registros.length, 2);

  const ant = rascunhoEvolucao('2026-12-16', p);
  ant.escolhas.alimentacao = 'zero';
  const atu = rascunhoEvolucao('2026-12-17', p);
  atu.escolhas.evacuacao = 'flatos';
  const txt = montarEvolucao(p, atu, { hoje: '2026-12-17' });
  assert.ok(txt.includes('Eliminação de flatos presente, sem evacuação.'));
  const diffs = diferencasEvolucao(atu, ant);
  assert.ok(diffs.some((d) => d.campo === 'Dieta'));

  const d = new Date(2026, 11, 17, 10, 0);
  salvarDiario(est, { pacienteId: p.id, tipo: 'evolucao', texto: 'versao 1' }, d);
  const { item } = salvarDiario(est, { pacienteId: p.id, tipo: 'evolucao', texto: 'versao 2' }, new Date(2026, 11, 17, 14, 0));
  assert.equal(item.versoes.length, 1);
  assert.equal(item.versoes[0].texto, 'versao 1');
});

test('busca inteligente de medicamentos, contagem de dias de ATB, suspensão, diff de prescrição e rascunho de alta', () => {
  assert.ok(buscarAtalhos('ceftriax', 'antibioticos').length === 1);
  const atb = med('Ceftriaxona', '1 g', 'EV', '12/12h', { dataInicio: '2026-12-11' });
  assert.equal(diaATB(atb, '2026-12-17'), 7);

  const rx = prescricaoPos();
  rx.meds.push(atb);
  const susp = med('Cetoprofeno', '100 mg', 'EV', '12/12h', { suspensa: true });
  rx.meds.push(susp);
  const p = novoPaciente({ nome: 'Maria', sexo: 'F', alergias: 'Nega', peso: '70', cirurgia: 'Apendicectomia', dataCirurgia: '2026-12-16' });
  const txt = textoPrescricao(p, rx, '2026-12-17');
  assert.ok(txt.includes('Ceftriaxona 1 g EV 12/12h (D7)'));
  assert.ok(!txt.includes('Cetoprofeno'));

  const rev = revisarPrescricao(p, rx, '2026-12-17');
  assert.ok(rev.some((a) => a.texto.includes('D7')));

  const diff = diferencasPrescricao(rx, prescricaoPos(), '2026-12-17');
  assert.ok(diff.adicionados.some((a) => a.includes('Ceftriaxona')));

  const est = estadoVazio();
  salvarDiario(est, { pacienteId: p.id, tipo: 'prescricao', texto: txt }, new Date(2026, 11, 17));
  assert.equal(prescritoHoje(est, p.id, '2026-12-17'), true);

  const alta = gerarRascunhoAlta(p, est, { hoje: '2026-12-17', local: 'HP', cirurgiaModelo: 'apendicectomia' });
  assert.ok(alta.includes('RESUMO E ORIENTAÇÕES DE ALTA HOSPITALAR'));
  assert.ok(alta.includes('CUIDADOS COM A FERIDA'));
});
