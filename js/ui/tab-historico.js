import { labsTendencia } from '../core/evolucao.js';
import { diaATB, ehAntibioticoTerapeutico } from '../core/prescricao.js';
import { adicionarHistorico, diasInternacao, historicoDe, removerHistorico } from '../core/store.js';
import { fmtData, fmtHora, hojeISO, rotuloDPO, textoAlergias, textoDPO, calcDPO, uid } from '../core/util.js';
import { app } from './app.js';
import { menuMais, anexar, botao, campo, confirmar, copiar, h, icone, modal, toast } from './dom.js';

const TIPOS = [
  { id: 'todos', rotulo: 'Tudo' },
  { id: 'evolucao', rotulo: 'Evoluções' },
  { id: 'prescricao', rotulo: 'Prescrições' },
  { id: 'cirurgia', rotulo: 'Cirurgias' },
  { id: 'exame_lab', rotulo: 'Exames lab.' },
  { id: 'imagem', rotulo: 'Imagem' },
  { id: 'antibiotico', rotulo: 'Antibióticos' },
  { id: 'intercorrencia', rotulo: 'Intercorrências' },
  { id: 'pendencia', rotulo: 'Pendências' },
  { id: 'modelo', rotulo: 'Modelos' },
  { id: 'encaminhamento', rotulo: 'Encaminhamentos' },
  { id: 'procedimento', rotulo: 'Procedimentos' },
  { id: 'alta', rotulo: 'Altas / Internações' },
];

const ROTULO = {
  evolucao: 'Evolução',
  prescricao: 'Prescrição',
  cirurgia: 'Cirurgia',
  exame_lab: 'Exame lab.',
  imagem: 'Imagem',
  antibiotico: 'Antibiótico',
  intercorrencia: 'Intercorrência',
  pendencia: 'Pendência',
  modelo: 'Modelo',
  encaminhamento: 'Encaminhamento',
  procedimento: 'Procedimento',
  alta: 'Alta / Internação',
};

let filtro = 'todos';
let filtroData = '';
let filtroDe = null;
// Pastas de dia abertas, por paciente (só a mais recente abre sozinha).
const pastasAbertas = new Map();

async function abrirRegistroEvento(p) {
  const tipo = h(
    'select',
    { id: 'hist-evento-tipo', value: 'exame_lab' },
    [
      ['exame_lab', 'Exame laboratorial'],
      ['imagem', 'Exame de imagem'],
      ['intercorrencia', 'Intercorrência'],
      ['cirurgia', 'Procedimento cirúrgico'],
      ['antibiotico', 'Antibioticoterapia'],
      ['pendencia', 'Pendência clínica'],
      ['alta', 'Internação anterior / Alta'],
    ].map(([v, r]) => h('option', { value: v }, r)),
  );
  const dia = h('input', { type: 'date', value: app.hojeReal(), id: 'hist-evento-dia' });
  const titulo = h('input', { type: 'text', placeholder: 'Ex.: Hemograma / TC de abdome / Febre', id: 'hist-evento-titulo' });
  const labNome = h('input', { type: 'text', placeholder: 'Ex.: Hb, Leucócitos, PCR, Cr', id: 'hist-lab-nome' });
  const labValor = h('input', { type: 'text', placeholder: 'Ex.: 11,4 g/dL ou 9.800', id: 'hist-lab-valor' });
  const boxLab = h('div', { class: 'campos' }, campo('Parâmetro (para comparativo)', labNome), campo('Valor', labValor));
  const texto = h('textarea', { class: 'saida', style: { minHeight: '7rem', fontFamily: 'var(--fonte)' }, placeholder: 'Descreva o resultado, achado ou evento…', id: 'hist-evento-texto' });

  const atualizarVisibilidade = () => {
    boxLab.classList.toggle('ocultar', tipo.value !== 'exame_lab');
  };
  tipo.addEventListener('change', atualizarVisibilidade);
  atualizarVisibilidade();

  const ok = await modal({
    titulo: 'Registrar na linha do tempo',
    corpo: h('div', { class: 'pilha' }, h('div', { class: 'campos' }, campo('Categoria', tipo), campo('Data', dia)), campo('Título', titulo), boxLab, campo('Detalhes / laudo', texto)),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      {
        rotulo: 'Registrar',
        valor: true,
        classe: 'primario',
        submit: true,
        validar: () => {
          if (!titulo.value.trim() && !texto.value.trim() && !labNome.value.trim()) {
            toast('Preencha ao menos título, exame ou detalhes.', 'erro');
            return false;
          }
          return true;
        },
      },
    ],
    aoAbrir: () => titulo.focus(),
  });
  if (!ok) return;
  const diaVal = dia.value || app.hoje();
  const labId = tipo.value === 'exame_lab' && labNome.value.trim() && labValor.value.trim() ? uid() : null;
  if (labId) {
    p.labs ||= [];
    p.labs.push({ id: labId, dia: diaVal, nome: labNome.value.trim(), valor: labValor.value.trim() });
  }
  const tit = titulo.value.trim() || (labNome.value.trim() ? `${labNome.value.trim()}: ${labValor.value.trim()}` : ROTULO[tipo.value]);
  const corpoTxt = texto.value.trim() || (labNome.value.trim() ? `${labNome.value.trim()}: ${labValor.value.trim()} (${fmtData(diaVal)})` : tit);
  adicionarHistorico(app.estado, {
    pacienteId: p.id,
    pacienteNome: p.nome,
    tipo: tipo.value,
    titulo: tit,
    dia: diaVal,
    texto: corpoTxt,
    meta: labId ? { labId } : {},
  });
  app.salvar();
  toast('Evento registrado no histórico.');
  app.render();
}

