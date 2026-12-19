export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Data local no formato AAAA-MM-DD (nunca UTC, para não virar o dia à noite). */
export function hojeISO(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function validaISO(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function fmtData(v = new Date()) {
  if (validaISO(v)) {
    const [a, m, d] = v.split('-');
    return `${d}/${m}/${a}`;
  }
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function fmtHora(d = new Date()) {
  const x = d instanceof Date ? d : new Date(d);
  return `${pad2(x.getHours())}:${pad2(x.getMinutes())}`;
}

export function somarDias(iso, n) {
  const [a, m, d] = iso.split('-').map(Number);
  const x = new Date(Date.UTC(a, m - 1, d + n));
  return `${x.getUTCFullYear()}-${pad2(x.getUTCMonth() + 1)}-${pad2(x.getUTCDate())}`;
}

/** Dias inteiros de a até b (b - a), usando UTC para ignorar horário de verão. */
export function diasEntre(aISO, bISO) {
  if (!validaISO(aISO) || !validaISO(bISO)) return null;
  const [a1, m1, d1] = aISO.split('-').map(Number);
  const [a2, m2, d2] = bISO.split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000);
}

/** DPO a partir da data da cirurgia. null se sem data ou cirurgia ainda no futuro. */
export function calcDPO(dataCirurgia, hoje = hojeISO()) {
  const n = diasEntre(dataCirurgia, hoje);
  if (n === null || n < 0) return null;
  return n;
}

export function rotuloDPO(n) {
  if (n === null || n === undefined) return '';
  return n === 0 ? 'POI' : `${n}º DPO`;
}

/** "1º DPO de Apendicectomia"; placeholders quando falta dado; null se não há cirurgia. */
export function textoDPO(p, hoje = hojeISO()) {
  const cir = (p.cirurgia || '').trim();
  if (!cir && !p.dataCirurgia) return null;
  const nomeCir = cir || '<cirurgia>';
  if (!p.dataCirurgia) return `<n>º DPO de ${nomeCir}`;
  const n = calcDPO(p.dataCirurgia, hoje);
  if (n === null) return `cirurgia programada para ${fmtData(p.dataCirurgia)}: ${nomeCir}`;
  return `${rotuloDPO(n)} de ${nomeCir}`;
}

export function normalizar(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Valor ou placeholder "<rótulo>" (regra: nunca inventar dado clínico). */
export function ph(valor, rotulo) {
  const v = String(valor ?? '').trim();
  return v || `<${rotulo}>`;
}

// Só casa quando a frase inteira é negação; "nega alergia a dipirona" cita um remédio e continua avisando.
const NEGATIVA_ALERGIA =
  /^(?:alergi(?:as?|c[ao]s?) )?(?:nega|negou|negadas?|sem|nao|nenhuma?|ausentes?|desconhec(?:e|idas?)|nkda|nda|ndn)(?: (?:tem|possui|refere|relata|apresenta|ha|sabe|alergi(?:as?|c[ao]s?)|historico|historia|outr[ao]s?|qualquer|quaisquer|previas?|conhecid[ao]s?|medicament(?:os?|os[ao]s?)|medicac(?:ao|oes)|aliment(?:os?|ar|ares)|de|a|e|ou|ate|o|momento))*$/;

export function listaAlergias(str) {
  return String(str ?? '')
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s && !NEGATIVA_ALERGIA.test(normalizar(s)));
}

export function temAlergia(str) {
  return listaAlergias(str).length > 0;
}

export function textoAlergias(str) {
  const v = String(str ?? '').trim();
  if (!v) return '<alergias>';
  if (temAlergia(v)) return listaAlergias(v).join(', ');
  return /desconhece/i.test(v) ? v : 'Nega';
}

export function idadeSexo(p) {
  const partes = [];
  const idade = String(p.idade ?? '').trim();
  if (idade) partes.push(/\D/.test(idade) ? idade : `${idade} anos`);
  if (p.sexo) partes.push(p.sexo);
  return partes.join(', ');
}

const MAPA_SUB = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '₊': '+', '₋': '-', '⁺': '+', '⁻': '-',
};

/**
 * Deixa o texto pronto para colar no Tasy: sem subscrito/sobrescrito numérico (SatO2),
 * sem emoji e, se markdown=true (texto vindo da IA), sem marcações de markdown.
 */
export function paraTasy(texto, { markdown = true } = {}) {
  let s = String(texto ?? '').replace(/\r\n?/g, '\n');
  // Expoente depois de número vira ^: "10⁵" não pode chegar ao Tasy como "105".
  s = s.replace(/(\d)(?=[⁰¹²³⁴-⁹⁺⁻])/g, '$1^').replace(/[₀-₉⁰¹²³⁴-⁹₊₋⁺⁻]/g, (c) => MAPA_SUB[c] ?? c);
  s = s.replace(/[\u200D\uFE0E\uFE0F\u20E3]/g, '').replace(/[ \t]?\p{Extended_Pictographic}/gu, '');
  if (markdown) {
    s = s
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/__(.+?)__/g, '$1')
      .replace(/`+/g, '')
      .replace(/^[ \t]*#{1,6}[ \t]+(.*)$/gm, (_, t) => t.toUpperCase())
      .replace(/^([ \t]*)[*•][ \t]+/gm, '$1- ')
      .replace(/(^|[\s(])\*(\S[^*\n]*?)\*(?=[\s).,;:]|$)/gm, '$1$2');
  }
  return s
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Texto estável de um valor (não depende da ordem das chaves), para comparar conteúdo. */
export function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${k}:${canonico(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

/** Impressão digital curta de um texto: só para saber se ele mudou. */
export function digital(texto) {
  let n = 5381;
  for (const c of String(texto ?? '')) n = (Math.imul(n, 33) ^ c.codePointAt(0)) >>> 0;
  return n.toString(36);
}

const RE_PLACEHOLDER = /<[^<>\n]{1,80}>/g;

export function contarPlaceholders(texto) {
  return (String(texto ?? '').match(RE_PLACEHOLDER) || []).length;
}

/** Próximo "<...>" a partir de uma posição (com volta ao início). */
export function proximoPlaceholder(texto, desde = 0) {
  const s = String(texto ?? '');
  const re = new RegExp(RE_PLACEHOLDER.source, 'g');
  re.lastIndex = desde;
  let m = re.exec(s);
  if (!m && desde > 0) {
    re.lastIndex = 0;
    m = re.exec(s);
  }
  return m ? { inicio: m.index, fim: m.index + m[0].length } : null;
}

export function num(v) {
  if (v === null || v === undefined) return NaN;
  const s = String(v).trim().replace(/\s/g, '').replace(',', '.');
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}

export function linhas(texto) {
  return String(texto ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

export function compararLeito(a, b) {
  const la = String(a ?? '').trim();
  const lb = String(b ?? '').trim();
  if (!la && lb) return 1;
  if (la && !lb) return -1;
  return la.localeCompare(lb, 'pt-BR', { numeric: true, sensitivity: 'base' });
}
