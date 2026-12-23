import { abrirDia } from '../core/dias.js';
import { ABAS, app } from './app.js';
import { renderCabecalho } from './cabecalho.js';
import { menuMais, h, icone } from './dom.js';
import { renderEncaminhamento } from './tab-encaminhamento.js';
import { renderProcedimentos } from './tab-procedimentos.js';
import { renderEvolucao } from './tab-evolucao.js';
import { renderHistorico } from './tab-historico.js';
import { renderModelos } from './tab-modelos.js';
import { renderPrescricao } from './tab-prescricao.js';
import { renderResumo } from './tab-resumo.js';

const TELAS = {
  resumo: renderResumo,
  evolucao: renderEvolucao,
  prescricao: renderPrescricao,
  modelos: renderModelos,
  encaminhamento: renderEncaminhamento,
  procedimentos: renderProcedimentos,
  historico: renderHistorico,
};

const PRINCIPAIS = new Set(['resumo', 'evolucao', 'prescricao', 'historico']);

export function renderPaciente(alvo, p, aba) {
  if (abrirDia(app.estado, p, app.hoje(), app.hojeReal())) app.salvar();
  const conteudo = h('div', { class: 'conteudo-aba', 'data-aba': aba });
  const ordenadas = [
    ...ABAS.filter((a) => PRINCIPAIS.has(a.id)),
    ...ABAS.filter((a) => !PRINCIPAIS.has(a.id)),
  ];
  alvo.append(
    renderCabecalho(p),
    h(
      'nav',
      { class: 'abas', 'aria-label': 'Abas do paciente' },
      ordenadas.map((a) =>
        h(
          'a',
          {
            href: `#/p/${p.id}/${a.id}`,
            class: PRINCIPAIS.has(a.id) ? 'aba-principal' : 'aba-secundaria',
            'aria-current': a.id === aba ? 'page' : null,
            title: `Alt+${a.tecla}`,
          },
          icone(a.icone),
          h('span', null, a.rotulo),
        ),
      ),
    ),
    conteudo,
  );
  (TELAS[aba] || renderEvolucao)(conteudo, p);
}

const GUIAS = {
  resumo: ['Organiza texto bagunçado ou print em seções.', ['Cole o texto ou o print (Ctrl+V)', 'Organizar', 'Copiar']],
  evolucao: ['Evolução curta do dia, sem nome de paciente.', ['Ajuste cada linha', 'Obs. e conduta se precisar', 'Copiar']],
  prescricao: ['Prescrição nos grupos do Tasy.', ['Pré-op ou Pós-op', 'Busque e inclua remédios', 'Copiar']],
  modelos: ['Admissão, descrição cirúrgica, altas e receitas.', ['Escolha o modelo', 'Complete os campos < >', 'Copiar ou Imprimir']],
  encaminhamento: ['Encaminhamento ou parecer para qualquer especialidade.', ['Especialidade e tipo', 'Motivo', 'Copiar']],
  procedimentos: ['34 modelos de procedimentos; os 12 marcados como rascunho ainda precisam da sua revisão. Acesso venoso central, paracentese, dreno de tórax e traqueostomia já trazem o pedido de material.', ['Escolha o procedimento', 'Copie o pedido de material', 'Complete a evolução e copie']],
  historico: ['Pasta de cada paciente, dia a dia.', ['Escolha o paciente abaixo']],
};

function guia(aba) {
  const a = ABAS.find((x) => x.id === aba);
  const [oque, passos] = GUIAS[aba] || ['', []];
  return h(
    'section',
    { class: 'cartao guia-livre', 'aria-label': `Como usar ${a.rotulo}` },
    h('div', { class: 'guia-topo' }, icone(a.icone), h('h2', null, a.rotulo), h('span', { class: 'guia-tag' }, 'sem paciente')),
    h('p', { class: 'guia-oque' }, oque),
    h('ol', { class: 'guia-passos' }, passos.map((t) => h('li', null, t))),
    aba === 'historico' ? null : h('p', { class: 'guia-nota' }, 'Nada vai para o prontuário. Com dados do paciente: abra o paciente na lista.'),
  );
}

function pastasPacientes() {
  const lista = app.estado.pacientes.filter((p) => p.status !== 'lixeira');
  if (!lista.length) return h('p', { class: 'dica' }, 'Nenhum paciente ainda.');
  const ordem = (p) => (p.status === 'ativo' ? 0 : 1);
  lista.sort((a, b) => ordem(a) - ordem(b) || String(a.leito).localeCompare(String(b.leito), 'pt', { numeric: true }));
  return h(
    'div',
    { class: 'pastas-livre' },
    lista.map((p) =>
      h(
        'a',
        { class: 'pasta-livre', href: `#/p/${p.id}/historico` },
        icone('pasta'),
        h('span', { class: 'pasta-nome' }, p.nome || 'Sem nome'),
        h('span', { class: 'pasta-info' }, [p.leito ? `Leito ${p.leito}` : '', p.status === 'alta' ? 'alta' : ''].filter(Boolean).join(' · ')),
      ),
    ),
  );
}

export function renderLivre(alvo, aba) {
  const conteudo = h('div', { class: 'conteudo-aba livre', 'data-aba': aba });
  alvo.append(guia(aba), conteudo);
  if (aba === 'historico') {
    conteudo.append(pastasPacientes());
    return;
  }
  const p = app.paciente('avulso');
  if (abrirDia(app.estado, p, app.hoje(), app.hojeReal())) app.salvar();
  (TELAS[aba] || renderEvolucao)(conteudo, p);
}
