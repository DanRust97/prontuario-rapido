import { listaAlergias, normalizar, paraTasy, temAlergia } from './util.js';

export const SECOES_RESUMO = [
  { id: 'identificacao', titulo: 'IDENTIFICAÇÃO' },
  { id: 'diagnostico', titulo: 'DIAGNÓSTICO E HISTÓRIA' },
  { id: 'comorbidades', titulo: 'COMORBIDADES' },
  { id: 'alergias', titulo: 'ALERGIAS' },
  { id: 'medicacoes', titulo: 'MEDICAÇÕES EM USO' },
  { id: 'cirurgia', titulo: 'CIRURGIA / PROCEDIMENTOS' },
  { id: 'exames', titulo: 'EXAMES RELEVANTES' },
  { id: 'dispositivos', titulo: 'DISPOSITIVOS' },
  { id: 'antibioticos', titulo: 'ANTIBIÓTICOS (dia de uso)' },
  { id: 'pendencias', titulo: 'PENDÊNCIAS' },
  { id: 'atencao', titulo: 'PONTOS DE ATENÇÃO' },
];

export const CAMPOS_CABECALHO = [
  { id: 'nome', rotulo: 'Nome' },
  { id: 'leito', rotulo: 'Leito' },
  { id: 'idade', rotulo: 'Idade' },
  { id: 'sexo', rotulo: 'Sexo' },
  { id: 'peso', rotulo: 'Peso (kg)' },
  { id: 'diagnostico', rotulo: 'Diagnóstico' },
  { id: 'cirurgia', rotulo: 'Cirurgia realizada' },
  { id: 'dataCirurgia', rotulo: 'Data da cirurgia' },
  { id: 'alergias', rotulo: 'Alergias' },
  { id: 'comorbidades', rotulo: 'Comorbidades' },
];

// Ordem importa: o primeiro padrão que casar define a seção do trecho.
const REGRAS = [
  ['alergias', /alergi|\bnkda\b/],
  ['antibioticos', /cefazolina|ceftriaxona|metronidazol|ciprofloxacino|clavulin|amoxicilina|piperacilina|tazocin|meropenem|vancomicina|ampicilina|gentamicina|clindamicina|levofloxacino|cefepime|antibiot|\batb\b/],
  ['dispositivos', /dreno|sonda|\bsvd\b|\bsng\b|\bsne\b|\bcvc\b|cateter|\bpicc\b|traqueost|ostomia|\btot\b|intubad/],
  ['cirurgia', /cirurgi|operad|ectomia|otomia|plastia|laparotom|laparoscop|videolap|procedimento|\bdpo\b|anastomose/],
  ['exames', /\bhb\b|hemoglobina|leuc|plaq|\bpcr\b|creat|ureia|\btgo\b|\btgp\b|bilirrub|amilase|lipase|lactato|gasometr|\binr\b|\brx\b|raio x|\btc\b|tomografia|\busg?\b|ultrass|\brnm\b|resson|\becg\b|ecocardio|hemograma|exame/],
  ['medicacoes', /\d+\s*(mg|mcg|ui)\b|\bvo\b|comprimido|\bcp\b|uso continuo|em uso|losartana|metformina|enalapril|insulina|levotiroxina|sinvastatina|atenolol|hidroclorotiazida|omeprazol/],
  ['comorbidades', /\bhas\b|hipertens|\bdm\d?\b|diabet|\bdpoc\b|asma|\bicc\b|insuficiencia|cardiopat|tabag|etilis|obes|hipotireoid|\bdrc\b|\birc\b|\bavc\b|\biam\b|dislipid|comorbid/],
  ['pendencias', /pend|aguard|solicit|programad|agendad|a fazer|resultado/],
  ['atencao', /atencao|cuidado|risco|instab|grave|piora|febre|sepse|hipotens|dessatur|sangramento|queda|delirium|anticoag|varfarina|marevan|rivaroxabana|apixabana|clopidogrel|\baas\b/],
  ['identificacao', /\banos\b|idade|sexo|masculino|feminino|leito|quarto|\bpeso\b|\bkg\b|paciente|\bnome\b/],
];

function trechos(texto) {
  return String(texto ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n|;|(?<=[a-zà-ú0-9)])\.\s+(?=[A-ZÀ-Ú])/)
    .map((s) => s.replace(/^[\s\-–•*]+/, '').trim())
    .filter((s) => s.length > 1);
}

export function classificarTrecho(trecho) {
  const n = normalizar(trecho);
  for (const [secao, re] of REGRAS) if (re.test(n)) return secao;
  return 'diagnostico';
}

