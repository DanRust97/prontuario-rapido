import { claude, pdfDeTexto } from '../claude.js';
import { normalizar, paraTasy } from '../core/util.js';
import { svgIcone } from './icones.js';

/** Cria elementos sem innerHTML (dados do paciente nunca viram HTML). */
export function h(tag, props, ...filhos) {
  const el = document.createElement(tag);
  let valor;
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'value') valor = v;
      else if (k === 'checked') el.checked = Boolean(v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  anexar(el, filhos);
  if (valor !== undefined) el.value = valor;
  return el;
}

export function anexar(el, filhos) {
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || f === false) continue;
    el.append(f instanceof Node ? f : String(f));
  }
  return el;
}

export function icone(nome, classe = '') {
  const s = document.createElement('span');
  s.className = `ico ${classe}`.trim();
  s.innerHTML = svgIcone(nome);
  return s;
}

export function botao(rotulo, { icone: ic, onClick, classe = '', titulo, tipo = 'button', ...resto } = {}) {
  return h(
    'button',
    { type: tipo, class: `btn ${classe}`.trim(), title: titulo, onclick: onClick, ...resto },
    ic ? icone(ic) : null,
    rotulo ? h('span', null, rotulo) : null,
  );
}

export function campo(rotulo, controle, { dica, classe = '' } = {}) {
  return h('label', { class: `campo ${classe}`.trim() }, h('span', null, rotulo), controle, dica ? h('small', { class: 'dica' }, dica) : null);
}

/** Grupo de botões de escolha (um toque). */
export function escolhas(opcoes, atual, aoEscolher, { rotulo } = {}) {
  return h(
    'div',
    { class: 'opcoes', role: 'group', 'aria-label': rotulo },
    opcoes.map((o) => {
      const id = typeof o === 'object' ? o.id : o;
      const texto = typeof o === 'object' ? o.rotulo : String(o);
      return h(
        'button',
        { type: 'button', class: 'opcao', 'aria-pressed': String(String(atual) === String(id)), onclick: () => aoEscolher(id) },
        texto,
      );
    }),
  );
}

export function limpar(el) {
  el.replaceChildren();
  return el;
}

export function debounce(fn, ms = 300) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

export function toast(msg, tipo = 'ok', ms = 2600) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const el = h('div', { class: `toast ${tipo}` }, msg);
  // Ações em sequência não podem empilhar avisos por cima do conteúdo.
  while (host.children.length >= 3) host.firstElementChild.remove();
  host.append(el);
  setTimeout(() => el.remove(), ms);
}

/** Copia texto já limpo para o Tasy. Fallback para http em rede local (sem clipboard API). */
export async function copiar(texto, { aviso = 'Copiado', bruto = false } = {}) {
  const limpo = bruto ? texto : paraTasy(texto, { markdown: false });
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(limpo);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    const focoAntes = document.activeElement;
    const ta = h('textarea', { readonly: true, style: { position: 'fixed', top: '-1000px', opacity: '0' } });
    ta.value = limpo;
    // Com uma janela aberta, o que está fora dela não pode ser selecionado: o campo entra na janela de cima.
    ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(ta);
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(0, limpo.length);
    // execCommand pode responder true sem copiar nada: só vale se o texto foi mesmo entregue.
    let entregue = false;
    const aoCopiar = (e) => {
      if (!e.clipboardData) return;
      e.clipboardData.setData('text/plain', limpo);
      e.preventDefault();
      entregue = true;
    };
    document.addEventListener('copy', aoCopiar, { capture: true, once: true });
    try {
      ok = document.execCommand('copy') && entregue;
    } catch {
      ok = false;
    }
    document.removeEventListener('copy', aoCopiar, { capture: true });
    ta.remove();
    focoAntes?.focus?.({ preventScroll: true });
  }
  toast(ok ? aviso : 'Não foi possível copiar. Selecione e copie manualmente.', ok ? 'ok' : 'erro');
  return ok;
}

/** Abre um <dialog> modal. Retorna Promise com o valor do botão escolhido (ou null). */
export function modal({ titulo, corpo, acoes = [{ rotulo: 'Fechar', valor: null }], aoAbrir, largura } = {}) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'modal', style: largura ? { width: largura } : null });
    const form = h('form', { method: 'dialog' });
    const rodape = h(
      'footer',
      null,
      acoes.map((a) =>
        h(
          'button',
          {
            type: a.submit ? 'submit' : 'button',
            class: `btn ${a.classe || ''}`.trim(),
            onclick: a.submit
              ? null
              : () => {
                  dlg.close();
                  resolve(a.valor ?? null);
                },
          },
          a.rotulo,
        ),
      ),
    );
    const enviar = acoes.find((a) => a.submit);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (enviar?.validar && !enviar.validar()) return;
      dlg.close();
      resolve(enviar ? enviar.valor : null);
    });
    anexar(form, [h('header', null, h('h2', null, titulo)), h('div', { class: 'corpo' }, corpo), rodape]);
    dlg.append(form);
    dlg.addEventListener('cancel', () => resolve(null));
    // Fechado por fora (restaurar backup, outra aba): quem esperava a resposta recebe null.
    dlg.addEventListener('close', () => {
      resolve(null);
      setTimeout(() => dlg.remove(), 0);
    });
    document.body.append(dlg);
    dlg.showModal();
    aoAbrir?.(dlg);
  });
}

