import {
  calcDPO,
  diasEntre,
  fmtData,
  hojeISO,
  linhas,
  listaAlergias,
  normalizar,
  num,
  paraTasy,
  ph,
  textoAlergias,
  textoDPO,
  uid,
} from './util.js';

export const DIETAS = [
  'Dieta zero',
  'Dieta líquida, progredir conforme aceitação',
  'Dieta líquida restrita',
  'Dieta líquida',
  'Dieta pastosa',
  'Dieta branda',
  'Dieta livre',
  'Dieta para diabético',
  'Dieta hipossódica',
];

export const CUIDADOS = [
  'SSVV 12/12h',
  'SSVV 6/6h',
  'Cabeceira 30°',
  'Deambulação precoce',
  'Curativo diário',
  'Controle de diurese',
  'Balanço hídrico',
  'Glicemia capilar 6/6h',
  'Anotar débito de drenos',
  'Meias de compressão',
  'Fisioterapia respiratória',
  'Comunicar Tax ≥ 38 °C',
];

export function med(nome, dose, via, freq, extra = {}) {
  return { id: uid(), nome, dose, via, freq, diluicao: '', sn: false, snMotivo: '', obs: '', dataInicio: '', suspensa: false, ...extra };
}

const pesoKg = (p) => num(String(p?.peso ?? '').replace(/\s*kg$/i, ''));

export const CATEGORIAS_MED = [
  { id: 'todas', rotulo: 'Todas' },
  { id: 'analgesicos', rotulo: 'Analgésicos' },
  { id: 'antiemeticos', rotulo: 'Antieméticos' },
  { id: 'protetor', rotulo: 'Protetor gástrico' },
  { id: 'tev', rotulo: 'TEV' },
  { id: 'antibioticos', rotulo: 'Antibióticos' },
  { id: 'outros', rotulo: 'Outros' },
];

/** Atalhos de medicação organizados por categoria (adulto, sempre conferir). */
export const ATALHOS = [
  { cat: 'analgesicos', rotulo: 'Dipirona 1 g EV 6/6h', criar: () => med('Dipirona', '1 g', 'EV', '6/6h') },
  { cat: 'analgesicos', rotulo: 'Paracetamol 750 mg VO 6/6h', criar: () => med('Paracetamol', '750 mg', 'VO', '6/6h') },
  { cat: 'analgesicos', rotulo: 'Cetoprofeno 100 mg EV 12/12h', criar: () => med('Cetoprofeno', '100 mg', 'EV', '12/12h') },
  { cat: 'analgesicos', rotulo: 'Tramadol 50 mg EV 8/8h', criar: () => med('Tramadol', '50 mg', 'EV', '8/8h') },
  { cat: 'analgesicos', rotulo: 'Morfina 2 mg EV 4/4h', criar: () => med('Morfina', '2 mg', 'EV', '4/4h') },
  { cat: 'analgesicos', rotulo: 'Escopolamina 20 mg EV 8/8h', criar: () => med('Escopolamina', '20 mg', 'EV', '8/8h') },
  { cat: 'antiemeticos', rotulo: 'Ondansetrona 4 mg EV 8/8h', criar: () => med('Ondansetrona', '4 mg', 'EV', '8/8h') },
  { cat: 'antiemeticos', rotulo: 'Metoclopramida 10 mg EV 8/8h', criar: () => med('Metoclopramida', '10 mg', 'EV', '8/8h') },
  { cat: 'antiemeticos', rotulo: 'Bromoprida 10 mg EV 8/8h', criar: () => med('Bromoprida', '10 mg', 'EV', '8/8h') },
  { cat: 'protetor', rotulo: 'Omeprazol 40 mg EV 1x/dia', criar: () => med('Omeprazol', '40 mg', 'EV', '1x/dia') },
  { cat: 'tev', rotulo: 'Enoxaparina 40 mg SC 1x/dia', criar: () => med('Enoxaparina', '40 mg', 'SC', '1x/dia') },
  {
    cat: 'tev',
    rotulo: 'Heparina 5.000 UI SC 8/8h',
    criar: () => med('Heparina', '5.000 UI', 'SC', '8/8h', { obs: 'alternativa à enoxaparina, não usar as duas' }),
  },
  {
    cat: 'antibioticos',
    rotulo: 'Cefazolina profilaxia 2 g EV na indução',
    criar: (p) =>
      med('Cefazolina (profilaxia)', pesoKg(p) >= 120 ? '3 g' : '2 g', 'EV', 'na indução', {
        obs: '3 g se ≥ 120 kg; repique 4/4h',
      }),
  },
  { cat: 'antibioticos', rotulo: 'Cefazolina tratamento 1 g EV 8/8h', criar: () => med('Cefazolina', '1 g', 'EV', '8/8h') },
  { cat: 'antibioticos', rotulo: 'Ceftriaxona 1 g EV 12/12h', criar: () => med('Ceftriaxona', '1 g', 'EV', '12/12h') },
  { cat: 'antibioticos', rotulo: 'Metronidazol 500 mg EV 8/8h', criar: () => med('Metronidazol', '500 mg', 'EV', '8/8h') },
  { cat: 'antibioticos', rotulo: 'Ciprofloxacino 400 mg EV 12/12h', criar: () => med('Ciprofloxacino', '400 mg', 'EV', '12/12h') },
  { cat: 'outros', rotulo: 'Simeticona 40 gotas VO 8/8h', criar: () => med('Simeticona', '40 gotas', 'VO', '8/8h') },
  {
    cat: 'outros',
    rotulo: 'Insulina regular conforme glicemia',
    criar: () => med('Insulina regular', 'conforme glicemia capilar', 'SC', 'conforme glicemia'),
  },
];

export function buscarAtalhos(termo = '', categoria = 'todas') {
  const q = normalizar(termo);
  return ATALHOS.filter((a) => (categoria === 'todas' || a.cat === categoria) && (!q || normalizar(a.rotulo).includes(q)));
}

/** Nome normalizado do remédio; "ciprofloxacina" e "ciprofloxacino" são a mesma droga. */
const normMed = (s) => normalizar(s).replace(/floxacina\b/g, 'floxacino');

