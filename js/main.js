import {
  LOCAIS,
  MEDICO,
  MODELO_IA_PADRAO,
  MODELO_OPENAI_PADRAO,
  MODELOS_IA_POR_PROVEDOR,
  PROVEDORES_IA,
  ZOOM,
} from './core/config.js';
import {
  SENHA_MINIMA,
  altasAntigas,
  arquivoEmTexto,
  backupEmTexto,
  backupTemSenha,
  estadoParaBackup,
  juntarArquivo,
  lerBackupTexto,
  quantosBackups,
  removerArquivados,
  senhaSuportada,
  tamanhoDe,
} from './core/backup.js';
import { semear } from './core/seed.js';
import { CHAVE_STORAGE, ESPACO_AVISO, LIMITE_STORAGE, Store } from './core/store.js';
import { fmtData, fmtHora, hojeISO, normalizar, somarDias } from './core/util.js';
import { ErroIA, testarIA } from './ai.js';
import { aoLigarRecurso, claude } from './claude.js';
import { Nuvem } from './nuvem.js';
import { ABAS, app } from './ui/app.js';
import { abrirEdicaoPaciente } from './ui/cabecalho.js';
import { menuMais, anexar, botao, campo, confirmar, copiar, escolhas, h, icone, limpar, modal, ocupado, salvarNoClaude, toast } from './ui/dom.js';
import { renderLista } from './ui/lista.js';
import { renderPaciente, renderLivre } from './ui/paciente.js';
import { ditando, pararDitado } from './ui/voz.js';

const store = new Store();
app.store = store;
const { novo: semDadosAqui, removidos, corrompido } = (() => {
  const r = store.carregar();
  if (r.novo) {
    semear(store.estado);
    store.salvarAgora();
  }
  return r;
})();

const nuvem = new Nuvem(store, {
  dadosDaqui: !semDadosAqui && !corrompido,
  aoMudarSituacao: (situacao) => {
    if (situacao === 'ok') store.persistente = true;
    renderTopo();
    if (situacao !== 'buscando' && app.rota.tela === 'paciente' && !app.paciente(app.rota.id)) render();
    if (situacao === 'ok') store.emitir('salvo', 'conta');
  },
  aoReceber: () => {
    aplicarAparencia();
    renderTopo();
    redesenharQuandoDer();
  },
  aoConflitar: (nomes) => toast(`Mudado em dois aparelhos ao mesmo tempo: ${nomes.join(', ')}. Ficou o que está neste; confira.`, 'erro', 9000),
  aoSalvar: () => store.emitir('salvo', 'conta'),
  aoErro: (_, primeira) => {
    store.emitir('erro-conta');
    if (primeira) toast('Não consegui salvar na sua conta. Vou continuar tentando; não feche o app.', 'erro', 8000);
  },
});

const raiz = document.getElementById('app');
const principal = h('main', { class: 'principal', id: 'principal', tabindex: '-1' });
const lateral = h('nav', { class: 'lateral', 'aria-label': 'Menu principal' });
const topo = h('header', { class: 'topbar' });
limpar(raiz);
anexar(raiz, [topo, lateral, principal]);

/* ------------------------------- Rotas ------------------------------- */

function lerRota() {
  const partes = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (partes[0] === 'p' && partes[1]) {
    const aba = ABAS.some((a) => a.id === partes[2]) ? partes[2] : 'evolucao';
    return { tela: 'paciente', id: partes[1], aba };
  }
  if (partes[0] === 'livre') {
    const aba = ABAS.some((a) => a.id === partes[1]) ? partes[1] : 'evolucao';
    return { tela: 'livre', aba };
  }
  if (partes[0] === 'lista') return { tela: 'lista', filtro: partes[1] || 'todos' };
  return { tela: 'lista', filtro: 'todos' };
}

function irParaAba(aba) {
  if (app.rota.tela === 'paciente') {
    app.abrirPaciente(app.rota.id, aba);
    return;
  }
  app.navegar('#/livre/' + aba);
}

async function novoPaciente() {
  const p = await abrirEdicaoPaciente(null);
  if (p) {
    toast('Paciente criado (prescrição pré-operatória carregada).');
    app.abrirPaciente(p.id, 'resumo');
  }
}

const ITENS_MENU = [
  { id: 'lista', rotulo: 'Pacientes', titulo: 'Lista de pacientes', icone: 'lista', tecla: '0', ir: () => app.navegar('#/lista/todos') },
  { id: 'plantao', rotulo: 'Plantão', titulo: 'Lista do plantão', icone: 'plantao', tecla: '7', ir: () => app.navegar('#/lista/plantao') },
  { sep: true },
  ...ABAS.map((a) => ({ id: a.id, rotulo: a.rotulo, titulo: `${a.rotulo} (sem paciente)`, icone: a.icone, tecla: a.tecla, ir: () => app.navegar('#/livre/' + a.id) })),
  { sep: true },
  { id: 'altas', rotulo: 'Históricos (altas)', rotuloCelular: 'Altas', icone: 'altas', tecla: '6', ir: () => app.navegar('#/lista/altas') },
];

function itemAtivo() {
  const r = app.rota;
  if (r.tela === 'livre') return r.aba;
  if (r.tela === 'paciente') return 'lista';
  if (r.filtro === 'plantao') return 'plantao';
  if (r.filtro === 'altas') return 'altas';
  return 'lista';
}

function renderLateral() {
  const ativo = itemAtivo();
  limpar(lateral);
  lateral.append(
    h(
      'a',
      { href: '#/novo', class: 'novo', title: 'Novo paciente (Alt+N)', onclick: (e) => (e.preventDefault(), novoPaciente()) },
      icone('mais'),
      'Novo',
    ),
  );
  for (const it of ITENS_MENU) {
    if (it.sep) {
      lateral.append(h('div', { class: 'sep', role: 'presentation' }));
      continue;
    }
    lateral.append(
      h(
        'a',
        {
          href: '#',
          title: `${it.titulo || it.rotulo} (Alt+${it.tecla})`,
          'aria-current': ativo === it.id ? 'page' : null,
          'data-menu': it.id,
          onclick: (e) => {
            e.preventDefault();
            it.ir();
          },
        },
        icone(it.icone),
        it.rotuloCelular ? h('span', { 'data-celular': it.rotuloCelular }, it.rotulo) : it.rotulo,
      ),
    );
  }
}

/* ------------------------------- Barra superior ------------------------------- */

const statusSalvo = h('span', { class: 'status-salvo', 'data-estado': 'salvo', role: 'status' }, icone('check'), h('span', null, 'Salvo'));

store.on((status, detalhe) => {
  const txt = statusSalvo.querySelector('span:last-child');
  // Com a conta ligada, só diz "Salvo" quando chegou lá.
  if (status === 'salvo' && nuvem.pronta && detalhe !== 'conta' && !nuvem.recebendo && nuvem.temMudanca()) status = 'salvando';
  if (detalhe === 'conta') detalhe = new Date();
  if (status === 'erro-conta') {
    statusSalvo.dataset.estado = 'erro';
    txt.textContent = 'Não salvo na conta';
    return;
  }
  statusSalvo.dataset.estado = status;
  if (status === 'salvando') txt.textContent = 'Salvando…';
  else if (status === 'salvo') txt.textContent = `Salvo ${fmtHora(detalhe)}`;
  else txt.textContent = 'Erro ao salvar';
  if (status === 'erro') toast('Não foi possível salvar no navegador (armazenamento cheio?). Em Configurações, faça um backup e toque em "Arquivar altas antigas".', 'erro', 6000);
});

