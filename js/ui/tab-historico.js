import { historicoDe, removerHistorico } from '../core/store.js';
import { fmtData, fmtHora } from '../core/util.js';
import { app } from './app.js';
import { anexar, botao, confirmar, copiar, h, toast } from './dom.js';

const TIPOS = [
  { id: 'todos', rotulo: 'Tudo' },
  { id: 'evolucao', rotulo: 'Evoluções' },
  { id: 'prescricao', rotulo: 'Prescrições' },
  { id: 'modelo', rotulo: 'Modelos' },
  { id: 'encaminhamento', rotulo: 'Encaminhamentos' },
  { id: 'alta', rotulo: 'Alta' },
];
const ROTULO = { evolucao: 'Evolução', prescricao: 'Prescrição', modelo: 'Modelo', encaminhamento: 'Encaminhamento', alta: 'Alta' };

let filtro = 'todos';

/** Tudo o que foi salvo, do mais novo ao mais antigo, agrupado por dia. Guarda para sempre. */
export function renderHistorico(alvo, p) {
  const todos = historicoDe(app.estado, p.id);
  const itens = filtro === 'todos' ? todos : todos.filter((x) => x.tipo === filtro);
  const contagem = (id) => (id === 'todos' ? todos.length : todos.filter((x) => x.tipo === id).length);

  const lista = h('div');
  let dia = '';
  for (const it of itens) {
    if (it.dia !== dia) {
      dia = it.dia;
      lista.append(h('h3', { class: 'dia-historico' }, fmtData(dia)));
    }
    lista.append(
      h(
        'article',
        { class: 'card entrada-historico', 'data-historico': it.id, 'data-tipo': it.tipo },
        h(
          'header',
          null,
          h('span', { class: `etiqueta ${it.tipo === 'alta' ? 'verde' : 'petroleo'}` }, ROTULO[it.tipo] || it.tipo),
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
      ),
    );
  }

  anexar(alvo, [
    h(
      'nav',
      { class: 'pilulas', 'aria-label': 'Tipo de registro' },
      TIPOS.map((t) =>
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
    itens.length ? lista : h('div', { class: 'card vazio' }, h('p', null, 'Nada salvo ainda. Use "Salvar no histórico" nas abas.')),
  ]);
}
