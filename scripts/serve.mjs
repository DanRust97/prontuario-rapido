// Servidor estático mínimo (sem dependências). Uso: node scripts/serve.mjs [porta] [--host 0.0.0.0]
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export function criarServidor() {
  return createServer((req, res) => {
    let caminho;
    try {
      caminho = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (caminho.endsWith('/')) caminho += 'index.html';
    const arquivo = normalize(join(RAIZ, caminho));
    // Bloqueia "../" para fora da pasta do app.
    if (arquivo !== RAIZ && !arquivo.startsWith(RAIZ + sep)) {
      res.writeHead(403).end();
      return;
    }
    let info;
    try {
      info = statSync(arquivo);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Não encontrado');
      return;
    }
    if (!info.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'content-type': TIPOS[extname(arquivo).toLowerCase()] || 'application/octet-stream',
      'content-length': info.size,
      'cache-control': 'no-cache',
    });
    createReadStream(arquivo).pipe(res);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const iHost = args.indexOf('--host');
  const host = iHost >= 0 ? args[iHost + 1] : '127.0.0.1';
  const porta = Number(args.find((a) => /^\d+$/.test(a))) || 8080;
  criarServidor().listen(porta, host, () => {
    console.log(`Prontuário rápido em http://${host === '0.0.0.0' ? 'localhost' : host}:${porta}/`);
    if (host === '0.0.0.0') {
      for (const ifs of Object.values(networkInterfaces())) {
        for (const i of ifs || []) {
          if (i.family === 'IPv4' && !i.internal) console.log(`No celular (mesmo Wi-Fi): http://${i.address}:${porta}/`);
        }
      }
    }
    console.log('Ctrl+C para parar.');
  });
}