const RE_ATB = /\bcef|keflex|rocefin|metronidazol|flagyl|floxacino|\bcipro\b|gentamicina|amicacina|ertapenem|linezolida|teicoplanina|penicilina|benzetacil|sulbactam|clavulin|amoxicilina|ampicilina|oxacilina|piperacilina|tazocin|meropenem|vancomicina|clindamicina|azitromicina|bactrim|sulfametoxazol/;

export function ehAntibioticoTerapeutico(m) {
  if (!m) return false;
  const nome = normMed(m.nome || '');
  const freq = normalizar(m.freq || '');
  if (!nome || /profilax/.test(nome) || /indu/.test(freq)) return false;
  return RE_ATB.test(nome);
}

export function diaATB(m, hoje = hojeISO()) {
  const n = diasEntre(m?.dataInicio, hoje);
  if (n === null || n < 0) return null;
  return n + 1;
}

export function prescricaoVazia() {
  return {
    modelo: null,
    dieta: '',
    hidratacao: '',
    usoContinuo: '',
    meds: [],
    cuidados: [],
    outrosCuidados: '',
    lancados: { dia: '', itens: {} },
  };
}

const dipirona = () => med('Dipirona 500 mg/mL', '1 g (2 mL)', 'EV', '6/6h');
const tramadol = () =>
  med('Tramadol 50 mg/mL', '100 mg (2 mL)', 'EV', '8/8h', {
    diluicao: 'diluído em SF 0,9% 100 mL',
    sn: true,
    snMotivo: 'dor forte',
  });

/** Pré-operatório (pacientes novos começam aqui). Mantém o uso contínuo do paciente. */
export function prescricaoPre(atual = prescricaoVazia()) {
  return {
    ...prescricaoVazia(),
    usoContinuo: atual.usoContinuo || '',
    modelo: 'pre',
    dieta: 'Dieta zero',
    hidratacao: 'SF 0,9% 1000 mL EV 12/12h',
    meds: [dipirona(), tramadol(), med('Ondansetrona 2 mg/mL', '4 mg (2 mL)', 'EV', '8/8h')],
    cuidados: ['SSVV 12/12h'],
  };
}

/** Pós-operatório (rascunho, ainda a validar pelo médico). */
export function prescricaoPos(atual = prescricaoVazia()) {
  return {
    ...prescricaoVazia(),
    usoContinuo: atual.usoContinuo || '',
    modelo: 'pos',
    dieta: 'Dieta líquida, progredir conforme aceitação',
    hidratacao: 'SF 0,9% 1000 mL EV 12/12h',
    meds: [
      dipirona(),
      tramadol(),
      med('Ondansetrona', '4 mg', 'EV', '8/8h', { sn: true, snMotivo: 'náuseas/vômitos' }),
      med('Omeprazol', '40 mg', 'EV', '1x/dia'),
      med('Enoxaparina', '40 mg', 'SC', '1x/dia', { obs: 'profilaxia TEV conforme Caprini' }),
    ],
    cuidados: ['SSVV 12/12h', 'Deambulação precoce', 'Curativo diário'],
  };
}

const paracetamol = () => med('Paracetamol', '750 mg', 'VO', '6/6h');
const ondansetronaSN = () => med('Ondansetrona', '4 mg', 'EV', '8/8h', { sn: true, snMotivo: 'náuseas/vômitos' });

const ALTERNATIVAS_ALERGIA = [
  { nome: 'Dipirona', rotulo: 'Dipirona 1 g EV 6/6h', criar: dipirona, para: ['cetoprofeno', 'ibuprofeno', 'diclofenaco'] },
  { nome: 'Paracetamol', rotulo: 'Paracetamol 750 mg VO 6/6h', criar: paracetamol, para: ['dipirona', 'metamizol', 'cetoprofeno', 'ibuprofeno', 'diclofenaco'] },
];

/**
 * Substitui medicações que batem com alergia cadastrada por alternativa segura conhecida.
 * Se a alternativa já está prescrita, só retira o alérgeno (nunca dobra a dose do analgésico).
 */
export function substituirAlergiasRx(rx, p = {}) {
  const alergias = p.alergias || '';
  if (!alergias.trim()) return { rx, trocas: [] };
  const trocas = [];
  const novas = [];
  const ativa = (lista, nome) => lista.some((x) => !x.suspensa && contemPalavra(normalizar(x.nome), normalizar(nome)));
  for (const m of rx.meds || []) {
    const n = normMed(m.nome);
    const alt =
      !m.suspensa && checarAlergia(m.nome, alergias).length
        ? ALTERNATIVAS_ALERGIA.find((a) => a.para.some((t) => contemPalavra(n, t)) && !checarAlergia(a.nome, alergias).length)
        : null;
    if (!alt) novas.push(m);
    else if (ativa(rx.meds, alt.nome) || ativa(novas, alt.nome)) trocas.push(`${m.nome} retirado (já tem ${alt.nome})`);
    else {
      novas.push({ ...alt.criar(), sn: m.sn, snMotivo: m.snMotivo });
      trocas.push(`${m.nome} -> ${alt.rotulo}`);
    }
  }
  return { rx: { ...rx, meds: novas }, trocas };
}

