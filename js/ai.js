/**
 * IA opcional (Google Gemini ou OpenAI / Codex, via APIs REST oficiais sem dependências externas).
 * Sem chave configurada para o provedor ativo, cada ação usa a alternativa local (sem IA) da tela.
 * Tudo que volta daqui é sugestão: a tela mostra para o médico revisar antes de salvar.
 */
import { claude } from './claude.js';
import { MODELOS_IA_POR_PROVEDOR, MODELO_IA_PADRAO, MODELO_OPENAI_PADRAO } from './core/config.js';
import { CAMPOS_CABECALHO, SECOES_RESUMO, extrairCabecalho } from './core/resumo.js';
import { calcDPO, idadeSexo, normalizar, paraTasy, rotuloDPO, textoAlergias } from './core/util.js';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses';
const MOTIVOS_BLOQUEIO_GEMINI = new Set(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII']);

export class ErroIA extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}

export function provedorIA(config) {
  return config?.iaProvedor === 'openai' ? 'openai' : 'gemini';
}

export function chaveAtiva(config) {
  return (provedorIA(config) === 'openai' ? config?.iaChaveOpenAI : config?.iaChave) || '';
}

export function iaConfigurada(config) {
  // Dentro do Claude, a internet do app é fechada: chave de fora não funciona, e a IA do próprio Claude não precisa de chave.
  return claude.dentro ? Boolean(claude.sample) : Boolean(chaveAtiva(config).trim());
}

const SISTEMA = [
  'Você auxilia o Dr. Daniel Rust Elias, cirurgião geral em Manhumirim-MG, a preparar textos para o prontuário eletrônico Tasy.',
  'Regras obrigatórias:',
  '1) Nunca invente dado clínico. O que não estiver no material fica vazio ("") ou como [não informado].',
  '2) Texto puro: sem markdown, sem emoji, sem subscrito (escreva SatO2, FiO2).',
  '3) Português do Brasil, frases curtas e termos médicos usuais.',
  '4) Suas respostas são sugestões; o médico revisa tudo antes de salvar.',
].join('\n');

function extrairJSON(texto) {
  const limpo = String(texto || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  return JSON.parse(limpo);
}

/** Converte schema neutro para OpenAPI 3.0 do Gemini (tipos em maiúsculas, sem additionalProperties). */
function schemaParaGemini(s) {
  const out = { ...s, type: String(s.type || 'string').toUpperCase() };
  delete out.additionalProperties;
  if (out.properties) {
    out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, schemaParaGemini(v)]));
  }
  if (out.items) out.items = schemaParaGemini(out.items);
  return out;
}

/** Converte schema neutro para JSON Schema estrito da OpenAI (additionalProperties: false em objetos). */
function schemaParaOpenAI(s) {
  const tipo = String(s.type || 'string').toLowerCase();
  const out = { ...s, type: tipo };
  if (tipo === 'object') {
    out.additionalProperties = false;
    if (out.properties) {
      out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, schemaParaOpenAI(v)]));
    }
  }
  if (out.items) out.items = schemaParaOpenAI(out.items);
  return out;
}

function normalizarImagem(img) {
  if (img?.inlineData) return { mimeType: img.inlineData.mimeType || 'image/jpeg', base64: img.inlineData.data };
  return { mimeType: img?.mimeType || 'image/jpeg', base64: img?.base64 || '' };
}

function erroGemini(status, corpo, modelo = '') {
  const msg = corpo?.error?.message || '';
  const reason = corpo?.error?.details?.find((d) => d?.reason)?.reason || '';
  if (reason === 'API_KEY_INVALID' || status === 401) return new ErroIA('auth', 'Chave da API Gemini inválida.');
  if (status === 403) return new ErroIA('permissao', msg ? `Chave sem permissão para o Gemini: ${msg}` : 'Chave sem permissão para este modelo Gemini.');
  if (SOBRECARGA.has(status)) return erroSobrecarga('do Google');
  if (status === 429) return new ErroIA('limite', 'Limite de uso da IA atingido. Tente em instantes.');
  if (status === 404) return new ErroIA('modelo', `Modelo Gemini${modelo ? ` (${modelo})` : ''} não encontrado ou indisponível para esta chave.`);
  if (status === 400) return new ErroIA('requisicao', msg ? `A IA recusou a requisição: ${msg}` : 'Requisição inválida para a IA.');
  return new ErroIA('api', `Erro da IA (${status || 'desconhecido'})${msg ? `: ${msg}` : '.'}`);
}