function aplicarAparencia() {
  const c = app.config;
  c.zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, Number(c.zoom) || ZOOM.padrao));
  document.documentElement.style.setProperty('--zoom', String(c.zoom / 100));
  document.documentElement.dataset.tema = c.tema === 'escuro' ? 'escuro' : 'claro';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c.tema === 'escuro' ? '#0b1416' : '#0b5c6b');
}

function mudarZoom(delta) {
  const c = app.config;
  c.zoom = delta === 0 ? ZOOM.padrao : Math.min(ZOOM.max, Math.max(ZOOM.min, c.zoom + delta));
  aplicarAparencia();
  app.salvar();
  renderTopo();
}

function alternarTema() {
  app.config.tema = app.config.tema === 'escuro' ? 'claro' : 'escuro';
  aplicarAparencia();
  app.salvar();
  renderTopo();
}

const busca = h('input', {
  type: 'search',
  id: 'busca',
  placeholder: 'Buscar paciente, leito, diagnóstico…',
  autocomplete: 'off',
  'aria-label': 'Buscar paciente (atalho /)',
});
const listaBusca = h('ul', { class: 'resultados ocultar', role: 'listbox' });
let selecionado = 0;

function resultadosBusca() {
  const q = normalizar(busca.value);
  if (!q) return [];
  return app.estado.pacientes
    .filter((p) => p.status !== 'lixeira')
    .filter((p) => normalizar([p.nome, p.leito, p.diagnostico, p.cirurgia].join(' ')).includes(q))
    .slice(0, 8);
}

function renderBusca() {
  const rs = resultadosBusca();
  limpar(listaBusca);
  listaBusca.classList.toggle('ocultar', !busca.value.trim());
  if (!busca.value.trim()) return;
  if (!rs.length) {
    listaBusca.append(h('li', { class: 'dica', style: { padding: '0.5rem' } }, 'Nenhum paciente encontrado.'));
    return;
  }
  selecionado = Math.min(selecionado, rs.length - 1);
  rs.forEach((p, i) =>
    listaBusca.append(
      h(
        'li',
        { role: 'option', 'aria-selected': String(i === selecionado) },
        h(
          'button',
          { type: 'button', class: i === selecionado ? 'ativo' : '', onmousedown: (e) => e.preventDefault(), onclick: () => escolherBusca(p) },
          p.nome || '(sem nome)',
          h('small', null, [`Leito ${p.leito || '-'}`, p.diagnostico, p.status === 'alta' ? 'ALTA' : ''].filter(Boolean).join(' · ')),
        ),
      ),
    ),
  );
}

function escolherBusca(p) {
  busca.value = '';
  renderBusca();
  busca.blur();
  app.abrirPaciente(p.id, p.status === 'alta' ? 'historico' : 'evolucao');
}

busca.addEventListener('input', () => {
  selecionado = 0;
  renderBusca();
});
busca.addEventListener('keydown', (e) => {
  const rs = resultadosBusca();
  if (e.key === 'ArrowDown') selecionado = Math.min(rs.length - 1, selecionado + 1);
  else if (e.key === 'ArrowUp') selecionado = Math.max(0, selecionado - 1);
  else if (e.key === 'Enter' && rs[selecionado]) escolherBusca(rs[selecionado]);
  else if (e.key === 'Escape') {
    busca.value = '';
    busca.blur();
  } else return;
  e.preventDefault();
  renderBusca();
});
busca.addEventListener('blur', () => setTimeout(() => listaBusca.classList.add('ocultar'), 150));
busca.addEventListener('focus', renderBusca);

let buscaAbertaMobile = false;

/** Escolhe o dia para preparar evolução e prescrição (volta para hoje sozinho no dia seguinte). */
function escolherDataTrabalho() {
  const real = app.hojeReal();
  let dlg;
  const escolher = (iso) => {
    dlg?.close();
    app.definirDataTrabalho(iso === real ? null : iso);
  };
  const opcoes = ['Hoje', 'Amanhã', 'Depois de amanhã'].map((r, n) => {
    const d = somarDias(real, n);
    return { id: d, rotulo: n ? `${r} (${fmtData(d).slice(0, 5)})` : r };
  });
  const outra = h('input', { type: 'date', id: 'data-trabalho-outra', min: somarDias(real, 1), value: app.hoje() > real ? app.hoje() : '' });
  outra.addEventListener('change', () => outra.value > real && escolher(outra.value));
  modal({
    titulo: 'Preparar para qual dia?',
    corpo: h(
      'div',
      null,
      h('p', { class: 'dica' }, 'Evolução, prescrição, DPO e dia do antibiótico passam a usar o dia escolhido. No dia seguinte o app volta sozinho para hoje.'),
      escolhas(opcoes, app.hoje(), escolher, { rotulo: 'Dia de trabalho' }),
      h('label', { class: 'campo', style: { marginTop: '0.8rem' } }, h('span', { class: 'rotulo' }, 'Outra data'), outra),
    ),
    aoAbrir: (d) => (dlg = d),
  });
}

const AVISOS_CONTA = {
  buscando: 'Buscando seus pacientes na sua conta…',
  'sem-resposta': 'Sua conta não respondeu ainda: nada está sendo salvo nela',
  ilegivel: 'Não consegui abrir os dados da sua conta. Nada foi apagado',
};

function faixaSalvamento() {
  const aviso = AVISOS_CONTA[nuvem.situacao];
  if (!aviso && store.persistente) return null;
  return h(
    'div',
    { class: 'faixa-preparo faixa-memoria', role: 'status', 'data-conta': nuvem.situacao },
    icone('alerta'),
    h('strong', null, aviso || 'Nada fica salvo ao fechar'),
    nuvem.situacao === 'buscando' ? null : botao('Backup', { classe: 'pequeno', id: 'btn-backup-rapido', onClick: abrirBackupRapido }),
  );
}

