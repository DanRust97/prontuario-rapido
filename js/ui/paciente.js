import { ABAS } from './app.js';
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

export function renderPaciente(alvo, p, aba) {
  const conteudo = h('div', { class: 'conteudo-aba', 'data-aba': aba });
  alvo.append(
    renderCabecalho(p),
    h(
      'nav',
      { class: 'abas', 'aria-label': 'Abas do paciente' },
      ABAS.map((a) =>
        h(
          'a',
          { href: `#/p/${p.id}/${a.id}`, 'aria-current': a.id === aba ? 'page' : null, title: `Alt+${a.tecla}` },
          icone(a.icone),
          h('span', null, a.rotulo),
        ),
      ),
    ),
    conteudo,
  );
  (TELAS[aba] || renderEvolucao)(conteudo, p);
}