function erroOpenAI(status, corpo, modelo = '') {
  const msg = corpo?.error?.message || '';
  const code = corpo?.error?.code || '';
  if (code === 'invalid_api_key' || status === 401) return new ErroIA('auth', 'Chave da API OpenAI inválida.');
  if (status === 403) return new ErroIA('permissao', msg ? `Chave sem permissão na OpenAI: ${msg}` : 'Chave sem permissão para este modelo OpenAI/Codex.');
  if (SOBRECARGA.has(status)) return erroSobrecarga('da OpenAI');
  if (status === 429) return new ErroIA('limite', 'Limite de uso da OpenAI atingido. Tente em instantes.');
  if (status === 404) return new ErroIA('modelo', `Modelo OpenAI/Codex${modelo ? ` (${modelo})` : ''} não encontrado ou indisponível para esta chave.`);
  if (status === 400) return new ErroIA('requisicao', msg ? `A OpenAI recusou a requisição: ${msg}` : 'Requisição inválida para a OpenAI.');
  return new ErroIA('api', `Erro da OpenAI (${status || 'desconhecido'})${msg ? `: ${msg}` : '.'}`);
}

/** Servidor da IA cheio ou fora do ar por instantes (não é a chave nem o limite de uso). */
const SOBRECARGA = new Set([502, 503, 504, 529]);
const ESPERAS_SOBRECARGA = [2000, 5000];

/** fetch que insiste quando o servidor está sobrecarregado. Outros erros voltam na hora. */
async function buscarInsistindo(url, opcoes) {
  for (const espera of ESPERAS_SOBRECARGA) {
    const res = await fetch(url, opcoes);
    if (!SOBRECARGA.has(res.status)) return res;
    await new Promise((r) => setTimeout(r, espera));
  }
  return fetch(url, opcoes);
}

const erroSobrecarga = (quem) => new ErroIA('sobrecarga', `A IA ${quem} está sobrecarregada agora (não é problema da sua chave). Espere um ou dois minutos e tente de novo, ou troque o modelo em Configurações.`);

/** Falhas que são do modelo, e não da chave nem do pedido: outro modelo pode responder. */
const TROCA_MODELO = new Set(['sobrecarga', 'modelo', 'limite', 'conexao']);
const ESPERA_SEGUNDA_VOLTA = 3000;
/** Depois disto não começa outra tentativa: melhor avisar do que deixar o médico esperando. */
const PRAZO_TENTATIVAS = 90000;

/** A ligação caiu sem resposta (no iPhone, também quando a IA demora ou o app sai da tela). */
const erroConexao = () =>
  globalThis.navigator?.onLine === false
    ? new ErroIA('sem-internet', 'O aparelho está sem internet. Conecte e tente de novo.')
    : new ErroIA('conexao', 'A ligação com a IA caiu antes da resposta. Confira a internet, deixe o app aberto na tela enquanto ela lê e tente de novo.');

/** Usa o modelo escolhido; se ele estiver cheio, fora do ar ou no limite, passa para os outros. Dá uma segunda volta só nos sobrecarregados. */
async function pedirGemini(config, opts) {
  const escolhido = String(config.iaModelo || '').startsWith('gemini-') ? config.iaModelo : MODELO_IA_PADRAO;
  let modelos = [...new Set([escolhido, ...MODELOS_IA_POR_PROVEDOR.gemini.map((m) => m.id)])];
  let primeiroErro = null;
  const inicio = Date.now();
  for (let volta = 0; volta < 2 && modelos.length; volta += 1) {
    if (volta) await new Promise((r) => setTimeout(r, ESPERA_SEGUNDA_VOLTA));
    const cheios = [];
    for (const modelo of modelos) {
      if (primeiroErro && Date.now() - inicio > PRAZO_TENTATIVAS) throw primeiroErro;
      try {
        return await pedirGeminiModelo(config, modelo, opts);
      } catch (e) {
        if (!(e instanceof ErroIA) || !TROCA_MODELO.has(e.codigo)) throw e;
        primeiroErro ??= e;
        if (e.codigo === 'sobrecarga' || e.codigo === 'conexao') cheios.push(modelo);
      }
    }
    modelos = cheios;
  }
  throw primeiroErro;
}

