import { CAMPOS_EVOLUCAO_SALVOS, acertarFerida, entradaEvolucao, montarEvolucao, rascunhoEvolucao } from './evolucao.js';
import { montarEncaminhamento } from './encaminhamento.js';
import { conteudoPrescricao, diferencasPrescricao, juntarPrescricao, prescricaoPre, textoPrescricao } from './prescricao.js';
import { adicionarHistorico, ultimoDoTipo } from './store.js';
import { canonico, diasEntre, fmtData, hojeISO, somarDias, validaISO } from './util.js';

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

/** Evolução escrita e nunca salva (ou mudada depois de salva) vai para o histórico em vez de sumir. */
function arquivarEvolucao(estado, p, ev, dia = ev?.dia) {
  if (!ev?.mexido || !ev.dia) return;
  const nova = entradaEvolucao(p, ev);
  const campos = (meta) => canonico(Object.fromEntries(CAMPOS_EVOLUCAO_SALVOS.map((c) => [c, meta?.[c]])));
  const salvas = estado.historico.filter((h) => h.pacienteId === p.id && h.tipo === 'evolucao' && h.dia === ev.dia);
  // Compara os campos, não o texto montado: ele muda quando o leito ou a cirurgia mudam no cadastro.
  const jaEsta = salvas.some((h) => String(h.texto || '').trim() === nova.texto || (!ev.texto && campos(h.meta) === campos(nova.meta)));
  if (jaEsta) return;
  adicionarHistorico(estado, { ...nova, dia, titulo: salvas.length ? 'Evolução (alterações não salvas)' : 'Evolução (rascunho não salvo)' });
}

const conteudoRx = (rx) => canonico({ ...rx, dia: undefined, lancados: undefined });

const rxDoDia = (p, dia) => ((p.rascunhos?.aberto ?? p.prescricao?.dia) === dia ? p.prescricao : p.rascunhos?.prescricao?.[dia]);

/**
 * O que mudou no dia de origem depois que `dia` já estava preparado, e que falta em `dia`. null se não falta nada.
 * p.rascunhos.origens[dia] = { dia: de onde veio, rx: como era, final: como terminou (se aquele dia já passou) }.
 */
export function mudancasPara(p, dia) {
  const o = p.rascunhos?.origens?.[dia];
  const alvo = rxDoDia(p, dia);
  const atual = o && (o.final ?? rxDoDia(p, o.dia));
  if (!alvo || !atual) return null;
  const { rx, conflitos } = juntarPrescricao(o.rx, atual, alvo, dia);
  const d = diferencasPrescricao(rx, alvo, dia);
  if (!conflitos.length && !d.adicionados.length && !d.suspensos.length && !d.alterados.length) return null;
  return { dia, origem: o.dia, rx, ...d, conflitos };
}

/** As mudanças em frases curtas, para o aviso e para a pergunta ao copiar. */
export function linhasMudanca(m, hojeReal) {
  return [
    ...m.suspensos.map((x) => `Suspender: ${x}`),
    ...m.adicionados.map((x) => `Incluir: ${x}`),
    ...m.alterados.map((x) => `Trocar: ${x}`),
    ...m.conflitos.map((c) => `Mudou nos dois dias, confira: ${c.item} (${rotuloDia(m.origem, hojeReal)}: ${c.origem}; ${rotuloDia(m.dia, hojeReal)}: ${c.aqui})`),
  ];
}

/** Leva (ou não) para `dia` o que mudou na origem. Decidido, não pergunta de novo. */
export function decidirMudancas(p, dia, levar) {
  const m = mudancasPara(p, dia);
  if (!m) return;
  if (levar) Object.assign(rxDoDia(p, dia), m.rx);
  const o = p.rascunhos.origens[dia];
  if (o.final) delete p.rascunhos.origens[dia];
  else o.rx = conteudoPrescricao(rxDoDia(p, o.dia));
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
  const origens = (p.rascunhos.origens ||= {});

  if (p.evolucao?.dia !== dia) {
    const atual = p.evolucao;
    if (atual?.dia && atual.dia >= hojeReal) evs[atual.dia] = atual;
    else arquivarEvolucao(estado, p, atual);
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
      // Só espiou o dia futuro: não guarda a cópia. Guardada, ela traria de volta o que for suspenso hoje.
      const anterior = rxs[Object.keys(rxs).filter((d) => d < rx.dia).sort().at(-1)];
      const salva = estado.historico.some((h) => h.pacienteId === p.id && h.tipo === 'prescricao' && h.dia === rx.dia);
      if (rx.dia > hojeReal && anterior && !salva && conteudoRx(rx) === conteudoRx(anterior)) delete origens[rx.dia];
      else rxs[rx.dia] = rx;
      let novo = rxs[dia];
      if (!novo) {
        const dias = Object.keys(rxs).sort();
        const antes = dias.filter((d) => d < dia).at(-1);
        const de = antes ?? dias.find((d) => d > dia);
        novo = { ...structuredClone(rxs[de]), dia, lancados: { dia, itens: {} } };
        // Mudança sempre anda para a frente: do dia mais cedo para o já preparado.
        const [cedo, tarde] = antes ? [antes, dia] : [dia, de];
        if (antes || !origens[tarde]) origens[tarde] = { dia: cedo, rx: conteudoPrescricao(novo) };
      }
      delete rxs[dia];
      p.prescricao = novo;
      mudou = true;
    }
  }

  if (aberto !== dia) {
    p.rascunhos.aberto = dia;
    mudou = true;
  }
  for (const d of Object.keys(evs).filter((x) => x < hojeReal)) {
    arquivarEvolucao(estado, p, evs[d]);
    delete evs[d];
    mudou = true;
  }
  // Do mais antigo ao mais novo: o que ficou sem decidir num dia que passou segue para o próximo preparado.
  for (const d of Object.keys(rxs).filter((x) => x < hojeReal).sort()) {
    const final = mudancasPara(p, d)?.rx ?? rxs[d];
    for (const o of Object.values(origens)) if (o.dia === d) o.final = conteudoPrescricao(final);
    delete rxs[d];
    mudou = true;
  }
  for (const d of Object.keys(origens)) if (d < hojeReal || (origens[d].final && !mudancasPara(p, d))) delete origens[d];
  return mudou;
}

