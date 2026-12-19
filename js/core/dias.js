import { CAMPOS_EVOLUCAO_SALVOS, entradaEvolucao, montarEvolucao, rascunhoEvolucao } from './evolucao.js';
import { prescricaoPre, textoPrescricao } from './prescricao.js';
import { adicionarHistorico } from './store.js';
import { diasEntre, fmtData, validaISO } from './util.js';

/** Data escolhida para preparar; expira quando o dia real muda e nunca é hoje ou passado. */
export function dataTrabalhoValida(config, hojeReal) {
  const dt = config?.dataTrabalho;
  if (!dt || !validaISO(dt.data) || dt.definidaEm !== hojeReal || dt.data <= hojeReal) return null;
  return dt.data;
}

export function rotuloDia(dia, hojeReal) {
  return ['hoje', 'amanhã', 'depois de amanhã'][diasEntre(hojeReal, dia)] ?? fmtData(dia).slice(0, 5);
}

function evolucaoSalva(estado, pacienteId, dia) {
  const h = estado.historico.find((x) => x.pacienteId === pacienteId && x.tipo === 'evolucao' && x.dia === dia);
  if (!h) return null;
  const meta = h.meta || {};
  const campos = CAMPOS_EVOLUCAO_SALVOS.filter((c) => meta[c] !== undefined).map((c) => [c, structuredClone(meta[c])]);
  return { ...Object.fromEntries(campos), dia, texto: h.texto || '' };
}

/**
 * Deixa p.evolucao e p.prescricao como os rascunhos de `dia`, guardando os de outros dias em
 * p.rascunhos. Devolve true se algo mudou (para a UI gravar).
 */
export function abrirDia(estado, p, dia, hojeReal) {
  let mudou = false;
  if (!p.rascunhos?.evolucao || !p.rascunhos?.prescricao) {
    p.rascunhos = { ...p.rascunhos, evolucao: { ...p.rascunhos?.evolucao }, prescricao: { ...p.rascunhos?.prescricao } };
    mudou = true;
  }
  const { evolucao: evs, prescricao: rxs, aberto } = p.rascunhos;

  if (p.evolucao?.dia !== dia) {
    const atual = p.evolucao;
    if (atual?.dia && atual.dia >= hojeReal) evs[atual.dia] = atual;
    else if (atual?.mexido && !estado.historico.some((h) => h.pacienteId === p.id && h.tipo === 'evolucao' && h.dia === atual.dia)) {
      // O dia virou com a evolução escrita e não salva: guarda no histórico em vez de descartar.
      adicionarHistorico(estado, { ...entradaEvolucao(p, atual), titulo: 'Evolução (rascunho não salvo)' });
    }
    const novo = evs[dia] ?? evolucaoSalva(estado, p.id, dia);
    delete evs[dia];
    if (atual || novo) mudou = true;
    p.evolucao = novo;
  }

  const rx = p.prescricao;
  if (rx) {
    // Pré/Pós-op, pacote, favorita e "Repetir" trocam o objeto inteiro: vale o dia que estava aberto.
    const dono = aberto ?? rx.dia ?? hojeReal;
    if (rx.dia !== dono) {
      rx.dia = dono;
      mudou = true;
    }
    if (rx.dia !== dia) {
      rxs[rx.dia] = rx;
      let novo = rxs[dia];
      if (!novo) {
        const dias = Object.keys(rxs).sort();
        const base = rxs[dias.filter((d) => d < dia).at(-1) ?? dias.find((d) => d > dia)];
        novo = { ...structuredClone(base), dia, lancados: { dia, itens: {} } };
      }
      delete rxs[dia];
      p.prescricao = novo;
      mudou = true;
    }
  }

  for (const gaveta of [evs, rxs]) {
    for (const d of Object.keys(gaveta)) {
      if (d < hojeReal) {
        delete gaveta[d];
        mudou = true;
      }
    }
  }
  if (aberto !== dia) {
    p.rascunhos.aberto = dia;
    mudou = true;
  }
  return mudou;
}

/** Evolução + prescrição do dia, prontas para colar no Tasy ("Copiar tudo"), já com os rascunhos daquele dia. */
export function textoDoDia(estado, p, dia, hojeReal) {
  const mudou = abrirDia(estado, p, dia, hojeReal);
  const ev = p.evolucao?.dia === dia ? p.evolucao : rascunhoEvolucao(dia, p);
  const evolucao = ev.texto || montarEvolucao(p, ev, { hoje: dia, uti: ev.incluirUti ? ev.uti : null });
  return { texto: `${evolucao}\n\n${textoPrescricao(p, p.prescricao || prescricaoPre(), dia)}`, mudou };
}
