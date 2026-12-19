import { excluirDefinitivo, migrar } from './store.js';
import { diasEntre, hojeISO } from './util.js';

const INICIO = 'PRONTUARIO-BACKUP-1:';
const INICIO_SENHA = 'PRONTUARIO-BACKUP-2:';
const FIM = ':FIM';
const ITERACOES = 600000;
export const BACKUP_LEMBRETE_DIAS = 7;
export const SENHA_MINIMA = 6;

/** Cópia segura do estado para backup: remove chaves de IA e PIN (ficam só neste aparelho). */
export function estadoParaBackup(estado) {
  const config = estado?.config && typeof estado.config === 'object' ? { ...estado.config } : {};
  config.iaChave = '';
  config.iaChaveOpenAI = '';
  config.pinHash = '';
  config.backupSenha = '';
  return { ...estado, config, geradoEm: new Date().toISOString() };
}

/** Quantos dias se passaram desde o último backup (ou desde o paciente mais antigo). null se não houver dados. */
export function diasSemBackup(estado, agora = new Date()) {
  if (!Array.isArray(estado?.pacientes) || !estado.pacientes.length) return null;
  const hoje = hojeISO(agora);
  const ultimo = estado.config?.ultimoBackupEm;
  let ref = null;
  if (ultimo && Number.isFinite(Date.parse(ultimo))) {
    ref = hojeISO(new Date(ultimo));
  } else {
    const datas = estado.pacientes
      .map((p) => p?.criadoEm)
      .filter((d) => d && Number.isFinite(Date.parse(d)))
      .map((d) => hojeISO(new Date(d)))
      .sort();
    ref = datas[0] || null;
  }
  const dias = diasEntre(ref, hoje);
  return dias === null ? null : Math.max(0, dias);
}

/** True se já passou uma semana sem backup e o lembrete não foi adiado para depois de hoje. */
export function precisaBackupSemanal(estado, agora = new Date()) {
  const adiadoAte = estado?.config?.lembreteBackupAdiadoAte || '';
  if (adiadoAte && adiadoAte > hojeISO(agora)) return false;
  const dias = diasSemBackup(estado, agora);
  return dias !== null && dias >= BACKUP_LEMBRETE_DIAS;
}

async function transformar(bytes, fluxo) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(fluxo)).arrayBuffer());
}

function paraBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Criptografia do navegador; só existe em https (ou localhost). */
export const senhaSuportada = () => Boolean(globalThis.crypto?.subtle);

async function chaveDaSenha(senha, sal) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: ITERACOES }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Acha o miolo do backup no texto colado. null se não houver um inteiro. */
function miolo(texto, inicio) {
  // Apps de mensagem quebram linhas longas: fora do JSON, espaço nunca faz parte do backup.
  const corrido = String(texto ?? '').replace(/\s+/g, '');
  const i = corrido.indexOf(inicio);
  const f = i < 0 ? -1 : corrido.indexOf(FIM, i + inicio.length);
  return f < 0 ? null : corrido.slice(i + inicio.length, f);
}

const deBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** Quantos backups há no texto: uma nota com o antigo e o novo não pode restaurar o antigo calada. */
export const quantosBackups = (texto) => (String(texto ?? '').replace(/\s+/g, '').match(/PRONTUARIO-BACKUP-[12]:/g) || []).length;

export const backupTemSenha = (texto) => miolo(texto, INICIO_SENHA) !== null;

/** Backup compactado em uma linha de texto, para copiar e colar onde arquivo não funciona (artefato do Claude). */
export async function backupEmTexto(estado, senha = '') {
  const json = new TextEncoder().encode(JSON.stringify(estadoParaBackup(estado)));
  const compacto = await transformar(json, new CompressionStream('gzip'));
  if (!senha) return `${INICIO}${paraBase64(compacto)}${FIM}`;
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveDaSenha(senha, sal), compacto));
  const tudo = new Uint8Array(28 + cifrado.length);
  tudo.set(sal);
  tudo.set(iv, 16);
  tudo.set(cifrado, 28);
  return `${INICIO_SENHA}${paraBase64(tudo)}${FIM}`;
}

/** Lê o texto do backup (ou o JSON do arquivo). Retorna o estado migrado ou null se não for um backup inteiro (ou a senha não servir). */
export async function lerBackupTexto(texto, senha = '') {
  const t = String(texto ?? '');
  try {
    let dados;
    const cifrado = miolo(t, INICIO_SENHA);
    const aberto = cifrado === null ? miolo(t, INICIO) : null;
    if (cifrado !== null || aberto !== null) {
      let bytes = deBase64(cifrado ?? aberto);
      if (cifrado !== null)
        bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(16, 28) }, await chaveDaSenha(senha, bytes.slice(0, 16)), bytes.slice(28)));
      dados = JSON.parse(new TextDecoder().decode(await transformar(bytes, new DecompressionStream('gzip'))));
    } else {
      dados = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    }
    if (!Array.isArray(dados?.pacientes)) return null;
    const estado = migrar(dados);
    if (Number.isFinite(Date.parse(dados.geradoEm))) estado.geradoEm = dados.geradoEm;
    if (dados.arquivo === true) estado.arquivo = true;
    return estado;
  } catch {
    return null;
  }
}

/* ------------------ Arquivo de altas antigas (libera espaço) ------------------ */

/** Pacientes de alta há `dias` dias ou mais. */
export function altasAntigas(estado, dias, hoje = hojeISO()) {
  return estado.pacientes.filter((p) => p.status === 'alta' && p.altaEm && diasEntre(hojeISO(new Date(p.altaEm)), hoje) >= dias);
}

const soDe = (estado, ids) => ({
  pacientes: estado.pacientes.filter((p) => ids.includes(p.id)),
  historico: estado.historico.filter((h) => ids.includes(h.pacienteId)),
});

/** Parte do espaço do navegador que esses pacientes ocupam (caracteres). */
export const tamanhoDe = (estado, ids) => JSON.stringify(soDe(estado, ids)).length;

/** Arquivo só com esses pacientes. Ao importar, eles são somados aos atuais, sem substituir nada. */
export async function arquivoEmTexto(estado, ids, senha = '') {
  const parte = { versao: estado.versao, ...soDe(estado, ids), arquivo: true };
  return senha ? backupEmTexto(parte, senha) : JSON.stringify(estadoParaBackup(parte), null, 2);
}

export function removerArquivados(estado, ids) {
  for (const id of ids) excluirDefinitivo(estado, id);
}

/** Soma os pacientes do arquivo que não estão aqui. Devolve quantos entraram. */
export function juntarArquivo(estado, arquivo) {
  const daqui = new Set(estado.pacientes.map((p) => p.id));
  const novos = arquivo.pacientes.filter((p) => !daqui.has(p.id));
  const ids = new Set(novos.map((p) => p.id));
  estado.pacientes.push(...novos);
  estado.historico.push(...arquivo.historico.filter((h) => ids.has(h.pacienteId)));
  return novos.length;
}
