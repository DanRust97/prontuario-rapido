import { calcDPO, fmtData, hojeISO, num, paraTasy, ph, temAlergia, textoAlergias, textoDPO } from './util.js';

export const PROCEDIMENTOS_EVOLUCAO = [
  'Apendicectomia por apendicite aguda',
  'Colecistectomia videolaparoscópica',
  'Hernioplastia inguinal aberta',
  'Laparotomia exploratória',
  'Laparotomia exploratória com lise de aderências',
];

export const CONDUTAS_ALTA = [
  'Alta hospitalar com antibioticoterapia, se indicada.',
  'Orientações gerais.',
  'Retorno se necessário.',
  'Retirada dos pontos em 15 dias na ESF local.',
  'Restrição de atividades físicas intensas por, no mínimo, 30 dias.',
];

/** Botões de escolha rápida (modelo pós-operatório Cirurgia Geral); a primeira opção de cada campo é o padrão. */
export const CAMPOS_EVOLUCAO = [
  {
    chave: 'leito',
    titulo: 'Paciente em leito de',
    curto: 'Leito',
    opcoes: [
      { id: 'enfermaria', rotulo: 'enfermaria', curto: 'enfermaria', frase: 'Paciente em leito de enfermaria' },
      { id: 'cti', rotulo: 'UTI', curto: 'UTI', frase: 'Paciente em leito de UTI' },
    ],
  },
  {
    chave: 'queixas',
    titulo: 'Queixas',
    curto: 'Queixas',
    opcoes: [
      { id: 'sem', rotulo: 'sem queixas álgicas espontâneas', curto: 'sem queixas', frase: 'sem queixas álgicas espontâneas.' },
      { id: 'com', rotulo: 'com queixas (ver observação)', curto: 'com queixas', frase: 'com queixas (ver observação).' },
    ],
  },
  {
    chave: 'alimentacao',
    titulo: 'Dieta',
    curto: 'Dieta',
    opcoes: [
      { id: 'liquida', rotulo: 'Aceitando bem dieta líquida', curto: 'líquida', frase: 'Aceitando bem dieta líquida.' },
      { id: 'pastosa', rotulo: 'Aceitando bem dieta pastosa', curto: 'pastosa', frase: 'Aceitando bem dieta pastosa.' },
      { id: 'branda', rotulo: 'Aceitando bem dieta branda', curto: 'branda', frase: 'Aceitando bem dieta branda.' },
      { id: 'sem_vo', rotulo: 'Sem dieta por via oral', curto: 'sem VO', frase: 'Sem dieta por via oral.' },
      { id: 'sne', rotulo: 'Recebendo dieta por sonda nasoenteral', curto: 'SNE', frase: 'Recebendo dieta por sonda nasoenteral.' },
      { id: 'zero', rotulo: 'Dieta zero', curto: 'zero', frase: 'Dieta zero.' },
    ],
  },
  {
    chave: 'nauseas',
    titulo: 'Náuseas e vômitos',
    curto: 'Náuseas/vômitos',
    opcoes: [
      { id: 'sem', rotulo: 'Sem náuseas ou vômitos', curto: 'sem', frase: 'Sem náuseas ou vômitos.' },
      { id: 'nauseas', rotulo: 'Presença de náuseas', curto: 'náuseas', frase: 'Presença de náuseas.' },
      { id: 'vomitos', rotulo: 'Presença de vômitos', curto: 'vômitos', frase: 'Presença de vômitos.' },
      { id: 'ambos', rotulo: 'Presença de náuseas e vômitos', curto: 'náuseas + vômitos', frase: 'Presença de náuseas e vômitos.' },
    ],
  },
  {
    chave: 'diurese',
    titulo: 'Diurese',
    curto: 'Diurese',
    opcoes: [
      { id: 'espontanea', rotulo: 'Diurese presente e espontânea', curto: 'espontânea', frase: 'Diurese presente e espontânea.' },
      { id: 'ausente', rotulo: 'Ainda não apresentou diurese', curto: 'ainda não', frase: 'Ainda não apresentou diurese.' },
      { id: 'svd', rotulo: 'Diurese presente em saco coletor externo', curto: 'coletor externo', frase: 'Diurese presente em saco coletor externo.' },
    ],
  },
  {
    chave: 'evacuacao',
    titulo: 'Evacuação e flatos',
    curto: 'Evacuação',
    opcoes: [
      { id: 'presente', rotulo: 'Evacuação presente', curto: 'presente', frase: 'Evacuação presente.' },
      { id: 'flatos', rotulo: 'Flatos presentes (sem evacuação)', curto: 'só flatos', frase: 'Eliminação de flatos presente, sem evacuação.' },
      { id: 'ausente', rotulo: 'Evacuação ausente', curto: 'ausente', frase: 'Evacuação ausente.' },
    ],
  },
  {
    chave: 'deambulacao',
    titulo: 'Deambulação',
    curto: 'Deambulação',
    opcoes: [
      { id: 'ativa', rotulo: 'Deambulando ativamente, sem auxílio', curto: 'ativo', frase: 'Deambulando ativamente, sem auxílio.' },
      { id: 'restricoes', rotulo: 'Deambulando com auxílio', curto: 'com auxílio', frase: 'Deambulando com auxílio.' },
      { id: 'nao', rotulo: 'Paciente com restrição à deambulação', curto: 'restrito', frase: 'Paciente com restrição à deambulação.' },
    ],
  },
  {
    chave: 'fo',
    titulo: 'Ferida operatória',
    curto: 'Ferida op.',
    opcoes: [
      { id: 'boa', rotulo: 'Ferida operatória de bom aspecto, seca', curto: 'bom aspecto, seca', frase: 'Ferida operatória de bom aspecto, seca.' },
      { id: 'hiperemia', rotulo: 'hiperemia', curto: 'hiperemia', frase: 'Ferida operatória com hiperemia.' },
      { id: 'serosa', rotulo: 'secreção serosa', curto: 'serosa', frase: 'Ferida operatória com secreção serosa.' },
      { id: 'purulenta', rotulo: 'secreção purulenta', curto: 'purulenta', frase: 'Ferida operatória com secreção purulenta.' },
      { id: 'deiscencia', rotulo: 'deiscência', curto: 'deiscência', frase: 'Ferida operatória com deiscência.' },
      { id: 'sem', rotulo: 'sem FO', curto: 'sem FO', frase: 'Sem ferida operatória.' },
    ],
  },
];