/** Ler foto é copiar o que está escrito: pensar pouco responde bem mais rápido. Se o modelo não aceitar o ajuste, vai sem ele. */
async function pedirGeminiModelo(config, modelo, opts) {
  if (!opts.conteudo?.length) return enviarGemini(config, modelo, opts);
  try {
    return await enviarGemini(config, modelo, { ...opts, raciocinio: 'LOW' });
  } catch (e) {
    if (e?.codigo !== 'requisicao') throw e;
    return enviarGemini(config, modelo, opts);
  }
}

async function enviarGemini(config, modelo, { raciocinio = '', instrucao, conteudo = [], schema, maxTokens = 8192 }) {
  const chave = chaveAtiva(config).trim();
  if (chave.startsWith('sk-ant-')) {
    throw new ErroIA('auth', 'Esta chave é da Anthropic. Informe uma chave do Google Gemini (AIza…) ou mude para OpenAI / Codex.');
  }
  if (chave.startsWith('sk-')) {
    throw new ErroIA('auth', 'Esta chave parece ser da OpenAI. Mude o provedor para OpenAI / Codex ou informe uma chave Gemini (AIza…).');
  }
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(modelo)}:generateContent`;
  const imagens = conteudo.map((img) => {
    const { mimeType, base64 } = normalizarImagem(img);
    return { inlineData: { mimeType, data: base64 } };
  });

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': chave,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SISTEMA }] },
        contents: [{ role: 'user', parts: [...imagens, { text: instrucao }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: maxTokens,
          responseMimeType: 'application/json',
          responseSchema: schemaParaGemini(schema),
          ...(raciocinio ? { thinkingConfig: { thinkingLevel: raciocinio } } : {}),
        },
      }),
    });
  } catch {
    throw erroConexao();
  }

  const resp = await res.json().catch(() => null);
  if (!res.ok) throw erroGemini(res.status, resp, modelo);

  if (resp?.promptFeedback?.blockReason) {
    throw new ErroIA('recusa', 'A IA não respondeu a este pedido. Faça sem IA.');
  }
  const candidato = resp?.candidates?.[0];
  if (!candidato) throw new ErroIA('recusa', 'A IA não retornou resposta. Faça sem IA.');
  if (MOTIVOS_BLOQUEIO_GEMINI.has(candidato.finishReason)) {
    throw new ErroIA('recusa', 'A IA não respondeu a este pedido. Faça sem IA.');
  }
  if (candidato.finishReason === 'MAX_TOKENS') {
    throw new ErroIA('truncado', 'Resposta da IA incompleta. Tente de novo.');
  }

  const texto = (candidato.content?.parts || [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');

  try {
    return extrairJSON(texto);
  } catch {
    throw new ErroIA('json', 'Resposta da IA em formato inesperado.');
  }
}

async function pedirOpenAI(config, { instrucao, conteudo = [], schema, nomeSchema = 'resposta', maxTokens = 8192 }) {
  const chave = chaveAtiva(config).trim();
  if (chave.startsWith('AIza')) {
    throw new ErroIA('auth', 'Esta chave é do Google Gemini. Informe uma chave da OpenAI (sk-…) ou mude o provedor para Google Gemini.');
  }
  if (chave.startsWith('sk-ant-')) {
    throw new ErroIA('auth', 'Esta chave é da Anthropic. Informe uma chave da OpenAI (sk-…) ou do Google Gemini (AIza…).');
  }
  const modelo = /^(gpt-|o\d|codex)/i.test(String(config.iaModeloOpenAI || '')) ? config.iaModeloOpenAI : MODELO_OPENAI_PADRAO;
  const imagens = conteudo.map((img) => {
    const { mimeType, base64 } = normalizarImagem(img);
    return { type: 'input_image', image_url: `data:${mimeType};base64,${base64}` };
  });

  let res;
  try {
    res = await buscarInsistindo(OPENAI_RESPONSES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${chave}`,
      },
      body: JSON.stringify({
        model: modelo,
        instructions: SISTEMA,
        input: [{ role: 'user', content: [...imagens, { type: 'input_text', text: instrucao }] }],
        max_output_tokens: maxTokens,
        text: {
          format: {
            type: 'json_schema',
            name: nomeSchema,
            strict: true,
            schema: schemaParaOpenAI(schema),
          },
        },
      }),
    });
  } catch {
    throw erroConexao();
  }

  const resp = await res.json().catch(() => null);
  if (!res.ok) throw erroOpenAI(res.status, resp, modelo);

  if (resp?.status === 'incomplete' && resp?.incomplete_details?.reason === 'max_output_tokens') {
    throw new ErroIA('truncado', 'Resposta da IA incompleta. Tente de novo.');
  }
  if (resp?.status === 'failed') {
    throw new ErroIA('api', resp?.error?.message || 'Falha na geração da OpenAI.');
  }

  const partes = (resp?.output || []).flatMap((item) => (Array.isArray(item?.content) ? item.content : []));
  if (partes.some((p) => p?.type === 'refusal')) {
    throw new ErroIA('recusa', 'A IA não respondeu a este pedido. Faça sem IA.');
  }
  const texto =
    (typeof resp?.output_text === 'string' && resp.output_text) ||
    partes
      .filter((p) => p?.type === 'output_text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');

  if (!texto) throw new ErroIA('recusa', 'A IA não retornou resposta. Faça sem IA.');

  try {
    return extrairJSON(texto);
  } catch {
    throw new ErroIA('json', 'Resposta da IA em formato inesperado.');
  }
}

