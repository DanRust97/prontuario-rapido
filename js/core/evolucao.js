import { calcDPO, fmtData, hojeISO, num, paraTasy, ph, temAlergia, textoAlergias, textoDPO } from './util.js';

/** Botões de escolha rápida; a primeira opção de cada campo é o padrão. */
export const CAMPOS_EVOLUCAO = [
  {
    chave: 'leito',
    titulo: 'Paciente em leito de',
    opcoes: [
      { id: 'enfermaria', rotulo: 'enfermaria', frase: 'Paciente em leito de enfermaria' },
      { id: 'cti', rotulo: 'CTI', frase: 'Paciente em leito de CTI' },
    ],
  },
  {
    chave: 'queixas',
    titulo: 'Queixas',
    opcoes: [
      { id: 'sem', rotulo: 'sem queixas no momento', frase: 'sem queixas no momento.' },
      { id: 'com', rotulo: 'com queixas (ver observação)', frase: 'com queixas (ver observação).' },
    ],
  },
  {
    chave: 'alimentacao',
    titulo: 'Alimentação',
    opcoes: [
      {
        id: 'livre',
        rotulo: 'alimentando sem restrições, sem náusea ou vômito',
        frase: 'Alimentando sem restrições, sem náusea ou vômito.',
      },
      { id: 'zero', rotulo: 'em dieta zero', frase: 'Em dieta zero.' },
      { id: 'parcial', rotulo: 'aceitando parcialmente a dieta', frase: 'Aceitando parcialmente a dieta.' },
      { id: 'nausea', rotulo: 'com náuseas/vômitos', frase: 'Com náuseas/vômitos.' },
    ],
  },
  {
    chave: 'diurese',
    titulo: 'Diurese',
    opcoes: [
      { id: 'espontanea', rotulo: 'espontânea', frase: 'Diurese espontânea.' },
      { id: 'ausente', rotulo: 'ainda não apresentou diurese', frase: 'Ainda não apresentou diurese.' },
      { id: 'svd', rotulo: 'por SVD', frase: 'Diurese por SVD.' },
    ],
  },
  {
    chave: 'evacuacao',
    titulo: 'Evacuação',
    opcoes: [
      { id: 'presente', rotulo: 'presente', frase: 'Evacuação presente.' },
      { id: 'ausente', rotulo: 'ausente', frase: 'Evacuação ausente.' },
    ],
  },
  {
    chave: 'deambulacao',
    titulo: 'Deambulação',
    opcoes: [
      { id: 'ativa', rotulo: 'deambulando ativamente', frase: 'Deambulando ativamente.' },
      { id: 'restricoes', rotulo: 'com restrições', frase: 'Deambulando com restrições.' },
      { id: 'nao', rotulo: 'ainda não deambulou', frase: 'Ainda não deambulou.' },
    ],
  },
  {
    chave: 'fo',
    titulo: 'Ferida operatória',
    opcoes: [
      { id: 'boa', rotulo: 'FO em bom aspecto, seca', frase: 'FO em bom aspecto, seca.' },
      { id: 'hiperemia', rotulo: 'hiperemia', frase: 'FO com hiperemia.' },
      { id: 'serosa', rotulo: 'secreção serosa', frase: 'FO com secreção serosa.' },
      { id: 'purulenta', rotulo: 'secreção purulenta', frase: 'FO com secreção purulenta.' },
      { id: 'deiscencia', rotulo: 'deiscência', frase: 'FO com deiscência.' },
      { id: 'sem', rotulo: 'sem FO', frase: 'Sem FO.' },
    ],
  },
];

const CAMPO = Object.fromEntries(CAMPOS_EVOLUCAO.map((c) => [c.chave, c]));

export const EXAME_FISICO_PADRAO = [
  'EXAME FÍSICO: BOM ESTADO GERAL, LÚCIDO, AFEBRIL.',
  'ESTÁVEL HEMODINAMICAMENTE.',
  'EUPNEICO EM AA.',
  'ABDOME FLÁCIDO, INDOLOR À PALPAÇÃO, SEM SINAIS DE IRRITAÇÃO PERITONEAL.',
].join('\n');