function renderTopo() {
  const c = app.config;
  limpar(topo);
  const dia = app.hoje();
  const preparando = dia !== app.hojeReal();
  const ddmm = fmtData(dia).slice(0, 5);
  const rotulo = app.rotuloHoje();
  const textoDia = !preparando ? 'Hoje' : rotulo === ddmm ? ddmm : `${rotulo[0].toUpperCase()}${rotulo.slice(1)} · ${ddmm}`;
  const semana = new Date(`${dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  const local = LOCAIS[c.local] ? c.local : 'HP';
  const emPaciente = app.rota?.tela === 'paciente';
  anexar(topo, [
    emPaciente
      ? botao('', {
          icone: 'voltar',
          classe: 'fantasma icone so-celular btn-voltar',
          id: 'btn-voltar-lista',
          titulo: 'Voltar para lista de pacientes',
          'aria-label': 'Voltar para lista',
          onClick: () => app.navegar('#/lista/todos'),
        })
      : null,
    h(
      'a',
      { class: 'marca', href: '#/lista/todos', title: 'Lista de pacientes' },
      h('img', { src: 'icons/logo.svg', alt: '' }),
      h('span', { class: 'texto-marca' }, 'Prontuário ', h('span', { class: 'rapido' }, 'rápido')),
    ),
    h(
      'div',
      { class: 'locais', role: 'group', 'aria-label': 'Local de atendimento' },
      Object.values(LOCAIS).map((l) =>
        h(
          'button',
          {
            type: 'button',
            'aria-pressed': String(local === l.sigla),
            title: `${l.linhas.join(' - ')}`,
            onclick: () => {
              c.local = l.sigla;
              app.salvar();
              renderTopo();
              app.render();
              toast(`Local: ${l.curto}`);
            },
          },
          l.sigla,
        ),
      ),
    ),
    h('div', { class: `busca${buscaAbertaMobile ? ' aberta' : ''}`, role: 'search' }, icone('busca'), busca, h('kbd', null, '/'), listaBusca),
    store.persistente ? statusSalvo : null,
    h(
      'div',
      { class: 'ferramentas' },
      botao(textoDia, {
        icone: 'calendario',
        classe: 'pequeno btn-data',
        id: 'btn-data-trabalho',
        titulo: 'Preparar evolução e prescrição de outro dia',
        'aria-label': `Dia de trabalho: ${textoDia}`,
        'data-preparando': String(preparando),
        onClick: escolherDataTrabalho,
      }),
      emPaciente
        ? botao('', {
            icone: 'busca',
            classe: 'fantasma icone so-celular',
            id: 'btn-busca-mobile',
            titulo: 'Buscar paciente',
            'aria-label': 'Buscar paciente',
            onClick: () => {
              buscaAbertaMobile = !buscaAbertaMobile;
              renderTopo();
              if (buscaAbertaMobile) setTimeout(() => busca.focus(), 20);
            },
          })
        : null,
      c.pinHash
        ? botao('Bloquear', {
            icone: 'sair',
            classe: 'fantasma pequeno',
            id: 'btn-bloquear',
            titulo: 'Bloquear tela (PIN LGPD)',
            onClick: exigirPin,
          })
        : null,
      botao('Backup', { icone: 'baixar', classe: 'pequeno', id: 'btn-backup-topo', titulo: 'Copiar ou colar o backup (guarde no app de notas)', onClick: abrirBackupRapido }),
      botao('', { icone: 'config', classe: 'fantasma icone', titulo: 'Configurações (aparência, IA, backup, atalhos)', onClick: abrirConfiguracoes, 'aria-label': 'Configurações' }),
    ),
    preparando
      ? h(
          'div',
          { class: 'faixa-preparo', role: 'status' },
          icone('calendario'),
          h('span', null, h('strong', null, `Preparando para ${semana}, ${ddmm}`), ' — não é hoje'),
          botao('Voltar para hoje', { classe: 'pequeno', id: 'btn-voltar-hoje', onClick: () => app.definirDataTrabalho(null) }),
        )
      : null,
    faixaSalvamento(),
  ]);
}

/* ------------------------------- Configurações ------------------------------- */

const ATALHOS_TECLADO = [
  ['Alt+N', 'Novo paciente'],
  ['Alt+0', 'Lista de pacientes'],
  ['Alt+1', 'Resumo'],
  ['Alt+2', 'Evolução'],
  ['Alt+3', 'Prescrição'],
  ['Alt+4', 'Modelos'],
  ['Alt+5', 'Histórico'],
  ['Alt+6', 'Históricos (altas)'],
  ['Alt+7', 'Lista do plantão'],
  ['Alt+8', 'Encaminhamento'],
  ['Alt+9', 'Procedimentos'],
  ['/', 'Buscar'],
  ['Alt+- / Alt+=', 'Diminuir / aumentar o zoom'],
];

function marcarBackupFeito() {
  app.config.ultimoBackupEm = new Date().toISOString();
  app.config.lembreteBackupAdiadoAte = '';
  app.salvar();
  renderTopo();
}

/** Texto do backup, já com a senha configurada. O erro aparece só quando for usado. */
function prepararBackup() {
  const pronto = backupEmTexto(app.estado, app.config.backupSenha);
  pronto.catch(() => {});
  return pronto;
}

/** Abre o backup; se tiver senha, tenta a deste aparelho e depois pergunta. null = inválido, undefined = desistiu. */
async function abrirBackup(texto) {
  if (!backupTemSenha(texto)) return lerBackupTexto(texto);
  let senha = app.config.backupSenha;
  while (true) {
    const novo = senha ? await lerBackupTexto(texto, senha) : null;
    if (novo) return novo;
    const inp = h('input', { type: 'password', id: 'backup-senha-abrir', autocomplete: 'off' });
    const dica = senha ? 'A senha não abriu este backup. Confira e tente de novo (ou o texto veio cortado).' : 'Digite a senha usada quando este backup foi feito.';
    const ok = await modal({
      titulo: 'Backup com senha',
      corpo: h('div', { class: 'pilha' }, h('p', { class: 'dica' }, dica), campo('Senha do backup', inp)),
      acoes: [
        { rotulo: 'Cancelar', valor: false },
        { rotulo: 'Abrir backup', valor: true, classe: 'primario', submit: true, validar: () => Boolean(inp.value) },
      ],
      aoAbrir: () => inp.focus(),
    });
    if (!ok) return undefined;
    senha = inp.value.trim();
  }
}

/** Devolve o nome do arquivo, ou null se não foi salvo. */
async function baixarTexto(conteudo, nome) {
  const comSenha = Boolean(app.config.backupSenha);
  if (claude.dentro) {
    const final = `${nome}-${hojeISO()}.${comSenha ? 'txt' : 'json'}`;
    return (await salvarNoClaude(final, conteudo)) ? final : null;
  }
  const blob = new Blob([conteudo], { type: comSenha ? 'text/plain' : 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${nome}-${hojeISO()}.${comSenha ? 'txt' : 'json'}` });
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
  return a.download;
}

async function baixarBackup() {
  const comSenha = Boolean(app.config.backupSenha);
  if (!(await baixarTexto(comSenha ? await prepararBackup() : JSON.stringify(estadoParaBackup(app.estado), null, 2), 'prontuario-rapido-backup'))) return;
  marcarBackupFeito();
  toast(`Arquivo de backup gerado ${comSenha ? 'com senha' : '(sem chaves de IA nem PIN)'}.`);
}

/** Baixa um arquivo com as altas antigas e, só depois de o médico conferir, tira elas do app. */
async function arquivarAltas() {
  const dias = h(
    'select',
    { id: 'arquivar-dias', value: '30' },
    [90, 60, 30, 15].map((d) => h('option', { value: String(d) }, `Altas há mais de ${d} dias`)),
  );
  const info = h('p', { id: 'arquivar-info', 'aria-live': 'polite' });
  const escolhidos = () => altasAntigas(app.estado, Number(dias.value)).map((p) => p.id);
  const desenhar = () => {
    const ids = escolhidos();
    info.textContent = ids.length
      ? `${ids.length} paciente(s). Libera cerca de ${Math.max(1, Math.round((tamanhoDe(app.estado, ids) / LIMITE_STORAGE) * 100))}% do espaço.`
      : 'Nenhuma alta tão antiga. Escolha menos dias.';
  };
  dias.addEventListener('change', desenhar);
  desenhar();
  const baixar = await modal({
    titulo: 'Arquivar altas antigas',
    corpo: h(
      'div',
      { class: 'pilha' },
      h('p', { class: 'dica' }, 'Guarda esses pacientes num arquivo e depois tira do app, para sobrar espaço. Quem está internado não muda.'),
      campo('Quais', dias),
      info,
    ),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      { rotulo: 'Baixar arquivo', valor: true, classe: 'primario', submit: true, validar: () => escolhidos().length > 0 || (toast('Nenhuma alta tão antiga.', 'erro'), false) },
    ],
  });
  if (!baixar) return;
  const ids = escolhidos();
  const nome = await baixarTexto(await arquivoEmTexto(app.estado, ids, app.config.backupSenha), 'prontuario-altas-arquivadas');
  if (!nome) {
    toast('O arquivo não foi salvo: nada foi tirado do app.', 'erro', 6000);
    return;
  }
  const ok = await confirmar({
    titulo: 'O arquivo foi salvo?',
    texto: `Procure "${nome}" nos Downloads do aparelho e guarde em lugar seguro. Só então tire ${ids.length} paciente(s) do app. Para ver de novo: Configurações, "Importar arquivo".`,
    ok: 'Já conferi: tirar do app',
    perigo: true,
  });
  if (!ok) {
    toast('Nada foi tirado do app.');
    return;
  }
  removerArquivados(app.estado, ids);
  if (ids.includes(app.config.ultimoPaciente)) app.config.ultimoPaciente = null;
  if (!store.salvarAgora()) return;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  app.navegar('#/lista/todos');
  toast(`${ids.length} paciente(s) arquivado(s). Espaço usado: ${Math.round(store.ocupacao() * 100)}%.`, 'ok', 6000);
}