/** Garante o formato combinado: campo que a IA deixou de fora fica vazio, e opção desconhecida também. */
function completar(schema, v) {
  if (schema.type === 'object') return Object.fromEntries(Object.entries(schema.properties).map(([k, s]) => [k, completar(s, v?.[k])]));
  if (schema.type === 'array') return Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined).map((x) => completar(schema.items, x)) : [];
  const t = typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  return schema.enum && !schema.enum.includes(t) ? '' : t;
}

const ERROS_CLAUDE = {
  not_granted: 'A IA do Claude não foi autorizada neste app. Libere em Permissões, no menu do artefato.',
  sampling_disabled: 'A IA do Claude está desligada nesta conta.',
  rate_limited: 'Limite de uso do Claude atingido. Tente mais tarde.',
  refused: 'A IA não respondeu a este pedido. Faça sem IA.',
  image_rejected: 'A IA não aceitou esta foto. Tente outra mais nítida.',
  images_unavailable: 'Leitura de foto não está disponível aqui.',
};

/** IA do próprio Claude (só existe quando o app roda como artefato). Não usa chave. */
async function pedirClaude({ instrucao, conteudo = [], schema }) {
  const images = conteudo.map((img) => {
    const { mimeType, base64 } = normalizarImagem(img);
    return new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: mimeType });
  });
  const pedido = [SISTEMA, '', instrucao, '', 'Responda SOMENTE com um objeto JSON neste formato (JSON Schema), sem nenhum texto antes ou depois:', JSON.stringify(schema)].join('\n');
  let r;
  try {
    r = await claude.sample(pedido, { cache: false, ...(images.length ? { images } : {}) });
  } catch (e) {
    throw new ErroIA(e?.code || 'api', ERROS_CLAUDE[e?.code] || 'A IA do Claude não respondeu. Tente de novo.');
  }
  if (r?.truncated) throw new ErroIA('truncado', 'Resposta da IA incompleta. Tente de novo.');
  const t = String(r?.text || '');
  try {
    return completar(schema, extrairJSON(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)));
  } catch {
    throw new ErroIA('json', 'Resposta da IA em formato inesperado.');
  }
}

async function pedirJSON(config, opts) {
  if (claude.sample) return pedirClaude(opts);
  if (!iaConfigurada(config)) throw new ErroIA('sem-chave', 'IA não configurada (Configurações > Chave da API).');
  return provedorIA(config) === 'openai' ? pedirOpenAI(config, opts) : pedirGemini(config, opts);
}

function carregarImagemHTML(arquivo) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const usarUrl = typeof URL?.createObjectURL === 'function';
    let url = '';
    const limpar = () => {
      if (url) URL.revokeObjectURL(url);
    };
    img.onload = () => {
      limpar();
      resolve(img);
    };
    img.onerror = () => {
      limpar();
      if (usarUrl && typeof FileReader !== 'undefined') {
        const reader = new FileReader();
        reader.onload = () => {
          const img2 = new Image();
          img2.onload = () => resolve(img2);
          img2.onerror = () => reject(new ErroIA('imagem', 'Não consegui abrir esta imagem. Tente um print em PNG/JPG ou outra foto.'));
          img2.src = String(reader.result || '');
        };
        reader.onerror = () => reject(new ErroIA('imagem', 'Não consegui ler o arquivo de imagem.'));
        reader.readAsDataURL(arquivo);
        return;
      }
      reject(new ErroIA('imagem', 'Não consegui abrir esta imagem. Tente um print em PNG/JPG ou outra foto.'));
    };
    if (usarUrl) {
      url = URL.createObjectURL(arquivo);
      img.src = url;
    } else if (typeof FileReader !== 'undefined') {
      const reader = new FileReader();
      reader.onload = () => {
        img.src = String(reader.result || '');
      };
      reader.onerror = () => reject(new ErroIA('imagem', 'Não consegui ler o arquivo de imagem.'));
      reader.readAsDataURL(arquivo);
    } else {
      reject(new ErroIA('imagem', 'Este navegador não conseguiu abrir a imagem.'));
    }
  });
}