export const PACOTES_CIRURGIA = [
  {
    id: 'apendicectomia',
    rotulo: 'Apendicectomia',
    criar: () => ({
      dieta: 'Dieta líquida, progredir conforme aceitação',
      hidratacao: 'SF 0,9% 1000 mL EV 12/12h',
      meds: [
        dipirona(),
        tramadol(),
        ondansetronaSN(),
        med('Ceftriaxona', '1 g', 'EV', '12/12h', { obs: 'manter só se complicada; suspender se não complicada' }),
        med('Metronidazol', '500 mg', 'EV', '8/8h', { obs: 'se complicada / perfurada' }),
      ],
      cuidados: ['SSVV 12/12h', 'Deambulação precoce', 'Curativo diário'],
    }),
  },
  {
    id: 'colecistectomia',
    rotulo: 'Colecistectomia VLP',
    criar: () => ({
      dieta: 'Dieta líquida, progredir conforme aceitação',
      hidratacao: 'SF 0,9% 1000 mL EV 12/12h',
      meds: [
        dipirona(),
        tramadol(),
        ondansetronaSN(),
        med('Simeticona', '40 gotas', 'VO', '8/8h'),
        med('Omeprazol', '40 mg', 'EV', '1x/dia'),
      ],
      cuidados: ['SSVV 12/12h', 'Deambulação precoce', 'Curativo diário'],
    }),
  },
  {
    id: 'hernioplastia',
    rotulo: 'Hernioplastia',
    criar: () => ({
      dieta: 'Dieta branda',
      hidratacao: '',
      meds: [
        dipirona(),
        med('Cetoprofeno', '100 mg', 'EV', '12/12h', { obs: 'avaliar função renal / gastrite' }),
        tramadol(),
        ondansetronaSN(),
      ],
      cuidados: ['SSVV 12/12h', 'Deambulação precoce', 'Curativo diário'],
    }),
  },
  {
    id: 'laparotomia',
    rotulo: 'Laparotomia / Abdome agudo',
    criar: () => ({
      dieta: 'Dieta zero',
      hidratacao: 'SF 0,9% 1000 mL EV 8/8h',
      meds: [
        dipirona(),
        tramadol(),
        med('Ondansetrona', '4 mg', 'EV', '8/8h'),
        med('Omeprazol', '40 mg', 'EV', '1x/dia'),
        med('Enoxaparina', '40 mg', 'SC', '1x/dia', { obs: 'profilaxia TEV conforme Caprini' }),
      ],
      cuidados: ['SSVV 6/6h', 'Cabeceira 30°', 'Controle de diurese', 'Balanço hídrico', 'Anotar débito de drenos'],
    }),
  },
  {
    id: 'peDiabetico',
    rotulo: 'Pé diabético / Abscesso',
    criar: () => ({
      dieta: 'Dieta para diabético',
      hidratacao: 'SF 0,9% 1000 mL EV 12/12h',
      meds: [
        dipirona(),
        tramadol(),
        med('Ciprofloxacino', '400 mg', 'EV', '12/12h'),
        med('Metronidazol', '500 mg', 'EV', '8/8h'),
        med('Enoxaparina', '40 mg', 'SC', '1x/dia', { obs: 'profilaxia TEV conforme Caprini' }),
        med('Insulina regular', 'conforme glicemia capilar', 'SC', 'conforme glicemia'),
      ],
      cuidados: ['SSVV 12/12h', 'Glicemia capilar 6/6h', 'Curativo diário', 'Comunicar Tax ≥ 38 °C'],
    }),
  },
];

/** Aplica pacote pós-op por procedimento, ajustando observação por peso, início de ATB e substituindo alérgenos quando possível. */
export function prescricaoPacote(idPacote, p = {}, atual = prescricaoVazia(), hoje = hojeISO()) {
  const pkg = PACOTES_CIRURGIA.find((x) => x.id === idPacote);
  if (!pkg) return { rx: prescricaoPos(atual), substituicoes: [] };
  const base = { ...prescricaoVazia(), usoContinuo: atual.usoContinuo || '', modelo: 'pos', ...pkg.criar() };
  const peso = pesoKg(p);
  base.meds = base.meds.map((m) => {
    let out = m;
    if (Number.isFinite(peso) && peso >= 120 && contemPalavra(normalizar(out.nome), 'enoxaparina')) {
      out = { ...out, obs: `peso ${peso} kg (≥ 120 kg): avaliar ajuste 40 mg 12/12h` };
    }
    if (ehAntibioticoTerapeutico(out) && !out.dataInicio) {
      out = { ...out, dataInicio: hoje };
    }
    return out;
  });
  const { rx, trocas } = substituirAlergiasRx(base, p);
  return { rx, substituicoes: trocas };
}

export function linhaMed(m, hoje = hojeISO()) {
  const base = [m.nome, m.dose, m.diluicao, m.via, m.freq]
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
    .join(' ');
  const d = diaATB(m, hoje);
  const atb = d !== null ? ` (D${d})` : '';
  const sn = m.sn ? ` se necessário${m.snMotivo ? ` (${m.snMotivo})` : ''}` : '';
  const obs = (m.obs || '').trim() ? ` - ${m.obs.trim()}` : '';
  return `${base}${atb}${sn}${obs}`;
}

export function recomendacoes(rx) {
  return [...(rx.cuidados || []), ...linhas(rx.outrosCuidados)];
}

/** Texto final por grupos do Tasy. Grupos vazios são omitidos (exceto DIETA). */
export function textoPrescricao(p, rx, hoje = hojeISO()) {
  const out = [`PRESCRIÇÃO - CIRURGIA GERAL - ${fmtData(hoje)}`];
  const id = [ph(p.nome, 'nome'), `Leito ${ph(p.leito, 'x')}`];
  const dpo = textoDPO(p, hoje);
  if (dpo) id.push(dpo);
  if (!p.avulso) {
    out.push(id.join(' - '));
    out.push(`ALERGIAS: ${textoAlergias(p.alergias)}`);
  }
  if (String(p.peso ?? '').trim()) out.push(`PESO: ${String(p.peso).replace(/\s*kg$/i, '')} kg`);

  const grupo = (titulo, itens) => {
    if (!itens.length) return;
    out.push('', titulo, ...itens.map((t, i) => `${i + 1}- ${t}`));
  };
  const dieta = (rx.dieta || '').trim();
  out.push('', 'DIETA', `1- ${dieta || '<dieta>'}`);
  grupo('SOLUÇÕES', linhas(rx.hidratacao));
  grupo('MEDICAMENTOS', (rx.meds || []).filter((m) => !m.suspensa && (m.nome || '').trim()).map((m) => linhaMed(m, hoje)));
  grupo('USO CONTÍNUO DO PACIENTE', linhas(rx.usoContinuo));
  grupo('RECOMENDAÇÕES', recomendacoes(rx));
  return paraTasy(out.join('\n'), { markdown: false });
}

