// Gera um único arquivo HTML autônomo (prontuario-rapido-claude.html) para colar em
// Projetos / Artefatos do Claude, sem dependências externas nem servidor.
// Também grava uma cópia idêntica em .prompt.txt, para enviar ao Claude como texto.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SAIDA = join(RAIZ, 'prontuario-rapido-claude.html');
const SAIDA_TXT = join(RAIZ, 'prontuario-rapido-claude.prompt.txt');

function embutirArquivoDataURI(rel, mime) {
  const b64 = readFileSync(join(RAIZ, rel)).toString('base64');
  return `data:${mime};base64,${b64}`;
}

const ordem = [];
const visitados = new Set();

function coletar(relPosix) {
  if (visitados.has(relPosix)) return;
  visitados.add(relPosix);
  const src = readFileSync(join(RAIZ, relPosix), 'utf8');
  for (const m of src.matchAll(/^import\s+[\s\S]*?from\s+['"](\.{1,2}\/[^'"]+)['"];?/gm)) {
    const dep = posix.normalize(posix.join(posix.dirname(relPosix), m[1]));
    coletar(dep);
  }
  ordem.push(relPosix);
}

coletar('js/main.js');

function transformarModulo(relPosix, logoDataUri) {
  let src = readFileSync(join(RAIZ, relPosix), 'utf8').replace(/\r\n?/g, '\n');
  const exportados = [];

  src = src.replace(/^import\s+\{([\s\S]*?)\}\s+from\s+['"](\.{1,2}\/[^'"]+)['"];?\n?/gm, (_, lista, cam) => {
    const dep = posix.normalize(posix.join(posix.dirname(relPosix), cam));
    const itens = lista
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.replace(/\s+as\s+/g, ': '))
      .join(', ');
    return `const { ${itens} } = __req('${dep}');\n`;
  });

  src = src.replace(/^export\s+const\s+([A-Za-z_$][\w$]*)\s*=/gm, (_, nome) => {
    exportados.push(nome);
    return `const ${nome} = __exp.${nome} =`;
  });
  src = src.replace(/^export\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)/gm, (_, asy = '', nome) => {
    exportados.push(nome);
    return `${asy}function ${nome}`;
  });
  src = src.replace(/^export\s+class\s+([A-Za-z_$][\w$]*)/gm, (_, nome) => {
    exportados.push(nome);
    return `class ${nome}`;
  });

  if (relPosix === 'js/main.js') {
    src = src.replaceAll("'icons/logo.svg'", JSON.stringify(logoDataUri));
  }

  // Evita que "</script>" dentro de strings literais feche a tag <script> do HTML.
  src = src.replace(/<\/script>/gi, '<\\/script>');

  const bind = exportados.map((n) => `__exp.${n} = ${n};`).join(' ');
  return `__def('${relPosix}', (__exp, __req) => {\n${src}\n${bind}\n});`;
}

const logoDataUri = embutirArquivoDataURI('icons/logo.svg', 'image/svg+xml');
const fontLatin = embutirArquivoDataURI('fonts/quicksand-latin.woff2', 'font/woff2');
const fontExt = embutirArquivoDataURI('fonts/quicksand-latin-ext.woff2', 'font/woff2');

let css = readFileSync(join(RAIZ, 'css', 'app.css'), 'utf8')
  .replace(/\r\n?/g, '\n')
  .replace("url('../fonts/quicksand-latin.woff2')", `url('${fontLatin}')`)
  .replace("url('../fonts/quicksand-latin-ext.woff2')", `url('${fontExt}')`)
  .replace(/<\/style>/gi, '<\\/style>');

const jsBundle = [
  'window.__PRONTUARIO_BUNDLE__ = true;',
  'const __mods = Object.create(null);',
  'function __def(id, fn) { const exp = {}; fn(exp, (dep) => __mods[dep]); __mods[id] = exp; }',
  ...ordem.map((m) => transformarModulo(m, logoDataUri)),
].join('\n\n');

// Valida a sintaxe do JS gerado antes de escrever o HTML final.
const tmpJs = join(tmpdir(), `pr-claude-check-${Date.now()}.js`);
writeFileSync(tmpJs, jsBundle, 'utf8');
try {
  execFileSync(process.execPath, ['--check', tmpJs], { stdio: 'pipe' });
} finally {
  unlinkSync(tmpJs);
}

let html = readFileSync(join(RAIZ, 'index.html'), 'utf8').replace(/\r\n?/g, '\n');
html = html
  .replace(/<link rel="manifest"[^>]*>\n?/i, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>\n?/i, '')
  .replace(/<link rel="preload"[^>]*>\n?/i, '')
  .replace(/href="icons\/logo\.svg"/g, `href="${logoDataUri}"`)
  .replace(/(<title>[^<]*<\/title>)/, (t) => `${t}\n    <meta name="claude:search" content="Aplicativo de cirurgia geral para montar evolução, prescrição, receitas, encaminhamentos, altas e descrição de procedimentos em textos prontos para colar no Tasy. Guarda a lista de pacientes, o histórico por dia e a lista do plantão na conta de quem usa." />`)
  .replace(/<link rel="stylesheet" href="css\/app\.css" \/>/, () => `<style>\n${css}\n</style>`)
  .replace(/<script type="module" src="js\/main\.js"><\/script>/, () => `<script>\n${jsBundle}\n</script>`);

writeFileSync(SAIDA, html, 'utf8');
writeFileSync(SAIDA_TXT, html, 'utf8');
console.log(`Bundle gerado: ${SAIDA} + .prompt.txt (${ordem.length} módulos, ${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`);
