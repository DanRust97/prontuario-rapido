import { dataTrabalhoValida, rotuloDia } from '../core/dias.js';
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
    return dataTrabalhoValida(this.store?.estado.config, hojeISO()) ?? hojeISO();
  },
  hojeReal() {
    return hojeISO();
  },
  /** 'hoje', 'amanhã', 'depois de amanhã' ou DD/MM do dia aberto. */
  rotuloHoje() {
    return rotuloDia(this.hoje(), hojeISO());
  },
  definirDataTrabalho(iso) {
    const real = hojeISO();
    this.config.dataTrabalho = iso && iso > real ? { data: iso, definidaEm: real } : null;
    this.salvar();
    this.render();
  },
  salvar() {
    this.store.salvar();
  },
  /** Resposta que demorou (IA): redesenha só se o médico ainda estiver nessa tela desse paciente. */
  redesenharSe(pacienteId, aba) {
    const r = this.rota;
    const aqui = r.tela === 'paciente' && r.id === pacienteId && r.aba === aba;
    if (aqui) this.render();
    return aqui;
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
  { id: 'procedimentos', rotulo: 'Procedimentos', icone: 'procedimentos', tecla: '9' },
  { id: 'historico', rotulo: 'Histórico', icone: 'historico', tecla: '5' },
];