/**
 * Começa outra internação do mesmo paciente: data nova, prescrição volta ao pré-operatório (uso contínuo fica)
 * e, se for outro problema, diagnóstico e cirurgia saem do cabeçalho. O que havia vai para o histórico.
 */
export function novaInternacao(estado, p, { dia, outroProblema = false, manterPendencias = false }, hojeReal) {
  const diaAlta = p.altaEm ? hojeISO(new Date(p.altaEm)) : hojeReal;
  // Nunca na data de hoje: senão o paciente apareceria como já evoluído e prescrito.
  const diaAnterior = diaAlta < hojeReal ? diaAlta : somarDias(hojeReal, -1);
  // Antes de trocar diagnóstico e cirurgia: o texto tem de sair com os dados daquela internação.
  if (p.evolucao?.dia < hojeReal) {
    arquivarEvolucao(estado, p, p.evolucao);
    p.evolucao = null;
  }
  for (const [d, ev] of Object.entries(p.rascunhos?.evolucao || {})) arquivarEvolucao(estado, p, ev, d < hojeReal ? d : diaAnterior);
  const enc = p.encaminhamento;
  if (enc && (enc.texto || enc.motivo || enc.exames || enc.pedido)) {
    const texto = enc.texto || montarEncaminhamento(p, enc, { hoje: diaAnterior, local: estado.config?.local });
    if (!estado.historico.some((h) => h.pacienteId === p.id && h.tipo === 'encaminhamento' && h.texto === texto))
      adicionarHistorico(estado, { pacienteId: p.id, pacienteNome: p.nome, tipo: 'encaminhamento', dia: diaAnterior, titulo: 'Encaminhamento da internação anterior', texto });
  }
  const rx = p.prescricao;
  if (rx?.meds?.length) {
    const salva = ultimoDoTipo(estado, p.id, 'prescricao')?.meta?.rx;
    const resumo = (r) => JSON.stringify([r?.dieta, r?.hidratacao, r?.usoContinuo, r?.cuidados, r?.outrosCuidados, (r?.meds || []).map((m) => ({ ...m, id: '' }))]);
    if (resumo(salva) !== resumo(rx))
      adicionarHistorico(estado, {
        pacienteId: p.id,
        pacienteNome: p.nome,
        tipo: 'prescricao',
        dia: diaAnterior,
        titulo: 'Prescrição da internação anterior',
        texto: textoPrescricao(p, rx, diaAlta),
        meta: { rx: structuredClone(rx) },
      });
  }
  const cirurgia = p.cirurgia ? `${p.cirurgia}${p.dataCirurgia ? ` em ${fmtData(p.dataCirurgia)}` : ''}` : '';
  const anterior = [p.diagnostico, cirurgia].filter(Boolean).join('; ');
  const abertas = (p.pendencias || []).filter((x) => !x.feita);
  adicionarHistorico(estado, {
    pacienteId: p.id,
    pacienteNome: p.nome,
    tipo: 'alta',
    titulo: 'Nova internação',
    texto: [
      `NOVA INTERNAÇÃO - ${fmtData(dia)}`,
      p.nome,
      `Internação anterior: ${p.dataInternacao ? fmtData(p.dataInternacao) : '<data>'} a ${fmtData(diaAlta)}${anterior ? ` - ${anterior}` : ''}`,
      ...(abertas.length ? [`Pendências abertas na alta: ${abertas.map((x) => x.texto).join('; ')}`] : []),
    ].join('\n'),
  });
  Object.assign(p, {
    status: 'ativo',
    altaEm: null,
    altaPrevista: '',
    dataInternacao: dia,
    creatinina: '',
    creatininaEm: '',
    encaminhamento: null,
    pendencias: manterPendencias ? abertas : [],
    prescricao: { ...prescricaoPre(rx || undefined), dia: hojeReal },
    ...(outroProblema ? { diagnostico: '', cirurgia: '', dataCirurgia: '' } : {}),
  });
  p.rascunhos = { evolucao: {}, prescricao: {}, aberto: hojeReal };
}

/** Evolução + prescrição do dia, prontas para colar no Tasy ("Copiar tudo"), já com os rascunhos daquele dia. */
export function textoDoDia(estado, p, dia, hojeReal) {
  const mudou = abrirDia(estado, p, dia, hojeReal);
  const ev = p.evolucao?.dia === dia ? p.evolucao : rascunhoEvolucao(dia, p);
  acertarFerida(ev, p, dia);
  const evolucao = ev.texto || montarEvolucao(p, ev, { hoje: dia, uti: ev.incluirUti ? ev.uti : null });
  return { texto: `${evolucao}\n\n${textoPrescricao(p, p.prescricao || prescricaoPre(), dia)}`, mudou };
}
