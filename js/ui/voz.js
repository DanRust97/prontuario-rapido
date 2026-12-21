import { claude } from '../claude.js';
import { h, icone, toast } from './dom.js';

const Reconhecimento = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

/** Dentro do Claude o reconhecimento do navegador é bloqueado: vale o ditado do próprio Claude. */
export const vozSuportada = () => Boolean(claude.dentro ? claude.dictation : Reconhecimento);

let ativo = null;

/** Para o ditado ao trocar de tela, para a fala não cair no campo do paciente anterior. */
export function pararDitado() {
  ativo?.stop();
}

/** Há ditado em curso? */
export const ditando = () => Boolean(ativo);

function acrescentar(alvo, fala, aoMudar) {
  const novo = fala.trim();
  if (!novo) return;
  const atual = alvo.value.trimEnd();
  alvo.value = atual ? `${atual} ${novo}` : novo.charAt(0).toUpperCase() + novo.slice(1);
  aoMudar?.(alvo.value);
}

const ERROS_DITADO = {
  not_granted: 'O microfone não foi autorizado. Libere em Permissões, no menu do artefato.',
  unavailable: 'O ditado não está disponível aqui.',
  rate_limited: 'O ditado está ocupado. Tente em instantes.',
};

let escutando = false;
/** Um só microfone para o app: as falas vão para o campo que pediu. */
function ditarComClaude(alvo, aoMudar, marcar) {
  const d = claude.dictation;
  if (!escutando) {
    escutando = true;
    d.onFinal(({ text }) => ativo?.receber?.(text));
    d.onState(({ state }) => state === 'idle' && ativo?.fim?.());
  }
  const meu = {
    stop: () => d.stop().catch(() => {}),
    receber: (t) => acrescentar(alvo, t, aoMudar),
    fim: () => {
      if (ativo === meu) ativo = null;
      marcar(false);
    },
  };
  ativo = meu;
  marcar(true);
  d.start({ language: 'pt-BR' }).catch((e) => {
    meu.fim();
    if (!['stopped', 'dismissed'].includes(e?.code)) toast(ERROS_DITADO[e?.code] || 'O ditado falhou. Tente de novo.', 'erro', 5000);
  });
}

/** Botão "Ditar" que acrescenta a fala transcrita ao campo de texto (pt-BR). */
export function botaoDitado(alvo, aoMudar) {
  const suportada = vozSuportada();
  const btn = h(
    'button',
    {
      type: 'button',
      class: 'btn pequeno',
      disabled: !suportada,
      title: suportada ? 'Ditar por voz' : 'Ditado por voz não é suportado neste navegador',
      'aria-pressed': 'false',
    },
    icone('microfone'),
    h('span', null, 'Ditar'),
  );
  if (!suportada) return btn;
  const marcar = (ligado) => {
    btn.setAttribute('aria-pressed', String(ligado));
    btn.querySelector('span:not(.ico)').textContent = ligado ? 'Parar' : 'Ditar';
  };

  btn.addEventListener('click', () => {
    if (ativo) {
      ativo.stop();
      return;
    }
    if (claude.dentro) {
      ditarComClaude(alvo, aoMudar, marcar);
      return;
    }
    const rec = new Reconhecimento();
    rec.lang = 'pt-BR';
    rec.interimResults = false;
    rec.continuous = true;
    rec.onresult = (ev) => {
      let novo = '';
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) if (ev.results[i].isFinal) novo += ev.results[i][0].transcript;
      acrescentar(alvo, novo, aoMudar);
    };
    rec.onerror = (ev) => {
      if (ev.error !== 'aborted' && ev.error !== 'no-speech') toast(`Ditado: ${ev.error}`, 'erro');
    };
    rec.onend = () => {
      ativo = null;
      marcar(false);
    };
    try {
      rec.start();
      ativo = rec;
      marcar(true);
    } catch {
      toast('Não foi possível iniciar o ditado.', 'erro');
    }
  });
  return btn;
}
