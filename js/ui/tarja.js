import { ErroIA, abrirImagem } from '../ai.js';
import { botao, h, modal, toast } from './dom.js';

/** Mesmo tamanho que vai para a IA: a tarja é pintada na imagem final. */
const MAX_LADO = 2048;
/** Meia altura mínima da tarja, em pixels da tela: um risco fino do dedo já cobre a linha do nome. */
const MARGEM = 9;

/**
 * Mostra a foto para o médico passar o dedo sobre o nome. Devolve um arquivo novo, com a tarja pintada
 * por cima (a foto original nunca segue adiante), ou null se desistir ou se a imagem não abrir.
 */
export async function tarjarFoto(arquivo, { titulo = 'Cubra o nome do paciente' } = {}) {
  let img;
  try {
    img = await abrirImagem(arquivo);
  } catch (e) {
    toast(e instanceof ErroIA ? e.message : 'Não consegui abrir esta imagem.', 'erro', 6000);
    return null;
  }
  const escala = Math.min(1, MAX_LADO / Math.max(img.largura, img.altura));
  const tela = h('canvas', { class: 'tarja-tela', id: 'tarja-tela', role: 'img', 'aria-label': 'Foto: passe o dedo sobre o nome do paciente' });
  tela.width = Math.max(1, Math.round(img.largura * escala));
  tela.height = Math.max(1, Math.round(img.altura * escala));
  const ctx = tela.getContext('2d');

  const tarjas = [];
  let atual = null;
  let semNomeNaFoto = false;
  let dlgRef = null;
  const aviso = h('p', { class: 'dica tarja-aviso', 'aria-live': 'polite' });
  const avisar = (falta) => {
    aviso.classList.toggle('erro', falta);
    aviso.textContent = falta
      ? 'Passe o dedo sobre o nome primeiro. Se ele não está na foto, toque em "O nome não aparece".'
      : 'Passe o dedo sobre o nome (e outros dados que identifiquem). A foto só vai para a IA com a tarja preta.';
  };
  avisar(false);
  const desfazer = botao('Desfazer tarja', { icone: 'restaurar', classe: 'pequeno', id: 'tarja-desfazer', onClick: () => (tarjas.pop(), desenhar()) });

  const desenhar = () => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, tela.width, tela.height);
    ctx.drawImage(img.fonte, 0, 0, tela.width, tela.height);
    ctx.fillStyle = '#000000';
    for (const t of atual ? [...tarjas, atual] : tarjas) ctx.fillRect(t.x1, t.y1, t.x2 - t.x1, t.y2 - t.y1);
    desfazer.disabled = !tarjas.length;
  };

  const estender = (e) => {
    const r = tela.getBoundingClientRect();
    const fx = tela.width / r.width;
    const fy = tela.height / r.height;
    const x = (e.clientX - r.left) * fx;
    const y = (e.clientY - r.top) * fy;
    atual ??= { id: e.pointerId, x1: x, y1: y, x2: x, y2: y };
    atual.x1 = Math.min(atual.x1, x - MARGEM * fx);
    atual.y1 = Math.min(atual.y1, y - MARGEM * fy);
    atual.x2 = Math.max(atual.x2, x + MARGEM * fx);
    atual.y2 = Math.max(atual.y2, y + MARGEM * fy);
    desenhar();
  };
  tela.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button) return;
    e.preventDefault();
    try {
      tela.setPointerCapture(e.pointerId);
    } catch {
      // Sem captura o traço só termina na borda da foto.
    }
    estender(e);
  });
  tela.addEventListener('pointermove', (e) => atual?.id === e.pointerId && estender(e));
  tela.addEventListener('pointerup', (e) => {
    if (atual?.id !== e.pointerId) return;
    tarjas.push(atual);
    atual = null;
    avisar(false);
    desenhar();
  });
  // Dois dedos (ampliar a foto) cancelam o traço.
  tela.addEventListener('pointercancel', () => {
    atual = null;
    desenhar();
  });
  desenhar();

  const ok = await modal({
    titulo,
    corpo: h(
      'div',
      { class: 'pilha' },
      aviso,
      h('div', { class: 'tarja-moldura' }, tela),
      h(
        'div',
        { class: 'acoes' },
        desfazer,
        botao('O nome não aparece', {
          classe: 'pequeno',
          id: 'tarja-sem-nome',
          onClick: () => {
            semNomeNaFoto = true;
            dlgRef?.close();
          },
        }),
      ),
    ),
    acoes: [
      { rotulo: 'Cancelar foto', valor: false },
      {
        rotulo: 'Usar com a tarja',
        valor: true,
        classe: 'primario',
        submit: true,
        validar: () => {
          if (tarjas.length) return true;
          avisar(true);
          return false;
        },
      },
    ],
    aoAbrir: (d) => {
      dlgRef = d;
    },
  });
  atual = null;
  desenhar();
  img.fechar();
  if (!ok && !semNomeNaFoto) return null;
  const blob = await new Promise((r) => tela.toBlob(r, 'image/jpeg', 0.92));
  if (!blob) {
    toast('Não consegui preparar a foto com a tarja. Tente um print menor.', 'erro', 6000);
    return null;
  }
  return new File([blob], 'foto.jpg', { type: 'image/jpeg' });
}

/** Uma foto de cada vez; as canceladas ficam de fora. */
export async function tarjarFotos(arquivos, aoPronta, titulo = 'Cubra o nome do paciente') {
  const n = arquivos.length;
  for (const [i, f] of arquivos.entries()) {
    const pronta = await tarjarFoto(f, { titulo: n > 1 ? `${titulo} (foto ${i + 1} de ${n})` : titulo });
    if (pronta) aoPronta(pronta);
  }
}