/** Arquivo de altas: soma aos pacientes atuais, sem substituir nada. */
async function somarArquivo(arquivo) {
  const ok = await confirmar({
    titulo: 'Importar altas arquivadas',
    texto: `O arquivo tem ${arquivo.pacientes.length} paciente(s) de alta. Eles voltam para "Históricos (altas)"; os pacientes que já estão no app não mudam.`,
    ok: 'Importar',
  });
  if (!ok) return;
  const antes = { pacientes: [...app.estado.pacientes], historico: [...app.estado.historico] };
  const n = juntarArquivo(app.estado, arquivo);
  if (n && !store.salvarAgora()) {
    Object.assign(app.estado, antes);
    store.salvarAgora();
    toast('O arquivo não coube neste navegador. Nada mudou.', 'erro', 8000);
    return;
  }
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  app.navegar('#/lista/altas');
  toast(n ? `${n} paciente(s) de volta em Históricos (altas).` : 'Esses pacientes já estão no app.', 'ok', 5000);
}

async function aplicarBackup(novo) {
  if (novo.arquivo) {
    await somarArquivo(novo);
    return;
  }
  const { geradoEm } = novo;
  delete novo.geradoEm;
  const daqui = app.estado;
  const maisNovo = geradoEm && [...daqui.pacientes, ...daqui.historico].some((x) => x.atualizadoEm > geradoEm);
  const ok = await confirmar({
    titulo: 'Restaurar backup',
    texto: [
      `Backup ${geradoEm ? `feito em ${fmtData(geradoEm)} às ${fmtHora(geradoEm)}` : 'sem data'}: ${novo.pacientes.length} paciente(s) e ${novo.historico.length} registro(s).`,
      `Neste aparelho: ${daqui.pacientes.length} paciente(s) e ${daqui.historico.length} registro(s).`,
      maisNovo ? 'ATENÇÃO: há alterações neste aparelho mais novas que o backup.' : '',
      'Substituir os dados atuais pelos do backup? Dá para desfazer em Configurações.',
    ]
      .filter(Boolean)
      .join(' '),
    ok: 'Substituir',
    perigo: true,
  });
  if (!ok) return;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  if (nuvem.pronta) await nuvem.guardarAntes().catch(() => {});
  if (!trocarTudo(novo)) return;
  toast('Backup restaurado. Para voltar atrás: Configurações, "Desfazer restauração".', 'ok', 6000);
}

/** Troca todos os dados pelos de um backup ou cópia. false = não coube e nada mudou. */
function trocarTudo(novo) {
  // Mantém chaves de IA e PIN já configurados neste aparelho se o backup não trouxer.
  const atualCfg = app.config;
  if (!novo.config.iaChave && atualCfg.iaChave) novo.config.iaChave = atualCfg.iaChave;
  if (!novo.config.iaChaveOpenAI && atualCfg.iaChaveOpenAI) novo.config.iaChaveOpenAI = atualCfg.iaChaveOpenAI;
  if (!novo.config.pinHash && atualCfg.pinHash) novo.config.pinHash = atualCfg.pinHash;
  novo.config.backupSenha = atualCfg.backupSenha || '';
  novo.config.ultimoBackupEm = new Date().toISOString();
  novo.config.lembreteBackupAdiadoAte = '';
  if (!store.substituir(novo)) {
    toast('O backup não coube neste navegador. Nada foi trocado: seus dados continuam como estavam.', 'erro', 8000);
    return false;
  }
  aplicarAparencia();
  renderTopo();
  app.navegar('#/lista/todos');
  return true;
}

/** Lista as cópias automáticas guardadas na conta e volta para a escolhida. */
async function voltarDia() {
  let lista;
  try {
    lista = await nuvem.indiceCopias();
  } catch {
    toast('Não consegui ler as cópias agora. Tente de novo em instantes.', 'erro', 5000);
    return;
  }
  const quando = (c) => `${c.antes ? 'Antes de restaurar, ' : ''}${fmtData(c.dia)} às ${fmtHora(c.em)}`;
  let escolhida = null;
  await modal({
    titulo: 'Voltar a um dia anterior',
    corpo: lista.length
      ? [
          h('p', { class: 'dica' }, 'Como os dados estavam no fim de cada dia de uso (últimos 10).'),
          h(
            'div',
            { id: 'lista-copias', style: { display: 'grid', gap: '0.5rem', justifyItems: 'start' } },
            lista.map((c) =>
              botao(`${quando(c)} · ${c.pacientes} paciente(s)`, {
                classe: 'pequeno',
                onClick: (e) => {
                  escolhida = c;
                  e.target.closest('dialog').close();
                },
              }),
            ),
          ),
        ]
      : h('p', null, 'Ainda não há cópias. A primeira é guardada sozinha no próximo dia em que você usar o app.'),
  });
  if (!escolhida) return;
  const novo = await nuvem.lerCopia(escolhida).catch(() => null);
  if (!novo) {
    toast('Não consegui abrir essa cópia. Nada foi trocado.', 'erro', 6000);
    return;
  }
  const ok = await confirmar({
    titulo: 'Voltar a um dia anterior',
    texto: `Os dados voltam a ser os de ${fmtData(escolhida.dia)} às ${fmtHora(escolhida.em)}: ${novo.pacientes.length} paciente(s) e ${novo.historico.length} registro(s). Agora há ${app.estado.pacientes.length} paciente(s) e ${app.estado.historico.length} registro(s). O que foi feito depois sai do app, mas fica guardado nesta mesma lista. Voltar?`,
    ok: 'Voltar',
    perigo: true,
  });
  if (!ok) return;
  try {
    await nuvem.guardarAntes();
  } catch {
    toast('Não consegui guardar os dados de agora, então não troquei nada. Tente de novo.', 'erro', 6000);
    return;
  }
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  delete novo.geradoEm;
  if (trocarTudo(novo)) toast(`Dados de ${fmtData(escolhida.dia)} de volta. Para desfazer, use a mesma lista.`, 'ok', 6000);
}

