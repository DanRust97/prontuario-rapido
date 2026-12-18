import { montarEvolucao, rascunhoEvolucao } from '../core/evolucao.js';
import { prescricaoPre, textoPrescricao } from '../core/prescricao.js';
import { importarTextoTasy } from '../core/resumo.js';
import {
  adicionarHistorico,
  alertasClinicos,
  evoluidoHoje,
  moverParaLixeira,
  novoPaciente,
  restaurarDaLixeira,
  ultimoDoTipo,
} from '../core/store.js';
import { calcDPO, fmtData, idadeSexo, paraTasy, ph, rotuloDPO, temAlergia, textoAlergias, textoDPO, uid } from '../core/util.js';
import { app } from './app.js';
import { botao, campo, confirmar, copiar, h, icone, modal, toast } from './dom.js';

const CAMPOS = [
  ['nome', 'Nome', 'text', { required: true, autocomplete: 'off', classe: 'largo' }],
  ['leito', 'Leito', 'text', {}],
  ['idade', 'Idade', 'text', { inputmode: 'numeric', placeholder: 'anos' }],
  ['sexo', 'Sexo', 'select', {}],
  ['peso', 'Peso (kg)', 'text', { inputmode: 'decimal' }],
  ['diagnostico', 'Diagnóstico', 'text', { classe: 'largo' }],
  ['cirurgia', 'Cirurgia realizada', 'text', { classe: 'largo' }],
  ['dataCirurgia', 'Data da cirurgia', 'date', {}],
  ['alergias', 'Alergias (separadas por vírgula)', 'text', { classe: 'largo', placeholder: 'ex.: Dipirona, Penicilina (ou "Nega")' }],
  ['comorbidades', 'Comorbidades', 'text', { classe: 'largo' }],
];

/** Cadastro/edição dos dados do cabeçalho. Retorna o paciente salvo ou null. */
export async function abrirEdicaoPaciente(p, iniciais = null) {
  const entradas = {};
  const grade = h('div', { class: 'campos' });
  for (const [id, rotulo, tipo, { classe, ...attrs }] of CAMPOS) {
    const valor = p ? p[id] ?? '' : iniciais?.[id] ?? '';
    const el =
      tipo === 'select'
        ? h('select', { name: id, value: valor }, ['', 'F', 'M'].map((v) => h('option', { value: v }, v || '—')))
        : h('input', { type: tipo, name: id, value: valor, ...attrs });
    entradas[id] = el;
    grade.append(campo(rotulo, el, { classe }));
  }
  const r = await modal({
    titulo: p ? 'Editar dados do paciente' : 'Novo paciente',
    corpo: h('div', null, grade, h('p', { class: 'dica' }, 'Preencha só o que souber. O que faltar aparece entre < > nos textos.')),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      { rotulo: p ? 'Salvar' : 'Criar paciente', valor: true, classe: 'primario', submit: true },
    ],
    aoAbrir: () => entradas.nome.focus(),
  });
  if (!r) return null;
  const dados = Object.fromEntries(Object.entries(entradas).map(([k, el]) => [k, el.value.trim()]));
  if (p) {
    app.store.atualizarPaciente(p.id, dados);
    toast('Dados atualizados.');
    return p;
  }
  const novo = novoPaciente({
    ...dados,
    ...(iniciais?.resumo ? { resumo: iniciais.resumo } : {}),
  });
  novo.prescricao = prescricaoPre(iniciais?.usoContinuo ? { usoContinuo: iniciais.usoContinuo } : undefined);
  app.estado.pacientes.push(novo);
  app.salvar();
  return novo;
}