export async function confirmar({ titulo = 'Confirmar', texto, ok = 'Confirmar', perigo = false }) {
  const r = await modal({
    titulo,
    corpo: h('p', null, texto),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      { rotulo: ok, valor: true, classe: perigo ? 'vermelho' : 'primario' },
    ],
  });
  return r === true;
}

/** Dentro do Claude: oferece o arquivo para salvar. Devolve true só se foi mesmo salvo. */
export async function salvarNoClaude(filename, data) {
  if (!claude.downloads) {
    toast('Aqui o Claude não deixa salvar arquivos. Use Copiar, ou abra pelo navegador no computador.', 'erro', 6000);
    return false;
  }
  try {
    await claude.downloads.save({ filename, data });
    return true;
  } catch (e) {
    toast(e?.code === 'declined' ? 'Arquivo não salvo.' : 'Não consegui salvar o arquivo aqui. Use Copiar.', 'erro', 5000);
    return false;
  }
}

/** Imprime um texto num iframe oculto (receitas, encaminhamentos). Dentro do Claude, onde imprimir é bloqueado, gera um PDF. */
export async function imprimir(titulo, texto) {
  if (claude.dentro) {
    const nome = normalizar(titulo).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'documento';
    if (await salvarNoClaude(`${nome}.pdf`, pdfDeTexto(paraTasy(texto, { markdown: false })))) toast('PDF pronto: abra o arquivo e imprima.', 'ok', 5000);
    return;
  }
  const ifr = h('iframe', { title: 'impressão', style: { position: 'fixed', width: '0', height: '0', border: '0', right: '0', bottom: '0' } });
  document.body.append(ifr);
  const doc = ifr.contentDocument;
  doc.open();
  doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title></title></head><body></body></html>');
  doc.close();
  doc.title = titulo;
  const st = doc.createElement('style');
  st.textContent = 'body{margin:18mm;font:12pt/1.45 Consolas,"Liberation Mono",monospace;} pre{white-space:pre-wrap;margin:0}';
  doc.head.append(st);
  const pre = doc.createElement('pre');
  pre.textContent = paraTasy(texto, { markdown: false });
  doc.body.append(pre);
  setTimeout(() => {
    ifr.contentWindow.focus();
    ifr.contentWindow.print();
    // No celular print() não espera a impressão: tirar o iframe cedo deixaria a folha em branco.
    setTimeout(() => ifr.remove(), 120000);
  }, 50);
}

export function autoAltura(ta) {
  const ajustar = () => {
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight + 4, window.innerHeight * 0.7)}px`;
  };
  ta.addEventListener('input', ajustar);
  requestAnimationFrame(ajustar);
  return ta;
}

/** Executa uma ação assíncrona marcando o botão como ocupado. */
export async function ocupado(btn, fn) {
  if (btn?.getAttribute('aria-busy') === 'true') return undefined;
  btn?.setAttribute('aria-busy', 'true');
  const span = btn?.querySelector('span:not(.ico)');
  const original = span?.textContent;
  if (span) span.textContent = 'Aguarde…';
  try {
    return await fn();
  } finally {
    btn?.removeAttribute('aria-busy');
    if (span) span.textContent = original;
  }
}

/** Menu suspenso "Mais" (ou ⋯): guarda ações pouco usadas fora da vista. */
export function menuMais(itens, { rotulo = 'Mais', icone: ic = 'pontos', titulo = 'Mais opções', id } = {}) {
  const lista = itens.filter(Boolean);
  if (!lista.length) return null;
  const det = h('details', { class: 'menu-mais', id });
  const sum = h('summary', { class: `btn pequeno${rotulo ? '' : ' icone fantasma'}`, title: titulo, 'aria-label': titulo }, icone(ic), rotulo ? h('span', null, rotulo) : null);
  const painel = h('div', { class: 'menu-mais-painel', role: 'menu' }, lista);
  painel.addEventListener('click', (e) => {
    if (e.target.closest('button')) setTimeout(() => (det.open = false), 0);
  });
  det.append(sum, painel);
  return det;
}
document.addEventListener('click', (e) => {
  for (const d of document.querySelectorAll('details.menu-mais[open]')) if (!d.contains(e.target)) d.open = false;
});