function desenharJPEG(fonte, largura, altura, maxLado, qualidade = 0.88) {
  const escala = Math.min(1, maxLado / Math.max(largura || 1, altura || 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(largura * escala));
  canvas.height = Math.max(1, Math.round(altura * escala));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ErroIA('imagem', 'Não consegui preparar a imagem neste aparelho.');
  // Prints PNG podem ter fundo transparente; sem fundo branco viram preto no JPEG.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(fonte, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', qualidade);
  const base64 = dataUrl.startsWith('data:image/') ? dataUrl.split(',')[1] || '' : '';
  return base64;
}

/** Abre foto ou print. Quem chama usa fechar() quando terminar. */
export async function abrirImagem(arquivo) {
  let img = null;
  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(arquivo);
      img = { fonte: bitmap, largura: bitmap.width, altura: bitmap.height, fechar: () => bitmap.close?.() };
    }
  } catch {
    // iOS Safari / alguns prints/HEIC podem falhar em createImageBitmap: tenta via <img>.
  }
  if (!img) {
    const el = await carregarImagemHTML(arquivo);
    img = { fonte: el, largura: el.naturalWidth || el.width, altura: el.naturalHeight || el.height, fechar: () => {} };
  }
  if (!img.largura || !img.altura) throw new ErroIA('imagem', 'A imagem parece vazia ou corrompida.');
  return img;
}

/** Reduz a foto/print (celular costuma mandar 4000 px) e devolve bloco JPEG neutro para Gemini ou OpenAI. */
export async function imagemParaBloco(arquivo, maxLado = 2048) {
  let img = null;
  try {
    img = await abrirImagem(arquivo);
    let base64 = desenharJPEG(img.fonte, img.largura, img.altura, maxLado, 0.88);
    // Safari iOS pode devolver "data:," se o canvas estourar memória: tenta uma vez menor.
    if (!base64) base64 = desenharJPEG(img.fonte, img.largura, img.altura, Math.min(1280, maxLado), 0.82);
    if (!base64) throw new ErroIA('imagem', 'Não consegui converter esta imagem. Tente um print menor ou outra foto.');
    return { mimeType: 'image/jpeg', base64 };
  } catch (e) {
    if (e instanceof ErroIA) throw e;
    throw new ErroIA('imagem', 'Não consegui ler esta imagem. Tente um print em PNG/JPG ou outra foto.');
  } finally {
    img?.fechar();
  }
}

/** Testa rapidamente se a chave e o modelo ativos respondem. */
export async function testarIA(config) {
  await pedirJSON(config, {
    nomeSchema: 'teste_conexao',
    // Modelos que raciocinam gastam parte do limite antes de responder.
    maxTokens: 2048,
    schema: objeto({ ok: str }),
    instrucao: 'Responda apenas com {"ok":"sim"}.',
  });
  return true;
}

/** Contexto clínico sem o nome do paciente. */
function contexto(p, hoje) {
  const dpo = calcDPO(p.dataCirurgia, hoje);
  return [
    `Idade/sexo: ${idadeSexo(p) || '[não informado]'}`,
    `Peso: ${p.peso ? `${p.peso} kg` : '[não informado]'}`,
    `Diagnóstico: ${semNome(p.diagnostico || '[não informado]', p)}`,
    `Cirurgia: ${semNome(p.cirurgia || '[não informado]', p)}${dpo !== null ? ` (${rotuloDPO(dpo)})` : ''}`,
    `Alergias: ${textoAlergias(p.alergias)}`,
    `Comorbidades: ${semNome(p.comorbidades || '[não informado]', p)}`,
    `Pendências abertas: ${semNome((p.pendencias || []).filter((x) => !x.feita).map((x) => x.texto).join('; ') || 'nenhuma', p)}`,
  ].join('\n');
}