/** Cola evolução/prescrição antiga do Tasy e preenche um novo paciente em 1 passo. */
export async function abrirImportacaoTasy() {
  const area = h('textarea', {
    class: 'saida',
    style: { fontFamily: 'var(--fonte)', minHeight: '11rem' },
    placeholder: 'Cole aqui a evolução, admissão ou prescrição do Tasy…',
    id: 'importar-tasy-texto',
  });
  const ok = await modal({
    titulo: 'Colar do Tasy (novo paciente)',
    corpo: h(
      'div',
      { class: 'pilha' },
      h('p', { class: 'dica' }, 'Extrai automaticamente nome, leito, idade/sexo, peso, diagnóstico, cirurgia, alergias, comorbidades e uso contínuo para você revisar antes de criar.'),
      area,
    ),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      { rotulo: 'Extrair e revisar', valor: true, classe: 'primario', submit: true },
    ],
    aoAbrir: () => area.focus(),
  });
  if (!ok) return null;
  if (!area.value.trim()) {
    toast('Cole algum texto do Tasy primeiro.', 'erro');
    return null;
  }
  const extraido = importarTextoTasy(area.value);
  const criado = await abrirEdicaoPaciente(null, {
    ...extraido.cabecalho,
    usoContinuo: extraido.usoContinuo,
    resumo: extraido.resumo,
  });
  if (criado) {
    toast('Paciente importado do Tasy.');
    app.abrirPaciente(criado.id, 'evolucao');
  }
  return criado;
}

/** Evolução do dia: a salva hoje no histórico ou, se não houver, a do rascunho atual. */
function evolucaoDoDia(p) {
  const hoje = app.hoje();
  const salva = ultimoDoTipo(app.estado, p.id, 'evolucao');
  if (salva && salva.dia === hoje) return salva.texto;
  const ev = p.evolucao && p.evolucao.dia === hoje ? p.evolucao : rascunhoEvolucao(hoje);
  return ev.texto || montarEvolucao(p, ev, { hoje });
}

export function textoTudo(p) {
  const rx = p.prescricao || prescricaoPre();
  return `${evolucaoDoDia(p)}\n\n${textoPrescricao(p, rx, app.hoje())}`;
}

export async function darAlta(p) {
  const itensCheck = [
    'Receita de alta pronta / impressa',
    'Orientações pós-operatórias e sinais de alarme entregues',
    'Resumo de alta salvo',
    'Retorno agendado',
  ];
  const marcados = new Set();
  const ok = await modal({
    titulo: 'Dar alta',
    corpo: h(
      'div',
      { class: 'pilha' },
      h('p', null, `Dar alta para "${p.nome || 'sem nome'}"? O prontuário vai para Históricos (altas) e fica guardado para sempre, com tudo dia a dia.`),
      h(
        'div',
        { class: 'pilha' },
        h('span', { class: 'rotulo' }, 'Checklist rápido de alta segura (conferência)'),
        itensCheck.map((rot) =>
          h(
            'label',
            { class: 'check' },
            h('input', {
              type: 'checkbox',
              onchange: (e) => (e.target.checked ? marcados.add(rot) : marcados.delete(rot)),
            }),
            rot,
          ),
        ),
      ),
    ),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      { rotulo: 'Dar alta', valor: true, classe: 'primario' },
    ],
  });
  if (!ok) return;
  const hoje = app.hoje();
  const dpo = textoDPO(p, hoje);
  p.status = 'alta';
  p.altaEm = new Date().toISOString();
  adicionarHistorico(app.estado, {
    pacienteId: p.id,
    pacienteNome: p.nome,
    tipo: 'alta',
    titulo: 'Alta hospitalar',
    texto: paraTasy(
      [
        `ALTA HOSPITALAR - CIRURGIA GERAL - ${fmtData(hoje)}`,
        `${ph(p.nome, 'nome')} - Leito ${ph(p.leito, 'x')}`,
        `Diagnóstico: ${ph(p.diagnostico, 'diagnóstico')}`,
        dpo ? `Cirurgia: ${dpo}` : null,
        `Alergias: ${textoAlergias(p.alergias)}`,
      ]
        .filter(Boolean)
        .join('\n'),
      { markdown: false },
    ),
  });
  app.salvar();
  toast('Alta registrada. Prontuário em Históricos (altas).');
  app.navegar('#/lista/altas');
}