async function desfazerRestauracao() {
  const c = store.copiaAnterior();
  if (!c) return;
  const ok = await confirmar({
    titulo: 'Desfazer restauração',
    texto: `Voltar aos dados de antes da restauração de ${fmtData(c.em)} às ${fmtHora(c.em)} (${c.estado.pacientes.length} paciente(s))? O que foi feito depois dela será perdido.`,
    ok: 'Voltar aos dados anteriores',
    perigo: true,
  });
  if (!ok) return;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  if (!store.desfazerSubstituicao()) {
    toast('Não foi possível desfazer. Nada foi trocado.', 'erro', 6000);
    return;
  }
  aplicarAparencia();
  renderTopo();
  app.navegar('#/lista/todos');
  toast('Dados anteriores de volta.');
}

const avisarBackupRepetido = (texto) => {
  const n = quantosBackups(texto);
  if (n > 1) toast(`Há ${n} backups nesse texto. Use só o mais recente.`, 'erro', 7000);
  return n > 1;
};

async function importarBackup(arquivo) {
  const texto = await arquivo.text();
  if (avisarBackupRepetido(texto)) return;
  const novo = await abrirBackup(texto);
  if (novo === undefined) return;
  if (novo) await aplicarBackup(novo);
  else toast('Arquivo inválido.', 'erro');
}

// O texto já vem pronto: no celular a cópia só é aceita colada ao toque no botão.
async function copiarBackup(textoPronto) {
  const texto = await textoPronto;
  if (await copiar(texto, { bruto: true, aviso: `Backup copiado ${app.config.backupSenha ? 'com senha' : '(sem chaves de IA nem PIN)'}. Cole no app de notas.` })) {
    marcarBackupFeito();
    return;
  }
  const area = h('textarea', { readonly: true, rows: 6, id: 'backup-manual', spellcheck: 'false' });
  area.value = texto;
  await modal({
    titulo: 'Copie o backup',
    corpo: h('div', { class: 'pilha' }, h('p', { class: 'dica' }, 'Toque e segure no texto, escolha Selecionar tudo e depois Copiar.'), area),
    aoAbrir: () => area.select(),
  });
}

async function colarBackup() {
  const area = h('textarea', { rows: 6, id: 'backup-texto', spellcheck: 'false', autocomplete: 'off', placeholder: 'Toque e segure aqui e escolha Colar' });
  const ok = await modal({
    titulo: 'Colar backup',
    corpo: h('div', { class: 'pilha' }, h('p', { class: 'dica' }, 'Cole o texto inteiro do backup (começa com PRONTUARIO-BACKUP e termina com :FIM).'), area),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      { rotulo: 'Restaurar', valor: true, classe: 'primario', submit: true },
    ],
    aoAbrir: () => area.focus(),
  });
  if (!ok) return;
  if (avisarBackupRepetido(area.value)) return;
  const novo = await abrirBackup(area.value);
  if (novo === undefined) return;
  if (novo) await aplicarBackup(novo);
  else toast('Esse texto não é um backup inteiro. Copie de novo, do começo ao :FIM.', 'erro', 6000);
}

async function abrirBackupRapido() {
  const pronto = prepararBackup();
  const r = await modal({
    titulo: 'Backup',
    corpo: h(
      'div',
      { class: 'pilha' },
      h(
        'ol',
        { class: 'guia-passos backup-passos' },
        h('li', null, h('strong', null, 'Copiar backup'), ' (botão abaixo).'),
        h('li', null, 'Abra um app de notas e cole (Ctrl+V). No PC: Bloco de Notas (tecla Windows, digite "bloco"). No celular: Notas, Keep ou WhatsApp para você mesmo.'),
        h('li', null, 'Para voltar os dados: copie esse texto das notas e toque em ', h('strong', null, 'Colar backup'), '.'),
      ),
      h('p', { class: 'dica' }, store.persistente ? 'Seus pacientes já ficam salvos na sua conta. O backup é uma cópia extra.' : 'Aqui nada fica salvo ao fechar: faça o backup antes de sair.'),
    ),
    acoes: [
      { rotulo: 'Fechar', valor: null },
      { rotulo: 'Colar backup', valor: 'colar' },
      { rotulo: 'Copiar backup', valor: 'copiar', classe: 'primario' },
    ],
  });
  if (r === 'copiar') await copiarBackup(pronto);
  else if (r === 'colar') await colarBackup();
}

