// Verifica a sintaxe de todos os módulos JS do app (node --check) e imports relativos quebrados.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const pastas = ['js', 'scripts', 'tests'];
const arquivos = [join(RAIZ, 'sw.js')];
const andar = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) andar(p);
    else if (/\.(m?js)$/.test(e.name)) arquivos.push(p);
  }
};
for (const p of pastas) andar(join(RAIZ, p));

let erros = 0;
for (const f of arquivos) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    erros += 1;
    console.error(`ERRO de sintaxe: ${f}\n${e.stderr}`);
  }
  for (const m of readFileSync(f, 'utf8').matchAll(/(?:import|from)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    if (!existsSync(resolve(dirname(f), m[1]))) {
      erros += 1;
      console.error(`Import quebrado em ${f}: ${m[1]}`);
    }
  }
}
console.log(`${arquivos.length} arquivo(s) verificados, ${erros} erro(s).`);
process.exit(erros ? 1 : 0);