export async function reinternar(p) {
  const ok = await confirmar({
    titulo: 'Reinternar',
    texto: `Devolver "${p.nome || 'sem nome'}" à lista de pacientes internados?`,
    ok: 'Reinternar',
  });
  if (!ok) return;
  p.status = 'ativo';
  p.altaEm = null;
  adicionarHistorico(app.estado, {
    pacienteId: p.id,
    pacienteNome: p.nome,
    tipo: 'alta',
    titulo: 'Reinternação',
    texto: `REINTERNAÇÃO - ${fmtData(app.hoje())}\n${ph(p.nome, 'nome')}`,
  });
  app.salvar();
  toast('Paciente de volta à lista.');
  app.abrirPaciente(p.id, 'evolucao');
}

async function paraLixeira(p) {
  const ok = await confirmar({
    titulo: 'Mover para a lixeira',
    texto: `Mover "${p.nome || 'sem nome'}" para a lixeira? Dá para restaurar em até 10 dias; depois apaga sozinho.`,
    ok: 'Mover para a lixeira',
    perigo: true,
  });
  if (!ok) return;
  moverParaLixeira(p);
  if (app.config.ultimoPaciente === p.id) app.config.ultimoPaciente = null;
  app.salvar();
  toast('Movido para a lixeira.');
  app.navegar('#/lista/todos');
}

function item(rotulo, valor, classe = '') {
  return h('div', null, h('dt', null, rotulo), h('dd', { class: classe }, valor));
}

function pendencias(p, atualizar) {
  const entrada = h('input', { class: 'entrada', placeholder: 'Nova pendência…', 'aria-label': 'Nova pendência' });
  const adicionar = () => {
    const t = entrada.value.trim();
    if (!t) return;
    p.pendencias.push({ id: uid(), texto: t, feita: false });
    app.salvar();
    atualizar();
  };
  entrada.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      adicionar();
    }
  });
  return h(
    'div',
    null,
    h('span', { class: 'rotulo' }, 'Pendências'),
    p.pendencias.length
      ? h(
          'ul',
          { class: 'pendencias' },
          p.pendencias.map((x) =>
            h(
              'li',
              { class: x.feita ? 'feita' : '' },
              h('input', {
                type: 'checkbox',
                checked: x.feita,
                'aria-label': `Marcar "${x.texto}" como feita`,
                onchange: (e) => {
                  x.feita = e.target.checked;
                  app.salvar();
                  atualizar();
                },
              }),
              h('span', null, x.texto),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn fantasma icone pequeno remover',
                  title: 'Remover pendência',
                  'aria-label': `Remover "${x.texto}"`,
                  onclick: () => {
                    p.pendencias = p.pendencias.filter((y) => y.id !== x.id);
                    app.salvar();
                    atualizar();
                  },
                },
                icone('x'),
              ),
            ),
          ),
        )
      : h('p', { class: 'dica', style: { margin: '0.2rem 0' } }, 'Nenhuma pendência.'),
    h('div', { class: 'linha-pendencia' }, entrada, botao('Adicionar', { classe: 'pequeno', onClick: adicionar })),
  );
}

let extrasAbertos = false;