/** Compara prescrição atual com a última salva, retornando itens adicionados, suspensos/removidos e dieta alterada. */
export function diferencasPrescricao(atualRx, anteriorRx, hoje = hojeISO()) {
  if (!anteriorRx) return { adicionados: [], suspensos: [], alterados: [] };
  // O mesmo remédio pode aparecer duas vezes (fixo e se necessário): compara linha a linha.
  const porNome = (rx) => {
    const mapa = new Map();
    for (const m of (rx.meds || []).filter((x) => !x.suspensa && (x.nome || '').trim())) {
      const k = normMed(m.nome);
      mapa.set(k, [...(mapa.get(k) || []), linhaMed(m, hoje)]);
    }
    return mapa;
  };
  const antMapa = porNome(anteriorRx);
  const atuMapa = porNome(atualRx);
  const adicionados = [];
  const suspensos = [];
  const alterados = [];
  for (const k of new Set([...atuMapa.keys(), ...antMapa.keys()])) {
    const antes = [...(antMapa.get(k) || [])];
    const agora = (atuMapa.get(k) || []).filter((txt) => {
      const i = antes.indexOf(txt);
      if (i >= 0) antes.splice(i, 1);
      return i < 0;
    });
    while (antes.length && agora.length) alterados.push(`${antes.shift()} -> ${agora.shift()}`);
    adicionados.push(...agora);
    suspensos.push(...antes);
  }
  for (const [rotulo, lista] of [
    ['Soluções', (rx) => linhas(rx.hidratacao)],
    ['Uso contínuo', (rx) => linhas(rx.usoContinuo)],
    ['Recomendações', recomendacoes],
  ]) {
    const antes = lista(anteriorRx);
    const agora = lista(atualRx);
    adicionados.push(...agora.filter((x) => !antes.includes(x)).map((x) => `${rotulo}: ${x}`));
    suspensos.push(...antes.filter((x) => !agora.includes(x)).map((x) => `${rotulo}: ${x}`));
  }
  if ((anteriorRx.dieta || '').trim() !== (atualRx.dieta || '').trim()) {
    alterados.unshift(`Dieta: ${anteriorRx.dieta || 'vazia'} -> ${atualRx.dieta || 'vazia'}`);
  }
  return { adicionados, suspensos, alterados };
}

const CAMPOS_MED = ['nome', 'dose', 'via', 'freq', 'diluicao', 'sn', 'snMotivo', 'obs', 'dataInicio'];
const mesmoMed = (a, b) => CAMPOS_MED.every((c) => (a[c] || '') === (b[c] || ''));

/** Casa cada remédio de `base` com o da outra lista: pelo id ou, se a prescrição foi refeita, pelo nome. */
function casarMeds(base, outra) {
  const livres = [...outra];
  const tirar = (teste) => {
    const i = livres.findIndex(teste);
    return i < 0 ? null : livres.splice(i, 1)[0];
  };
  const pares = new Map(base.map((b) => [b, tirar((m) => m.id === b.id)]));
  for (const b of base) if (!pares.get(b)) pares.set(b, tirar((m) => normMed(m.nome) === normMed(b.nome)));
  return { pares, livres };
}

/** A parte da prescrição que passa de um dia para outro (sem o dia e sem o que já foi lançado no Tasy). */
export function conteudoPrescricao(rx) {
  const { modelo, dieta, hidratacao, usoContinuo, meds, cuidados, outrosCuidados } = { ...prescricaoVazia(), ...rx };
  return structuredClone({ modelo, dieta, hidratacao, usoContinuo, meds, cuidados, outrosCuidados });
}

/**
 * Leva para `alvo` (dia já preparado) o que mudou de `base` para `origem`. O que os dois lados mudaram fica como
 * está em `alvo` e vai para `conflitos`: misturar daria uma prescrição que ninguém escreveu.
 */
export function juntarPrescricao(base, origem, alvo, hoje = hojeISO()) {
  const rx = { ...structuredClone(alvo), ...conteudoPrescricao(alvo) };
  const de = conteudoPrescricao(origem);
  const antes = conteudoPrescricao(base);
  const conflitos = [];

  for (const [campo, item] of [['modelo', ''], ['dieta', 'Dieta'], ['hidratacao', 'Soluções'], ['usoContinuo', 'Uso contínuo'], ['outrosCuidados', 'Outras recomendações']]) {
    const [a, o, r] = [antes, de, rx].map((x) => String(x[campo] || '').trim());
    if (o === a || o === r) continue;
    if (r === a) rx[campo] = de[campo];
    else if (item) conflitos.push({ item, origem: o || 'vazio', aqui: r || 'vazio' });
  }
  rx.cuidados = rx.cuidados.filter((c) => !antes.cuidados.includes(c) || de.cuidados.includes(c));
  rx.cuidados.push(...de.cuidados.filter((c) => !antes.cuidados.includes(c) && !rx.cuidados.includes(c)));

  const la = casarMeds(antes.meds, de.meds);
  const aqui = casarMeds(antes.meds, rx.meds);
  for (const b of antes.meds) {
    const o = la.pares.get(b);
    const r = aqui.pares.get(b);
    if (!r) continue;
    if (!o) {
      rx.meds = rx.meds.filter((m) => m !== r);
      continue;
    }
    if (Boolean(o.suspensa) !== Boolean(b.suspensa)) r.suspensa = Boolean(o.suspensa);
    if (mesmoMed(o, b) || mesmoMed(o, r)) continue;
    if (mesmoMed(r, b)) for (const c of CAMPOS_MED) r[c] = o[c];
    else if (!o.suspensa && !r.suspensa) conflitos.push({ item: b.nome, origem: linhaMed(o, hoje), aqui: linhaMed(r, hoje) });
  }
  for (const m of la.livres) if (!aqui.livres.some((x) => normMed(x.nome) === normMed(m.nome))) rx.meds.push(m);
  return { rx, conflitos };
}

/* ---------------------------- Alergias ---------------------------- */