export function escolhasPadrao() {
  return Object.fromEntries(CAMPOS_EVOLUCAO.map((c) => [c.chave, c.opcoes[0].id]));
}

export function opcaoValida(chave, id) {
  return Boolean(CAMPO[chave]?.opcoes.some((o) => o.id === id));
}

/** Escolha vazia (ex.: não legível na foto) vira placeholder; nunca assume o padrão. */
function frase(chave, id) {
  const c = CAMPO[chave];
  const o = c.opcoes.find((x) => x.id === id);
  if (o) return o.frase;
  if (chave === 'leito') return 'Paciente em leito de <enfermaria/CTI>';
  if (chave === 'queixas') return '<queixas>.';
  return `${c.titulo}: <não informado>.`;
}

export function rascunhoEvolucao(hoje = hojeISO()) {
  return {
    dia: hoje,
    escolhas: escolhasPadrao(),
    obs: '',
    conduta: '',
    sinais: { pa: '', fc: '', fr: '', tax: '', sat: '' },
    incluirExame: false,
    exameFisico: EXAME_FISICO_PADRAO,
    drenos: '',
    exames: '',
    checar: [],
    faltando: [],
    incluirUti: false,
    uti: utiPadrao(),
    texto: '',
    origem: 'manual',
  };
}

/** Linha de identificação: "<nome> - Leito <x> - <n>º DPO de <cirurgia>". */
export function linhaIdentificacao(p, hoje = hojeISO()) {
  const partes = [ph(p.nome, 'nome'), `Leito ${ph(p.leito, 'x')}`];
  const dpo = textoDPO(p, hoje);
  if (dpo) partes.push(dpo);
  else partes.push(ph(p.diagnostico, 'diagnóstico'));
  return partes.join(' - ');
}

function semUnidade(v, re) {
  return String(v ?? '')
    .trim()
    .replace(re, '')
    .trim();
}

export function linhaSSVV(s = {}) {
  const partes = [];
  const pa = semUnidade(s.pa, /\s*mm\s*hg$/i);
  const fc = semUnidade(s.fc, /\s*bpm$/i);
  const fr = semUnidade(s.fr, /\s*irpm$/i);
  const tax = semUnidade(s.tax, /\s*°?\s*c$/i);
  const sat = semUnidade(s.sat, /\s*%$/);
  if (pa) partes.push(`PA ${pa} mmHg`);
  if (fc) partes.push(`FC ${fc} bpm`);
  if (fr) partes.push(`FR ${fr} irpm`);
  if (tax) partes.push(`Tax ${tax} °C`);
  if (sat) partes.push(`SatO2 ${sat}%`);
  return partes.length ? `SSVV: ${partes.join(', ')}.` : '';
}

/** Evolução curta (sem SOAP) no formato preferido. Faltando fica entre < >. */
export function montarEvolucao(p, ev, { hoje = hojeISO(), uti = null } = {}) {
  const e = { ...escolhasPadrao(), ...(ev.escolhas || {}) };
  const out = [`EVOLUÇÃO - CIRURGIA GERAL - ${fmtData(hoje)}`, linhaIdentificacao(p, hoje), ''];
  out.push(`${frase('leito', e.leito)}, ${frase('queixas', e.queixas)}`);
  for (const chave of ['alimentacao', 'diurese', 'evacuacao', 'deambulacao', 'fo']) out.push(frase(chave, e[chave]));

  const ssvv = linhaSSVV(ev.sinais);
  if (ssvv) out.push(ssvv);
  if (ev.incluirExame) out.push((ev.exameFisico || EXAME_FISICO_PADRAO).trim());
  if ((ev.drenos || '').trim()) out.push(`Drenos/sondas: ${ev.drenos.trim()}`);
  if ((ev.exames || '').trim()) out.push(`Exames do dia: ${ev.exames.trim()}`);

  out.push('');
  const obs = (ev.obs || '').trim();
  if (obs) out.push(`Obs.: ${obs}`);
  else if (e.queixas === 'com') out.push('Obs.: <descrever as queixas>');
  out.push(`Conduta: ${ph(ev.conduta, 'conduta')}`);

  if (uti) out.push('', montarUti(uti));

  const checar = (ev.checar || []).filter(Boolean).slice(0, 5);
  if (checar.length) out.push('', 'CHECAR:', ...checar.map((c, i) => `${i + 1}- ${c}`));

  const faltando = (ev.faltando || []).filter(Boolean);
  if (faltando.length) out.push('', 'FALTANDO (completar):', ...faltando.map((f) => `- ${f}`));

  return paraTasy(out.join('\n'), { markdown: false });
}

