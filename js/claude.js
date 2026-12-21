/**
 * Recursos do Claude quando o app roda como artefato: IA sem chave, ditado e salvar arquivo.
 * Fora do Claude tudo fica null e o app usa os caminhos normais do navegador.
 */
export const claude = { dentro: Boolean(globalThis.claude?.use), sample: null, dictation: null, downloads: null };
const ouvintes = [];
export const aoLigarRecurso = (fn) => ouvintes.push(fn);

if (claude.dentro) {
  for (const nome of ['sample', 'dictation', 'downloads']) {
    Promise.resolve()
      .then(() => globalThis.claude.use(nome))
      .then((r) => {
        if (!r) return;
        claude[nome] = r;
        for (const fn of ouvintes) fn(nome);
      })
      .catch(() => {});
  }
}

/** Texto em PDF A4 (Courier), pronto para imprimir: dentro do Claude a impressão direta é bloqueada. */
export const pdfDeTexto = (texto) => {
  const COLUNAS = 74;
  const LINHAS = 53;
  const trocas = { '≥': '>=', '≤': '<=', '→': '->', '−': '-', '\u202f': ' ', '\t': '    ' };
  const especiais = { '€': 128, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151 };
  const limpo = String(texto ?? '').normalize('NFC').replace(/\r/g, '').replace(/[≥≤→−\u202f\t]/g, (c) => trocas[c]);
  const linhas = [];
  for (const original of limpo.split('\n')) {
    let resto = original.trimEnd();
    while (resto.length > COLUNAS) {
      const corte = resto.lastIndexOf(' ', COLUNAS);
      const n = corte > resto.search(/\S/) ? corte : COLUNAS;
      linhas.push(resto.slice(0, n).trimEnd());
      resto = resto.slice(n).trimStart();
    }
    linhas.push(resto);
  }
  const paginas = [];
  for (let i = 0; i < linhas.length; i += LINHAS) paginas.push(linhas.slice(i, i + LINHAS));
  const cp = (s) =>
    [...s]
      .map((c) => {
        const n = especiais[c] ?? c.codePointAt(0);
        const b = String.fromCharCode(n < 32 || n > 255 || (n >= 127 && n < 160 && !especiais[c]) ? 63 : n);
        return '()\\'.includes(b) ? `\\${b}` : b;
      })
      .join('');
  const objs = [];
  const nPag = Math.max(1, paginas.length);
  objs[1] = '<</Type/Catalog/Pages 2 0 R>>';
  objs[2] = `<</Type/Pages/Count ${nPag}/Kids[${Array.from({ length: nPag }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`;
  objs[3] = '<</Type/Font/Subtype/Type1/BaseFont/Courier/Encoding/WinAnsiEncoding>>';
  for (let i = 0; i < nPag; i++) {
    const s = `BT /F1 11 Tf 14 TL 51 780 Td ${(paginas[i] || []).map((l) => `(${cp(l)}) Tj T*`).join('\n')} ET`;
    objs[4 + i * 2] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`;
    objs[5 + i * 2] = `<</Length ${s.length}>>\nstream\n${s}\nendstream`;
  }
  let pdf = '%PDF-1.4\n';
  const pos = [];
  for (let i = 1; i < objs.length; i++) {
    pos[i] = pdf.length;
    pdf += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length}\n0000000000 65535 f \n${pos.slice(1).map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${objs.length}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(pdf, (c) => c.charCodeAt(0));
};
