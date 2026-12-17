/**
 * IA opcional (Claude, via SDK oficial carregado sob demanda no navegador).
 * Sem chave configurada, cada ação usa a alternativa local (sem IA) da tela.
 * Tudo que volta daqui é sugestão: a tela mostra para o médico revisar antes de salvar.
 */
import { CAMPOS_CABECALHO, SECOES_RESUMO } from './core/resumo.js';
import { calcDPO, idadeSexo, paraTasy, rotuloDPO, textoAlergias } from './core/util.js';

const SDK_URL = 'https://esm.sh/@anthropic-ai/sdk@1.22.0';
const MODELOS_COM_FALLBACK = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

export class ErroIA extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}

let sdkPromise = null;
function carregarSDK() {
  sdkPromise ??= import(SDK_URL).catch(() => {
    sdkPromise = null;
    throw new ErroIA('sdk', 'Não foi possível carregar a IA (sem internet?). Use a opção sem IA.');
  });
  return sdkPromise;
}

export function iaConfigurada(config) {
  return Boolean((config?.iaChave || '').trim());
}

const SISTEMA = [
  'Você auxilia o Dr. Daniel Rust Elias, cirurgião geral em Manhumirim-MG, a preparar textos para o prontuário eletrônico Tasy.',
  'Regras obrigatórias:',
  '1) Nunca invente dado clínico. O que não estiver no material fica vazio ("") ou como [não informado].',
  '2) Texto puro: sem markdown, sem emoji, sem subscrito (escreva SatO2, FiO2).',
  '3) Português do Brasil, frases curtas e termos médicos usuais.',
  '4) Suas respostas são sugestões; o médico revisa tudo antes de salvar.',
].join('\n');

async function pedirJSON(config, { instrucao, conteudo = [], schema, esforco = 'medium', maxTokens = 16000 }) {
  if (!iaConfigurada(config)) throw new ErroIA('sem-chave', 'IA não configurada (Configurações > Chave da API).');
  const { default: Anthropic } = await carregarSDK();
  const client = new Anthropic({ apiKey: config.iaChave.trim(), dangerouslyAllowBrowser: true });
  const modelo = config.iaModelo || 'claude-opus-5-5';
  const params = {
    model: modelo,
    max_tokens: maxTokens,
    system: SISTEMA,
    messages: [{ role: 'user', content: [...conteudo, { type: 'text', text: instrucao }] }],
    output_config: { effort: esforco, format: { type: 'json_schema', schema } },
  };
  if (MODELOS_COM_FALLBACK.has(modelo)) {
    params.betas = ['server-side-fallback-2026-07-01'];
    params.fallbacks = 'default';
  }
  let resp;
  try {
    resp = await client.beta.messages.create(params);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new ErroIA('auth', 'Chave da API inválida.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new ErroIA('permissao', 'Chave sem permissão para este modelo.');
    if (e instanceof Anthropic.RateLimitError) throw new ErroIA('limite', 'Limite de uso da IA atingido. Tente em instantes.');
    if (e instanceof Anthropic.BadRequestError) throw new ErroIA('requisicao', `A IA recusou a requisição: ${e.message}`);
    if (e instanceof Anthropic.APIConnectionError) throw new ErroIA('conexao', 'Sem conexão com a IA.');
    if (e instanceof Anthropic.APIError) throw new ErroIA('api', `Erro da IA (${e.status ?? 'desconhecido'}).`);
    throw e;
  }
  if (resp.stop_reason === 'refusal') throw new ErroIA('recusa', 'A IA não respondeu a este pedido. Faça sem IA.');
  if (resp.stop_reason === 'max_tokens') throw new ErroIA('truncado', 'Resposta da IA incompleta. Tente de novo.');
  const texto = resp.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErroIA('json', 'Resposta da IA em formato inesperado.');
  }
}