const ACENTOS = { a: '[aáàâãä]', e: '[eéèêë]', i: '[iíìîï]', o: '[oóòôõö]', u: '[uúùûü]', c: '[cç]', n: '[nñ]' };

/**
 * Tira do texto o nome do paciente (inteiro ou em parte, com ou sem acento), CPF e telefone.
 * Um sobrenome sozinho fica: pode ser palavra clínica ("Costa", "Rosa").
 */
export function semNome(texto, p) {
  const s = String(texto ?? '')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '<cpf>')
    .replace(/(?:\(\d{2}\)\s*\d{4,5}|\b9\d{4})-\d{4}\b/g, '<telefone>');
  const partes = normalizar(p?.nome)
    .split(' ')
    .filter((x) => x.length > 1 && !/^(?:d[aeo]s?|e)$/.test(x));
  if (!partes.length) return s;
  const parte = `(?:${partes.map((x) => [...x].map((c) => ACENTOS[c] || c).join('')).join('|')})`;
  const fim = '(?![\\p{L}\\p{N}])';
  const resto = `(?:[\\s.]+(?:(?:d[aeo]s?|e)\\s+)?${parte}${fim})`;
  return s
    .replace(new RegExp(`(?<![\\p{L}\\p{N}])${parte}${fim}${resto}${partes.length > 1 ? '+' : '*'}`, 'giu'), '<nome>')
    .replace(new RegExp(`(?<![\\p{L}\\p{N}])((?:d\\.|dona|sra?\\.?|senhora?|seu)\\s+)${parte}${fim}`, 'giu'), '$1<nome>');
}

const str = { type: 'string' };
const listaStr = { type: 'array', items: str };
const objeto = (props) => ({
  type: 'object',
  required: Object.keys(props),
  properties: props,
});

export async function organizarResumo(config, { texto, imagens = [], p = null }) {
  // O nome sai do texto antes do envio e volta aqui, no próprio aparelho.
  const nomeNoTexto = extrairCabecalho(texto).nome || '';
  const nome = nomeNoTexto || (p?.nome || '').trim();
  const textoSemNome = semNome(semNome(texto, p), { nome: nomeNoTexto });
  const comNome = (x) => paraTasy(nome ? String(x).replaceAll('<nome>', nome) : x);
  const schema = objeto({
    secoes: objeto(Object.fromEntries(SECOES_RESUMO.map((s) => [s.id, listaStr]))),
    faltando: listaStr,
    cabecalho: objeto(Object.fromEntries(CAMPOS_CABECALHO.map((c) => [c.id, str]))),
  });
  const r = await pedirJSON(config, {
    nomeSchema: 'organizar_resumo',
    conteudo: imagens,
    schema,
    instrucao: [
      'Organize o material abaixo (texto colado e/ou fotos de documentos) em itens curtos por seção:',
      SECOES_RESUMO.map((s) => `${s.id} = ${s.titulo}`).join('; '),
      'Em antibioticos, informe o dia de uso quando houver data de início (ex.: "Ceftriaxona - D3").',
      'Em faltando, liste o que um cirurgião esperaria encontrar e não está no material (FALTANDO NO PRONTUÁRIO).',
      'Tarja preta na imagem cobre o nome do paciente de propósito: não tente adivinhar o nome nem o cite em faltando.',
      'Em cabecalho, preencha só o que estiver escrito: sexo como M ou F, peso só o número em kg, dataCirurgia como AAAA-MM-DD, alergias separadas por vírgula. Use "" para o que não estiver no material.',
      '',
      'MATERIAL:',
      textoSemNome || '(somente fotos)',
    ].join('\n'),
  });
  for (const s of SECOES_RESUMO) r.secoes[s.id] = (r.secoes[s.id] || []).map(comNome);
  r.faltando = (r.faltando || []).map((x) => paraTasy(x));
  if (nomeNoTexto || r.cabecalho?.nome === '<nome>') r.cabecalho.nome = nomeNoTexto;
  return r;
}

// Sem creatinina: no cadastro ela ganha a data de hoje, e a da foto pode ser antiga (entraria errada no ClCr). Fica nos exames do resumo.
const CAMPOS_IMPORTACAO = [...CAMPOS_CABECALHO.map((c) => c.id), 'dataInternacao'];