async function abrirConfiguracoes({ abrirIA = false } = {}) {
  const c = app.config;
  let provedorSelecionado = c.iaProvedor === 'openai' ? 'openai' : 'gemini';
  const provedorHost = h('div', { id: 'cfg-provedor-ia' });
  const desenharProvedor = () => {
    provedorHost.replaceChildren(
      escolhas(PROVEDORES_IA, provedorSelecionado, (v) => {
        provedorSelecionado = v;
        desenharProvedor();
        mostrarProvedor?.();
      }, { rotulo: 'Provedor de IA' }),
    );
  };
  desenharProvedor();

  const modelosGemini = MODELOS_IA_POR_PROVEDOR.gemini;
  const modelosOpenAI = MODELOS_IA_POR_PROVEDOR.openai;
  const chaveGemini = h('input', { type: 'password', value: c.iaChave || '', autocomplete: 'off', placeholder: 'AIza…', id: 'cfg-chave-gemini' });
  const modeloGeminiAtual = modelosGemini.some((m) => m.id === c.iaModelo) ? c.iaModelo : MODELO_IA_PADRAO;
  const modeloGemini = h(
    'select',
    { value: modeloGeminiAtual, id: 'cfg-modelo-ia' },
    modelosGemini.map((m) => h('option', { value: m.id }, m.rotulo)),
  );
  const chaveOpenAI = h('input', { type: 'password', value: c.iaChaveOpenAI || '', autocomplete: 'off', placeholder: 'sk-…', id: 'cfg-chave-openai' });
  const modeloOpenAIAtual = modelosOpenAI.some((m) => m.id === c.iaModeloOpenAI) ? c.iaModeloOpenAI : MODELO_OPENAI_PADRAO;
  const modeloOpenAI = h(
    'select',
    { value: modeloOpenAIAtual, id: 'cfg-modelo-openai' },
    modelosOpenAI.map((m) => h('option', { value: m.id }, m.rotulo)),
  );

  const pinInput = h('input', {
    type: 'password',
    inputmode: 'numeric',
    maxLength: 8,
    value: '',
    placeholder: c.pinHash ? 'PIN ativo (digite novo para trocar ou deixe em branco)' : 'Opcional (4 a 8 dígitos)',
    id: 'cfg-pin',
    autocomplete: 'off',
  });
  const removerPin = c.pinHash ? h('input', { type: 'checkbox', id: 'cfg-remover-pin' }) : null;
  const pinTimeoutOpcoes = [
    [0, 'Só ao abrir ou tocar em Bloquear'],
    [1, '1 minuto sem uso'],
    [2, '2 minutos sem uso'],
    [5, '5 minutos sem uso'],
    [10, '10 minutos sem uso'],
    [15, '15 minutos sem uso'],
    [30, '30 minutos sem uso'],
  ];
  const pinTimeoutSel = h(
    'select',
    { id: 'cfg-pin-timeout', value: String(c.pinTimeoutMin ?? 5) },
    pinTimeoutOpcoes.map(([v, r]) => h('option', { value: String(v) }, r)),
  );
  const textoEspaco = `Espaço usado: ${Math.round(store.ocupacao() * 100)}%.`;
  const textoUltimoBackup = c.ultimoBackupEm ? `Último backup: ${fmtData(hojeISO(new Date(c.ultimoBackupEm)))}.` : 'Nenhum backup registrado ainda.';

  const camposGemini = h('div', { class: 'campos' }, campo('Chave Gemini', chaveGemini), campo('Modelo', modeloGemini));
  const camposOpenAI = h('div', { class: 'campos' }, campo('Chave OpenAI', chaveOpenAI), campo('Modelo', modeloOpenAI));
  const statusIA = h('span', { class: 'cfg-status' });
  const resultadoTesteIA = h('p', { class: 'dica teste-ia-status', id: 'cfg-teste-ia-status', 'aria-live': 'polite' });
  const btnTestarIA = botao('Testar chave', {
    icone: 'ia',
    classe: 'pequeno',
    id: 'btn-testar-ia',
    onClick: () =>
      ocupado(btnTestarIA, async () => {
        resultadoTesteIA.className = 'dica teste-ia-status';
        resultadoTesteIA.textContent = '';
        const testeCfg = {
          iaProvedor: provedorSelecionado,
          iaChave: chaveGemini.value.trim(),
          iaModelo: modeloGemini.value,
          iaChaveOpenAI: chaveOpenAI.value.trim(),
          iaModeloOpenAI: modeloOpenAI.value,
        };
        const chave = provedorSelecionado === 'openai' ? testeCfg.iaChaveOpenAI : testeCfg.iaChave;
        if (!chave) {
          resultadoTesteIA.classList.add('erro');
          resultadoTesteIA.textContent = 'Informe uma chave antes de testar.';
          return;
        }
        try {
          await testarIA(testeCfg);
          resultadoTesteIA.classList.add('ok');
          resultadoTesteIA.textContent = 'Conexão OK! Chave e modelo prontos para ler fotos, prints e textos.';
        } catch (e) {
          resultadoTesteIA.classList.add('erro');
          resultadoTesteIA.textContent = e instanceof ErroIA ? e.message : 'Falha ao conectar com a IA.';
        }
      }),
  });
  const mostrarProvedor = () => {
    if (claude.dentro) {
      statusIA.classList.toggle('on', Boolean(claude.sample));
      statusIA.textContent = claude.sample ? 'Claude ligado' : 'desligada';
      return;
    }
    camposGemini.classList.toggle('ocultar', provedorSelecionado !== 'gemini');
    camposOpenAI.classList.toggle('ocultar', provedorSelecionado !== 'openai');
    const chave = provedorSelecionado === 'openai' ? chaveOpenAI.value.trim() : chaveGemini.value.trim();
    statusIA.classList.toggle('on', !!chave);
    statusIA.textContent = chave ? (provedorSelecionado === 'openai' ? 'OpenAI ligada' : 'Gemini ligado') : 'desligada';
  };
  chaveGemini.addEventListener('input', mostrarProvedor);
  chaveOpenAI.addEventListener('input', mostrarProvedor);
  const secaoIA = h(
    'details',
    { class: 'cfg-secao', open: abrirIA ? true : null },
    h('summary', null, h('span', { class: 'cfg-titulo' }, 'IA (opcional)'), statusIA),
    claude.dentro
      ? h('p', { class: 'dica' }, claude.sample ? 'Ligada pelo próprio Claude, sem chave. O nome do paciente não é enviado no texto; na foto, você cobre o nome antes do envio.' : 'A IA do Claude não está disponível aqui. Use os botões "sem IA".')
      : [
          h(
            'p',
            { class: 'dica' },
            'Para ler fotos e prints no celular, cole uma chave do Google Gemini (aistudio.google.com/apikey) ou da OpenAI (platform.openai.com/api-keys) e toque em Salvar. A chave fica salva só neste aparelho (não vai no backup).',
          ),
          campo('Provedor', provedorHost),
          camposGemini,
          camposOpenAI,
          h('div', { class: 'acoes', style: { marginTop: '0.5rem' } }, btnTestarIA),
          resultadoTesteIA,
        ],
  );
  mostrarProvedor();

  let backupPronto = prepararBackup();
  const senhaBackup = h('input', {
    type: 'password',
    value: c.backupSenha || '',
    autocomplete: 'off',
    placeholder: senhaSuportada() ? 'Opcional' : 'Só funciona no endereço https',
    disabled: !senhaSuportada(),
    id: 'cfg-senha-backup',
  });
  // Vale na hora (sem esperar "Salvar"): o botão Copiar backup fica logo abaixo.
  senhaBackup.addEventListener('change', () => {
    const nova = senhaBackup.value.trim();
    if (nova && nova.length < SENHA_MINIMA) {
      senhaBackup.value = c.backupSenha || '';
      toast(`Use uma senha de backup com pelo menos ${SENHA_MINIMA} caracteres. Nada mudou.`, 'erro', 6000);
      return;
    }
    c.backupSenha = nova;
    app.salvar();
    backupPronto = prepararBackup();
    toast(c.backupSenha ? 'Senha do backup guardada. Anote: sem ela o backup não abre em outro aparelho.' : 'Backup voltou a ser sem senha.', 'ok', 6000);
  });
  const arquivo = h('input', { type: 'file', accept: 'application/json,text/plain,.json,.txt', class: 'ocultar' });
  arquivo.addEventListener('change', () => arquivo.files[0] && importarBackup(arquivo.files[0]));
  const corpo = h(
    'div',
    { class: 'pilha cfg' },
    h(
      'p',
      { class: 'cfg-como' },
      'Tamanho e tema mudam na hora. Para IA, PIN ou backup, toque na linha, ajuste e depois em Salvar.',
    ),
    (() => {
      const pct = h('button', { type: 'button', title: 'Voltar a 100%', onclick: () => (mudarZoom(0), (pct.textContent = `${app.config.zoom}%`)) }, `${c.zoom}%`);
      const tema = botao(c.tema === 'escuro' ? 'Tema claro' : 'Tema escuro', {
        icone: c.tema === 'escuro' ? 'sol' : 'lua',
        classe: 'pequeno',
        id: 'btn-tema',
        onClick: () => {
          alternarTema();
          const esc = app.config.tema === 'escuro';
          tema.querySelector('span:not(.ico)') && (tema.querySelector('span:not(.ico)').textContent = esc ? 'Tema claro' : 'Tema escuro');
          tema.querySelector('.ico')?.replaceWith(icone(esc ? 'sol' : 'lua'));
        },
      });
      return h(
        'div',
        { class: 'aparencia' },
        h('span', { class: 'rotulo' }, 'Texto'),
        h(
          'div',
          { class: 'zoom', role: 'group', 'aria-label': 'Tamanho do texto' },
          h('button', { type: 'button', title: 'Diminuir (Alt+-)', onclick: () => (mudarZoom(-ZOOM.passo), (pct.textContent = `${app.config.zoom}%`)) }, 'A−'),
          pct,
          h('button', { type: 'button', title: 'Aumentar (Alt+=)', onclick: () => (mudarZoom(ZOOM.passo), (pct.textContent = `${app.config.zoom}%`)) }, 'A+'),
        ),
        tema,
      );
    })(),
    secaoIA,
    h(
      'details',
      { class: 'cfg-secao' },
      h('summary', null, h('span', { class: 'cfg-titulo' }, 'Backup'), h('span', { class: `cfg-status${c.backupSenha ? ' on' : ''}` }, c.backupSenha ? 'com senha' : textoUltimoBackup.replace(/\.$/, '').toLowerCase())),
      h(
        'p',
        { class: 'dica' },
        store.persistente
          ? `Seus pacientes já ficam salvos. O backup é uma cópia extra (cole no Bloco de Notas). ${textoEspaco} Chaves de IA e PIN não entram.`
          : 'Aqui nada fica salvo ao fechar: copie antes de sair e cole ao voltar. Chaves de IA e PIN não entram.',
      ),
      h(
        'div',
        { class: 'acoes' },
        botao('Copiar', { icone: 'copiar', classe: 'pequeno', id: 'btn-copiar-backup', titulo: 'Copia o backup em texto (cole no app de notas)', onClick: () => copiarBackup(backupPronto) }),
        botao('Colar', { icone: 'restaurar', classe: 'pequeno', id: 'btn-colar-backup', titulo: 'Restaura de um backup em texto', onClick: colarBackup }),
        store.persistente ? botao('Exportar', { icone: 'baixar', classe: 'pequeno', titulo: 'Baixa um arquivo', onClick: baixarBackup }) : null,
        store.persistente ? botao('Importar', { icone: 'subir', classe: 'pequeno', titulo: 'Restaura de um arquivo', onClick: () => arquivo.click() }) : null,
        menuMais(
          [
            store.persistente ? botao('Arquivar altas antigas', { icone: 'baixar', classe: 'pequeno', id: 'btn-arquivar-altas', titulo: 'Guarda num arquivo e tira do app, para liberar espaço', onClick: arquivarAltas }) : null,
            store.copiaIlegivel() ? botao('Copiar dados ilegíveis', { icone: 'copiar', classe: 'pequeno', id: 'btn-copiar-ilegivel', onClick: () => copiar(store.copiaIlegivel(), { bruto: true, aviso: 'Dados ilegíveis copiados' }) }) : null,
            nuvem.pronta ? botao('Voltar a um dia anterior', { icone: 'restaurar', classe: 'pequeno', id: 'btn-voltar-dia', titulo: 'O app guarda uma cópia por dia na sua conta', onClick: voltarDia }) : null,
            store.copiaAnterior() ? botao('Desfazer restauração', { icone: 'restaurar', classe: 'pequeno', id: 'btn-desfazer-restauracao', onClick: desfazerRestauracao }) : null,
            botao('Adicionar pacientes de teste', {
              icone: 'mais',
              classe: 'pequeno',
              onClick: () => {
                semear(app.estado);
                app.salvar();
                app.navegar('#/lista/todos');
                toast('Pacientes de teste fictícios adicionados.');
              },
            }),
          ],
          { rotulo: '', titulo: 'Mais opções' },
        ),
        arquivo,
      ),
      campo('Senha do backup (opcional)', senhaBackup, { dica: 'Sem a senha o backup não abre. Se esquecer, não há como recuperar.' }),
    ),
    h(
      'details',
      { class: 'cfg-secao' },
      h('summary', null, h('span', { class: 'cfg-titulo' }, 'Bloqueio por PIN'), h('span', { class: `cfg-status${c.pinHash ? ' on' : ''}` }, c.pinHash ? 'ativo' : 'desligado')),
      h('p', { class: 'dica' }, 'Pede o PIN ao abrir o app e depois do tempo sem uso.'),
      h(
        'div',
        { class: 'campos' },
        campo('PIN', pinInput),
        campo('Bloquear sozinho após', pinTimeoutSel),
        removerPin ? h('label', { class: 'check', style: { alignSelf: 'end', paddingBottom: '0.45rem' } }, removerPin, 'Remover PIN') : null,
      ),
    ),
    h(
      'details',
      { class: 'cfg-secao' },
      h('summary', null, h('span', { class: 'cfg-titulo' }, 'Atalhos de teclado')),
      h('ul', { class: 'cfg-atalhos' }, ATALHOS_TECLADO.map(([k, d]) => h('li', null, h('kbd', null, k), d))),
    ),
  );
  const r = await modal({
    titulo: 'Configurações',
    corpo,
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      {
        rotulo: 'Salvar',
        valor: true,
        classe: 'primario',
        submit: true,
        validar: () => {
          const pin = pinInput.value.trim();
          if (!pin || removerPin?.checked || /^\d{4,8}$/.test(pin)) return true;
          toast('O PIN precisa ter de 4 a 8 números.', 'erro', 5000);
          pinInput.focus();
          return false;
        },
      },
    ],
  });
  if (r) {
    c.iaProvedor = provedorSelecionado;
    c.iaChave = chaveGemini.value.trim();
    c.iaModelo = modeloGemini.value;
    c.iaChaveOpenAI = chaveOpenAI.value.trim();
    c.iaModeloOpenAI = modeloOpenAI.value;
    c.pinTimeoutMin = Number(pinTimeoutSel.value) || 0;
    if (removerPin?.checked) c.pinHash = '';
    else if (pinInput.value.trim()) c.pinHash = btoa(unescape(encodeURIComponent(pinInput.value.trim())));
    ultimaAtividade = Date.now();
    ocultoDesde = null;
    app.salvar();
    renderTopo();
    const nomeProvedor = provedorSelecionado === 'openai' ? 'OpenAI / Codex' : 'Google Gemini';
    const temChaveAtiva = provedorSelecionado === 'openai' ? c.iaChaveOpenAI : c.iaChave;
    toast(claude.dentro ? 'Configurações salvas.' : temChaveAtiva ? `IA configurada (${nomeProvedor}).` : `IA desativada (sem chave para ${nomeProvedor}).`);
  }
}