/** Itens CHECAR sem IA: regras simples a partir do que foi marcado (máx. 5). */
export function checarLocal(p, ev, hoje = hojeISO()) {
  const e = { ...escolhasPadrao(), ...(ev.escolhas || {}) };
  const dpo = calcDPO(p.dataCirurgia, hoje);
  const tax = num(String(ev.sinais?.tax ?? '').replace(/\s*°?\s*c$/i, ''));
  const sat = num(String(ev.sinais?.sat ?? '').replace(/%$/, ''));
  const itens = [];
  if (temAlergia(p.alergias)) itens.push(`Alergia: ${textoAlergias(p.alergias)}. Conferir prescrição.`);
  if (Number.isFinite(tax) && tax >= 37.8) itens.push('Tax ≥ 37,8 °C: investigar foco infeccioso.');
  if (ev.incluirExame && Number.isFinite(tax) && tax >= 37.8 && /AFEBRIL/i.test(ev.exameFisico || ''))
    itens.push('Exame físico diz AFEBRIL, mas a Tax informada está elevada.');
  if (Number.isFinite(sat) && sat < 92) itens.push('SatO2 < 92%: avaliar suporte de O2.');
  if (['hiperemia', 'serosa', 'purulenta', 'deiscencia'].includes(e.fo))
    itens.push('FO alterada: avaliar infecção de sítio cirúrgico e curativo.');
  if (e.diurese === 'ausente') itens.push('Sem diurese: avaliar globo vesical e balanço hídrico.');
  if (e.diurese === 'svd') itens.push('SVD: avaliar retirada.');
  if (e.alimentacao === 'nausea') itens.push('Náuseas/vômitos: avaliar antiemético e distensão abdominal.');
  if (e.alimentacao === 'zero' && dpo !== null && dpo >= 1) itens.push('Dieta zero: avaliar progressão da dieta.');
  if (e.evacuacao === 'ausente' && dpo !== null && dpo >= 3) itens.push('Sem evacuação: avaliar íleo/constipação.');
  if (e.deambulacao === 'nao' && dpo !== null && dpo >= 1)
    itens.push('Ainda não deambulou: estimular e checar profilaxia de TEV.');
  if ((ev.drenos || '').trim()) itens.push('Drenos/sondas: anotar débito e aspecto.');
  for (const pend of (p.pendencias || []).filter((x) => !x.feita)) itens.push(`Pendência: ${pend.texto}`);
  if (p.altaPrevista && p.altaPrevista === hoje) itens.push('Alta prevista para hoje: preparar resumo de alta e receita.');
  return itens.slice(0, 5);
}

/* ---------------- Evolução de UTI (campos na ordem do Tasy) ---------------- */

