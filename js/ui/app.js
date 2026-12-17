import { hojeISO } from '../core/util.js';

/** Contexto compartilhado entre as telas (preenchido em main.js). */
export const app = {
  store: null,
  rota: { tela: 'lista', filtro: 'todos', id: null, aba: null },
  render: () => {},

  get estado() {
    return this.store.estado;
  },
  get config() {
    return this.store.estado.config;
  },
  hoje() {
    return hojeISO();
  },
  salvar() {
    this.store.salvar();
  },
  navegar(hash) {
    if (location.hash === hash) this.render();
    else location.hash = hash;
  },
  paciente(id) {
    return this.store.paciente(id);
  },
  abrirPaciente(id, aba = 'evolucao') {
    this.config.ultimoPaciente = id;
    this.salvar();
    this.navegar(`#/p/${id}/${aba}`);
  },
};

export const ABAS = [
  { id: 'resumo', rotulo: 'Resumo', icone: 'resumo', tecla: '1' },
  { id: 'evolucao', rotulo: 'Evolução', icone: 'evolucao', tecla: '2' },
  { id: 'prescricao', rotulo: 'Prescrição', icone: 'prescricao', tecla: '3' },
  { id: 'modelos', rotulo: 'Modelos', icone: 'modelos', tecla: '4' },
  { id: 'encaminhamento', rotulo: 'Encaminhamento', icone: 'encaminhamento', tecla: '8' },
  { id: 'historico', rotulo: 'Histórico', icone: 'historico', tecla: '5' },
];