const pega = (re, texto) => {
  const m = texto.match(re);
  return m ? m[1].trim().replace(/[.;,]+$/, '') : '';
};

/** Alergias escritas no texto. Alergia citada sempre vence "nega outras alergias"; na dúvida devolve ''. */
function extrairAlergias(texto) {
  const achadas = [];
  let nega = /\bnkda\b/i.test(texto);
  for (const frase of texto.split(/\n|;|\||\.(?:\s|$)/)) {
    const m = frase.match(/^(.*?)\bal[eé]rgi(?:as?|c[oa]s?)\b(.*)$/i);
    if (!m) continue;
    const resto = m[2]
      .replace(/^\s*(?:(?:medicamentos[ao]s?|alimentar(?:es)?)\b)?\s*(?:[:-]|(?:aos?|às?|as?|com|de|por)\s)?\s*(?:medicamentos?\s*:)?\s*/i, '')
      .replace(/[.,\s]+$/, '');
    if (/^[<[]/.test(resto)) continue;
    if (/\b(?:nega|negou|sem|n[ãa]o)\b[^,]*$/i.test(m[1])) {
      // "Nega alergia a penicilina" só exclui a penicilina: não dá para concluir que nega todas.
      if (!resto || !temAlergia(`nega ${resto}`)) nega = true;
    } else if (resto && !temAlergia(resto)) nega = true;
    else achadas.push(...listaAlergias(resto));
  }
  if (achadas.length) return achadas.join(', ');
  return nega ? 'Nega' : '';
}

const ROTULO_USO = /^.*?\b(?:em uso(?: cont[ií]nuo)?|(?:de )?uso cont[ií]nuo)\b(?: do paciente| de)?\s*:?\s*/i;

/** Uso contínuo: só o que o texto chama de "em uso" / "uso contínuo" (a medicação da internação fica de fora). */
function extrairUsoContinuo(texto) {
  const itens = [];
  let noBloco = false;
  for (const bruta of texto.split('\n')) {
    const linha = bruta.trim();
    const rotulo = linha.match(ROTULO_USO);
    if (!rotulo) {
      // O bloco termina numa linha vazia ou no próximo título (RECOMENDAÇÕES, EXAMES:).
      // Remédio em maiúsculas ("LOSARTANA 50 MG") não é título: título não tem número.
      if (!linha || /^[^\d:]{3,40}:/.test(linha) || (linha === linha.toUpperCase() && !/\d/.test(linha))) noBloco = false;
      if (noBloco) itens.push(linha);
      continue;
    }
    const resto = linha.slice(rotulo[0].length);
    noBloco = !resto && (/:$/.test(linha) || linha === linha.toUpperCase());
    if (/\b(?:nega|sem|n[ãa]o)\b/i.test(rotulo[0])) continue;
    itens.push(...resto.split(/;|\.\s+/));
  }
  return itens
    .map((s) => s.replace(/^\s*(?:\d+\s*[-.)]|[-•*])\s+/, '').replace(/[.;,\s]+$/, '').trim())
    .filter((s) => s && !s.startsWith('<') && !/^(?:nega|nenhum|n[ãa]o|sem)\b/i.test(s) && !['antibioticos', 'dispositivos'].includes(classificarTrecho(s)))
    .join('\n');
}

/** Peso: vale o que está escrito como "peso"; sem rótulo, ignora quilos perdidos ou ganhos. */
function extrairPeso(t) {
  const rotulado = pega(/\bpeso\b(?:\s+(?:atual|estimado|aferido|aproximado|de))*\s*[:=-]?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:kg|quilos?)\b/i, t);
  if (rotulado) return rotulado;
  for (const m of t.matchAll(/(?<![\d.,])(\d{2,3}(?:[.,]\d{1,2})?)\s*kg\b/gi)) {
    if (!/(?:perd|ganh|emagre|engord|reduz|aument)[^\n.;]*$/i.test(t.slice(Math.max(0, m.index - 40), m.index))) return m[1];
  }
  return '';
}

/** Idade: pula "há 40 anos" e "tabagista por 40 anos". */
function extrairIdade(t) {
  for (const m of t.matchAll(/(?<!\d)(\d{1,3})\s*anos\b(?!\s*(?:atr[áa]s|de\s+(?:tabag|etilis|evolu|doen)))/gi)) {
    if (!/\b(?:h[áa]|por|durante|faz|dos|aos)\s+(?:cerca de |mais de |aproximadamente )?$/i.test(t.slice(Math.max(0, m.index - 30), m.index))) return m[1];
  }
  return '';
}

