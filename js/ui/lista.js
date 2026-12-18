import { FILTROS, alertasClinicos, contagens, diasParaApagar, evoluidoHoje, excluirDefinitivo, filtrarPacientes, restaurarDaLixeira } from '../core/store.js';
import { calcDPO, fmtData, idadeSexo, paraTasy, rotuloDPO, temAlergia, textoAlergias } from '../core/util.js';
import { app } from './app.js';
import { abrirImportacaoTasy, reinternar, textoTudo } from './cabecalho.js';
import { anexar, botao, confirmar, copiar, h, icone, toast } from './dom.js';

const TITULOS = {
  todos: 'Lista de pacientes',
  posop: 'Pós-operatório',
  alergia: 'Pacientes com alergia',
  semResumo: 'Sem resumo',
  plantao: 'Lista do plantão',
  altas: 'Históricos (altas)',
  lixeira: 'Lixeira',
};

function pilulas(filtro) {
  const n = contagens(app.estado.pacientes, app.hoje());
  return h(
    'nav',
    { class: 'pilulas', 'aria-label': 'Filtros' },
    FILTROS.map((f) =>
      h(
        'a',
        { class: 'pilula', href: `#/lista/${f.id}`, 'aria-current': f.id === filtro ? 'page' : null, 'data-filtro': f.id },
        f.rotulo,
        h('span', { class: 'n' }, String(n[f.id])),
      ),
    ),
  );
}

function chipDPO(p) {
  const dpo = calcDPO(p.dataCirurgia, app.hoje());
  if (dpo !== null) return h('span', { class: 'etiqueta petroleo' }, rotuloDPO(dpo));
  if (p.dataCirurgia) return h('span', { class: 'etiqueta ambar' }, `Cirurgia ${fmtData(p.dataCirurgia)}`);
  return null;
}

function linhaAlergia(p) {
  if (!temAlergia(p.alergias)) return null;
  return h('div', { class: 'alergia-texto' }, icone('alerta'), ` Alergia: ${textoAlergias(p.alergias)}`);
}

function cartaoPaciente(p, extra = null) {
  const hoje = app.hoje();
  const diag = [p.diagnostico, p.cirurgia].filter(Boolean).join(' + ');
  const classe = `cartao-paciente${temAlergia(p.alergias) ? ' com-alergia' : ''}`;
  const abertas = (p.pendencias || []).filter((x) => !x.feita).length;
  const ativo = p.status === 'ativo';
  const evoluido = ativo ? evoluidoHoje(app.estado, p.id, hoje) : false;

  const corpo = h(
    extra ? 'div' : 'a',
    extra ? { class: 'cartao-corpo' } : { class: 'cartao-corpo', href: `#/p/${p.id}/evolucao` },
    h('span', { class: 'nome' }, p.nome || '(sem nome)'),
    h(
      'span',
      { class: 'linha' },
      idadeSexo(p) ? h('span', { class: 'etiqueta' }, idadeSexo(p)) : null,
      h('span', { class: 'etiqueta' }, `Leito ${p.leito || '-'}`),
      chipDPO(p),
      ativo ? (evoluido ? h('span', { class: 'etiqueta verde' }, 'evoluído hoje') : h('span', { class: 'etiqueta vermelho' }, 'sem evolução hoje')) : null,
      abertas ? h('span', { class: 'etiqueta ambar' }, `${abertas} pend.`) : null,
    ),
    diag ? h('span', { class: 'diag' }, diag) : h('span', { class: 'diag' }, 'Diagnóstico não informado'),
    linhaAlergia(p),
  );

  const acoesRapidas =
    extra ||
    h(
      'div',
      { class: 'cartao-acoes' },
      h('a', { class: 'btn pequeno primario', href: `#/p/${p.id}/evolucao` }, icone('evolucao'), 'Evolução'),
      h('a', { class: 'btn pequeno', href: `#/p/${p.id}/prescricao` }, icone('prescricao'), 'Prescrição'),
      botao('Copiar tudo', {
        icone: 'copiar',
        classe: 'pequeno',
        titulo: 'Evolução do dia + prescrição',
        onClick: () => copiar(textoTudo(p), { aviso: 'Evolução + prescrição copiadas' }),
      }),
    );

  return h('article', { class: classe, 'data-paciente': p.id }, corpo, acoesRapidas);
}