export const CAMPOS_EVOLUCAO_SALVOS = ['escolhas', 'foMarcada', 'foAuto', 'obs', 'conduta', 'condutaAlta', 'sinais', 'incluirExame', 'exameFisico', 'drenos', 'exames', 'incluirUti', 'uti', 'origem'];

const CAMPO = Object.fromEntries(CAMPOS_EVOLUCAO.map((c) => [c.chave, c]));

export function exameFisicoPadrao(p = {}) {
  const s = String(p?.sexo || '').trim().toUpperCase();
  const o = s === 'F' ? 'a' : s === 'M' ? 'o' : 'o(a)';
  return [
    'EXAME FÍSICO:',
    `Bom estado geral, lúcid${o}, afebril.`,
    'Estável hemodinamicamente.',
    `Eupneic${o} em AA.`,
    'Abdome flácido, indolor, sem sinais de irritação peritoneal.',
  ].join('\n');
}

export const EXAME_FISICO_PADRAO = exameFisicoPadrao({ sexo: 'F' });

/** Quem ainda não operou não tem ferida operatória. Cirurgia sem data conta como já feita ("<n>º DPO de ..."). */
export function foPadrao(p, hoje = hojeISO()) {
  if (!p || p.avulso) return 'boa';
  const operou = p.dataCirurgia ? calcDPO(p.dataCirurgia, hoje) !== null : Boolean(String(p.cirurgia || '').trim());
  return operou ? 'boa' : 'sem';
}

export function escolhasPadrao(p = null, hoje = hojeISO()) {
  return { ...Object.fromEntries(CAMPOS_EVOLUCAO.map((c) => [c.chave, c.opcoes[0].id])), fo: foPadrao(p, hoje) };
}

/** Ferida que ninguém marcou acompanha o cadastro: muda sozinha quando o paciente opera. */
export function acertarFerida(ev, p, hoje = hojeISO()) {
  if (!ev.escolhas || ev.foMarcada) return;
  const padrao = foPadrao(p, hoje);
  if (padrao === 'sem' && ev.escolhas.fo === 'boa') ev.escolhas.fo = 'sem';
  else if (padrao === 'boa' && ev.escolhas.fo === 'sem' && ev.foAuto) ev.escolhas.fo = 'boa';
  if (padrao === 'sem' && ev.escolhas.fo === 'sem') ev.foAuto = true;
  else delete ev.foAuto;
}