/** Dados para o cabeçalho encontrados no texto (só o que está escrito; nada é deduzido). */
export function extrairCabecalho(texto) {
  const t = String(texto ?? '');
  const out = {};
  out.nome = pega(/\b(?:nome|paciente)\s*:\s*([^\n,;•|]+?)(?=\s*(?:\n|,|;|\||-\s*(?:leito|\d+\s*anos)|\b(?:leito|idade|sexo|dn|prontu[áa]rio)\b|\b\d{1,3}\s*anos\b|$))/i, t);
  out.leito = pega(/\bleito\s*(?:n[ºo°]\.?|:)?\s*([A-Za-z]?\d+[A-Za-z0-9-]*)/i, t);
  out.idade = extrairIdade(t);
  const sexo = t.match(/\b(masculin[oa]|feminin[oa]|sexo\s*:?\s*[MF])\b/i);
  if (sexo) out.sexo = /f/i.test(sexo[1].replace(/sexo\s*:?\s*/i, '').charAt(0)) ? 'F' : 'M';
  out.peso = extrairPeso(t);
  out.diagnostico = pega(/\b(?:hd|diagn[oó]stico|hip[oó]tese diagn[oó]stica)\s*:\s*([^\n;]+)/i, t);
  out.cirurgia = pega(/\b(?:submetid[oa] a|cirurgia realizada\s*:|cirurgia\s*:)\s*([^\n;.]+)/i, t);
  // A data já vai no campo próprio.
  if (out.cirurgia) out.cirurgia = out.cirurgia.replace(/\s*[-,(]?\s*\b(?:em|no dia|dia|na data de)\s+\d{1,2}(?:[/.].*)?$/i, '');
  // "CIRURGIA GERAL - 18/12/2026" é o título do documento, não a data da operação; e a data tem de estar na mesma frase.
  const data = t.match(/\b(?:cirurgia(?!\s+geral\b)|operad[oa]|submetid[oa])[^\n.;]*?\b(\d{2})[/.](\d{2})[/.](\d{4})\b/i);
  if (data) out.dataCirurgia = `${data[3]}-${data[2]}-${data[1]}`;
  out.alergias = extrairAlergias(t);
  const comorb = [];
  for (const tr of trechos(t)) if (classificarTrecho(tr) === 'comorbidades') comorb.push(tr.replace(/^comorbidades?\s*:\s*/i, ''));
  out.comorbidades = comorb.join(', ');
  // "<comorbidades>" é campo em branco de um modelo, não dado.
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v && !/<[^<>\n]+>/.test(v)));
}

/** Organização sem IA: separa o texto por seções usando palavras-chave. */
export function organizarLocal(texto) {
  const secoes = Object.fromEntries(SECOES_RESUMO.map((s) => [s.id, []]));
  for (const tr of trechos(texto)) secoes[classificarTrecho(tr)].push(tr);
  const faltando = SECOES_RESUMO.filter((s) => !secoes[s.id].length).map((s) => `${s.titulo}: não informado`);
  return { secoes, faltando, cabecalho: extrairCabecalho(texto) };
}

export function textoResumo({ secoes, faltando }) {
  const out = [];
  for (const s of SECOES_RESUMO) {
    const itens = secoes[s.id] || [];
    out.push(s.titulo, ...(itens.length ? itens.map((i) => `- ${i}`) : ['- [não informado]']), '');
  }
  out.push('FALTANDO NO PRONTUÁRIO', ...(faltando.length ? faltando.map((f) => `- ${f}`) : ['- Nada identificado']));
  return paraTasy(out.join('\n'));
}

/** Diferenças entre o que foi proposto e o cabeçalho atual (para o médico aplicar). */
export function propostasCabecalho(p, proposto) {
  return CAMPOS_CABECALHO.filter((c) => {
    const v = String(proposto?.[c.id] ?? '').trim();
    return v && v !== String(p[c.id] ?? '').trim();
  }).map((c) => ({ campo: c.id, rotulo: c.rotulo, atual: String(p[c.id] ?? ''), proposto: String(proposto[c.id]).trim() }));
}

/** Extrai dados cadastrais, uso contínuo e resumo organizado a partir de texto colado do Tasy. */
export function importarTextoTasy(texto) {
  const bruto = String(texto ?? '').trim();
  const org = organizarLocal(bruto);
  const cab = { ...org.cabecalho };
  return {
    cabecalho: cab,
    usoContinuo: extrairUsoContinuo(bruto),
    resumo: { texto: bruto, organizado: textoResumo(org) },
  };
}