/** Linha do tempo única e cronológica com filtros por categoria e data, resumo atualizado e versões. */
export function renderHistorico(alvo, p) {
  // Filtro é de cada paciente: senão o próximo aparece com o histórico vazio.
  if (filtroDe !== p.id) {
    filtroDe = p.id;
    filtro = 'todos';
    filtroData = '';
  }
  const hoje = app.hoje();
  const todos = historicoDe(app.estado, p.id);
  const porTipo = filtro === 'todos' ? todos : todos.filter((x) => x.tipo === filtro);
  const itens = filtroData ? porTipo.filter((x) => x.dia === filtroData) : porTipo;
  const contagem = (id) => (id === 'todos' ? todos.length : todos.filter((x) => x.tipo === id).length);

  const dih = diasInternacao(p, hoje);
  const dpo = calcDPO(p.dataCirurgia, hoje);
  const atbs = (p.prescricao?.meds || [])
    .filter((m) => !m.suspensa && (m.dataInicio || ehAntibioticoTerapeutico(m)))
    .map((m) => {
      const d = diaATB(m, hoje);
      return `${m.nome}${d !== null ? ` (D${d})` : ''}`;
    });
  const tendencias = labsTendencia(p);

  const resumoClinico = h(
    'section',
    { class: 'card', style: { marginBottom: '0.85rem' } },
    h(
      'header',
      null,
      h('h2', null, 'Resumo clínico longitudinal'),
      h(
        'div',
        { class: 'acoes' },
        botao('Registrar exame / evento', { icone: 'mais', classe: 'pequeno primario', id: 'btn-registrar-evento', onClick: () => abrirRegistroEvento(p) }),
      ),
    ),
    h(
      'div',
      { class: 'campos' },
      h('div', null, h('span', { class: 'rotulo' }, 'Internação / Pós-op'), h('div', null, [dih !== null ? `${dih}º DIH` : null, dpo !== null ? rotuloDPO(dpo) : null, textoDPO(p, hoje) || p.diagnostico || '[não informado]'].filter(Boolean).join(' · '))),
      h('div', null, h('span', { class: 'rotulo' }, 'Alergias'), h('div', { class: p.alergias && textoAlergias(p.alergias) !== 'Nega' ? 'alergia-texto' : '' }, textoAlergias(p.alergias))),
      h('div', null, h('span', { class: 'rotulo' }, 'Antibioticoterapia'), h('div', null, atbs.length ? atbs.join(' · ') : 'Nenhum ATB ativo')),
      h('div', null, h('span', { class: 'rotulo' }, 'Comparativo laboratorial'), h('div', null, tendencias.length ? tendencias.map((g) => `${g.nome}: ${g.registros.map((r) => `${r.valor} (${fmtData(r.dia).slice(0, 5)})`).join(' → ')}`).join(' | ') : 'Sem exames seriados registrados')),
    ),
  );

  // Uma pasta por dia (mais recente primeiro); dentro dela, os registros daquele dia.
  if (!pastasAbertas.has(p.id)) pastasAbertas.set(p.id, new Set(itens[0]?.dia ? [itens[0].dia] : []));
  const abertas = pastasAbertas.get(p.id);
  const lista = h('div', { class: 'pastas-historico' });
  const grupos = [];
  for (const it of itens) {
    if (!grupos.length || grupos.at(-1).dia !== it.dia) grupos.push({ dia: it.dia, itens: [] });
    grupos.at(-1).itens.push(it);
  }
  const pastas = [];
  for (const g of grupos) {
    const conteudo = h('div', { class: 'conteudo-pasta' });
    const dpoDia = calcDPO(p.dataCirurgia, g.dia);
    const dihDia = diasInternacao(p, g.dia);
    const semana = new Date(`${g.dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long' });
    const tiposDia = {};
    for (const x of g.itens) tiposDia[x.tipo] = (tiposDia[x.tipo] || 0) + 1;
    const pasta = h(
      'details',
      { class: 'pasta-dia', 'data-dia': g.dia, open: abertas.has(g.dia) },
      h(
        'summary',
        null,
        h('span', { class: 'seta', 'aria-hidden': 'true' }, '▶'),
        icone('pasta'),
        h('span', { class: 'data' }, fmtData(g.dia)),
        h('span', { class: 'semana' }, semana),
        dpoDia !== null && dpoDia >= 0 ? h('span', { class: 'etiqueta petroleo' }, rotuloDPO(dpoDia)) : dihDia !== null ? h('span', { class: 'etiqueta' }, `${dihDia}º DIH`) : null,
        h(
          'span',
          { class: 'conta' },
          Object.entries(tiposDia).map(([t, n]) => h('span', { class: `etiqueta ${t === 'intercorrencia' ? 'vermelho' : t === 'alta' ? 'verde' : ''}` }, `${ROTULO[t] || t}${n > 1 ? ` (${n})` : ''}`)),
        ),
      ),
      conteudo,
    );
    pasta.addEventListener('toggle', () => (pasta.open ? abertas.add(g.dia) : abertas.delete(g.dia)));
    pastas.push(pasta);
    lista.append(pasta);
    for (const it of g.itens) {
    const versoes = Array.isArray(it.versoes) && it.versoes.length
      ? h(
          'details',
          { class: 'secao', style: { marginTop: '0.5rem' } },
          h('summary', { class: 'dica' }, `Versões anteriores (${it.versoes.length})`),
          it.versoes.map((v) =>
            h('div', { style: { marginTop: '0.4rem' } }, h('span', { class: 'dica' }, `Salvo em ${fmtData(v.salvoEm)} ${fmtHora(v.salvoEm)}`), h('pre', { class: 'saida', style: { maxHeight: '10rem' } }, v.texto)),
          ),
        )
      : null;
    conteudo.append(
      h(
        'article',
        { class: 'card entrada-historico', 'data-historico': it.id, 'data-tipo': it.tipo },
        h(
          'header',
          null,
          h('span', { class: `etiqueta ${it.tipo === 'alta' ? 'verde' : it.tipo === 'intercorrencia' ? 'vermelho' : 'petroleo'}` }, ROTULO[it.tipo] || it.tipo),
          h('strong', null, it.titulo || ''),
          h('span', { class: 'dica' }, `${fmtData(it.criadoEm)} ${fmtHora(it.criadoEm)}${it.atualizadoEm && it.atualizadoEm !== it.criadoEm ? ` (atualizado ${fmtHora(it.atualizadoEm)})` : ''}`),
          h(
            'div',
            { class: 'acoes', style: { marginLeft: 'auto' } },
            botao('Copiar', { icone: 'copiar', classe: 'pequeno', onClick: () => copiar(it.texto) }),
            botao('Apagar', {
              icone: 'lixo',
              classe: 'pequeno perigo',
              onClick: async () => {
                const ok = await confirmar({ titulo: 'Apagar do histórico', texto: `Apagar "${it.titulo || ROTULO[it.tipo]}" de ${fmtData(it.dia)}? Não dá para desfazer.`, ok: 'Apagar', perigo: true });
                if (!ok) return;
                removerHistorico(app.estado, it.id);
                app.salvar();
                toast('Apagado do histórico.');
                app.render();
              },
            }),
          ),
        ),
        h('pre', { class: 'saida' }, it.texto),
        versoes,
      ),
    );
    }
  }

  const abrirTodas = (abrir) => {
    for (const pt of pastas) pt.open = abrir;
  };
  const cabecalhoPasta = h(
    'div',
    { class: 'pasta-paciente' },
    h('h2', null, icone('pasta'), `Pasta de ${p.nome || 'paciente sem nome'}`),
    h('span', { class: 'dica' }, `${grupos.length} dia(s) · ${itens.length} registro(s)`),
    grupos.length > 1
      ? h(
          'div',
          { class: 'acoes' },
          botao('Abrir todos os dias', { classe: 'pequeno', id: 'btn-abrir-pastas', onClick: () => abrirTodas(true) }),
          botao('Fechar todos', { classe: 'pequeno', id: 'btn-fechar-pastas', onClick: () => abrirTodas(false) }),
        )
      : null,
  );

  const inputData = h('input', {
    type: 'date',
    value: filtroData,
    class: 'entrada',
    style: { width: 'auto' },
    'aria-label': 'Filtrar histórico por data',
    onchange: (e) => {
      filtroData = e.target.value;
      app.render();
    },
  });

  anexar(alvo, [
    resumoClinico,
    h(
      'div',
      { class: 'acoes', style: { marginBottom: '0.65rem', alignItems: 'center' } },
      h(
        'nav',
        { class: 'pilulas', 'aria-label': 'Tipo de registro', style: { marginBottom: 0, flex: '1 1 20rem' } },
        TIPOS.filter((t) => t.id === 'todos' || t.id === filtro || contagem(t.id) > 0).map((t) =>
          h(
            'a',
            {
              class: 'pilula',
              href: '#',
              'aria-current': t.id === filtro ? 'page' : null,
              onclick: (e) => {
                e.preventDefault();
                filtro = t.id;
                app.render();
              },
            },
            t.rotulo,
            h('span', { class: 'n' }, String(contagem(t.id))),
          ),
        ),
      ),
      h(
        'div',
        { class: 'acoes' },
        inputData,
        filtroData ? botao('Limpar data', { classe: 'pequeno', onClick: () => ((filtroData = ''), app.render()) }) : null,
      ),
    ),
    cabecalhoPasta,
    itens.length ? lista : h('div', { class: 'card vazio' }, h('p', null, 'Nada salvo neste filtro ainda.')),
  ]);
}