const PENICILINAS = ['amoxicilina', 'clavulin', 'ampicilina', 'oxacilina', 'penicilina', 'benzetacil', 'piperacilina', 'tazocin', 'amoxil', 'novamox', 'unasyn'];
const CEFALOSPORINAS = ['cefazolina', 'ceftriaxona', 'cefalexina', 'cefalotina', 'cefepime', 'cefuroxima', 'cefoxitina', 'cefadroxila', 'ceftazidima', 'cefotaxima', 'keflex', 'rocefin', 'kefazol'];
const CARBAPENEMICOS = ['meropenem', 'ertapenem', 'imipenem', 'doripenem'];

// Inclui nomes comerciais: é assim que aparecem no uso contínuo e nas receitas.
// Alergia a qualquer remédio de `meds` vale para o grupo todo; `nomes` são só os nomes da classe.
const GRUPOS_ALERGIA = [
  {
    nomes: ['penicilinas', 'betalactamico', 'betalactamicos', 'beta lactamico', 'beta lactamicos'],
    meds: PENICILINAS,
    cruzada: [...CEFALOSPORINAS, ...CARBAPENEMICOS],
  },
  {
    nomes: ['cefalosporina', 'cefalosporinas'],
    meds: CEFALOSPORINAS,
    cruzada: [...PENICILINAS, ...CARBAPENEMICOS],
  },
  // Compostos de farmácia que levam dipirona entram aqui (aparecem no uso contínuo).
  { nomes: [], meds: ['dipirona', 'metamizol', 'novalgina', 'anador', 'neosaldina', 'dorflex', 'lisador', 'magnopyrol', 'buscopan composto'] },
  {
    nomes: ['aine', 'aines', 'anti inflamatorio', 'anti inflamatorios', 'antiinflamatorio', 'antiinflamatorios'],
    meds: ['cetoprofeno', 'ibuprofeno', 'diclofenaco', 'tenoxicam', 'meloxicam', 'cetorolaco', 'nimesulida', 'naproxeno', 'profenid', 'aas', 'aspirina', 'acido acetilsalicilico', 'voltaren', 'cataflam', 'toragesic', 'toradol', 'alivium', 'advil', 'nisulid', 'tilatil', 'piroxicam', 'indometacina', 'celecoxibe', 'etoricoxibe', 'arcoxia'],
  },
  {
    nomes: ['opioide', 'opioides', 'opiaceo', 'opiaceos'],
    meds: ['morfina', 'tramadol', 'codeina', 'fentanil', 'metadona', 'oxicodona', 'tramal', 'dimorf', 'tylex', 'paco', 'petidina', 'dolantina', 'nalbufina'],
  },
  {
    nomes: ['quinolona', 'quinolonas'],
    meds: ['ciprofloxacino', 'levofloxacino', 'moxifloxacino', 'norfloxacino', 'cipro', 'levaquin', 'tavanic'],
  },
  { nomes: ['sulfa', 'sulfas', 'sulfonamida'], meds: ['sulfametoxazol', 'bactrim'] },
  { nomes: [], meds: ['metronidazol', 'flagyl'] },
  { nomes: [], meds: ['heparina', 'enoxaparina', 'clexane', 'cutenox', 'dalteparina'] },
  { nomes: [], meds: ['paracetamol', 'acetaminofeno', 'tylenol', 'tylex', 'paco'] },
  { nomes: [], meds: ['escopolamina', 'buscopan', 'hioscina'] },
  { nomes: [], meds: ['metoclopramida', 'plasil'] },
];

const PALAVRAS_IGNORADAS = new Set(['alergia', 'alergico', 'alergica', 'reacao', 'leve', 'grave', 'rash', 'prurido', 'edema', 'urticaria', 'choque', 'anafilaxia', 'medicamento', 'medicamentosa']);

const contemPalavra = (texto, termo) => ` ${texto} `.includes(` ${termo} `);

/**
 * Confere uma medicação contra as alergias cadastradas.
 * tipo: 'direta' (mesmo fármaco), 'classe' (mesma classe), 'cruzada' (reação cruzada possível).
 */
export function checarAlergia(nomeMed, alergias) {
  const medN = normMed(nomeMed);
  if (!medN) return [];
  const achados = [];
  for (const al of listaAlergias(alergias)) {
    const a = normMed(al);
    if (!a) continue;
    const tokens = a.split(' ').filter((t) => t.length >= 4 && !PALAVRAS_IGNORADAS.has(t));
    if (contemPalavra(medN, a) || tokens.some((t) => contemPalavra(medN, t))) {
      achados.push({ alergeno: al, tipo: 'direta' });
      continue;
    }
    for (const g of GRUPOS_ALERGIA) {
      if (![...g.nomes, ...g.meds].some((n) => contemPalavra(a, n))) continue;
      if (g.meds.some((m) => contemPalavra(medN, m))) {
        achados.push({ alergeno: al, tipo: 'classe' });
        break;
      }
      if (g.cruzada?.some((m) => contemPalavra(medN, m))) {
        achados.push({ alergeno: al, tipo: 'cruzada' });
        break;
      }
    }
  }
  return achados;
}

export function descreverAlergia(nomeMed, a) {
  const tipo = { direta: 'alergia cadastrada', classe: 'mesma classe da alergia', cruzada: 'possível reação cruzada' }[a.tipo];
  return `${nomeMed}: ${tipo} (${a.alergeno})`;
}

export function alertasAlergia(p, rx) {
  const todos = [
    ...(rx.meds || []).filter((m) => !m.suspensa).map((m) => m.nome),
    ...linhas(rx.usoContinuo),
  ];
  const out = [];
  for (const nome of todos) for (const a of checarAlergia(nome, p.alergias)) out.push(descreverAlergia(nome, a));
  return out;
}

/** Alergias citadas num texto livre (receita, alta, modelo): uma mensagem por linha do texto. */
export function alertasAlergiaTexto(texto, alergias) {
  const out = [];
  for (const l of linhas(texto)) {
    if (/al[eé]rgi/i.test(l)) continue;
    for (const a of checarAlergia(l, alergias)) out.push(descreverAlergia(l.replace(/\s*-{3,}.*$/, '').slice(0, 80), a));
  }
  return out;
}

