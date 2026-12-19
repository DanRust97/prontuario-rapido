import { linhasMudanca, mudancasPara, novaInternacao, rotuloDia, textoDoDia } from '../core/dias.js';
import { identificacaoAntiga, labsTendencia } from '../core/evolucao.js';
import { CIRURGIAS_ALTA, gerarRascunhoAlta } from '../core/modelos.js';
import { alertasAlergia, alertasAlergiaTexto, alertasAnticoagulante, clearanceCreatinina, diaATB, ehAntibioticoTerapeutico, prescricaoPre, textoClearance } from '../core/prescricao.js';
import { importarTextoTasy } from '../core/resumo.js';
import {
  adicionarHistorico,
  alertasClinicos,
  diasInternacao,
  evoluidoHoje,
  moverParaLixeira,
  novoPaciente,
  prescritoHoje,
  restaurarDaLixeira,
  ultimoDoTipo,
} from '../core/store.js';
import { calcDPO, fmtData, hojeISO, idadeSexo, paraTasy, ph, rotuloDPO, temAlergia, textoAlergias, textoDPO, uid } from '../core/util.js';
import { app } from './app.js';
import { botao, campo, confirmar, copiar, escolhas, h, icone, imprimir, modal, toast } from './dom.js';

const CAMPOS = [
  ['nome', 'Nome', 'text', { required: true, autocomplete: 'off', classe: 'largo' }],
  ['leito', 'Leito', 'text', {}],
  ['idade', 'Idade', 'text', { inputmode: 'numeric', placeholder: 'anos' }],
  ['sexo', 'Sexo', 'select', {}],
  ['peso', 'Peso (kg)', 'text', { inputmode: 'decimal' }],
  ['creatinina', 'Creatinina (mg/dL)', 'text', { inputmode: 'decimal', placeholder: 'ex.: 1,2' }],
  ['dataInternacao', 'Data da internação', 'date', {}],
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
  const usoContinuo = iniciais ? h('textarea', { name: 'usoContinuo', rows: 3, value: iniciais.usoContinuo || '', placeholder: 'Uma medicação por linha' }) : null;
  if (usoContinuo) grade.append(campo('Uso contínuo (vai para a prescrição)', usoContinuo, { classe: 'largo' }));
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
  if (dados.creatinina !== (p?.creatinina || '')) dados.creatininaEm = dados.creatinina ? app.hojeReal() : '';
  if (p) {
    app.store.atualizarPaciente(p.id, dados);
    toast('Dados atualizados.');
    return p;
  }
  const novo = novoPaciente({
    ...dados,
    ...(iniciais?.resumo ? { resumo: iniciais.resumo } : {}),
  });
  novo.prescricao = prescricaoPre({ usoContinuo: usoContinuo?.value.trim() || '' });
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

export function textoTudo(p) {
  const { texto, mudou } = textoDoDia(app.estado, p, app.hoje(), app.hojeReal());
  if (mudou) app.salvar();
  return texto;
}

/** Copia evolução + prescrição; antes confirma se há alergia ou se a evolução ainda é só o texto padrão. */
export async function copiarTudo(p) {
  const texto = textoTudo(p);
  const avisos = [];
  const alergias = alertasAlergia(p, p.prescricao || prescricaoPre());
  if (alergias.length) avisos.push(`Há medicação incompatível com a alergia cadastrada (${alergias.join('; ')}).`);
  avisos.push(...alertasAnticoagulante(p.prescricao));
  const falta = mudancasPara(p, app.hoje());
  if (falta)
    avisos.push(
      `A prescrição de ${rotuloDia(falta.origem, app.hojeReal())} mudou depois que este dia foi preparado e isto não está no texto: ${linhasMudanca(falta, app.hojeReal()).join('; ')}. Decida na aba Prescrição.`,
    );
  if (!p.evolucao?.mexido && !evoluidoHoje(app.estado, p.id, app.hoje()))
    avisos.push(`A evolução de ${app.rotuloHoje()} ainda não foi feita: o texto é o padrão, com tudo normal.`);
  const velha = identificacaoAntiga(p, p.evolucao, app.hoje());
  if (velha) avisos.push(`A evolução foi escrita com dados antigos (${velha}). Corrija na aba Evolução.`);
  if (avisos.length && !(await confirmar({ titulo: 'Conferir antes de copiar', texto: avisos.join(' '), ok: 'Copiar assim mesmo', perigo: true }))) return;
  await copiar(texto, { aviso: 'Evolução + prescrição copiadas' });
}

/** Aviso vermelho quando o texto (receita, alta, modelo) cita remédio da alergia cadastrada. */
export function avisoAlergiaTexto(p, id) {
  const host = h('div', { 'aria-live': 'polite' });
  const atualizar = (texto) => {
    const achados = alertasAlergiaTexto(texto, p.alergias);
    host.replaceChildren(
      achados.length
        ? h('div', { class: 'alerta', role: 'alert', id }, icone('alerta'), h('div', null, 'ALERTA DE ALERGIA: corrija o texto antes de entregar', h('ul', null, achados.map((a) => h('li', null, a)))))
        : '',
    );
  };
  return { host, atualizar };
}

export async function darAlta(p) {
  const hoje = app.hoje();
  const cNorm = String(p.cirurgia || '').toLowerCase();
  const modInicial = cNorm.includes('apendic')
    ? 'apendicectomia'
    : cNorm.includes('colecist')
      ? 'colecistectomia'
      : cNorm.includes('hern')
        ? 'hernioplastia'
        : cNorm.includes('laparot')
          ? 'laparotomia'
          : 'geral';
  const selCir = h(
    'select',
    { value: modInicial },
    CIRURGIAS_ALTA.map((c) => h('option', { value: c.id }, c.rotulo)),
  );
  const rascunho = h('textarea', {
    class: 'saida',
    style: { minHeight: '11rem' },
    value: gerarRascunhoAlta(p, app.estado, { hoje, local: app.config.local, cirurgiaModelo: modInicial }),
    id: 'rascunho-alta-modal',
  });
  const alergia = avisoAlergiaTexto(p, 'alerta-alergia-alta');
  alergia.atualizar(rascunho.value);
  rascunho.addEventListener('input', () => alergia.atualizar(rascunho.value));
  selCir.addEventListener('change', () => {
    rascunho.value = gerarRascunhoAlta(p, app.estado, { hoje, local: app.config.local, cirurgiaModelo: selCir.value });
    alergia.atualizar(rascunho.value);
  });
  const itensCheck = [
    'Receita domiciliar pronta / impressa',
    'Orientações pós-operatórias, ferida e sinais de alarme entregues',
    'Retorno ambulatorial agendado',
  ];
  const marcados = new Set();
  const ok = await modal({
    titulo: 'Alta hospitalar',
    largura: 'min(48rem, calc(100vw - 1.5rem))',
    corpo: h(
      'div',
      { class: 'pilha' },
      h('p', { class: 'dica' }, `Rascunho montado com os dados da internação de "${p.nome || 'sem nome'}". Revise e edite antes de confirmar a alta.`),
      h(
        'div',
        { class: 'acoes' },
        campo('Modelo por cirurgia', selCir),
        botao('Copiar rascunho', { icone: 'copiar', classe: 'pequeno', onClick: () => copiar(rascunho.value, { aviso: 'Rascunho de alta copiado' }) }),
        botao('Imprimir', { icone: 'imprimir', classe: 'pequeno', onClick: () => imprimir('Resumo e Orientações de Alta', rascunho.value) }),
      ),
      alergia.host,
      rascunho,
      h(
        'div',
        { class: 'pilha' },
        h('span', { class: 'rotulo' }, 'Conferência rápida antes da alta'),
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
  p.status = 'alta';
  p.altaEm = new Date().toISOString();
  adicionarHistorico(app.estado, {
    pacienteId: p.id,
    pacienteNome: p.nome,
    tipo: 'alta',
    titulo: 'Alta hospitalar',
    texto: paraTasy(rascunho.value, { markdown: false }),
  });
  app.salvar();
  toast('Alta registrada. Prontuário em Históricos (altas).');
  app.navegar('#/lista/altas');
}

export async function reinternar(p) {
  const hoje = app.hojeReal();
  // Alta de hoje costuma ser engano; alta de outro dia costuma ser internação nova.
  let tipo = p.altaEm && hojeISO(new Date(p.altaEm)) === hoje ? 'mesma' : 'nova';
  const dia = h('input', { type: 'date', value: hoje, max: hoje, id: 'reinternar-dia' });
  const outro = h('input', { type: 'checkbox', id: 'reinternar-outro' });
  const abertas = (p.pendencias || []).filter((x) => !x.feita).map((x) => x.texto);
  const manter = h('input', { type: 'checkbox', id: 'reinternar-pendencias' });
  const detalhes = h(
    'div',
    { class: 'pilha' },
    campo('Data da nova internação', dia),
    h('label', { class: 'check' }, outro, 'É outro problema: limpar diagnóstico e cirurgia'),
    abertas.length ? h('label', { class: 'check' }, manter, `Manter as pendências antigas: ${abertas.join('; ')}`) : null,
    h('p', { class: 'dica' }, 'A prescrição volta ao pré-operatório, mantendo o uso contínuo. A anterior e as pendências antigas ficam no Histórico.'),
  );
  const host = h('div');
  const desenhar = () => {
    detalhes.classList.toggle('ocultar', tipo === 'mesma');
    host.replaceChildren(
      escolhas(
        [
          { id: 'nova', rotulo: 'Nova internação' },
          { id: 'mesma', rotulo: 'Desfazer a alta (mesma internação)' },
        ],
        tipo,
        (v) => ((tipo = v), desenhar()),
        { rotulo: 'Tipo de reinternação' },
      ),
    );
  };
  desenhar();
  const validar = () => {
    if (tipo === 'mesma' || (dia.value && dia.value <= hoje)) return true;
    toast('Informe a data da internação (até hoje).', 'erro');
    return false;
  };
  const ok = await modal({
    titulo: 'Reinternar',
    corpo: h('div', { class: 'pilha' }, h('p', null, `Devolver "${p.nome || 'sem nome'}" à lista de pacientes internados?`), host, detalhes),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      { rotulo: 'Reinternar', valor: true, classe: 'primario', submit: true, validar },
    ],
  });
  if (!ok) return;
  if (tipo === 'nova') {
    novaInternacao(app.estado, p, { dia: dia.value, outroProblema: outro.checked, manterPendencias: manter.checked }, hoje);
    app.salvar();
    toast('Nova internação aberta. Confira diagnóstico, peso e alergias.', 'ok', 5000);
    app.abrirPaciente(p.id, 'resumo');
    return;
  }
  p.status = 'ativo';
  p.altaEm = null;
  adicionarHistorico(app.estado, {
    pacienteId: p.id,
    pacienteNome: p.nome,
    tipo: 'alta',
    titulo: 'Alta desfeita',
    texto: `ALTA DESFEITA - ${fmtData(app.hoje())}\n${ph(p.nome, 'nome')}`,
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
      botao('Copiar tudo', {
        icone: 'copiar',
        classe: 'pequeno primario',
        titulo: 'Evolução do dia + prescrição, para colar no Tasy',
        onClick: () => copiarTudo(p),
      }),
      botao('Editar dados', {
        icone: 'editar',
        classe: 'pequeno',
        onClick: async () => {
          if (await abrirEdicaoPaciente(p)) app.render();
        },
      }),
      ativo ? '' : botao('Reinternar', { icone: 'entrar', classe: 'pequeno primario', onClick: () => reinternar(p) }),
      // Longe do "Copiar tudo", para não dar alta nem apagar sem querer no celular.
      h(
        'details',
        { class: 'menu-mais' },
        h('summary', { class: 'btn pequeno', title: 'Alta e lixeira', 'aria-label': 'Mais ações: alta e lixeira' }, '⋯', h('span', { class: 'so-computador' }, ' Mais')),
        h(
          'div',
          { class: 'acoes' },
          ativo ? botao('Dar alta', { icone: 'sair', classe: 'pequeno vermelho', onClick: () => darAlta(p) }) : null,
          botao('Mover para a lixeira', { icone: 'lixo', classe: 'pequeno perigo', onClick: () => paraLixeira(p) }),
        ),
      ),
    );
  }

  const dih = diasInternacao(p, hoje);
  const clcr = clearanceCreatinina(p);
  const clinicos = ativo ? alertasClinicos(p, hoje) : [];
  const ultEv = ultimoDoTipo(app.estado, p.id, 'evolucao', { ateODia: hoje });
  const atbs = (p.prescricao?.meds || [])
    .filter((m) => !m.suspensa && (m.dataInicio || ehAntibioticoTerapeutico(m)))
    .map((m) => {
      const d = diaATB(m, hoje);
      return `${m.nome}${d !== null ? ` (D${d})` : ''}`;
    });
  const tend = labsTendencia(p)
    .slice(0, 4)
    .map((g) => `${g.nome}: ${g.registros.slice(-2).map((r) => r.valor).join(' -> ')}`);

  const resumo10s = h(
    'div',
    { class: 'resumo-10s' },
    atbs.length ? h('div', null, h('strong', null, 'ATB: '), atbs.join(' · ')) : null,
    tend.length ? h('div', null, h('strong', null, 'Exames: '), tend.join(' · ')) : null,
    ultEv ? h('div', null, h('strong', null, `Última evolução (${fmtData(ultEv.dia)}): `), ultEv.texto.split('\n').slice(3, 7).join(' ')) : null,
  );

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
        : h('span', { class: 'etiqueta' }, 'Sem pendências'),
      p.altaPrevista ? h('span', { class: 'etiqueta petroleo' }, `Alta prevista: ${fmtData(p.altaPrevista)}`) : null,
      atbs.length ? h('span', { class: 'etiqueta petroleo' }, `ATB: ${atbs.join(', ')}`) : null,
      clinicos.map((a) => h('span', { class: `etiqueta ${a.nivel}` }, a.texto)),
      h('span', { class: 'dica', style: { marginLeft: 'auto' } }, 'Detalhes / Pendências'),
    ),
    resumo10s,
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
        dih !== null ? h('span', { class: 'etiqueta' }, `${dih}º DIH`) : null,
        dpo !== null ? h('span', { class: 'etiqueta petroleo' }, rotuloDPO(dpo)) : null,
        p.status === 'alta' ? h('span', { class: 'etiqueta verde' }, `ALTA em ${fmtData(p.altaEm)}`) : null,
        ativo
          ? evoluidoHoje(app.estado, p.id, hoje)
            ? h('span', { class: 'etiqueta verde' }, `evoluído ${app.rotuloHoje()}`)
            : h('span', { class: 'etiqueta vermelho' }, `sem evolução ${app.rotuloHoje()}`)
          : null,
        ativo && prescritoHoje(app.estado, p.id, hoje) ? h('span', { class: 'etiqueta verde' }, `prescrito ${app.rotuloHoje()}`) : null,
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
      item('Função renal', clcr ? textoClearance(clcr) : '[falta creatinina, peso, idade ou sexo]'),
    ),
    extras,
  );
  return el;
}
