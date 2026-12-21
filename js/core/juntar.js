/**
 * Junta o que mudou neste aparelho com o que mudou na conta, item por item, a partir da última
 * versão que os dois tinham em comum. Nada é escolhido "por inteiro": paciente novo de um lado e
 * evolução nova do outro ficam os dois.
 */

/** Conteúdo em texto estável; campo vazio (null) e campo ausente contam como iguais. */
export function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v).filter((k) => v[k] !== undefined && v[k] !== null).sort().map((k) => `${k}:${canonico(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

const INTEIROS = new Set(['prescricao', 'evolucao', 'encaminhamento', 'meta', 'avulso', 'dataTrabalho', 'rx', 'versoes']);
const objeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const igual = (a, b) => a === b || canonico(a) === canonico(b);
const listaComId = (v) => v === undefined || v === null || (Array.isArray(v) && v.every((x) => objeto(x) && x.id));
const porId = (l) => new Map((l || []).map((x) => [x.id, x]));

function tres(b, l, r, chave, conflito) {
  if (igual(l, r)) return l;
  if (igual(l, b)) return r;
  if (igual(r, b)) return l;
  if (chave === 'atualizadoEm') return String(l) > String(r) ? l : r;
  if (!INTEIROS.has(chave)) {
    if (Array.isArray(l) && Array.isArray(r) && [b, l, r].every(listaComId)) return listas(b, l, r, (bi, li, ri) => tres(bi, li, ri, '', conflito));
    if (objeto(l) && objeto(r)) return campos(b, l, r, conflito);
  }
  conflito();
  return l;
}

function campos(b, l, r, conflito) {
  const out = {};
  for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
    const v = tres(objeto(b) ? b[k] : undefined, l[k], r[k], k, conflito);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** manter(id, sobrou): o item foi apagado de um lado; devolve true para não perder o que mudou do outro. */
function listas(b, l, r, juntar, manter = () => false) {
  const [mb, ml, mr] = [porId(b), porId(l), porId(r)];
  const out = [];
  for (const id of new Set([...ml.keys(), ...mr.keys()])) {
    const [bi, li, ri] = [mb.get(id), ml.get(id), mr.get(id)];
    if (li && ri) out.push(juntar(bi, li, ri));
    else {
      const sobrou = li || ri;
      if (!bi || !igual(sobrou, bi) || manter(id, sobrou)) out.push(sobrou);
    }
  }
  return out;
}

/**
 * autos: { idPaciente: { campo: canonico } } = o que o app preencheu sozinho ao abrir a tela.
 * Não é edição do médico, então perde para o que veio da conta.
 */
export function juntarEstados(base, local, remoto, { autos = {}, aoConflitar = () => {} } = {}) {
  const b = base || {};
  const out = campos(
    { ...b, pacientes: [], historico: [] },
    { ...local, pacientes: [], historico: [] },
    { ...remoto, pacientes: [], historico: [] },
    () => {},
  );
  const hb = porId(b.historico);
  const mexeuNoHistorico = (lado, id) => (lado.historico || []).some((h) => h.pacienteId === id && !igual(h, hb.get(h.id)));
  const temPaciente = (lado) => new Set((lado.pacientes || []).map((p) => p.id));
  const [idsB, idsL, idsR] = [temPaciente(b), temPaciente(local), temPaciente(remoto)];

  out.pacientes = listas(
    b.pacientes,
    local.pacientes,
    remoto.pacientes,
    (bp, lp, rp) => {
      const auto = autos[lp.id] || {};
      const bAjustado = { ...bp };
      for (const [k, c] of Object.entries(auto)) if (canonico(lp[k]) === c && !igual(rp[k], bp?.[k])) bAjustado[k] = lp[k];
      let houve = false;
      const p = tres(bAjustado, lp, rp, '', () => (houve = true));
      if (houve) aoConflitar(p);
      return p;
    },
    (id) => mexeuNoHistorico(idsL.has(id) ? local : remoto, id),
  );

  // Mesmo registro mudado nos dois: fica o texto daqui e o outro vira "versão anterior".
  const juntarRegistro = (bi, li, ri) => {
    const h = tres(bi, li, ri, '', () => {});
    if (!igual(li.texto, ri.texto) && !igual(li.texto, bi?.texto) && !igual(ri.texto, bi?.texto))
      return { ...h, versoes: [{ salvoEm: ri.atualizadoEm || ri.criadoEm, texto: ri.texto }, ...(h.versoes || [])].slice(0, 20) };
    return h;
  };
  const ficaram = new Set(out.pacientes.map((p) => p.id));
  // Paciente apagado de um lado e mexido do outro: volta com o histórico inteiro.
  const voltou = (id) => ficaram.has(id) && idsB.has(id) && !(idsL.has(id) && idsR.has(id));
  out.historico = listas(b.historico, local.historico, remoto.historico, juntarRegistro, (_, h) => voltou(h.pacienteId))
    .filter((h) => ficaram.has(h.pacienteId) || !idsB.has(h.pacienteId));

  // Virada do dia nos dois aparelhos arquiva o mesmo rascunho duas vezes, com ids diferentes: fica um.
  const [hl, hr] = [porId(local.historico), porId(remoto.historico)];
  const chave = (h) => canonico([h.pacienteId, h.tipo, h.dia, h.titulo, h.texto]);
  const novosDeLa = new Set([...hr.values()].filter((h) => !hb.has(h.id) && !hl.has(h.id)).map(chave));
  out.historico = out.historico.filter((h) => hb.has(h.id) || hr.has(h.id) || !novosDeLa.has(chave(h)));
  return out;
}

/** Copia `novo` para dentro de `alvo` sem trocar os objetos: a tela aberta continua apontando para eles. */
export function aplicarNoLugar(alvo, novo) {
  if (alvo === novo) return alvo;
  if (Array.isArray(alvo)) {
    const antes = new Map(alvo.filter((x) => objeto(x) && x.id).map((x) => [x.id, x]));
    const itens = novo.map((n) => (objeto(n) && antes.has(n.id) ? aplicarNoLugar(antes.get(n.id), n) : n));
    alvo.length = 0;
    for (const x of itens) alvo.push(x);
    return alvo;
  }
  for (const k of Object.keys(alvo)) if (!(k in novo)) delete alvo[k];
  for (const [k, v] of Object.entries(novo)) {
    const a = alvo[k];
    alvo[k] = (Array.isArray(a) && Array.isArray(v)) || (objeto(a) && objeto(v)) ? aplicarNoLugar(a, v) : v;
  }
  return alvo;
}
