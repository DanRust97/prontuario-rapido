import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarEncaminhamento, encaminhamentoVazio, ESPECIALIDADES_CFM } from '../../js/core/encaminhamento.js';
import { calcGlasgow, calcPAM, montarEvolucao, rascunhoEvolucao } from '../../js/core/evolucao.js';
import { gerarModelo } from '../../js/core/modelos.js';
import { camposTasy, horariosSugeridos, linhaMed, prescricaoPre, textoPrescricao } from '../../js/core/prescricao.js';
import { calcDPO, paraTasy, textoDPO } from '../../js/core/util.js';

const paciente = {
  nome: 'Paciente Fictício',
  leito: '10',
  idade: '40',
  sexo: 'M',
  peso: '80',
  diagnostico: 'Apendicite aguda',
  cirurgia: 'Apendicectomia',
  dataCirurgia: '2026-12-15',
  alergias: 'Nega',
  comorbidades: '',
  pendencias: [],
};

test('evolução padrão sai com as opções do PDF e exame físico incluído por padrão', () => {
  const ev = { ...rascunhoEvolucao('2026-12-17', paciente), obs: 'Sem intercorrências', conduta: 'Alta amanhã' };
  const esperado = [
    'EVOLUÇÃO - CIRURGIA GERAL - 17/12/2026',
    'Paciente Fictício - Leito 10 - 2º DPO de Apendicectomia',
    '',
    'Paciente em leito de enfermaria, sem queixas álgicas espontâneas.',
    'Aceitando bem dieta líquida.',
    'Sem náuseas ou vômitos.',
    'Diurese presente e espontânea.',
    'Evacuação presente.',
    'Deambulando ativamente, sem auxílio.',
    'Ferida operatória de bom aspecto, seca.',
    '',
    'EXAME FÍSICO:',
    'Bom estado geral, lúcido, afebril.',
    'Estável hemodinamicamente.',
    'Eupneico em AA.',
    'Abdome flácido, indolor, sem sinais de irritação peritoneal.',
    '',
    'Obs.: Sem intercorrências',
    'Conduta: Alta amanhã',
  ].join('\n');
  assert.equal(montarEvolucao(paciente, ev, { hoje: '2026-12-17' }), esperado);
});

test('dado faltando fica entre < > em vez de ser inventado', () => {
  const ev = rascunhoEvolucao('2026-12-17');
  const txt = montarEvolucao({ cirurgia: 'Colectomia' }, ev, { hoje: '2026-12-17' });
  assert.match(txt, /^<nome> - Leito <x> - <n>º DPO de Colectomia$/m);
  assert.match(txt, /^Conduta: <conduta>$/m);
  const semDiurese = montarEvolucao({}, { ...ev, escolhas: { ...ev.escolhas, diurese: '' } }, { hoje: '2026-12-17' });
  assert.match(semDiurese, /^Diurese: <não informado>\.$/m);
});

test('texto para o Tasy: sem subscrito, sem emoji e sem markdown', () => {
  assert.equal(paraTasy('**SatO₂** 98% ✅ e FiO₂ 21%'), 'SatO2 98% e FiO2 21%');
  assert.equal(paraTasy('## conduta\n* manter'), 'CONDUTA\n- manter');
  assert.equal(paraTasy('1º DPO, Tax 38 °C'), '1º DPO, Tax 38 °C');
});

test('PAM e Glasgow calculados', () => {
  assert.equal(calcPAM('120', '80'), 93);
  assert.equal(calcPAM('90', ''), null);
  assert.equal(calcPAM('80', '120'), null);
  assert.equal(calcGlasgow(4, 6, 5), 15);
  assert.equal(calcGlasgow(1, 1, 1), 3);
  assert.equal(calcGlasgow(5, 6, 5), null);
});

test('DPO por data local, atravessando meses; cirurgia futura não tem DPO', () => {
  assert.equal(calcDPO('2026-11-30', '2026-12-02'), 2);
  assert.equal(calcDPO('2026-12-17', '2026-12-17'), 0);
  assert.equal(calcDPO('2026-12-18', '2026-12-17'), null);
  assert.equal(textoDPO({ cirurgia: 'Hernioplastia', dataCirurgia: '2026-12-17' }, '2026-12-17'), 'POI de Hernioplastia');
});