export const UTI_OPCOES = {
  turno: ['Manhã', 'Tarde', 'Noite'],
  musculatura: ['Não', 'Sim'],
  expansibilidade: ['Simétrica', 'Assimétrica'],
  padrao: ['Confortável', 'Desconfortável'],
  ventilacao: ['ar ambiente', 'cateter nasal de O2', 'máscara de O2', 'VNI', 'ventilação mecânica'],
  ritmo: ['Regular', 'Taquicárdico', 'Bradicárdico', 'Irregular'],
  pulso: ['Cheio', 'Fino'],
  aminas: ['Não', 'Sim'],
  ocular: [4, 3, 2, 1],
  motora: [6, 5, 4, 3, 2, 1],
  verbal: [5, 4, 3, 2, 1],
};

export function turnoPorHora(h = new Date().getHours()) {
  if (h >= 7 && h < 13) return 'Manhã';
  if (h >= 13 && h < 19) return 'Tarde';
  return 'Noite';
}

export function utiPadrao(hora) {
  return {
    turno: turnoPorHora(hora),
    fr: '',
    musculatura: 'Não',
    expansibilidade: 'Simétrica',
    padrao: 'Confortável',
    ventilacao: 'ar ambiente',
    sat: '',
    fio2: '',
    fc: '',
    ritmo: 'Regular',
    pas: '',
    pad: '',
    pulso: 'Cheio',
    aminas: 'Não',
    ocular: 4,
    motora: 6,
    verbal: 5,
  };
}

/** PAM = (PAS + 2 x PAD) / 3, arredondada. null se dado inválido. */
export function calcPAM(pas, pad) {
  const s = num(pas);
  const d = num(pad);
  if (!Number.isFinite(s) || !Number.isFinite(d) || s <= 0 || d <= 0 || d > s) return null;
  return Math.round((s + 2 * d) / 3);
}

/** Glasgow total (3 a 15). null se algum componente estiver fora da escala. */
export function calcGlasgow(ocular, motora, verbal) {
  const o = Number(ocular);
  const m = Number(motora);
  const v = Number(verbal);
  const ok = (x, max) => Number.isInteger(x) && x >= 1 && x <= max;
  if (!ok(o, 4) || !ok(m, 6) || !ok(v, 5)) return null;
  return o + m + v;
}

const val = (v, rotulo) => ph(v, rotulo);

export function montarUti(u) {
  const pam = calcPAM(u.pas, u.pad);
  const gcs = calcGlasgow(u.ocular, u.motora, u.verbal);
  const pa = u.pas || u.pad ? `PA ${val(u.pas, 'PAS')}x${val(u.pad, 'PAD')} mmHg` : 'PA <PAS>x<PAD> mmHg';
  const linhasUti = [
    `EVOLUÇÃO DE UTI - TURNO: ${(u.turno || '<turno>').toUpperCase()}`,
    `SISTEMA RESPIRATÓRIO: FR ${val(u.fr, 'FR')} irpm, ${u.musculatura === 'Sim' ? 'com' : 'sem'} uso de musculatura acessória, expansibilidade torácica ${String(u.expansibilidade || '<expansibilidade>').toLowerCase()}, padrão respiratório ${String(u.padrao || '<padrão>').toLowerCase()}.`,
    `VENTILAÇÃO: ${u.ventilacao || '<ventilação>'}.`,
    `GASOMETRIA: Sat ${val(u.sat, 'Sat')}%, FiO2 ${val(u.fio2, 'FiO2')}%.`,
    `SISTEMA CARDIOVASCULAR: FC ${val(u.fc, 'FC')} bpm, ritmo ${String(u.ritmo || '<ritmo>').toLowerCase()}, ${pa}, PAM ${pam ?? '<PAM>'} mmHg, pulso ${String(u.pulso || '<pulso>').toLowerCase()}, ${u.aminas === 'Sim' ? 'em uso de aminas' : 'sem aminas'}.`,
    `GLASGOW: ${gcs ?? '<Glasgow>'} (AO ${u.ocular ?? '<AO>'}, RM ${u.motora ?? '<RM>'}, RV ${u.verbal ?? '<RV>'}).`,
  ];
  return paraTasy(linhasUti.join('\n'), { markdown: false });
}