/** Reduz a foto (celular costuma mandar 4000 px) e devolve bloco de imagem base64 JPEG. */
export async function imagemParaBloco(arquivo, maxLado = 1600) {
  const bitmap = await createImageBitmap(arquivo);
  const escala = Math.min(1, maxLado / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: dataUrl.split(',')[1] } };
}

/** Contexto clínico sem o nome do paciente. */
function contexto(p, hoje) {
  const dpo = calcDPO(p.dataCirurgia, hoje);
  return [
    `Idade/sexo: ${idadeSexo(p) || '[não informado]'}`,
    `Peso: ${p.peso ? `${p.peso} kg` : '[não informado]'}`,
    `Diagnóstico: ${p.diagnostico || '[não informado]'}`,
    `Cirurgia: ${p.cirurgia || '[não informado]'}${dpo !== null ? ` (${rotuloDPO(dpo)})` : ''}`,
    `Alergias: ${textoAlergias(p.alergias)}`,
    `Comorbidades: ${p.comorbidades || '[não informado]'}`,
    `Pendências abertas: ${(p.pendencias || []).filter((x) => !x.feita).map((x) => x.texto).join('; ') || 'nenhuma'}`,
  ].join('\n');
}

export function semNome(texto, p) {
  const nome = (p?.nome || '').trim();
  if (!nome) return texto;
  const re = new RegExp(nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return String(texto).replace(re, '<nome>');
}

const str = { type: 'string' };
const listaStr = { type: 'array', items: str };
const objeto = (props) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(props),
  properties: props,
});

export async function organizarResumo(config, { texto, imagens = [] }) {
  const schema = objeto({
    secoes: objeto(Object.fromEntries(SECOES_RESUMO.map((s) => [s.id, listaStr]))),
    faltando: listaStr,
    cabecalho: objeto(Object.fromEntries(CAMPOS_CABECALHO.map((c) => [c.id, str]))),
  });
  const r = await pedirJSON(config, {
    conteudo: imagens,
    schema,
    instrucao: [
      'Organize o material abaixo (texto colado e/ou fotos de documentos) em itens curtos por seção:',
      SECOES_RESUMO.map((s) => `${s.id} = ${s.titulo}`).join('; '),
      'Em antibioticos, informe o dia de uso quando houver data de início (ex.: "Ceftriaxona - D3").',
      'Em faltando, liste o que um cirurgião esperaria encontrar e não está no material (FALTANDO NO PRONTUÁRIO).',
      'Em cabecalho, preencha só o que estiver escrito: sexo como M ou F, peso só o número em kg, dataCirurgia como AAAA-MM-DD, alergias separadas por vírgula. Use "" para o que não estiver no material.',
      '',
      'MATERIAL:',
      texto || '(somente fotos)',
    ].join('\n'),
  });
  for (const s of SECOES_RESUMO) r.secoes[s.id] = (r.secoes[s.id] || []).map((x) => paraTasy(x));
  r.faltando = (r.faltando || []).map((x) => paraTasy(x));
  return r;
}

const ENUMS_FOTO = {
  leito: ['enfermaria', 'cti', ''],
  queixas: ['sem', 'com', ''],
  alimentacao: ['livre', 'zero', 'parcial', 'nausea', ''],
  diurese: ['espontanea', 'ausente', 'svd', ''],
  evacuacao: ['presente', 'ausente', ''],
  deambulacao: ['ativa', 'restricoes', 'nao', ''],
  fo: ['boa', 'hiperemia', 'serosa', 'purulenta', 'deiscencia', 'sem', ''],
};