function vazio(texto, comBotao = false) {
  return h(
    'div',
    { class: 'card vazio' },
    icone('lista'),
    h('p', null, texto),
    comBotao ? botao('Novo paciente', { icone: 'mais', classe: 'vermelho', onClick: () => document.querySelector('.lateral .novo')?.click() }) : null,
  );
}

function textoPlantao(lista) {
  const hoje = app.hoje();
  const out = [`LISTA DO PLANTÃO - CIRURGIA GERAL - ${fmtData(hoje)}`];
  for (const p of lista) {
    const dpo = calcDPO(p.dataCirurgia, hoje);
    const pend = (p.pendencias || []).filter((x) => !x.feita).map((x) => x.texto);
    out.push(
      '',
      `Leito ${p.leito || '-'} - ${p.nome || '<nome>'}${idadeSexo(p) ? ` - ${idadeSexo(p)}` : ''}`,
      [p.diagnostico, p.cirurgia].filter(Boolean).join('; ') || '<diagnóstico>',
      `DPO: ${dpo !== null ? rotuloDPO(dpo) : '-'} | Alta prevista: ${p.altaPrevista ? fmtData(p.altaPrevista) : '-'} | ALERGIAS: ${textoAlergias(p.alergias)}`,
      `Pendências: ${pend.length ? pend.join('; ') : 'nenhuma'}`,
      `Evolução hoje: ${evoluidoHoje(app.estado, p.id, hoje) ? 'sim' : 'NÃO'}`,
    );
  }
  return paraTasy(out.join('\n'), { markdown: false });
}

function tabelaPlantao(lista) {
  const hoje = app.hoje();
  return h(
    'div',
    { class: 'card', style: { padding: '0.3rem 0.4rem', overflowX: 'auto' } },
    h(
      'table',
      { class: 'tabela-plantao' },
      h(
        'thead',
        null,
        h('tr', null, ['Leito', 'Paciente', 'DPO', 'Alta prevista', 'Pendências abertas', 'Alergias', 'Evolução', ''].map((t) => h('th', null, t))),
      ),
      h(
        'tbody',
        null,
        lista.map((p) => {
          const dpo = calcDPO(p.dataCirurgia, hoje);
          const pend = (p.pendencias || []).filter((x) => !x.feita);
          const evoluido = evoluidoHoje(app.estado, p.id, hoje);
          const clinicos = alertasClinicos(p, hoje);
          return h(
            'tr',
            { onclick: () => app.abrirPaciente(p.id, 'evolucao'), 'data-paciente': p.id },
            h('td', { class: 'leito' }, p.leito || '-'),
            h(
              'td',
              null,
              h('strong', null, p.nome || '(sem nome)'),
              h('div', { class: 'dica' }, [p.diagnostico, p.cirurgia].filter(Boolean).join(' + ')),
              clinicos.length ? h('div', { class: 'acoes', style: { marginTop: '0.25rem' } }, clinicos.map((a) => h('span', { class: `etiqueta ${a.nivel}` }, a.texto))) : null,
            ),
            h('td', null, dpo !== null ? h('span', { class: 'etiqueta petroleo' }, rotuloDPO(dpo)) : '-'),
            h('td', null, p.altaPrevista ? fmtData(p.altaPrevista) : '-'),
            h('td', null, pend.length ? h('ul', null, pend.map((x) => h('li', null, x.texto))) : h('span', { class: 'dica' }, 'nenhuma')),
            h('td', null, temAlergia(p.alergias) ? h('span', { class: 'alergia-texto' }, textoAlergias(p.alergias)) : h('span', { class: 'dica' }, textoAlergias(p.alergias))),
            h(
              'td',
              null,
              evoluido
                ? h('span', { class: 'etiqueta verde', 'data-evolucao': 'sim' }, 'evoluído hoje')
                : h('span', { class: 'etiqueta vermelho', 'data-evolucao': 'nao' }, 'sem evolução hoje'),
            ),
            h(
              'td',
              null,
              botao('Copiar tudo', {
                icone: 'copiar',
                classe: 'pequeno',
                onClick: (e) => {
                  e.stopPropagation();
                  copiar(textoTudo(p), { aviso: 'Evolução + prescrição copiadas' });
                },
              }),
            ),
          );
        }),
      ),
    ),
  );
}