/** Extrai dados cadastrais, uso contínuo e resumo organizado de texto e/ou fotos/prints (ex.: tela do Tasy) para novo paciente. */
export async function importarPacienteIA(config, { texto = '', imagens = [] }) {
  const nomeNoTexto = extrairCabecalho(texto).nome || '';
  const textoSemNome = semNome(texto, { nome: nomeNoTexto });
  const comNome = (x) => paraTasy(nomeNoTexto ? String(x).replaceAll('<nome>', nomeNoTexto) : x);
  const schema = objeto({
    secoes: objeto(Object.fromEntries(SECOES_RESUMO.map((s) => [s.id, listaStr]))),
    faltando: listaStr,
    cabecalho: objeto(Object.fromEntries(CAMPOS_IMPORTACAO.map((id) => [id, str]))),
    usoContinuo: listaStr,
  });
  const r = await pedirJSON(config, {
    nomeSchema: 'importar_paciente',
    conteudo: imagens,
    schema,
    instrucao: [
      'Leia o material abaixo (texto colado e/ou fotos/prints da tela do prontuário Tasy, admissão, evolução ou prescrição) para cadastrar um novo paciente.',
      'Organize em secoes (itens curtos): ' + SECOES_RESUMO.map((s) => `${s.id} = ${s.titulo}`).join('; ') + '.',
      'Em antibioticos, informe o dia de uso quando houver data de início (ex.: "Ceftriaxona - D3").',
      'Em faltando, liste o que um cirurgião esperaria encontrar e não está no material.',
      'Tarja preta na imagem cobre o nome do paciente de propósito: não tente adivinhar o nome nem o cite em faltando.',
      'Em cabecalho, preencha APENAS o que estiver escrito no material (nunca invente): nome, leito, idade (só número), sexo (M ou F), peso (só número em kg), dataInternacao (AAAA-MM-DD), diagnostico, cirurgia, dataCirurgia (AAAA-MM-DD), alergias (separadas por vírgula, ou "Nega" se escrito), comorbidades. Use "" para o que não estiver escrito.',
      'Em usoContinuo, liste apenas medicações de uso contínuo domiciliar citadas no material (não inclua medicações da internação). Se não houver, devolva [].',
      '',
      'MATERIAL:',
      textoSemNome || '(somente fotos/prints)',
    ].join('\n'),
  });
  for (const s of SECOES_RESUMO) r.secoes[s.id] = (r.secoes[s.id] || []).map(comNome);
  r.faltando = (r.faltando || []).map((x) => paraTasy(x));
  const cab = {};
  for (const id of CAMPOS_IMPORTACAO) {
    const val = paraTasy(r.cabecalho?.[id] || '').trim();
    if (val) cab[id] = val;
  }
  // O nome vai coberto na foto e é digitado pelo médico: só vale o do texto colado, lido aqui no aparelho.
  delete cab.nome;
  if (nomeNoTexto) cab.nome = nomeNoTexto;
  if (cab.sexo) {
    const sx = cab.sexo.trim().toUpperCase();
    cab.sexo = sx.startsWith('F') ? 'F' : sx.startsWith('M') ? 'M' : '';
  }
  const usoContinuo = (r.usoContinuo || []).map((x) => paraTasy(x).trim()).filter(Boolean).join('\n');
  return {
    cabecalho: cab,
    usoContinuo,
    secoes: r.secoes,
    faltando: r.faltando,
  };
}

const CAMPOS_PLANTAO = ['leito', 'idade', 'sexo', 'diagnostico', 'cirurgia', 'dataCirurgia', 'alergias', 'comorbidades', 'duvida'];

/** Data que existe no calendário e não está no futuro. */
const dataPassada = (v, hoje) => {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
  return d && Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v && v <= hoje;
};