test('prescrição pré-op: tramadol diluído e se necessário, grupos do Tasy na ordem', () => {
  const rx = prescricaoPre();
  assert.equal(
    linhaMed(rx.meds[1]),
    'Tramadol 50 mg/mL 100 mg (2 mL) diluído em SF 0,9% 100 mL EV 8/8h se necessário (dor forte)',
  );
  const txt = textoPrescricao(paciente, rx, '2026-12-17');
  const ordem = ['DIETA', 'SOLUÇÕES', 'MEDICAMENTOS', 'RECOMENDAÇÕES'].map((g) => txt.indexOf(`\n${g}\n`));
  assert.ok(ordem.every((i, k) => i > 0 && (k === 0 || i > ordem[k - 1])), txt);
  assert.match(txt, /\n1- Dieta zero\n/);
});

test('modo Tasy: dose quebrada em unidade/dose e horários sugeridos', () => {
  const campos = Object.fromEntries(camposTasy(prescricaoPre().meds[0]));
  assert.deepEqual(
    { u: campos.Unidade, d: campos.Dose, h: campos['Horários'], sn: campos['Se necessário'] },
    { u: 'g', d: '1', h: '06 12 18 24', sn: 'Não' },
  );
  assert.equal(horariosSugeridos('8/8h'), '06 14 22');
  assert.equal(horariosSugeridos('12/12h'), '08 20');
  assert.equal(horariosSugeridos('1x/dia'), '08');
  for (const f of ['2x/dia', '2x ao dia', '2 vezes ao dia']) assert.equal(horariosSugeridos(f), '08 20');
  for (const f of ['3x/dia', '3X POR DIA']) assert.equal(horariosSugeridos(f), '08 14 20');
});

test('modelo Alta - Apendicectomia convencional mantém o texto exato', () => {
  const txt = gerarModelo('altaApendicectomia', { nome: 'Paciente Fictício', alergias: 'Dipirona' }, { hoje: '2026-12-17', local: 'RJ' });
  const esperado = [
    'RECEITUARIO',
    '',
    'Paciente: Paciente Fictício',
    '',
    'USO ORAL:',
    '',
    '1- Dipirona 1 g ------------------------- 1 cx',
    'Tomar 01 cp de 6/6h, se dor.',
    '',
    '2- Ondansetrona 8 mg -------------------- 1 cx',
    'Tomar 01 cp de 8/8h, se náuseas ou vômitos.',
    '',
    '3- Clavulin 875/125 mg ------------------ 1 cx',
    'Tomar 01 cp de 12/12h, por 10 dias.',
    '',
    '# Orientações:',
    '-- Retirar os pontos a partir do 10º dia de pós-operatório;',
    '-- Retorno com Dr. Daniel Rust Elias em 30 dias ou antes, em caso de complicações;',
    '-- Retornar à emergência do HPJM em caso de alterações do quadro geral.',
    '',
    'Manhumirim, 17/12/2026',
    '',
    '__________________________________',
    'Dr. Daniel Rust Elias - CRM 93656/MG',
    '',
    'CONSULTÓRIO',
    'Rua José Costa, nº 228, sala 1, Manhumirim-MG',
  ].join('\n');
  assert.equal(txt, esperado);
});

test('encaminhamento: 55 especialidades do CFM e texto com saudação e assinatura', () => {
  assert.equal(ESPECIALIDADES_CFM.length, 55);
  assert.equal(new Set(ESPECIALIDADES_CFM).size, 55);
  const enc = { ...encaminhamentoVazio(), tipo: 'Interconsulta hospitalar', motivo: 'Avaliar risco' };
  const txt = montarEncaminhamento(paciente, enc, { hoje: '2026-12-17', local: 'HP' });
  assert.match(txt, /^HOSPITAL PADRE JÚLIO MARIA \(HPJM\)\n/);
  assert.match(txt, /\nENCAMINHAMENTO - INTERCONSULTA HOSPITALAR\n/);
  assert.match(txt, /\nAo\(À\) colega de Cardiologia\n\nPrezado\(a\) colega,\n/);
  assert.match(txt, /\nObjetivo: Risco cirúrgico pré-operatório\n/);
  assert.match(txt, /Dr\. Daniel Rust Elias - CRM 93656\/MG\nCirurgia Geral$/);
});