/** Escolhas de outro dia para usar em `hoje`: a ferida só vem junto se ele já tinha operado naquele dia. */
export function escolhasRepetidas(p, meta, dia, hoje = hojeISO()) {
  const escolhas = { ...escolhasPadrao(p, hoje), ...meta.escolhas };
  if (!meta.foMarcada && foPadrao(p, hoje) !== foPadrao(p, dia)) escolhas.fo = foPadrao(p, hoje);
  return escolhas;
}

export function opcaoValida(chave, id) {
  return Boolean(CAMPO[chave]?.opcoes.some((o) => o.id === id));
}

/** Escolha vazia (ex.: não legível na foto) vira placeholder; nunca assume o padrão. */
function frase(chave, id) {
  const c = CAMPO[chave];
  const o = c.opcoes.find((x) => x.id === id);
  if (o) return o.frase;
  if (chave === 'leito') return 'Paciente em leito de <enfermaria/UTI>';
  if (chave === 'queixas') return '<queixas>.';
  return `${c.titulo}: <não informado>.`;
}

export function rascunhoEvolucao(hoje = hojeISO(), p = null) {
  return {
    dia: hoje,
    escolhas: escolhasPadrao(p, hoje),
    ...(foPadrao(p, hoje) === 'sem' ? { foAuto: true } : {}),
    obs: '',
    conduta: '',
    condutaAlta: [],
    sinais: { pa: '', fc: '', fr: '', tax: '', sat: '' },
    incluirExame: true,
    exameFisico: p ? exameFisicoPadrao(p) : EXAME_FISICO_PADRAO,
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

/** Identificação antiga dentro de um texto editado ou salvo, se o cadastro mudou depois. '' se está em dia. */
export function identificacaoAntiga(p, ev, hoje = hojeISO()) {
  if (!ev?.texto) return '';
  // Texto que veio do histórico não traz identTexto: a identificação é a segunda linha dele.
  const noTexto = ev.identTexto || (ev.texto.startsWith('EVOLUÇÃO') ? ev.texto.split('\n')[1]?.trim() : '');
  return noTexto && noTexto !== linhaIdentificacao(p, hoje) ? noTexto : '';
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

/** Evolução padrão Cirurgia Geral com exame físico e condutas de alta opcionais. */
export function montarEvolucao(p, ev, { hoje = hojeISO(), uti = null } = {}) {
  const e = { ...escolhasPadrao(p, hoje), ...(ev.escolhas || {}) };
  const out = p.avulso ? [`EVOLUÇÃO - CIRURGIA GERAL - ${fmtData(hoje)}`, ''] : [`EVOLUÇÃO - CIRURGIA GERAL - ${fmtData(hoje)}`, linhaIdentificacao(p, hoje), ''];
  out.push(`${frase('leito', e.leito)}, ${frase('queixas', e.queixas)}`);
  for (const chave of ['alimentacao', 'nauseas', 'diurese', 'evacuacao', 'deambulacao']) out.push(frase(chave, e[chave]));
  if (e.fo !== 'sem' || foPadrao(p, hoje) !== 'sem') out.push(frase('fo', e.fo));

  const ssvv = linhaSSVV(ev.sinais);
  if (ssvv) out.push(ssvv);
  if (ev.incluirExame !== false) {
    out.push('', (ev.exameFisico || exameFisicoPadrao(p)).trim());
  }
  if ((ev.drenos || '').trim()) out.push(`Drenos/sondas: ${ev.drenos.trim()}`);
  if ((ev.exames || '').trim()) out.push(`Exames do dia: ${ev.exames.trim()}`);

  out.push('');
  const obs = (ev.obs || '').trim();
  if (obs) out.push(`Obs.: ${obs}`);
  else if (e.queixas === 'com') out.push('Obs.: <descrever as queixas>');

  const condutaLivre = (ev.conduta || '').trim();
  const condutaAlta = (ev.condutaAlta || []).filter(Boolean);
  const partesConduta = [condutaLivre, ...condutaAlta].filter(Boolean);
  out.push(`Conduta: ${partesConduta.length ? partesConduta.join(' ') : '<conduta>'}`);

  if (uti) out.push('', montarUti(uti));

  const checar = (ev.checar || []).filter(Boolean).slice(0, 5);
  if (checar.length) out.push('', 'CHECAR:', ...checar.map((c, i) => `${i + 1}- ${c}`));

  const faltando = (ev.faltando || []).filter(Boolean);
  if (faltando.length) out.push('', 'FALTANDO (completar):', ...faltando.map((f) => `- ${f}`));

  return paraTasy(out.join('\n'), { markdown: false });
}

/** Entrada do histórico para uma evolução (texto + campos, para "Repetir" e para reabrir o dia). */
export function entradaEvolucao(p, ev) {
  return {
    pacienteId: p.id,
    pacienteNome: p.nome,
    tipo: 'evolucao',
    titulo: ev.incluirUti ? 'Evolução (com UTI)' : 'Evolução',
    texto: (ev.texto || montarEvolucao(p, ev, { hoje: ev.dia, uti: ev.incluirUti ? ev.uti : null })).trim(),
    dia: ev.dia,
    meta: structuredClone(Object.fromEntries(CAMPOS_EVOLUCAO_SALVOS.filter((c) => ev[c] !== undefined).map((c) => [c, ev[c]]))),
  };
}

/** Compara a evolução atual com os metadados da evolução anterior, destacando alterações. */
export function diferencasEvolucao(atualEv, anteriorMeta) {
  if (!anteriorMeta?.escolhas) return [];
  const diffs = [];
  for (const c of CAMPOS_EVOLUCAO) {
    const a = anteriorMeta.escolhas[c.chave];
    const b = atualEv?.escolhas?.[c.chave];
    if (!a || !b || a === b) continue;
    const rotA = c.opcoes.find((o) => o.id === a)?.rotulo || a;
    const rotB = c.opcoes.find((o) => o.id === b)?.rotulo || b;
    diffs.push({ campo: c.titulo, antes: rotA, depois: rotB });
  }
  const dAnt = String(anteriorMeta.drenos || '').trim();
  const dAtu = String(atualEv?.drenos || '').trim();
  if (dAnt !== dAtu && (dAnt || dAtu)) {
    diffs.push({ campo: 'Drenos', antes: dAnt || 'nenhum', depois: dAtu || 'retirado' });
  }
  return diffs;
}

/** Agrupa exames laboratoriais por nome e mostra evolução cronológica (ex.: Hb 10,2 -> 11,4). */
export function labsTendencia(p) {
  const lista = [...(p?.labs || [])].sort((a, b) => String(a.dia).localeCompare(String(b.dia)));
  const porNome = new Map();
  for (const l of lista) {
    const k = String(l.nome || '').trim().toUpperCase();
    if (!k) continue;
    if (!porNome.has(k)) porNome.set(k, { nome: String(l.nome).trim(), registros: [] });
    porNome.get(k).registros.push(l);
  }
  return [...porNome.values()];
}

/** Itens CHECAR sem IA: regras simples a partir do que foi marcado (máx. 5). */
export function checarLocal(p, ev, hoje = hojeISO()) {
  const e = { ...escolhasPadrao(p, hoje), ...(ev.escolhas || {}) };
  const dpo = calcDPO(p.dataCirurgia, hoje);
  const tax = num(String(ev.sinais?.tax ?? '').replace(/\s*°?\s*c$/i, ''));
  const sat = num(String(ev.sinais?.sat ?? '').replace(/%$/, ''));
  const itens = [];
  if (temAlergia(p.alergias)) itens.push(`Alergia: ${textoAlergias(p.alergias)}. Conferir prescrição.`);
  if (Number.isFinite(tax) && tax >= 37.8) itens.push('Tax ≥ 37,8 °C: investigar foco infeccioso.');
  if (ev.incluirExame !== false && Number.isFinite(tax) && tax >= 37.8 && /AFEBRIL/i.test(ev.exameFisico || ''))
    itens.push('Exame físico diz afebril, mas a Tax informada está elevada.');
  if (Number.isFinite(sat) && sat < 92) itens.push('SatO2 < 92%: avaliar suporte de O2.');
  if (['hiperemia', 'serosa', 'purulenta', 'deiscencia'].includes(e.fo))
    itens.push('FO alterada: avaliar infecção de sítio cirúrgico e curativo.');
  if (e.diurese === 'ausente') itens.push('Sem diurese: avaliar globo vesical e balanço hídrico.');
  if (e.diurese === 'svd') itens.push('Saco coletor / SVD: avaliar débito e retirada.');
  if (['nauseas', 'vomitos', 'ambos'].includes(e.nauseas)) itens.push('Náuseas/vômitos: avaliar antiemético e distensão abdominal.');
  if (['zero', 'sem_vo'].includes(e.alimentacao) && dpo !== null && dpo >= 1) itens.push('Dieta zero / sem VO: avaliar progressão da dieta.');
  if (e.evacuacao === 'ausente' && dpo !== null && dpo >= 3) itens.push('Sem evacuação: avaliar íleo/constipação.');
  if (e.deambulacao === 'nao' && dpo !== null && dpo >= 1)
    itens.push('Restrição à deambulação: estimular quando possível e checar profilaxia de TEV.');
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
