import { abrirDia } from '../core/dias.js';
import { ABAS, app } from './app.js';
import { renderCabecalho } from './cabecalho.js';
import { h, icone } from './dom.js';
import { renderEncaminhamento } from './tab-encaminhamento.js';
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