/** Lê a foto da lista de internados. Devolve um item por paciente, sem nome (ele vai coberto e é digitado). */
export async function lerListaPlantao(config, { imagens, hoje }) {
  const r = await pedirJSON(config, {
    nomeSchema: 'lista_plantao',
    conteudo: imagens,
    maxTokens: 24576,
    schema: objeto({ pacientes: { type: 'array', items: objeto(Object.fromEntries(CAMPOS_PLANTAO.map((id) => [id, str]))) } }),
    instrucao: [
      'As imagens mostram uma lista de pacientes internados (censo, mapa de leitos ou lista de plantão).',
      'Devolva em pacientes um item para CADA paciente, na ordem da lista, sem pular nenhum. Ignore leitos vagos e cabeçalhos.',
      'Nunca misture dados de linhas diferentes. Se o mesmo paciente aparecer em duas imagens, devolva um item só.',
      'Tarja preta na imagem cobre os nomes de propósito: não tente adivinhar nem escreva nome de paciente em nenhum campo.',
      'Preencha APENAS o que estiver escrito: leito (só o número ou código), idade (só número), sexo (M ou F), diagnostico, cirurgia, dataCirurgia (AAAA-MM-DD), alergias (separadas por vírgula, ou "Nega" se escrito), comorbidades. Use "" para o que não estiver escrito.',
      `Hoje é ${hoje}. Data sem ano: use a mais recente que não esteja no futuro. Se houver só o dia de pós-operatório, sem data, deixe dataCirurgia "".`,
      'Em duvida, diga em poucas palavras o que estava ilegível ou incerto naquele paciente; "" se estava tudo claro.',
    ].join('\n'),
  });
  return (r.pacientes || [])
    .map((x) => {
      const p = Object.fromEntries(CAMPOS_PLANTAO.map((id) => [id, paraTasy(x?.[id] || '').replace(/\s+/g, ' ').trim()]));
      const sexo = p.sexo.toUpperCase().charAt(0);
      p.sexo = sexo === 'F' || sexo === 'M' ? sexo : '';
      p.leito = p.leito.replace(/^leito\s*:?\s*/i, '');
      p.idade = /^\d{1,3}(?=\D|$)/.exec(p.idade)?.[0] || '';
      if (p.dataCirurgia && !dataPassada(p.dataCirurgia, hoje)) {
        p.duvida = [p.duvida, `data da cirurgia (${p.dataCirurgia})`].filter(Boolean).join('; ');
        p.dataCirurgia = '';
      }
      return p;
    })
    .filter((p) => CAMPOS_PLANTAO.some((id) => id !== 'duvida' && p[id]));
}

const ENUMS_FOTO = {
  leito: ['enfermaria', 'cti', 'nao_identificado'],
  queixas: ['sem', 'com', 'nao_identificado'],
  alimentacao: ['liquida', 'pastosa', 'branda', 'sem_vo', 'sne', 'zero', 'nao_identificado'],
  nauseas: ['sem', 'nauseas', 'vomitos', 'ambos', 'nao_identificado'],
  diurese: ['espontanea', 'ausente', 'svd', 'nao_identificado'],
  evacuacao: ['presente', 'flatos', 'ausente', 'nao_identificado'],
  deambulacao: ['ativa', 'restricoes', 'nao', 'nao_identificado'],
  fo: ['boa', 'hiperemia', 'serosa', 'purulenta', 'deiscencia', 'sem', 'nao_identificado'],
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
  const r = await pedirJSON(config, {
    nomeSchema: 'transcrever_evolucao',
    conteudo: [imagem],
    schema,
    instrucao: [
      'A foto é de uma evolução de cirurgia geral escrita à mão. Transcreva para os campos.',
      'Escolhas: leito enfermaria|cti; queixas sem|com; alimentacao liquida|pastosa|branda|sem_vo (sem dieta por via oral)|sne (sonda nasoenteral)|zero (dieta zero);',
      'nauseas sem|nauseas|vomitos|ambos (náuseas e vômitos); diurese espontanea|ausente|svd (saco coletor externo/SVD);',
      'evacuacao presente|flatos (eliminou flatos, sem evacuar)|ausente; deambulacao ativa (sem auxílio)|restricoes (com auxílio)|nao (restrição à deambulação);',
      'fo boa (bom aspecto, seca)|hiperemia|serosa|purulenta|deiscencia|sem (sem FO).',
      'Para qualquer campo de escolha acima que não esteja na foto ou esteja ilegível, use "nao_identificado".',
      'Sinais vitais só com o número/valor escrito (pa como 120x80). Use "" para os demais campos ausentes ou ilegíveis.',
      'Em faltando, liste cada item ausente ou ilegível de forma curta (ex.: "Diurese: ilegível", "Conduta: não escrita").',
    ].join('\n'),
  });
  for (const k of Object.keys(ENUMS_FOTO)) {
    if (!r[k] || r[k] === 'nao_identificado') r[k] = '';
  }
  return r;
}

export async function checarEvolucao(config, p, textoEvolucao, hoje) {
  const r = await pedirJSON(config, {
    nomeSchema: 'checar_evolucao',
    schema: objeto({ checar: listaStr }),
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
    nomeSchema: 'revisar_prescricao',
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
    nomeSchema: 'melhorar_encaminhamento',
    schema: objeto({ motivo: str, exames: str, pedido: str }),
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
