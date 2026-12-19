// Carimba no sw.js a lista de arquivos do app e uma versão calculada do conteúdo deles.
// Rode antes de publicar (npm run build:claude já chama). Sem carimbo novo, os celulares não recebem a atualização.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));

function listar(rel) {
  return readdirSync(join(RAIZ, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listar(`${rel}/${e.name}`) : [`${rel}/${e.name}`]));
}

export function calcularCarimbo() {
  const arquivos = ['index.html', 'manifest.webmanifest', ...['css', 'fonts', 'icons', 'js'].flatMap(listar)]
    .filter((f) => /\.(html|webmanifest|css|js|svg|png|woff2)$/.test(f))
    .sort();
  const hash = createHash('sha256');
  for (const f of arquivos) {
    const bytes = readFileSync(join(RAIZ, f));
    // Git troca LF por CRLF no Windows: a versão não pode depender disso.
    hash.update(f).update(/\.(png|woff2)$/.test(f) ? bytes : bytes.toString('utf8').replace(/\r\n/g, '\n'));
  }
  return { versao: hash.digest('hex').slice(0, 12), arquivos };
}

export function carimbar(fonte, { versao, arquivos } = calcularCarimbo()) {
  return fonte
    .replace(/const VERSAO = '[^']*';/, `const VERSAO = '${versao}';`)
    .replace(/const ARQUIVOS = \[[^\]]*\];/, `const ARQUIVOS = [\n${arquivos.map((a) => `  '${a}',`).join('\n')}\n];`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sw = join(RAIZ, 'sw.js');
  const carimbo = calcularCarimbo();
  writeFileSync(sw, carimbar(readFileSync(sw, 'utf8').replace(/\r\n/g, '\n'), carimbo), 'utf8');
  console.log(`sw.js: versão ${carimbo.versao}, ${carimbo.arquivos.length} arquivos.`);
}
