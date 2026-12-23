import { diasSemBackup, precisaBackupSemanal } from '../core/backup.js';
import {
  ESPACO_AVISO,
  FILTROS,
  alertasClinicos,
  contagens,
  diasInternacao,
  diasParaApagar,
  evoluidoHoje,
  excluirDefinitivo,
  filtrarPacientes,
  prescritoHoje,
  proximoPacienteVisita,
  restaurarDaLixeira,
} from '../core/store.js';
import { calcDPO, fmtData, idadeSexo, paraTasy, rotuloDPO, somarDias, temAlergia, textoAlergias } from '../core/util.js';
import { app } from './app.js';
import { abrirImportacaoPlantao } from './importar-plantao.js';
import { abrirImportacaoTasy, copiarTudo, darAlta, reinternar } from './cabecalho.js';
import { menuMais, anexar, botao, confirmar, copiar, h, icone, toast } from './dom.js';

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
    FILTROS.filter((f) => !['plantao', 'altas'].includes(f.id) || f.id === filtro).map((f) =>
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
  const abertasLista = (p.pendencias || []).filter((x) => !x.feita);
  const abertas = abertasLista.length;
  const ativo = p.status === 'ativo';
  const evoluido = ativo ? evoluidoHoje(app.estado, p.id, hoje) : false;
  const prescrito = ativo ? prescritoHoje(app.estado, p.id, hoje) : false;
  const dih = diasInternacao(p, hoje);

  const corpo = h(
    extra ? 'div' : 'a',
    extra ? { class: 'cartao-corpo' } : { class: 'cartao-corpo', href: `#/p/${p.id}/evolucao` },
    h(
      'span',
      { class: 'linha' },
      h('span', { class: 'etiqueta petroleo' }, `Leito ${p.leito || '-'}`),
      h('span', { class: 'nome' }, p.nome || '(sem nome)'),
      idadeSexo(p) ? h('span', { class: 'dica' }, idadeSexo(p)) : null,
    ),
    h(
      'span',
      { class: 'linha' },
      dih !== null ? h('span', { class: 'etiqueta' }, `${dih}º DIH`) : null,
      chipDPO(p),
      ativo ? (evoluido ? h('span', { class: 'etiqueta verde' }, 'Evolução ✓') : h('span', { class: 'etiqueta vermelho' }, 'Sem evolução')) : null,
      ativo ? (prescrito ? h('span', { class: 'etiqueta verde' }, 'Prescrição ✓') : h('span', { class: 'etiqueta' }, 'Prescr. pendente')) : null,
    ),
    diag ? h('span', { class: 'diag' }, diag) : h('span', { class: 'diag' }, 'Diagnóstico não informado'),
    abertas
      ? h('span', { class: 'dica' }, h('strong', null, `Pendência (${abertas}): `), abertasLista[0].texto)
      : null,
    linhaAlergia(p),
  );

  const acoesRapidas =
    extra ||
    h(
      'div',
      { class: 'cartao-acoes' },
      h('a', { class: 'btn pequeno primario', href: `#/p/${p.id}/evolucao` }, icone('evolucao'), 'Evoluir'),
      h('a', { class: 'btn pequeno', href: `#/p/${p.id}/prescricao` }, icone('prescricao'), 'Prescrever'),
      menuMais(
        [
          botao('Histórico', { icone: 'historico', classe: 'pequeno', onClick: () => app.abrirPaciente(p.id, 'historico') }),
          botao('Copiar evolução + prescrição', {
            icone: 'copiar',
            classe: 'pequeno',
            onClick: () => copiarTudo(p),
          }),
          botao('Dar alta', { icone: 'sair', classe: 'pequeno perigo', onClick: () => darAlta(p) }),
        ],
        { rotulo: '', titulo: 'Histórico, copiar, alta' },
      ),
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
      `Evolução ${app.rotuloHoje()}: ${evoluidoHoje(app.estado, p.id, hoje) ? 'sim' : 'NÃO'}`,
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
                ? h('span', { class: 'etiqueta verde', 'data-evolucao': 'sim' }, `evoluído ${app.rotuloHoje()}`)
                : h('span', { class: 'etiqueta vermelho', 'data-evolucao': 'nao' }, `sem evolução ${app.rotuloHoje()}`),
            ),
            h(
              'td',
              null,
              botao('Copiar tudo', {
                icone: 'copiar',
                classe: 'pequeno',
                onClick: (e) => {
                  e.stopPropagation();
                  copiarTudo(p);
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
  const hoje = app.hojeReal();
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

let soPendentesHoje = false;

export function renderLista(alvo, filtro) {
  const f = TITULOS[filtro] ? filtro : 'todos';
  const hoje = app.hoje();
  const baseLista = filtrarPacientes(app.estado.pacientes, f, hoje);
  const mostrarTogglePendentes = !['altas', 'lixeira'].includes(f);
  const lista = mostrarTogglePendentes && soPendentesHoje ? baseLista.filter((p) => !evoluidoHoje(app.estado, p.id, hoje) || !prescritoHoje(app.estado, p.id, hoje)) : baseLista;
  const { proximo: proximoVisita, faltam } = proximoPacienteVisita(app.estado, null, hoje);
  const acoes = h('div', { class: 'acoes' });
  if (mostrarTogglePendentes && proximoVisita) {
    acoes.append(
      botao(faltam ? `Modo visita (${faltam})` : 'Modo visita', {
        icone: 'proximo',
        classe: faltam ? 'primario' : '',
        id: 'btn-modo-visita',
        titulo: 'Percorrer pacientes internados sequencialmente por leito',
        onClick: () => app.abrirPaciente(proximoVisita.id, 'evolucao'),
      }),
    );
  }
  if (f === 'plantao' && lista.length) acoes.append(botao('Copiar lista do plantão', { icone: 'copiar', onClick: () => copiar(textoPlantao(lista)) }));
  if (f === 'plantao') acoes.append(botao('Adicionar pela foto da lista', { icone: 'camera', onClick: () => abrirImportacaoPlantao() }));
  if (f === 'todos') {
    acoes.append(
      botao('Foto / Print', {
        icone: 'camera',
        classe: 'pequeno',
        id: 'btn-importar-foto',
        titulo: 'Adicionar paciente por foto, print da tela do Tasy ou texto (IA)',
        onClick: () => abrirImportacaoTasy({ focoFoto: true }),
      }),
      menuMais([botao('Foto da lista do plantão (vários)', { icone: 'camera', classe: 'pequeno', onClick: () => abrirImportacaoPlantao(), id: 'btn-foto-plantao' }), botao('Colar do Tasy (importar pacientes)', { icone: 'resumo', classe: 'pequeno', onClick: () => abrirImportacaoTasy(), id: 'btn-colar-tasy' })], { rotulo: '', titulo: 'Mais opções' }),
    );
  }

  const diasBackup = app.store.persistente && precisaBackupSemanal(app.estado) ? diasSemBackup(app.estado) : null;
  const avisoBackup =
    diasBackup !== null
      ? h(
          'div',
          { class: 'alerta ambar lembrete-backup', id: 'lembrete-backup', role: 'status' },
          icone('alerta'),
          h(
            'span',
            { style: { flex: '1' } },
            app.config.ultimoBackupEm
              ? `Último backup há ${diasBackup} dia(s). Faça uma cópia para não perder os dados do aparelho.`
              : `Você ainda não fez backup (${diasBackup} dia(s) de uso). Guarde uma cópia nas notas ou em arquivo.`,
          ),
          h(
            'div',
            { class: 'acoes' },
            botao('Fazer backup', { classe: 'pequeno primario', id: 'btn-lembrete-backup', onClick: () => app.abrirConfiguracoes?.() }),
            botao('Depois', {
              classe: 'pequeno',
              id: 'btn-adiar-backup',
              onClick: () => {
                app.config.lembreteBackupAdiadoAte = somarDias(app.hojeReal(), 1);
                app.salvar();
                app.render();
              },
            }),
          ),
        )
      : null;

  const ocupado = app.store.persistente ? app.store.ocupacao() : 0;
  const avisoEspaco =
    ocupado > ESPACO_AVISO
      ? h(
          'div',
          { class: 'alerta lembrete-backup', id: 'aviso-espaco', role: 'alert' },
          icone('alerta'),
          h('span', { style: { flex: '1' } }, `O espaço do app está ${Math.round(ocupado * 100)}% cheio. Quando encher, o que você escrever não será salvo.`),
          h('div', { class: 'acoes' }, botao('Liberar espaço', { classe: 'pequeno primario', id: 'btn-liberar-espaco', onClick: () => app.arquivarAltas?.() })),
        )
      : null;

  anexar(alvo, [
    avisoEspaco,
    avisoBackup,
    h('div', { class: 'titulo-pagina' }, h('h1', null, TITULOS[f]), h('span', { class: 'dica' }, `${lista.length} paciente(s)`), acoes),
    pilulas(f),
    mostrarTogglePendentes
      ? h(
          'div',
          { class: 'acoes', style: { marginTop: '-0.45rem', marginBottom: '0.75rem' } },
          h(
            'label',
            { class: 'check dica' },
            h('input', {
              type: 'checkbox',
              checked: soPendentesHoje,
              id: 'filtro-pendentes-hoje',
              onchange: (e) => {
                soPendentesHoje = e.target.checked;
                app.render();
              },
            }),
            `Só pendentes ${app.rotuloHoje()}`,
          ),
        )
      : null,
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