/* ------------------------------- Atalhos ------------------------------- */

const editavel = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.key === '/' && !e.altKey && !e.ctrlKey && !e.metaKey && !editavel(document.activeElement)) {
    e.preventDefault();
    busca.focus();
    return;
  }
  if (!e.altKey || e.ctrlKey || e.metaKey) return;
  const porDigito = {
    Digit0: () => app.navegar('#/lista/todos'),
    Digit6: () => app.navegar('#/lista/altas'),
    Digit7: () => app.navegar('#/lista/plantao'),
  };
  for (const a of ABAS) porDigito[`Digit${a.tecla}`] = () => irParaAba(a.id);
  const acoes = {
    KeyN: novoPaciente,
    Minus: () => mudarZoom(-ZOOM.passo),
    NumpadSubtract: () => mudarZoom(-ZOOM.passo),
    Equal: () => mudarZoom(ZOOM.passo),
    NumpadAdd: () => mudarZoom(ZOOM.passo),
    ...porDigito,
    ...Object.fromEntries(Object.entries(porDigito).map(([k, f]) => [k.replace('Digit', 'Numpad'), f])),
  };
  const fn = acoes[e.code];
  if (fn) {
    e.preventDefault();
    fn();
  }
});

/* ------------------------------- Render ------------------------------- */

let diaDesenhado = '';
let renderPendente = false;