export async function transcreverEvolucao(config, imagem) {
  const schema = objeto({
    ...Object.fromEntries(Object.entries(ENUMS_FOTO).map(([k, v]) => [k, { type: 'string', enum: v }])),
    obs: str,
    conduta: str,
    pa: str,
    fc: str,
    fr: str,
    tax: str,
    sat: str,
    drenos: str,
    exames: str,
    faltando: listaStr,
  });
  return pedirJSON(config, {
    conteudo: [imagem],
    schema,
    instrucao: [
      'A foto é de uma evolução de cirurgia geral escrita à mão. Transcreva para os campos.',
      'Escolhas: leito enfermaria|cti; queixas sem|com; alimentacao livre (sem restrições, sem náusea ou vômito)|zero (dieta zero)|parcial (aceitação parcial)|nausea (náuseas/vômitos);',
      'diurese espontanea|ausente (ainda não apresentou)|svd; evacuacao presente|ausente; deambulacao ativa|restricoes|nao (ainda não deambulou);',
      'fo boa (bom aspecto, seca)|hiperemia|serosa|purulenta|deiscencia|sem (sem FO).',
      'Sinais vitais só com o número/valor escrito (pa como 120x80). Use "" para o que não está na foto ou está ilegível.',
      'Em faltando, liste cada item ausente ou ilegível de forma curta (ex.: "Diurese: ilegível", "Conduta: não escrita").',
    ].join('\n'),
  });
}

export async function checarEvolucao(config, p, textoEvolucao, hoje) {
  const r = await pedirJSON(config, {
    schema: objeto({ checar: listaStr }),
    esforco: 'low',
    instrucao: [
      'Contexto do paciente:',
      contexto(p, hoje),
      '',
      'Evolução de hoje (formato curto, já revisada pelo médico):',
      semNome(textoEvolucao, p),
      '',
      'Liste no máximo 5 itens curtos de "CHECAR": o que o cirurgião deve conferir hoje com base APENAS no que está acima.',
      'Não repita a evolução, não invente achados, não prescreva. Se nada precisar ser checado, devolva lista vazia.',
    ].join('\n'),
  });
  return (r.checar || []).map((x) => paraTasy(x)).filter(Boolean).slice(0, 5);
}

export async function revisarPrescricaoIA(config, p, textoRx, hoje) {
  const r = await pedirJSON(config, {
    schema: objeto({
      achados: {
        type: 'array',
        items: objeto({
          tipo: { type: 'string', enum: ['alergia', 'duplicidade', 'dose', 'ajuste', 'interacao', 'faltando'] },
          texto: str,
        }),
      },
    }),
    instrucao: [
      'Revise a prescrição de um paciente adulto de cirurgia geral. Apenas aponte problemas; não reescreva a prescrição.',
      'Verifique: alergia (inclusive reação cruzada), duplicidade, dose, ajuste renal/peso, interações e o que falta no pós-operatório.',
      'Seja objetivo (uma frase por achado). Se não houver dado para afirmar algo, diga o que precisa ser conferido.',
      '',
      'Paciente:',
      contexto(p, hoje),
      '',
      'Prescrição:',
      semNome(textoRx, p),
    ].join('\n'),
  });
  return (r.achados || []).map((a) => ({ tipo: a.tipo, texto: paraTasy(a.texto) }));
}

export async function melhorarEncaminhamento(config, p, enc, hoje) {
  const r = await pedirJSON(config, {
    schema: objeto({ motivo: str, exames: str, pedido: str }),
    esforco: 'low',
    instrucao: [
      `Melhore a redação de um encaminhamento para ${enc.especialidade === 'Outra' ? enc.outra : enc.especialidade} (objetivo: ${enc.objetivo}).`,
      'Reescreva motivo, exames e pedido ao colega de forma clara, cordial e objetiva.',
      'Não acrescente nenhum dado clínico que não esteja abaixo. Campo vazio continua vazio ("").',
      '',
      'Paciente:',
      contexto(p, hoje),
      '',
      `Motivo: ${semNome(enc.motivo || '', p)}`,
      `Exames: ${semNome(enc.exames || '', p)}`,
      `Pedido: ${semNome(enc.pedido || '', p)}`,
    ].join('\n'),
  });
  return { motivo: paraTasy(r.motivo), exames: paraTasy(r.exames), pedido: paraTasy(r.pedido) };
}