/* ------------------------- Modo Tasy (campos) ------------------------- */

export const HORARIOS = {
  '6/6h': '06 12 18 24',
  '8/8h': '06 14 22',
  '12/12h': '08 20',
  '1x/dia': '08',
  '2x/dia': '08 20',
  '3x/dia': '08 14 20',
  '24/24h': '08',
  '4/4h': '06 10 14 18 22 02',
};

/** "2 vezes ao dia", "2x dia" e "2x/dia" são a mesma frequência. */
function normFreq(freq) {
  return String(freq ?? '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/^(\d)(?:x|vez|vezes)(?:ao|por|\/)?dia$/, '$1x/dia')
    .replace(/^(\d+\/\d+)$/, '$1h');
}

export function horariosSugeridos(freq) {
  return HORARIOS[normFreq(freq)] || '';
}

/** "1 g (2 mL)" -> { dose: '1', unidade: 'g' }. Texto livre fica inteiro em dose. */
export function quebrarDose(dose) {
  const s = String(dose ?? '').trim();
  const m = s.match(/^([\d.,]+)\s*(mcg|mg|g|UI|mL|ml|gotas|gts|cp|comprimidos?|amp|ampolas?)(?=\s|\(|$)/i);
  if (!m) return { dose: s, unidade: '' };
  return { dose: m[1], unidade: m[2] };
}

export function camposTasy(m) {
  const { dose, unidade } = quebrarDose(m.dose);
  return [
    ['Medicamento', m.nome],
    ['Unidade', unidade],
    ['Dose', dose],
    ['Intervalo', m.freq],
    ['Horários', horariosSugeridos(m.freq)],
    ['Via', m.via],
    ['Diluição', m.diluicao],
    ['Se necessário', m.sn ? `Sim${m.snMotivo ? ` (${m.snMotivo})` : ''}` : 'Não'],
  ];
}

/** Lista linear de itens para lançar no Tasy, cada um com chave estável para "lançado". */
export function itensTasy(rx, hoje = hojeISO()) {
  const itens = [];
  const add = (grupo, texto, extra = {}) => {
    const chave = `${grupo}:${normalizar(texto)}`;
    itens.push({ chave, grupo, texto, ...extra });
  };
  if ((rx.dieta || '').trim()) add('DIETA', rx.dieta.trim());
  for (const l of linhas(rx.hidratacao)) add('SOLUÇÕES', l);
  for (const m of (rx.meds || []).filter((x) => !x.suspensa && (x.nome || '').trim()))
    add('MEDICAMENTOS', linhaMed(m, hoje), { campos: camposTasy(m), sn: m.sn });
  for (const l of linhas(rx.usoContinuo))
    add('USO CONTÍNUO DO PACIENTE', l, { campos: [['Medicamento', l], ['Uso contínuo', 'Confirma']] });
  for (const r of recomendacoes(rx)) add('RECOMENDAÇÕES', r);
  return itens;
}

/* ------------------ Anticoagulante de casa e função renal ------------------ */

const ANTICOAGULANTES_CASA = ['rivaroxabana', 'xarelto', 'apixabana', 'eliquis', 'dabigatrana', 'pradaxa', 'edoxabana', 'lixiana', 'varfarina', 'marevan', 'coumadin', 'femprocumona', 'marcoumar'];
const ANTICOAGULANTES_HOSPITAL = ['enoxaparina', 'clexane', 'cutenox', 'dalteparina', 'heparina', 'fondaparinux'];
const AINES = ['cetoprofeno', 'profenid', 'ibuprofeno', 'alivium', 'advil', 'diclofenaco', 'voltaren', 'cataflam', 'cetorolaco', 'toragesic', 'toradol', 'tenoxicam', 'tilatil', 'meloxicam', 'nimesulida', 'nisulid', 'naproxeno'];
const AINES_TODOS = [...AINES, 'piroxicam', 'indometacina', 'celecoxibe', 'etoricoxibe', 'arcoxia'];

/** Creatinina mais recente da internação atual: a do cadastro ou a do comparativo de exames. null se não houver valor plausível em mg/dL. */
export function creatininaAtual(p) {
  const corte = p?.dataInternacao || '';
  const achadas = [
    { valor: p?.creatinina, dia: p?.creatininaEm || '' },
    ...(p?.labs || [])
      .filter((l) => /^(cr|creat|creatinina)( serica)?$/.test(normalizar(l.nome)))
      .filter((l) => !corte || (l.dia && l.dia >= corte))
      .map((l) => ({ valor: l.valor, dia: l.dia || '' })),
  ]
    .map((x) => ({ valor: num(String(x.valor ?? '').replace(/\s*mg\s*\/\s*dl\s*$/i, '')), dia: x.dia }))
    .filter((x) => x.valor >= 0.1 && x.valor <= 20)
    .sort((a, b) => b.dia.localeCompare(a.dia));
  return achadas[0] || null;
}

/** ClCr por Cockcroft-Gault (mL/min, peso real). null se faltar dado ou se não for adulto. */
export function clearanceCreatinina(p) {
  const cr = creatininaAtual(p);
  const idade = num(String(p?.idade ?? '').replace(/\s*anos?$/i, ''));
  const peso = pesoKg(p);
  if (!cr || !(idade >= 18 && idade <= 120) || !(peso > 0) || !['F', 'M'].includes(p?.sexo)) return null;
  return { valor: Math.round((((140 - idade) * peso) / (72 * cr.valor)) * (p.sexo === 'F' ? 0.85 : 1)), creatinina: cr.valor, dia: cr.dia };
}

export function textoClearance(c) {
  return `ClCr ${c.valor} mL/min (creatinina ${String(c.creatinina).replace('.', ',')}${c.dia ? ` de ${fmtData(c.dia)}` : ''})`;
}

// Faixas em mL/min. Só avisa; a dose quem decide é o médico, conferindo a bula.
const AJUSTE_RENAL = [
  { termos: AINES_TODOS, abaixo: 30, aviso: 'evitar anti-inflamatório' },
  { termos: AINES_TODOS, abaixo: 60, aviso: 'anti-inflamatório com cautela, pode piorar a função renal' },
  { termos: ['enoxaparina', 'clexane', 'cutenox'], abaixo: 30, aviso: 'reduzir a dose ou considerar heparina não fracionada' },
  { termos: ['tramadol', 'tramal'], abaixo: 30, aviso: 'aumentar o intervalo e reduzir a dose diária' },
  { termos: ['morfina', 'dimorf'], abaixo: 30, aviso: 'risco de acúmulo; reduzir a dose ou trocar o opioide' },
  { termos: ['ciprofloxacino', 'levofloxacino', 'cipro'], abaixo: 30, aviso: 'ajustar dose/intervalo' },
  { termos: ['cefazolina', 'cefalexina', 'cefepime'], abaixo: 35, aviso: 'ajustar dose/intervalo' },
  { termos: ['vancomicina', 'gentamicina', 'amicacina', 'meropenem', 'ertapenem', 'piperacilina', 'tazocin'], abaixo: 50, aviso: 'conferir ajuste de dose' },
];

const semSuspensos = (texto) => linhas(texto).filter((l) => !/suspen/.test(normalizar(l)));

/** Anticoagulante de casa junto com enoxaparina/heparina (ou dois de casa). Linha com "suspenso" não conta. */
export function alertasAnticoagulante(rx) {
  const ativos = (rx?.meds || []).filter((m) => !m.suspensa).map((m) => m.nome);
  const nomes = [...ativos, ...semSuspensos(rx?.usoContinuo)];
  const com = (termos) => nomes.filter((n) => termos.some((t) => contemPalavra(normMed(n), t)));
  const casa = com(ANTICOAGULANTES_CASA);
  const hospital = com(ANTICOAGULANTES_HOSPITAL);
  if (!casa.length || (!hospital.length && casa.length < 2)) return [];
  return [`Dois anticoagulantes juntos (${[...casa, ...hospital].join(' + ')}): risco de sangramento. Definir qual suspender.`];
}

/** Avisos de função renal para o que está prescrito. Vazio se não dá para calcular o ClCr. */
export function alertasRenais(p, rx) {
  const c = clearanceCreatinina(p);
  if (!c) return [];
  const out = [];
  for (const m of (rx?.meds || []).filter((x) => !x.suspensa && !/profilax/.test(normalizar(x.nome)) && !/indu/.test(normalizar(x.freq)))) {
    const regra = AJUSTE_RENAL.find((r) => c.valor < r.abaixo && r.termos.some((t) => contemPalavra(normMed(m.nome), t)));
    if (regra) out.push(`${m.nome}: ${regra.aviso}. ${textoClearance(c)}.`);
  }
  return out;
}

/* ---------------------- Revisão (sem IA: só aponta) ---------------------- */

const CLASSE = [
  ['analgesico-opioide', ['tramadol', 'tramal', 'morfina', 'dimorf', 'codeina', 'tylex', 'paco', 'fentanil', 'metadona', 'oxicodona']],
  ['aine', AINES_TODOS],
  ['antiemetico-dopaminergico', ['metoclopramida', 'plasil', 'bromoprida', 'digesan']],
  ['anticoagulante', ['enoxaparina', 'clexane', 'cutenox', 'dalteparina', 'heparina']],
  ['ibp', ['omeprazol', 'losec', 'pantoprazol', 'pantozol', 'esomeprazol', 'nexium']],
  ['cefalosporina', ['cefazolina', 'kefazol', 'ceftriaxona', 'rocefin', 'cefalexina', 'keflex', 'cefepime']],
  ['quinolona', ['ciprofloxacino', 'cipro', 'levofloxacino', 'levaquin', 'tavanic']],
];

const ANALGESICOS = ['dipirona', 'novalgina', 'dorflex', 'paracetamol', 'tylenol', 'cetoprofeno', 'profenid', 'tramadol', 'tramal', 'morfina', 'dimorf', 'ibuprofeno', 'advil', 'alivium', 'diclofenaco', 'voltaren', 'cataflam', 'cetorolaco', 'toragesic', 'nimesulida', 'nisulid'];
const ANTIEMETICOS = ['ondansetrona', 'vonau', 'nausedron', 'metoclopramida', 'plasil', 'bromoprida', 'digesan'];
const TEV = ['enoxaparina', 'clexane', 'cutenox', 'dalteparina', 'heparina'];

const MULT_DIA = { '4/4h': 6, '6/6h': 4, '8/8h': 3, '12/12h': 2, '1x/dia': 1, '2x/dia': 2, '3x/dia': 3, '24/24h': 1 };

function mgPorDose(dose) {
  const { dose: d, unidade } = quebrarDose(dose);
  // Ponto só é milhar em "1.000"; em "0.5" é decimal.
  const v = num(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(d) ? d.replace(/\./g, '') : d);
  if (!Number.isFinite(v)) return null;
  const u = unidade.toLowerCase();
  if (u === 'g') return v * 1000;
  if (u === 'mg') return v;
  if (u === 'mcg') return v / 1000;
  return null;
}

function farmaco(m) {
  const n = normMed(m.nome);
  return n.split(' ')[0] || '';
}

const tem = (lista, termos) => lista.some((m) => termos.some((t) => contemPalavra(normMed(m.nome), t)));

/**
 * Revisão determinística da prescrição. Só aponta; nunca altera.
 * Retorna [{ tipo, texto }] com tipos: alergia, duplicidade, dose, ajuste, interacao, faltando.
 */
export function revisarPrescricao(p, rx, hoje = hojeISO()) {
  const meds = (rx.meds || []).filter((m) => !m.suspensa && (m.nome || '').trim());
  const out = [];
  const add = (tipo, texto) => out.push({ tipo, texto });

  for (const a of alertasAlergia(p, rx)) add('alergia', a);

  for (const a of alertasAnticoagulante(rx)) add('interacao', a);

  const vistos = new Map();
  for (const m of meds) {
    const f = farmaco(m);
    if (!f) continue;
    if (vistos.has(f)) add('duplicidade', `${m.nome} aparece mais de uma vez.`);
    vistos.set(f, true);
  }
  for (const [classe, termos] of CLASSE) {
    const da = meds.filter((m) => termos.some((t) => contemPalavra(normMed(m.nome), t)));
    const distintos = new Set(da.map(farmaco));
    if (distintos.size > 1) {
      const nomes = [...distintos].join(' + ');
      const msg =
        classe === 'anticoagulante'
          ? `Anticoagulantes juntos (${nomes}): usar apenas um.`
          : `Duas drogas da mesma classe (${classe.replace(/-/g, ' ')}): ${nomes}.`;
      add('duplicidade', msg);
    }
  }

  const peso = pesoKg(p);
  for (const m of meds) {
    const n = normMed(m.nome);
    const mg = mgPorDose(m.dose);
    const vezes = MULT_DIA[normFreq(m.freq)];
    const diaria = mg !== null && vezes ? mg * vezes : null;
    if (contemPalavra(n, 'dipirona') && mg !== null && (mg > 2000 || (diaria && diaria > 4000)))
      add('dose', `Dipirona acima do habitual (máx. 4 g/dia): ${linhaMed(m)}.`);
    if (contemPalavra(n, 'paracetamol') && mg !== null && (mg > 1000 || (diaria && diaria > 4000)))
      add('dose', `Paracetamol acima de 1 g/dose ou 4 g/dia: ${linhaMed(m)}.`);
    if (contemPalavra(n, 'cetoprofeno') && diaria && diaria > 300)
      add('dose', `Cetoprofeno acima de 300 mg/dia: ${linhaMed(m)}.`);
    if (contemPalavra(n, 'tramadol') && diaria && diaria > 400)
      add('dose', `Tramadol acima de 400 mg/dia: ${linhaMed(m)}.`);
    if (contemPalavra(n, 'metoclopramida') && mg !== null && mg > 10)
      add('dose', `Metoclopramida acima de 10 mg/dose: ${linhaMed(m)}.`);
    if (contemPalavra(n, 'cefazolina') && /indu/.test(normalizar(m.freq)) && Number.isFinite(peso) && peso >= 120 && mg !== null && mg < 3000)
      add('dose', `Cefazolina profilaxia: paciente com ${peso} kg, usar 3 g (≥ 120 kg).`);
    if (['enoxaparina', 'clexane', 'cutenox'].some((t) => contemPalavra(n, t)) && Number.isFinite(peso) && (peso < 50 || peso > 120))
      add('ajuste', `${[m.nome, m.dose].filter(Boolean).join(' ')} com peso ${peso} kg: considerar ajuste por peso.`);
    const dAtb = diaATB(m, hoje);
    if (dAtb !== null && dAtb >= 7) {
      add('ajuste', `${m.nome} em D${dAtb}: reavaliar tempo total de antibioticoterapia.`);
    }
  }

  const renais = meds.filter((m) =>
    ['enoxaparina', 'clexane', 'cutenox', ...AINES_TODOS, 'ciprofloxacino', 'cipro', 'morfina', 'dimorf', 'tramadol', 'tramal', 'cefazolina', 'kefazol'].some((t) =>
      contemPalavra(normMed(m.nome), t),
    ),
  );
  for (const a of alertasRenais(p, rx)) add('ajuste', a);
  if (renais.length && !clearanceCreatinina(p))
    add('ajuste', `Conferir função renal (creatinina/ClCr) para: ${[...new Set(renais.map(farmaco))].join(', ')}.`);
  if (!Number.isFinite(peso) && meds.length) add('ajuste', 'Peso não informado: necessário para ajuste de doses.');

  if (tem(meds, ['tramadol', 'tramal']) && tem(meds, ['ondansetrona', 'vonau', 'nausedron']))
    add('interacao', 'Tramadol + ondansetrona: pode reduzir a analgesia; risco de síndrome serotoninérgica.');
  if (tem(meds, AINES) && tem(meds, TEV))
    add('interacao', 'AINE + anticoagulante: maior risco de sangramento.');
  if (tem(meds, ['ciprofloxacino', 'cipro', 'levofloxacino', 'levaquin', 'tavanic']) && tem(meds, ['ondansetrona', 'vonau', 'nausedron']))
    add('interacao', 'Quinolona + ondansetrona: risco de prolongamento do QT.');

  const operado = calcDPO(p.dataCirurgia, hoje) !== null;
  if (rx.modelo === 'pos' || operado) {
    const cuidados = recomendacoes(rx).map(normalizar).join(' | ');
    if (!tem(meds, ANALGESICOS)) add('faltando', 'Pós-operatório sem analgesia prescrita.');
    if (!tem(meds, ANTIEMETICOS)) add('faltando', 'Pós-operatório sem antiemético (ao menos se necessário).');
    if (!tem(meds, TEV) && !cuidados.includes('meias de compressao'))
      add('faltando', 'Sem profilaxia de TEV (avaliar Caprini).');
    if (!(rx.dieta || '').trim()) add('faltando', 'Dieta não definida.');
    if (!cuidados.includes('ssvv')) add('faltando', 'SSVV não consta nos cuidados.');
    if (!cuidados.includes('deambulacao')) add('faltando', 'Deambulação precoce não consta nos cuidados.');
    if (!cuidados.includes('curativo')) add('faltando', 'Curativo não consta nos cuidados.');
    if (/\b(dm|dm2|dm1|diabet)/.test(normalizar(p.comorbidades)) && !cuidados.includes('glicemia'))
      add('faltando', 'Paciente com DM: glicemia capilar não consta.');
  }
  if (!linhas(rx.usoContinuo).length && normalizar(p.comorbidades) && normalizar(p.comorbidades) !== 'nega')
    add('faltando', 'Uso contínuo do paciente não informado: conferir medicações de casa.');
  return out;
}

export const ROTULO_REVISAO = {
  alergia: 'ALERGIA',
  duplicidade: 'DUPLICIDADE',
  dose: 'DOSE',
  ajuste: 'AJUSTE RENAL/PESO',
  interacao: 'INTERAÇÃO',
  faltando: 'FALTANDO NO PÓS-OP',
};