export function renderCabecalho(p) {
  const hoje = app.hoje();
  let el;
  const atualizar = () => {
    const novo = renderCabecalho(p);
    el.replaceWith(novo);
  };
  const dpo = calcDPO(p.dataCirurgia, hoje);
  const alergico = temAlergia(p.alergias);
  const ativo = p.status === 'ativo';
  const abertas = (p.pendencias || []).filter((x) => !x.feita).length;

  const altaPrevista = h('input', {
    type: 'date',
    class: 'entrada',
    value: p.altaPrevista || '',
    'aria-label': 'Data de alta prevista',
    onchange: (e) => {
      p.altaPrevista = e.target.value;
      app.salvar();
      atualizar();
    },
  });

  const botoes = h('div', { class: 'acoes acoes-cab' });
  if (p.status === 'lixeira') {
    botoes.append(
      botao('Restaurar da lixeira', {
        icone: 'restaurar',
        classe: 'pequeno primario',
        onClick: () => {
          restaurarDaLixeira(p);
          app.salvar();
          app.render();
        },
      }),
    );
  } else {
    botoes.append(
      botao('Copiar tudo para o Tasy', {
        icone: 'copiar',
        classe: 'pequeno primario',
        titulo: 'Evolução do dia + prescrição',
        onClick: () => copiar(textoTudo(p), { aviso: 'Evolução do dia + prescrição copiadas' }),
      }),
      botao('Editar dados', {
        icone: 'editar',
        classe: 'pequeno',
        onClick: async () => {
          if (await abrirEdicaoPaciente(p)) app.render();
        },
      }),
      ativo
        ? botao('Dar alta', { icone: 'sair', classe: 'pequeno vermelho', onClick: () => darAlta(p) })
        : botao('Reinternar', { icone: 'entrar', classe: 'pequeno primario', onClick: () => reinternar(p) }),
      botao('Mover para a lixeira', { icone: 'lixo', classe: 'pequeno perigo', onClick: () => paraLixeira(p) }),
    );
  }

  const clinicos = ativo ? alertasClinicos(p, hoje) : [];

  const extras = h(
    'details',
    {
      class: 'cab-extras',
      open: extrasAbertos ? true : null,
      ontoggle: (e) => (extrasAbertos = e.currentTarget.open),
    },
    h(
      'summary',
      null,
      abertas
        ? h('span', { class: 'etiqueta ambar' }, `${abertas} pendência(s) aberta(s)`)
        : h('span', { class: 'etiqueta' }, 'Sem pendências abertas'),
      p.altaPrevista ? h('span', { class: 'etiqueta petroleo' }, `Alta prevista: ${fmtData(p.altaPrevista)}`) : h('span', null, 'Definir alta prevista / pendências'),
      clinicos.map((a) => h('span', { class: `etiqueta ${a.nivel}` }, a.texto)),
    ),
    h('div', { class: 'base' }, pendencias(p, atualizar), campo('Alta prevista', altaPrevista)),
  );

  el = h(
    'section',
    { class: 'card cabecalho', 'aria-label': 'Cabeçalho do paciente' },
    p.status === 'lixeira' ? h('div', { class: 'alerta ambar', style: { marginBottom: '0.55rem' } }, 'Este paciente está na lixeira.') : null,
    h(
      'div',
      { class: 'topo' },
      h(
        'div',
        { class: 'identidade' },
        h('span', { class: 'nome' }, p.nome || '(sem nome)'),
        h('span', { class: 'etiqueta' }, `Leito ${p.leito || '-'}`),
        idadeSexo(p) ? h('span', { class: 'etiqueta' }, idadeSexo(p)) : null,
        p.peso ? h('span', { class: 'etiqueta' }, `${String(p.peso).replace(/\s*kg$/i, '')} kg`) : null,
        dpo !== null ? h('span', { class: 'etiqueta petroleo' }, rotuloDPO(dpo)) : null,
        p.status === 'alta' ? h('span', { class: 'etiqueta verde' }, `ALTA em ${fmtData(p.altaEm)}`) : null,
        ativo
          ? evoluidoHoje(app.estado, p.id, hoje)
            ? h('span', { class: 'etiqueta verde' }, 'evoluído hoje')
            : h('span', { class: 'etiqueta vermelho' }, 'sem evolução hoje')
          : null,
        alergico ? h('span', { class: 'etiqueta alergia' }, icone('alerta'), `ALERGIA: ${textoAlergias(p.alergias)}`) : null,
      ),
      botoes,
    ),
    h(
      'dl',
      null,
      item('Diagnóstico', p.diagnostico || '[não informado]'),
      item('Cirurgia realizada', p.cirurgia ? `${p.cirurgia}${p.dataCirurgia ? ` (${fmtData(p.dataCirurgia)})` : ''}` : '[não informado]'),
      item('Alergias', textoAlergias(p.alergias).replace('<alergias>', '[não informado]'), alergico ? 'alergia-texto' : ''),
      item('Comorbidades', p.comorbidades || '[não informado]'),
    ),
    extras,
  );
  return el;
}
