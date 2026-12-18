import { migrar } from './store.js';

const INICIO = 'PRONTUARIO-BACKUP-1:';
const FIM = ':FIM';

async function transformar(bytes, fluxo) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(fluxo)).arrayBuffer());
}

function paraBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Backup compactado em uma linha de texto, para copiar e colar onde arquivo não funciona (artefato do Claude). */
export async function backupEmTexto(estado) {
  const json = new TextEncoder().encode(JSON.stringify(estado));
  return `${INICIO}${paraBase64(await transformar(json, new CompressionStream('gzip')))}${FIM}`;
}

/** Lê o texto do backup (ou o JSON do arquivo). Retorna o estado migrado ou null se não for um backup inteiro. */
export async function lerBackupTexto(texto) {
  const t = String(texto ?? '');
  try {
    let dados;
    // Apps de mensagem quebram linhas longas: fora do JSON, espaço nunca faz parte do backup.
    const corrido = t.replace(/\s+/g, '');
    const i = corrido.indexOf(INICIO);
    if (i >= 0) {
      const f = corrido.indexOf(FIM, i + INICIO.length);
      if (f < 0) return null;
      const bytes = Uint8Array.from(atob(corrido.slice(i + INICIO.length, f)), (c) => c.charCodeAt(0));
      dados = JSON.parse(new TextDecoder().decode(await transformar(bytes, new DecompressionStream('gzip'))));
    } else {
      dados = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    }
    return Array.isArray(dados?.pacientes) ? migrar(dados) : null;
  } catch {
    return null;
  }
}