function render() {
  renderPendente = false;
  pararDitado();
  diaDesenhado = app.hojeReal();
  app.rota = lerRota();
  buscaAbertaMobile = false;
  document.documentElement.dataset.rota = app.rota.tela;
  renderTopo();
  renderLateral();
  limpar(principal);
  if (app.rota.tela === 'paciente') {
    const p = app.paciente(app.rota.id);
    if (!p && claude.dentro && ['sem', 'buscando'].includes(nuvem.situacao)) {
      // Recarregou com um paciente aberto: espera a conta responder em vez de voltar para a lista.
      principal.append(h('p', { class: 'dica' }, 'Abrindo o paciente…'));
      return;
    }
    if (!p) {
      toast('Paciente não encontrado.', 'erro');
      app.navegar('#/lista/todos');
      return;
    }
    if (app.config.ultimoPaciente !== p.id && p.status !== 'lixeira') {
      app.config.ultimoPaciente = p.id;
      app.salvar();
    }
    nuvem.aoDesenhar(p, () => renderPaciente(principal, p, app.rota.aba));
  } else if (app.rota.tela === 'livre') {
    renderLivre(principal, app.rota.aba);
  } else {
    renderLista(principal, app.rota.filtro);
  }
}

app.render = render;
app.abrirConfiguracoes = abrirConfiguracoes;
app.arquivarAltas = arquivarAltas;

// Grava na hora o que estiver pendente no debounce antes de fechar/ocultar a aba.
const gravarPendente = () => {
  if (store.timer) store.salvarAgora();
  if (nuvem.pronta) nuvem.enviarJa();
};
window.addEventListener('pagehide', gravarPendente);
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && gravarPendente());

// No celular o app fica aberto na memória de um dia para o outro: ao voltar, redesenha com a data certa.
function conferirDia() {
  if (document.visibilityState !== 'visible' || diaDesenhado === app.hojeReal()) return;
  render();
  toast(`Virou o dia: agora é ${fmtData(app.hojeReal())}.`, 'ok', 5000);
}

// Cada aba guarda todos os pacientes na memória e grava tudo junto: se outra aba salvou,
// relê antes de continuar, senão esta apagaria o que foi escrito lá.
let outraAbaSalvou = false;
function sincronizarAbas() {
  if (!outraAbaSalvou || document.visibilityState !== 'visible') return;
  outraAbaSalvou = false;
  clearTimeout(store.timer);
  store.timer = null;
  if (!pinAberto) for (const d of document.querySelectorAll('dialog[open]')) d.close();
  store.carregar();
  aplicarAparencia();
  render();
  toast('Dados atualizados: o app foi usado em outra aba.', 'ok', 4000);
}
window.addEventListener('storage', (e) => {
  if (e.key !== CHAVE_STORAGE || !e.newValue) return;
  outraAbaSalvou = true;
  // Só a aba em uso relê na hora; a outra espera receber o foco (evita uma ficar redesenhando a outra).
  if (document.hasFocus()) sincronizarAbas();
});
for (const fn of [sincronizarAbas, conferirDia]) {
  document.addEventListener('visibilitychange', fn);
  window.addEventListener('focus', fn);
}
window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});

let pinAberto = false;
let ultimaAtividade = Date.now();
let ocultoDesde = null;

function registrarAtividade() {
  if (!pinAberto) ultimaAtividade = Date.now();
}

function checarBloqueioAutomatico() {
  if (!app.config.pinHash || pinAberto) return;
  const min = Number(app.config.pinTimeoutMin ?? 5);
  if (!(min > 0)) return;
  const limite = min * 60 * 1000;
  const agora = Date.now();
  if ((ocultoDesde !== null && agora - ocultoDesde >= limite) || agora - ultimaAtividade >= limite) {
    exigirPin();
  }
}

for (const ev of ['pointerdown', 'keydown', 'input', 'scroll']) {
  document.addEventListener(ev, registrarAtividade, { passive: true, capture: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') ocultoDesde = Date.now();
  else {
    checarBloqueioAutomatico();
    if (!pinAberto) ocultoDesde = null;
  }
});
window.addEventListener('focus', checarBloqueioAutomatico);
setInterval(checarBloqueioAutomatico, 15000);

async function exigirPin() {
  if (!app.config.pinHash || pinAberto) return;
  pinAberto = true;
  pararDitado();
  const esperado = decodeURIComponent(escape(atob(app.config.pinHash)));
  document.documentElement.dataset.bloqueado = 'sim';
  try {
    while (true) {
      const inp = h('input', { type: 'password', inputmode: 'numeric', placeholder: 'Digite o PIN', id: 'pin-desbloqueio' });
      const erroMsg = h('span', { class: 'alergia-texto' });
      const ok = await modal({
        titulo: 'Tela bloqueada (LGPD)',
        corpo: h('div', { class: 'pilha' }, h('p', { class: 'dica' }, 'Informe seu PIN para acessar os dados dos pacientes.'), inp, erroMsg),
        acoes: [
          {
            rotulo: 'Desbloquear',
            valor: true,
            classe: 'primario',
            submit: true,
            validar: () => {
              if (inp.value === esperado) return true;
              erroMsg.textContent = 'PIN incorreto.';
              inp.select();
              return false;
            },
          },
        ],
        aoAbrir: () => inp.focus(),
      });
      if (ok) break;
    }
  } finally {
    pinAberto = false;
    ocultoDesde = null;
    ultimaAtividade = Date.now();
    delete document.documentElement.dataset.bloqueado;
  }
}

aplicarAparencia();
renderTopo();
if (location.hash === '#/novo') {
  try {
    history.replaceState(null, '', '#/lista/todos');
  } catch {
    location.hash = '#/lista/todos';
  }
}
render();
if (app.config.pinHash) exigirPin();
if (corrompido) toast('Os dados salvos estavam ilegíveis. Guardei uma cópia; restaure seu último backup em Configurações.', 'erro', 12000);
if (store.persistente && store.ocupacao() > ESPACO_AVISO) toast(`O espaço do navegador está ${Math.round(store.ocupacao() * 100)}% cheio. Em Configurações, arquive as altas antigas.`, 'erro', 10000);
if (removidos) toast(`${removidos} paciente(s) apagado(s) da lixeira após 10 dias.`);

/* ------------------------------- Nuvem (artefato do Claude) ------------------------------- */
const salvarAquiOriginal = store.salvarAgora.bind(store);
store.salvarAgora = () => {
  const ok = salvarAquiOriginal();
  if (!nuvem.recebendo) nuvem.agendar();
  return ok;
};

/** Não redesenha por baixo de quem está digitando, ditando, com janela aberta ou esperando a IA. */
function emUso() {
  const el = document.activeElement;
  return Boolean(document.querySelector('dialog[open]') || ditando() || principal.querySelector('[aria-busy="true"]') || (principal.contains(el) && editavel(el)));
}

function redesenharQuandoDer() {
  if (emUso()) {
    renderPendente = true;
    return;
  }
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}
document.addEventListener('focusout', () => setTimeout(() => renderPendente && redesenharQuandoDer(), 300));
setInterval(() => renderPendente && redesenharQuandoDer(), 3000);

aoLigarRecurso((nome) => nome !== 'downloads' && app.rota.tela !== 'lista' && redesenharQuandoDer());
nuvem.ligar();

if (!window.__PRONTUARIO_BUNDLE__ && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  const jaTinhaVersao = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (jaTinhaVersao) toast('Versão nova do app baixada. Feche e abra para usar.', 'ok', 6000);
  });
  navigator.serviceWorker
    .register('sw.js')
    .then((reg) => {
      // O app fica dias aberto na memória do celular: procura versão nova ao voltar para ele.
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update().catch(() => {}));
    })
    .catch(() => {});
  // Pede ao navegador para não apagar os dados quando o celular ficar sem espaço.
  navigator.storage?.persist?.().catch(() => {});
}
