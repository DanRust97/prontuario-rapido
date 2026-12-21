import { ErroIA, iaConfigurada, revisarPrescricaoIA } from '../ai.js';
import { decidirMudancas, linhasMudanca, mudancasPara, rotuloDia } from '../core/dias.js';
import {
  CATEGORIAS_MED,
  CUIDADOS,
  DIETAS,
  PACOTES_CIRURGIA,
  ROTULO_REVISAO,
  alertasAlergia,
  alertasAnticoagulante,
  alertasRenais,
  buscarAtalhos,
  checarAlergia,
  diaATB,
  diferencasPrescricao,
  ehAntibioticoTerapeutico,
  itensTasy,
  linhaMed,
  med,
  prescricaoPacote,
  prescricaoPos,
  prescricaoPre,
  prescricaoVazia,
  revisarPrescricao,
  substituirAlergiasRx,
  textoPrescricao,
} from '../core/prescricao.js';
import { adicionarHistorico, ultimoDoTipo } from '../core/store.js';
import { fmtData, uid } from '../core/util.js';
import { app } from './app.js';
import { menuMais, anexar, autoAltura, botao, campo, confirmar, copiar, h, icone, modal, ocupado, toast } from './dom.js';

let modoTasy = false;
let categoriaMed = 'todas';
let buscaMedTexto = '';
// No celular cada remédio é uma linha; aqui ficam os que estão abertos para editar.
const medsAbertas = new Set();

function prescricao(p) {
  if (!p.prescricao) p.prescricao = { ...prescricaoPre(), dia: app.hoje() };
  const rx = { ...prescricaoVazia(), ...p.prescricao };
  if (!rx.lancados || rx.lancados.dia !== app.hoje()) rx.lancados = { dia: app.hoje(), itens: {} };
  p.prescricao = rx;
  return rx;
}

const clonarRx = (rx) => ({ ...structuredClone(rx), meds: (rx.meds || []).map((m) => ({ ...m, id: uid() })) });

