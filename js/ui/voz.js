import { h, icone, toast } from './dom.js';

const Reconhecimento = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export const vozSuportada = Boolean(Reconhecimento);

let ativo = null;

/** Para o ditado ao trocar de tela, para a fala não cair no campo do paciente anterior. */
export function pararDitado() {
  ativo?.stop();
}

/** Botão "Ditar" que acrescenta a fala transcrita ao campo de texto (pt-BR). */
export function botaoDitado(alvo, aoMudar) {
  const btn = h(
    'button',
    {
      type: 'button',
      class: 'btn pequeno',
      disabled: !vozSuportada,
      title: vozSuportada ? 'Ditar por voz' : 'Ditado por voz não é suportado neste navegador',
      'aria-pressed': 'false',
    },
    icone('microfone'),
    h('span', null, 'Ditar'),
  );
  if (!vozSuportada) return btn;

  btn.addEventListener('click', () => {
    if (ativo) {
      ativo.stop();
      return;
    }
    const rec = new Reconhecimento();
    rec.lang = 'pt-BR';
    rec.interimResults = false;
    rec.continuous = true;
    rec.onresult = (ev) => {
      let novo = '';
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) if (ev.results[i].isFinal) novo += ev.results[i][0].transcript;
      novo = novo.trim();
      if (!novo) return;
      const atual = alvo.value.trimEnd();
      alvo.value = atual ? `${atual} ${novo}` : novo.charAt(0).toUpperCase() + novo.slice(1);
      aoMudar?.(alvo.value);
    };
    rec.onerror = (ev) => {
      if (ev.error !== 'aborted' && ev.error !== 'no-speech') toast(`Ditado: ${ev.error}`, 'erro');
    };
    rec.onend = () => {
      ativo = null;
      btn.setAttribute('aria-pressed', 'false');
      btn.querySelector('span').textContent = 'Ditar';
    };
    try {
      rec.start();
      ativo = rec;
      btn.setAttribute('aria-pressed', 'true');
      btn.querySelector('span').textContent = 'Parar';
    } catch {
      toast('Não foi possível iniciar o ditado.', 'erro');
    }
  });
  return btn;
}