function listaAltas(lista) {
  return h(
    'div',
    { class: 'cartoes' },
    lista.map((p) =>
      cartaoPaciente(
        p,
        h(
          'span',
          { class: 'linha' },
          h('span', { class: 'etiqueta verde' }, `Alta em ${fmtData(p.altaEm)}`),
          botao('Abrir prontuário', { classe: 'pequeno', onClick: () => app.abrirPaciente(p.id, 'historico') }),
          botao('Reinternar', { classe: 'pequeno primario', icone: 'entrar', onClick: () => reinternar(p) }),
        ),
      ),
    ),
  );
}

function listaLixeira(lista) {
  const hoje = app.hoje();
  return h(
    'div',
    { class: 'cartoes' },
    lista.map((p) => {
      const dias = diasParaApagar(p, hoje);
      return cartaoPaciente(
        p,
        h(
          'span',
          { class: 'linha' },
          h('span', { class: 'etiqueta ambar' }, `Na lixeira desde ${fmtData(p.lixeiraEm)} · apaga em ${dias} dia(s)`),
          botao('Restaurar', {
            classe: 'pequeno primario',
            icone: 'restaurar',
            onClick: () => {
              restaurarDaLixeira(p);
              app.salvar();
              toast('Paciente restaurado.');
              app.render();
            },
          }),
          botao('Excluir agora', {
            classe: 'pequeno perigo',
            icone: 'lixo',
            onClick: async () => {
              const ok = await confirmar({
                titulo: 'Excluir definitivamente',
                texto: `Excluir agora "${p.nome || 'sem nome'}" e todo o histórico? Não dá para desfazer.`,
                ok: 'Excluir agora',
                perigo: true,
              });
              if (!ok) return;
              excluirDefinitivo(app.estado, p.id);
              if (app.config.ultimoPaciente === p.id) app.config.ultimoPaciente = null;
              app.salvar();
              toast('Excluído definitivamente.');
              app.render();
            },
          }),
        ),
      );
    }),
  );
}

export function renderLista(alvo, filtro) {
  const f = TITULOS[filtro] ? filtro : 'todos';
  const lista = filtrarPacientes(app.estado.pacientes, f, app.hoje());
  const acoes = h('div', { class: 'acoes' });
  if (f === 'plantao' && lista.length) acoes.append(botao('Copiar lista do plantão', { icone: 'copiar', onClick: () => copiar(textoPlantao(lista)) }));
  if (f === 'todos') {
    acoes.append(
      botao('Colar do Tasy', { icone: 'resumo', onClick: abrirImportacaoTasy, id: 'btn-colar-tasy' }),
      botao('Novo paciente', { icone: 'mais', classe: 'vermelho', onClick: () => document.querySelector('.lateral .novo')?.click() }),
    );
  }

  anexar(alvo, [
    h('div', { class: 'titulo-pagina' }, h('h1', null, TITULOS[f]), h('span', { class: 'dica' }, `${lista.length} paciente(s)`), acoes),
    pilulas(f),
  ]);

  if (f === 'lixeira') alvo.append(h('p', { class: 'dica', style: { marginTop: '-0.4rem' } }, 'Itens da lixeira são apagados sozinhos após 10 dias.'));
  if (!lista.length) {
    const msg = {
      lixeira: 'A lixeira está vazia.',
      altas: 'Nenhum paciente de alta ainda.',
      todos: 'Nenhum paciente internado. Toque em + para cadastrar.',
    }[f];
    alvo.append(vazio(msg || 'Nenhum paciente neste filtro.', f === 'todos'));
    return;
  }
  if (f === 'plantao') alvo.append(tabelaPlantao(lista));
  else if (f === 'altas') alvo.append(listaAltas(lista));
  else if (f === 'lixeira') alvo.append(listaLixeira(lista));
  else alvo.append(h('div', { class: 'cartoes' }, lista.map((p) => cartaoPaciente(p))));
}