export function renderPrescricao(alvo, p) {
  const rx = prescricao(p);
  const hoje = app.hoje();
  const redesenhar = () => {
    alvo.replaceChildren();
    renderPrescricao(alvo, p);
  };

  /* ---------- mudança feita depois que outro dia já estava preparado ---------- */
  const mudancasHost = h('div', { 'aria-live': 'polite' });
  const pendentes = () => {
    const origens = p.rascunhos?.origens || {};
    const preparados = Object.keys(origens).filter((d) => d > hoje && origens[d].dia === hoje);
    return [hoje, ...preparados.sort()].map((d) => mudancasPara(p, d)).filter(Boolean);
  };
  const perguntaMudanca = (m) => {
    const real = app.hojeReal();
    const aqui = m.dia === hoje;
    const soConferir = m.conflitos.length && !m.suspensos.length && !m.adicionados.length && !m.alterados.length;
    const dia = rotuloDia(m.dia, real);
    return {
      aqui,
      titulo: aqui ? `A prescrição de ${rotuloDia(m.origem, real)} mudou depois que este dia foi preparado` : `A prescrição de ${dia} já está preparada e não tem esta mudança`,
      itens: linhasMudanca(m, real),
      levar: soConferir ? null : aqui ? 'Trazer para cá' : `Levar para ${dia}`,
      manter: soConferir ? 'Conferi' : 'Manter como está',
    };
  };
  const decidir = (m, levar) => {
    decidirMudancas(p, m.dia, levar);
    app.salvar();
    if (levar) toast(m.dia === hoje ? 'Mudança aplicada. Confira a prescrição.' : `Mudança levada para ${rotuloDia(m.dia, app.hojeReal())}.`);
  };
  const desenharMudancas = () =>
    mudancasHost.replaceChildren(
      ...pendentes().map((m) => {
        const q = perguntaMudanca(m);
        const acao = (rotulo, levar, classe) =>
          botao(rotulo, {
            classe: `pequeno ${classe}`,
            onClick: () => {
              decidir(m, levar);
              redesenhar();
            },
          });
        return h(
          'div',
          { class: 'alerta', role: 'alert', 'data-mudanca': m.dia, style: { marginBottom: '0.5rem' } },
          icone('alerta'),
          h(
            'div',
            { style: { flex: '1' } },
            `${q.titulo}:`,
            h('ul', null, q.itens.map((x) => h('li', null, x))),
            h('div', { class: 'acoes', style: { marginTop: '0.45rem' } }, q.levar ? acao(q.levar, true, 'primario') : null, acao(q.manter, false, '')),
          ),
        );
      }),
    );
  // No celular o aviso pode ter ficado fora da tela: ao copiar ou salvar, pergunta.
  const decidirPendentes = async () => {
    let mudouAqui = false;
    for (let m = pendentes()[0]; m; m = pendentes()[0]) {
      const q = perguntaMudanca(m);
      const levar = await modal({
        titulo: q.titulo,
        corpo: h('ul', { class: 'achados' }, q.itens.map((x) => h('li', null, x))),
        acoes: [
          { rotulo: 'Cancelar', valor: null },
          { rotulo: q.manter, valor: false, classe: q.levar ? '' : 'primario' },
          ...(q.levar ? [{ rotulo: q.levar, valor: true, classe: 'primario' }] : []),
        ],
      });
      if (levar === null) return false;
      decidir(m, levar);
      mudouAqui ||= levar && q.aqui;
    }
    atualizarDerivados();
    if (mudouAqui) app.render();
    return true;
  };

  const alertaHost = h('div', { 'aria-live': 'polite' });
  const saida = h('textarea', { class: 'saida', readonly: true, id: 'saida-prescricao', 'aria-label': 'Texto da prescrição para o Tasy' });
  const tasyHost = h('div');
  const revisaoHost = h('div');
  const linhasTabela = [];

  const diffHost = h('div');
  const ultimaRxSalva = ultimoDoTipo(app.estado, p.id, 'prescricao', { ateODia: hoje });

  function atualizarDerivados() {
    const alertas = alertasAlergia(p, rx);
    const { trocas } = alertas.length ? substituirAlergiasRx(rx, p) : { trocas: [] };
    alertaHost.replaceChildren(
      alertas.length
        ? h(
            'div',
            { class: 'alerta', role: 'alert', id: 'alerta-alergia' },
            icone('alerta'),
            h(
              'div',
              { style: { flex: '1' } },
              'ALERTA DE ALERGIA',
              h('ul', null, alertas.map((a) => h('li', null, a))),
              trocas.length
                ? h(
                    'div',
                    { style: { marginTop: '0.45rem' } },
                    botao('Substituir por alternativa segura', {
                      classe: 'pequeno vermelho',
                      id: 'btn-substituir-alergia',
                      onClick: () => {
                        const res = substituirAlergiasRx(rx, p);
                        p.prescricao = res.rx;
                        app.salvar();
                        toast(`Substituído: ${res.trocas.join('; ')}`);
                        redesenhar();
                      },
                    }),
                  )
                : null,
            ),
          )
        : '',
    );
    const seguranca = [...alertasAnticoagulante(rx), ...alertasRenais(p, rx)];
    if (seguranca.length)
      alertaHost.append(
        h('div', { class: 'alerta ambar', role: 'alert', id: 'alerta-seguranca', style: { marginTop: '0.5rem' } }, icone('alerta'), h('div', null, 'CONFERIR', h('ul', null, seguranca.map((a) => h('li', null, a))))),
      );
    for (const { tr, m, resumo } of linhasTabela) {
      resumo.textContent = m.nome?.trim() ? `${m.suspensa ? 'SUSPENSO: ' : ''}${linhaMed(m, hoje)}` : 'Nova medicação';
      tr.classList.toggle('alergico', !m.suspensa && checarAlergia(m.nome, p.alergias).length > 0);
      tr.classList.toggle('suspensa', Boolean(m.suspensa));
    }
    const d = diferencasPrescricao(rx, ultimaRxSalva?.meta?.rx, hoje);
    const partesDiff = [
      ...d.alterados.map((x) => `~ ${x}`),
      ...d.adicionados.map((x) => `+ ${x}`),
      ...d.suspensos.map((x) => `− ${x}`),
    ];
    diffHost.replaceChildren(
      partesDiff.length
        ? h('div', { class: 'alerta info', id: 'diff-prescricao', style: { marginBottom: '0.6rem' } }, h('div', null, h('strong', null, `Alterações vs ${fmtData(ultimaRxSalva.dia)}: `), partesDiff.join(' · ')))
        : '',
    );
    desenharMudancas();
    saida.value = textoPrescricao(p, rx, hoje);
    autoAltura(saida);
    desenharTasy();
    app.salvar();
  }

  /* ---------- padrões e ações ---------- */
  const aplicarPadrao = async (tipo) => {
    if ((rx.meds || []).length) {
      const ok = await confirmar({
        titulo: tipo === 'pre' ? 'Padrão pré-operatório' : 'Padrão pós-operatório',
        texto: 'Substituir dieta, soluções, medicamentos e cuidados pelo padrão? O uso contínuo do paciente é mantido.',
        ok: 'Substituir',
      });
      if (!ok) return;
    }
    p.prescricao = tipo === 'pre' ? prescricaoPre(rx) : prescricaoPos(rx);
    toast(tipo === 'pre' ? 'Padrão pré-operatório aplicado.' : 'Padrão pós-operatório (rascunho) aplicado. Confira.');
    app.salvar();
    redesenhar();
  };

  const aplicarPacote = async (pkg) => {
    if ((rx.meds || []).length) {
      const ok = await confirmar({
        titulo: `Pacote pós-op: ${pkg.rotulo}`,
        texto: 'Aplicar prescrição padrão deste procedimento (ajustada por peso/alergia)? O uso contínuo do paciente é mantido.',
        ok: 'Aplicar pacote',
      });
      if (!ok) return;
    }
    const { rx: novoRx, substituicoes } = prescricaoPacote(pkg.id, p, rx, hoje);
    p.prescricao = novoRx;
    app.salvar();
    toast(substituicoes.length ? `Pacote aplicado (${substituicoes.join('; ')}).` : `Pacote ${pkg.rotulo} aplicado. Confira.`);
    redesenhar();
  };

  const btnRevisar = botao('Revisar com IA', {
    icone: 'ia',
    titulo: 'Só aponta: alergia, duplicidade, dose, ajuste renal/peso, interações e o que falta no pós-operatório',
    onClick: () =>
      ocupado(btnRevisar, async () => {
        const locais = revisarPrescricao(p, rx, hoje);
        let ia = null;
        let erro = null;
        if (iaConfigurada(app.config)) {
          try {
            ia = await revisarPrescricaoIA(app.config, p, textoPrescricao(p, rx, hoje), hoje);
          } catch (e) {
            erro = e instanceof ErroIA ? e.message : 'Falha na IA.';
          }
        }
        desenharRevisao(locais, ia, erro);
        revisaoHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }),
  });

  const topo = h(
    'section',
    { class: 'card' },
    h('header', null, h('h2', null, 'Prescrição'), rx.modelo === 'pos' ? h('span', { class: 'etiqueta ambar' }, 'pós-op: rascunho, a validar') : rx.modelo === 'pre' ? h('span', { class: 'etiqueta petroleo' }, 'pré-operatório') : null),
    h(
      'div',
      { class: 'acoes' },
      botao('Pré-operatório', { icone: 'prescricao', classe: rx.modelo === 'pre' ? 'primario' : '', onClick: () => aplicarPadrao('pre') }),
      botao('Pós-operatório (rascunho)', { icone: 'prescricao', classe: rx.modelo === 'pos' ? 'primario' : '', onClick: () => aplicarPadrao('pos') }),
      menuMais([
      botao('Repetir a última prescrição', {
        icone: 'repetir',
        onClick: async () => {
          const ult = ultimoDoTipo(app.estado, p.id, 'prescricao', { ateODia: hoje });
          if (!ult?.meta?.rx) {
            toast('Nenhuma prescrição salva no histórico.', 'erro');
            return;
          }
          if (!(await confirmar({ titulo: 'Repetir a última prescrição', texto: `Carregar a prescrição salva em ${fmtData(ult.dia)}?`, ok: 'Carregar' }))) return;
          p.prescricao = clonarRx(ult.meta.rx);
          app.salvar();
          toast('Última prescrição carregada.');
          redesenhar();
        },
      }),
        btnRevisar,
      ]),
      h('label', { class: 'check', style: { marginLeft: 'auto' } }, h('input', { type: 'checkbox', checked: modoTasy, id: 'modo-tasy', onchange: (e) => ((modoTasy = e.target.checked), desenharTasy()) }), 'Modo Tasy'),
    ),
    h(
      'details',
      { class: 'pacotes-fav', style: { marginTop: '0.5rem' } },
      h('summary', null, 'Pacotes por cirurgia e favoritas'),
    h(
      'div',
      { class: 'atalhos', style: { marginTop: '0.5rem' } },
      h('span', { class: 'rotulo', style: { alignSelf: 'center', marginRight: '0.2rem' } }, 'Pacotes por cirurgia:'),
      PACOTES_CIRURGIA.map((pkg) =>
        h('button', { type: 'button', class: 'opcao', 'data-pacote': pkg.id, onclick: () => aplicarPacote(pkg) }, pkg.rotulo),
      ),
    ),
    h(
      'div',
      { class: 'atalhos', style: { marginTop: '0.45rem' } },
      h('span', { class: 'rotulo', style: { alignSelf: 'center', marginRight: '0.2rem' } }, 'Favoritas:'),
      ...(app.estado.prescricoesFavoritas || []).map((fav) =>
        h(
          'span',
          { class: 'etiqueta', style: { gap: '0.35rem', padding: '0.15rem 0.45rem' } },
          h(
            'button',
            {
              type: 'button',
              class: 'btn fantasma pequeno',
              style: { padding: '0.1rem 0.3rem', border: 0 },
              onclick: async () => {
                if ((rx.meds || []).length && !(await confirmar({ titulo: `Aplicar favorita "${fav.titulo}"`, texto: 'Substituir a prescrição atual por esta favorita? O uso contínuo é mantido.', ok: 'Aplicar' }))) return;
                p.prescricao = { ...clonarRx(fav.rx), usoContinuo: rx.usoContinuo || '' };
                app.salvar();
                toast(`Favorita "${fav.titulo}" aplicada.`);
                redesenhar();
              },
            },
            fav.titulo,
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn fantasma icone pequeno',
              title: 'Remover favorita',
              onclick: () => {
                app.estado.prescricoesFavoritas = (app.estado.prescricoesFavoritas || []).filter((x) => x.id !== fav.id);
                app.salvar();
                redesenhar();
              },
            },
            icone('x'),
          ),
        ),
      ),
      botao('Salvar atual como favorita', {
        icone: 'mais',
        classe: 'pequeno',
        id: 'btn-salvar-favorita',
        onClick: async () => {
          const inp = h('input', { type: 'text', placeholder: 'Ex.: Pós-op Colecistectomia sem AINE', id: 'titulo-favorita' });
          const ok = await modal({
            titulo: 'Salvar prescrição favorita',
            corpo: campo('Nome da prescrição favorita', inp),
            acoes: [
              { rotulo: 'Cancelar', valor: false },
              {
                rotulo: 'Salvar',
                valor: true,
                classe: 'primario',
                submit: true,
                validar: () => Boolean(inp.value.trim()) || (toast('Informe um nome.', 'erro'), false),
              },
            ],
            aoAbrir: () => inp.focus(),
          });
          if (!ok) return;
          app.estado.prescricoesFavoritas ||= [];
          app.estado.prescricoesFavoritas.push({ id: uid(), titulo: inp.value.trim(), rx: clonarRx({ ...rx, lancados: { dia: '', itens: {} } }) });
          app.salvar();
          toast('Prescrição salva nas favoritas.');
          redesenhar();
        },
      }),
    ),
    ),
    h('div', { style: { marginTop: '0.7rem' } }, mudancasHost, alertaHost),
  );

  /* ---------- dieta, soluções, uso contínuo ---------- */
  const outraDieta = rx.dieta && !DIETAS.includes(rx.dieta);
  const dietaTexto = h('input', { type: 'text', value: outraDieta ? rx.dieta : '', placeholder: 'Descreva a dieta', class: outraDieta ? '' : 'ocultar' });
  const dieta = h(
    'select',
    { id: 'dieta', value: outraDieta ? '__outra' : rx.dieta || '' },
    h('option', { value: '' }, '— escolher —'),
    DIETAS.map((d) => h('option', { value: d }, d)),
    h('option', { value: '__outra' }, 'Outra…'),
  );
  dieta.addEventListener('change', () => {
    const outra = dieta.value === '__outra';
    dietaTexto.classList.toggle('ocultar', !outra);
    rx.dieta = outra ? dietaTexto.value : dieta.value;
    if (outra) dietaTexto.focus();
    atualizarDerivados();
  });
  dietaTexto.addEventListener('input', () => {
    rx.dieta = dietaTexto.value;
    atualizarDerivados();
  });
  const hidratacao = autoAltura(h('textarea', { rows: 2, value: rx.hidratacao, placeholder: 'Uma solução por linha' }));
  hidratacao.addEventListener('input', () => ((rx.hidratacao = hidratacao.value), atualizarDerivados()));
  const usoContinuo = autoAltura(h('textarea', { rows: 2, value: rx.usoContinuo, placeholder: 'Medicações de uso contínuo do paciente (uma por linha)', id: 'uso-continuo' }));
  usoContinuo.addEventListener('input', () => ((rx.usoContinuo = usoContinuo.value), atualizarDerivados()));

  const cardBase = h(
    'section',
    { class: 'card' },
    h('div', { class: 'pilha' }, campo('Dieta', h('div', { class: 'pilha' }, dieta, dietaTexto)), campo('Hidratação / soluções', hidratacao), campo('Uso contínuo do paciente', usoContinuo)),
  );

  /* ---------- medicações ---------- */
  const entradaMed = (m, chave, rotulo, attrs = {}) => {
    const inp = h('input', { type: 'text', value: m[chave] || '', 'aria-label': rotulo, placeholder: rotulo, 'data-campo': chave, ...attrs });
    inp.addEventListener('input', () => {
      m[chave] = inp.value;
      atualizarDerivados();
    });
    return inp;
  };
  const corpoTabela = h('tbody');
  for (const m of rx.meds) {
    const sn = h('input', { type: 'checkbox', checked: m.sn, 'aria-label': 'Se necessário' });
    const snMotivo = entradaMed(m, 'snMotivo', 'motivo', { style: { minWidth: '5rem' } });
    sn.addEventListener('change', () => {
      m.sn = sn.checked;
      atualizarDerivados();
    });
    const dAtb = diaATB(m, hoje);
    const inicioAtb = h('input', {
      type: 'date',
      value: m.dataInicio || '',
      title: 'Início ATB (calcula D1, D2...)',
      'aria-label': 'Início ATB',
      style: { minWidth: '7.5rem', padding: '0.32rem 0.4rem', border: '1px solid var(--borda-forte)', borderRadius: '8px', background: 'var(--superficie)' },
      onchange: (e) => {
        m.dataInicio = e.target.value;
        atualizarDerivados();
        redesenhar();
      },
    });
    const resumo = h('span');
    const aberta = medsAbertas.has(m.id) || !m.nome;
    const alternar = (e) => {
      const abriu = tr.classList.toggle('aberta');
      e.currentTarget.setAttribute('aria-expanded', String(abriu));
      if (abriu) medsAbertas.add(m.id);
      else medsAbertas.delete(m.id);
    };
    const tr = h(
      'tr',
      { 'data-med': m.id, class: aberta ? 'aberta' : '' },
      h('td', { class: 'resumo-med' }, h('button', { type: 'button', 'aria-expanded': String(aberta), onclick: alternar }, resumo)),
      h('td', { style: { minWidth: '10.5rem' } }, entradaMed(m, 'nome', 'Medicamento')),
      h('td', null, entradaMed(m, 'dose', 'Dose')),
      h('td', { style: { width: '4.5rem' } }, entradaMed(m, 'via', 'Via')),
      h('td', null, entradaMed(m, 'freq', 'Frequência')),
      h('td', null, entradaMed(m, 'diluicao', 'Diluição')),
      h('td', null, h('label', { class: 'check', title: 'Se necessário' }, sn, snMotivo)),
      h('td', null, h('div', { class: 'acoes' }, inicioAtb, dAtb !== null ? h('span', { class: 'etiqueta petroleo' }, `D${dAtb}`) : null)),
      h('td', null, entradaMed(m, 'obs', 'Obs.')),
      h(
        'td',
        null,
        h(
          'div',
          { class: 'acoes' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn fantasma pequeno',
              title: m.suspensa ? 'Reativar item' : 'Suspender item (mantém histórico de alteração)',
              onclick: () => {
                m.suspensa = !m.suspensa;
                app.salvar();
                redesenhar();
              },
            },
            m.suspensa ? 'Reativar' : 'Suspender',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn fantasma icone pequeno',
              title: 'Remover',
              'aria-label': `Remover ${m.nome || 'medicação'}`,
              onclick: () => {
                rx.meds = rx.meds.filter((x) => x.id !== m.id);
                app.salvar();
                redesenhar();
              },
            },
            icone('x'),
          ),
        ),
      ),
    );
    linhasTabela.push({ tr, m, resumo });
    corpoTabela.append(tr);
  }
  const buscaMed = h('input', {
    type: 'search',
    id: 'busca-med',
    value: buscaMedTexto,
    placeholder: 'Buscar medicamento (ex.: dipirona, ceftriaxona, enoxaparina)…',
    class: 'entrada',
    style: { maxWidth: '24rem' },
  });
  const atalhosHost = h('div', { class: 'atalhos', id: 'atalhos-med', style: { marginTop: '0.45rem' } });
  const desenharAtalhos = () => {
    if (!buscaMedTexto.trim() && categoriaMed === 'todas') {
      atalhosHost.replaceChildren(h('span', { class: 'dica' }, 'Digite o nome ou escolha uma categoria.'));
      return;
    }
    const itens = buscarAtalhos(buscaMedTexto, categoriaMed);
    atalhosHost.replaceChildren(
      ...(itens.length
        ? itens.map((a) =>
            h(
              'button',
              {
                type: 'button',
                class: 'opcao',
                onclick: () => {
                  const novo = a.criar(p);
                  if ((a.cat === 'antibioticos' || ehAntibioticoTerapeutico(novo)) && !novo.dataInicio && !/indu/.test(novo.freq || '')) novo.dataInicio = hoje;
                  rx.meds.push(novo);
                  app.salvar();
                  if (checarAlergia(novo.nome, p.alergias).length) toast(`Atenção: ${novo.nome} bate com a alergia cadastrada!`, 'erro', 5000);
                  redesenhar();
                },
              },
              a.rotulo,
            ),
          )
        : [h('span', { class: 'dica' }, 'Nenhum atalho encontrado. Use "+ Medicação" para incluir item livre.')]),
    );
  };
  buscaMed.addEventListener('input', () => {
    buscaMedTexto = buscaMed.value;
    desenharAtalhos();
  });
  desenharAtalhos();

  const novaMedicacao = () => {
    const nova = med('', '', '', '');
    medsAbertas.add(nova.id);
    rx.meds.push(nova);
    app.salvar();
    redesenhar();
    alvo.querySelector(`[data-med="${nova.id}"] [data-campo="nome"]`)?.focus();
  };

  const cardMeds = h(
    'section',
    { class: 'card' },
    h('header', null, h('h2', null, 'Medicamentos'), h('div', { class: 'acoes' }, botao('Medicação', { icone: 'mais', classe: 'pequeno', onClick: novaMedicacao }))),
    rx.meds.length
      ? h(
          'div',
          { style: { overflowX: 'auto' } },
          h(
            'table',
            { class: 'tabela-meds' },
            h('thead', null, h('tr', null, h('th', { class: 'resumo-med' }), ['Medicamento', 'Dose', 'Via', 'Frequência', 'Diluição', 'Se necessário', 'Início ATB', 'Obs.', ''].map((t) => h('th', null, t)))),
            corpoTabela,
          ),
        )
      : h('p', { class: 'dica' }, 'Nenhuma medicação. Use um padrão acima ou a busca abaixo.'),
    h(
      'div',
      { class: 'pilha', style: { marginTop: '0.8rem' } },
      h('span', { class: 'rotulo' }, 'Incluir medicamento'),
      h(
        'div',
        { class: 'acoes' },
        buscaMed,
        h(
          'div',
          { class: 'opcoes segmentado', role: 'group', 'aria-label': 'Categoria de medicamento' },
          CATEGORIAS_MED.map((c) =>
            h(
              'button',
              {
                type: 'button',
                class: 'opcao',
                'aria-pressed': String(categoriaMed === c.id),
                onclick: (e) => {
                  categoriaMed = c.id;
                  for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
                  desenharAtalhos();
                },
              },
              c.rotulo,
            ),
          ),
        ),
      ),
      atalhosHost,
    ),
  );

  /* ---------- cuidados ---------- */
  const outros = autoAltura(h('textarea', { rows: 2, value: rx.outrosCuidados, placeholder: 'Outros cuidados (um por linha)' }));
  outros.addEventListener('input', () => ((rx.outrosCuidados = outros.value), atualizarDerivados()));
  const cardCuidados = h(
    'details',
    { class: 'card cuidados-compacto' },
    h('summary', null, h('strong', null, 'Cuidados'), h('span', { class: 'dica' }, rx.cuidados.length ? rx.cuidados.join(' · ') : 'nenhum marcado')),
    h(
      'div',
      { class: 'opcoes', role: 'group', 'aria-label': 'Cuidados' },
      CUIDADOS.map((c) =>
        h(
          'button',
          {
            type: 'button',
            class: 'opcao',
            'aria-pressed': String(rx.cuidados.includes(c)),
            onclick: (e) => {
              const ativo = rx.cuidados.includes(c);
              rx.cuidados = ativo ? rx.cuidados.filter((x) => x !== c) : [...rx.cuidados, c];
              e.currentTarget.setAttribute('aria-pressed', String(!ativo));
              atualizarDerivados();
            },
          },
          c,
        ),
      ),
    ),
    h('div', { style: { marginTop: '0.65rem' } }, campo('Outros cuidados', outros)),
  );

  /* ---------- modo Tasy ---------- */
  function desenharTasy() {
    tasyHost.replaceChildren();
    if (!modoTasy) return;
    const itens = itensTasy(rx, hoje);
    const lancados = rx.lancados.itens;
    const feitos = itens.filter((i) => lancados[i.chave]).length;
    const lista = h('div');
    let grupo = '';
    for (const it of itens) {
      if (it.grupo !== grupo) {
        grupo = it.grupo;
        lista.append(h('h3', { class: 'grupo-tasy' }, grupo));
      }
      const li = h(
        'div',
        { class: `item-tasy${lancados[it.chave] ? ' lancado' : ''}`, 'data-item': it.chave },
        h(
          'div',
          { class: 'cab' },
          h(
            'label',
            { class: 'check' },
            h('input', {
              type: 'checkbox',
              checked: Boolean(lancados[it.chave]),
              onchange: (e) => {
                if (e.target.checked) lancados[it.chave] = true;
                else delete lancados[it.chave];
                app.salvar();
                desenharTasy();
              },
            }),
            'lançado',
          ),
          h('span', { class: 'texto' }, it.texto),
          botao('Copiar', { icone: 'copiar', classe: 'pequeno', onClick: () => copiar(it.texto) }),
        ),
        it.campos
          ? h(
              'div',
              { class: 'campos-tasy' },
              it.campos.map(([rot, val]) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `campo-tasy${rot === 'Se necessário' && it.sn ? ' destaque' : ''}`,
                    title: `Copiar ${rot}`,
                    onclick: () => (val ? copiar(val, { aviso: `${rot} copiado` }) : toast(`${rot}: vazio`, 'erro')),
                  },
                  h('small', null, rot),
                  h('b', null, val || '—'),
                ),
              ),
            )
          : null,
      );
      lista.append(li);
    }
    tasyHost.append(
      h(
        'section',
        { class: 'card', id: 'painel-tasy' },
        h('header', null, h('h2', null, 'Modo Tasy: item por item'), h('span', { class: 'etiqueta verde' }, `${feitos}/${itens.length} lançados`), h('div', { class: 'acoes' }, botao('Desmarcar todos', { classe: 'pequeno', onClick: () => ((rx.lancados.itens = {}), app.salvar(), desenharTasy()) }))),
        h('p', { class: 'dica' }, 'Cada medicação aparece quebrada nos campos do Tasy, na ordem da tela. Toque num campo para copiar. Horários são sugestão.'),
        lista,
      ),
    );
  }

  /* ---------- revisão ---------- */
  function desenharRevisao(locais, ia, erro) {
    const linha = (a) => h('li', null, h('span', { class: `etiqueta ${a.tipo === 'alergia' ? 'vermelho' : a.tipo === 'faltando' ? 'ambar' : 'petroleo'}` }, ROTULO_REVISAO[a.tipo] || a.tipo), h('span', null, a.texto));
    revisaoHost.replaceChildren(
      h(
        'section',
        { class: 'card', id: 'revisao' },
        h('header', null, h('h2', null, 'Revisão da prescrição'), h('span', { class: 'dica' }, 'Só aponta; nada foi alterado.'), h('div', { class: 'acoes' }, botao('Fechar', { classe: 'pequeno', onClick: () => revisaoHost.replaceChildren() }))),
        h('h3', null, 'Conferência automática (regras)'),
        locais.length ? h('ul', { class: 'achados' }, locais.map(linha)) : h('p', { class: 'dica' }, 'Nenhum apontamento pelas regras.'),
        h('h3', { style: { marginTop: '0.8rem' } }, 'Sugestões da IA'),
        ia
          ? ia.length
            ? h('ul', { class: 'achados' }, ia.map(linha))
            : h('p', { class: 'dica' }, 'A IA não apontou problemas.')
          : h('p', { class: 'dica' }, erro || 'IA não configurada (Configurações). Acima, a conferência sem IA.'),
      ),
    );
  }

  const revisarAntesDeConcluir = async () => {
    if (!(await decidirPendentes())) return false;
    const al = alertasAlergia(p, rx);
    const ac = alertasAnticoagulante(rx);
    if (!al.length && !ac.length) return true;
    const textoAlergia = al.length ? `Há medicação incompatível com a alergia cadastrada (${al.join('; ')}).` : '';
    return confirmar({
      titulo: al.length ? 'Revisão obrigatória de alergia' : 'Conferir anticoagulantes',
      texto: [textoAlergia, ...ac, 'Confirmar mesmo assim?'].filter(Boolean).join(' '),
      ok: 'Confirmar assim mesmo',
      perigo: true,
    });
  };

  const salvarRx = ({ silencioso = false } = {}) => {
    adicionarHistorico(app.estado, {
      pacienteId: p.id,
      pacienteNome: p.nome,
      tipo: 'prescricao',
      dia: hoje,
      titulo: rx.modelo === 'pos' ? 'Prescrição (pós-operatório)' : rx.modelo === 'pre' ? 'Prescrição (pré-operatório)' : 'Prescrição',
      texto: saida.value,
      meta: { rx: structuredClone({ ...rx, lancados: { dia: '', itens: {} } }) },
    });
    app.salvar();
    if (!silencioso) toast('Prescrição salva no histórico.');
  };

  const copiarESalvar = async () => {
    if (!(await revisarAntesDeConcluir())) return;
    await copiar(saida.value, { aviso: 'Prescrição copiada e salva' });
    salvarRx({ silencioso: true });
    app.render();
  };
  const barraFixa = h(
    'div',
    { class: 'barra-fixa', role: 'group', 'aria-label': 'Ações da prescrição' },
    botao('Copiar e salvar', { icone: 'copiar', classe: 'primario', onClick: copiarESalvar }),
    botao('Ver texto', { onClick: () => saida.scrollIntoView({ behavior: 'smooth', block: 'center' }) }),
  );

  const cardSaida = h(
    'section',
    { class: 'card', style: { position: 'sticky', top: 'calc(var(--topo) + 0.8rem)' } },
    h(
      'header',
      null,
      h('h2', null, 'Texto para o Tasy'),
      h(
        'div',
        { class: 'acoes' },
        botao('Copiar e salvar', {
          icone: 'copiar',
          classe: 'pequeno primario',
          onClick: copiarESalvar,
        }),
        botao('Copiar', {
          icone: 'copiar',
          classe: 'pequeno',
          onClick: async () => {
            if (!(await revisarAntesDeConcluir())) return;
            copiar(saida.value, { aviso: 'Prescrição copiada' });
          },
        }),
        menuMais([
          botao('Salvar no histórico', {
            icone: 'salvar',
            classe: 'pequeno',
            onClick: async () => {
              if (!(await revisarAntesDeConcluir())) return;
              salvarRx();
              app.render();
            },
          }),
        ]),
      ),
    ),
    diffHost,
    saida,
  );

  anexar(alvo, [
    topo,
    h('div', { style: { marginTop: '0.9rem' } }, revisaoHost),
    h('div', { class: 'grade-2', style: { marginTop: '0.9rem' } }, h('div', { class: 'pilha' }, cardBase, cardMeds, cardCuidados), h('div', { class: 'pilha' }, cardSaida, tasyHost)),
    barraFixa,
  ]);
  atualizarDerivados();
}
