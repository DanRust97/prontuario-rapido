import { LIXEIRA_DIAS, MODELO_IA_PADRAO, MODELO_OPENAI_PADRAO, ZOOM } from './config.js';
import { calcDPO, compararLeito, diasEntre, hojeISO, normalizar, temAlergia, uid, validaISO } from './util.js';

export const CHAVE_STORAGE = 'prontuario-rapido:v1';
export const VERSAO = 1;
export const LIMITE_STORAGE = 5 * 1024 * 1024;
/** Acima disto o app avisa que o espaço está acabando. */
export const ESPACO_AVISO = 0.8;

export function configPadrao() {
  return {
    local: 'HP',
    zoom: ZOOM.padrao,
    tema: 'claro',
    iaProvedor: 'gemini',
    iaChave: '',
    iaChaveOpenAI: '',
    iaModelo: MODELO_IA_PADRAO,
    iaModeloOpenAI: MODELO_OPENAI_PADRAO,
    pinHash: '',
    backupSenha: '',
    pinTimeoutMin: 5,
    ultimoBackupEm: '',
    lembreteBackupAdiadoAte: '',
    ultimoPaciente: null,
  };
}

export function estadoVazio() {
  return { versao: VERSAO, pacientes: [], historico: [], modelosUsuario: [], prescricoesFavoritas: [], config: configPadrao(), semeadoEm: null };
}

export function novoPaciente(dados = {}, agora = new Date()) {
  const iso = agora.toISOString();
  return {
    id: uid(),
    nome: '',
    leito: '',
    idade: '',
    sexo: '',
    peso: '',
    creatinina: '',
    creatininaEm: '',
    diagnostico: '',
    cirurgia: '',
    dataCirurgia: '',
    dataInternacao: '',
    alergias: '',
    comorbidades: '',
    pendencias: [],
    altaPrevista: '',
    labs: [],
    status: 'ativo',
    statusAnterior: null,
    lixeiraEm: null,
    altaEm: null,
    criadoEm: iso,
    atualizadoEm: iso,
    resumo: { texto: '', organizado: '' },
    evolucao: null,
    prescricao: null,
    encaminhamento: null,
    rascunhos: { evolucao: {}, prescricao: {} },
    ...dados,
  };
}

const STATUS_VALIDOS = new Set(['ativo', 'alta', 'lixeira']);

/** Normaliza dados vindos do localStorage/backup sem descartar nada que seja válido. */
export function migrar(bruto) {
  const base = estadoVazio();
  if (!bruto || typeof bruto !== 'object') return base;
  const pacientes = Array.isArray(bruto.pacientes) ? bruto.pacientes : [];
  const historico = Array.isArray(bruto.historico) ? bruto.historico : [];
  const config = { ...base.config, ...(bruto.config && typeof bruto.config === 'object' ? bruto.config : {}) };
  if (config.iaProvedor !== 'gemini' && config.iaProvedor !== 'openai') config.iaProvedor = 'gemini';
  // Modelos que as empresas desligaram (ou que não constam na lista delas) passam para o padrão atual.
  if (!String(config.iaModelo || '').startsWith('gemini-') || /^gemini-4-(hydrogen|neon|carbon)$/.test(config.iaModelo)) config.iaModelo = MODELO_IA_PADRAO;
  if (!/^(gpt-|o\d|codex)/i.test(String(config.iaModeloOpenAI || '')) || /^(gpt-5\.[123]-codex(-mini)?|gpt-5-mini)$/.test(config.iaModeloOpenAI)) config.iaModeloOpenAI = MODELO_OPENAI_PADRAO;
  const timeoutPin = Number(config.pinTimeoutMin);
  config.pinTimeoutMin = Number.isFinite(timeoutPin) && timeoutPin >= 0 ? timeoutPin : 5;
  if (typeof config.ultimoBackupEm !== 'string') config.ultimoBackupEm = '';
  if (typeof config.lembreteBackupAdiadoAte !== 'string') config.lembreteBackupAdiadoAte = '';
  const modelosUsuario = Array.isArray(bruto.modelosUsuario) ? bruto.modelosUsuario : [];
  const prescricoesFavoritas = Array.isArray(bruto.prescricoesFavoritas) ? bruto.prescricoesFavoritas : [];
  return {
    versao: VERSAO,
    semeadoEm: bruto.semeadoEm ?? null,
    config,
    modelosUsuario: modelosUsuario
      .filter((m) => m && typeof m === 'object' && m.id && String(m.titulo || '').trim())
      .map((m) => ({ id: String(m.id), titulo: String(m.titulo).trim(), texto: String(m.texto || '') })),
    prescricoesFavoritas: prescricoesFavoritas
      .filter((f) => f && typeof f === 'object' && f.id && String(f.titulo || '').trim() && f.rx),
    pacientes: pacientes
      .filter((p) => p && typeof p === 'object' && p.id)
      .map((p) => {
        const n = novoPaciente({}, new Date(p.criadoEm || Date.now()));
        const out = { ...n, ...p };
        if (!STATUS_VALIDOS.has(out.status)) out.status = 'ativo';
        if (!Array.isArray(out.pendencias)) out.pendencias = [];
        if (!Array.isArray(out.labs)) out.labs = [];
        if (!out.resumo || typeof out.resumo !== 'object') out.resumo = { texto: '', organizado: '' };
        const r = out.rascunhos && typeof out.rascunhos === 'object' ? out.rascunhos : {};
        out.rascunhos = { evolucao: { ...r.evolucao }, prescricao: { ...r.prescricao } };
        if (validaISO(r.aberto)) out.rascunhos.aberto = r.aberto;
        if (r.origens && typeof r.origens === 'object') out.rascunhos.origens = { ...r.origens };
        return out;
      }),
    historico: historico.filter((h) => h && typeof h === 'object' && h.id && h.pacienteId && h.pacienteId !== 'avulso'),
    avulso: bruto.avulso && typeof bruto.avulso === 'object' ? { ...novoPaciente(), ...bruto.avulso, id: 'avulso', nome: '', leito: '', avulso: true } : null,
  };
}

/** Dias desde que foi para a lixeira (data local). */
export function diasNaLixeira(p, hoje = hojeISO()) {
  if (!p.lixeiraEm) return 0;
  return diasEntre(hojeISO(new Date(p.lixeiraEm)), hoje) ?? 0;
}

export function diasParaApagar(p, hoje = hojeISO()) {
  return Math.max(0, LIXEIRA_DIAS - diasNaLixeira(p, hoje));
}

/** Remove da lixeira o que está lá há LIXEIRA_DIAS dias ou mais (com o histórico do paciente). */
export function purgarLixeira(estado, hoje = hojeISO()) {
  const remover = new Set(
    estado.pacientes
      .filter((p) => p.status === 'lixeira' && diasNaLixeira(p, hoje) >= LIXEIRA_DIAS)
      .map((p) => p.id),
  );
  if (!remover.size) return 0;
  estado.pacientes = estado.pacientes.filter((p) => !remover.has(p.id));
  estado.historico = estado.historico.filter((h) => !remover.has(h.pacienteId));
  return remover.size;
}

export function temResumo(p) {
  return Boolean((p.resumo?.texto || '').trim() || (p.resumo?.organizado || '').trim());
}

export function evoluidoHoje(estado, pacienteId, hoje = hojeISO()) {
  return estado.historico.some((h) => h.pacienteId === pacienteId && h.tipo === 'evolucao' && h.dia === hoje);
}

export function prescritoHoje(estado, pacienteId, hoje = hojeISO()) {
  return estado.historico.some((h) => h.pacienteId === pacienteId && h.tipo === 'prescricao' && h.dia === hoje);
}

/** Dia de internação (1º DIH no dia da internação). null se dataInternacao não informada. */
export function diasInternacao(p, hoje = hojeISO()) {
  const n = diasEntre(p?.dataInternacao, hoje);
  if (n === null || n < 0) return null;
  return n + 1;
}

export const FILTROS = [
  { id: 'todos', rotulo: 'Todos' },
  { id: 'posop', rotulo: 'Pós-operatório' },
  { id: 'alergia', rotulo: 'Com alergia' },
  { id: 'semResumo', rotulo: 'Sem resumo' },
  { id: 'plantao', rotulo: 'Lista do plantão' },
  { id: 'altas', rotulo: 'Históricos (altas)' },
  { id: 'lixeira', rotulo: 'Lixeira' },
];

const porNome = (a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' });

export function filtrarPacientes(pacientes, filtro, hoje = hojeISO()) {
  const ativos = pacientes.filter((p) => p.status === 'ativo');
  switch (filtro) {
    case 'posop':
      return ativos.filter((p) => calcDPO(p.dataCirurgia, hoje) !== null).sort(porNome);
    case 'alergia':
      return ativos.filter((p) => temAlergia(p.alergias)).sort(porNome);
    case 'semResumo':
      return ativos.filter((p) => !temResumo(p)).sort(porNome);
    case 'plantao':
      return [...ativos].sort((a, b) => compararLeito(a.leito, b.leito) || porNome(a, b));
    case 'altas':
      return pacientes
        .filter((p) => p.status === 'alta')
        .sort((a, b) => String(b.altaEm).localeCompare(String(a.altaEm)));
    case 'lixeira':
      return pacientes
        .filter((p) => p.status === 'lixeira')
        .sort((a, b) => String(b.lixeiraEm).localeCompare(String(a.lixeiraEm)));
    default:
      return [...ativos].sort(porNome);
  }
}

export function contagens(pacientes, hoje = hojeISO()) {
  return Object.fromEntries(FILTROS.map((f) => [f.id, filtrarPacientes(pacientes, f.id, hoje).length]));
}

export function historicoDe(estado, pacienteId) {
  return estado.historico
    .filter((h) => h.pacienteId === pacienteId)
    .sort((a, b) => String(b.dia).localeCompare(String(a.dia)) || String(b.criadoEm).localeCompare(String(a.criadoEm)));
}

export function ultimoDoTipo(estado, pacienteId, tipo, { antesDoDia, ateODia } = {}) {
  return (
    historicoDe(estado, pacienteId).find((h) => h.tipo === tipo && (!antesDoDia || h.dia < antesDoDia) && (!ateODia || h.dia <= ateODia)) || null
  );
}

/** Acrescenta uma entrada ao histórico (nunca expira). */
export function adicionarHistorico(estado, entrada, agora = new Date()) {
  const iso = agora.toISOString();
  if (entrada.pacienteId === 'avulso') return { id: uid(), dia: hojeISO(agora), criadoEm: iso, atualizadoEm: iso, meta: {}, ...entrada };
  const item = {
    id: uid(),
    dia: hojeISO(agora),
    criadoEm: iso,
    atualizadoEm: iso,
    meta: {},
    ...entrada,
  };
  estado.historico.push(item);
  return item;
}

/** Salvar de novo no mesmo dia atualiza a mesma entrada preservando a versão anterior (nunca sobrescreve silenciosamente). */
export function salvarDiario(estado, entrada, agora = new Date()) {
  const dia = entrada.dia || hojeISO(agora);
  if (entrada.pacienteId === 'avulso') return { item: { id: uid(), meta: {}, ...entrada, dia }, atualizado: false };
  const existente = estado.historico.find(
    (h) => h.pacienteId === entrada.pacienteId && h.tipo === entrada.tipo && h.dia === dia,
  );
  if (existente) {
    if (existente.texto && entrada.texto && existente.texto !== entrada.texto) {
      existente.versoes ||= [];
      existente.versoes.unshift({
        salvoEm: existente.atualizadoEm || existente.criadoEm,
        texto: existente.texto,
      });
      if (existente.versoes.length > 20) existente.versoes.length = 20;
    }
    Object.assign(existente, entrada, { dia, atualizadoEm: agora.toISOString() });
    return { item: existente, atualizado: true };
  }
  return { item: adicionarHistorico(estado, { ...entrada, dia }, agora), atualizado: false };
}

/** Remove do histórico. Exame laboratorial sai também do comparativo do paciente. */
export function removerHistorico(estado, id) {
  const antes = estado.historico.length;
  const item = estado.historico.find((h) => h.id === id);
  const p = item?.tipo === 'exame_lab' ? estado.pacientes.find((x) => x.id === item.pacienteId) : null;
  if (p?.labs?.length) {
    // Registros antigos não guardavam labId: casa pelo dia e por "nome: valor".
    const i = p.labs.findIndex((l) =>
      item.meta?.labId ? l.id === item.meta.labId : l.dia === item.dia && [item.titulo, item.texto].some((t) => String(t || '').startsWith(`${l.nome}: ${l.valor}`)),
    );
    if (i >= 0) p.labs.splice(i, 1);
  }
  estado.historico = estado.historico.filter((h) => h.id !== id);
  return antes !== estado.historico.length;
}

export function moverParaLixeira(p, agora = new Date()) {
  if (p.status === 'lixeira') return;
  p.statusAnterior = p.status;
  p.status = 'lixeira';
  p.lixeiraEm = agora.toISOString();
}

export function restaurarDaLixeira(p) {
  p.status = p.statusAnterior === 'alta' ? 'alta' : 'ativo';
  p.statusAnterior = null;
  p.lixeiraEm = null;
}

export function excluirDefinitivo(estado, id) {
  estado.pacientes = estado.pacientes.filter((p) => p.id !== id);
  estado.historico = estado.historico.filter((h) => h.pacienteId !== id);
}

/** Alertas clínicos objetivos calculados apenas com dados existentes do paciente. */
export function alertasClinicos(p, hoje = hojeISO()) {
  const out = [];
  if (!String(p.alergias || '').trim()) out.push({ nivel: 'ambar', texto: 'Alergias não informadas' });
  if (!String(p.peso || '').trim()) out.push({ nivel: 'ambar', texto: 'Peso não informado' });
  const dpo = calcDPO(p.dataCirurgia, hoje);
  const meds = p.prescricao?.meds || [];
  if (dpo !== null && dpo >= 2 && meds.some((m) => /cefazolina.*profilax/i.test(normalizar(m.nome)))) {
    out.push({ nivel: 'vermelho', texto: `ATB profilático em ${dpo}º DPO (> 24h): avaliar suspensão` });
  }
  if (dpo !== null && dpo >= 3 && p.evolucao?.dia === hoje && p.evolucao?.escolhas?.evacuacao === 'ausente') {
    out.push({ nivel: 'ambar', texto: `${dpo}º DPO sem evacuação` });
  }
  return out;
}

/** Próximo paciente ativo ordenado por leito, priorizando quem ainda não tem evolução hoje. */
export function proximoPacienteVisita(estado, atualId, hoje = hojeISO()) {
  const ativos = (estado?.pacientes || []).filter((p) => p.status === 'ativo' && p.id !== atualId).sort((a, b) => compararLeito(a.leito, b.leito));
  if (!ativos.length) return { proximo: null, faltam: 0 };
  const semEvolucao = ativos.filter((p) => !evoluidoHoje(estado, p.id, hoje));
  return { proximo: semEvolucao[0] || ativos[0], faltam: semEvolucao.length };
}

/**
 * Persistência em localStorage com gravação adiada (debounce) e eventos de status
 * para a barra superior ("Salvando…", "Salvo às HH:MM", erro de armazenamento).
 */
export function storageSeguro(fonte) {
  let s = null;
  try {
    s = fonte ?? globalThis.localStorage;
    const k = '__pr_test';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    // Cheio não é o mesmo que bloqueado: se dá para ler o que já existe, os pacientes têm de aparecer.
    try {
      if (s && s.getItem(CHAVE_STORAGE) !== null) return s;
    } catch {
      /* armazenamento bloqueado pelo navegador */
    }
    const mem = new Map();
    return { memoria: true, getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  }
}

export class Store {
  constructor({ storage = storageSeguro(), chave = CHAVE_STORAGE, atraso = 250 } = {}) {
    this.storage = storage;
    this.persistente = !storage.memoria;
    this.chave = chave;
    this.atraso = atraso;
    this.estado = estadoVazio();
    this.ouvintes = new Set();
    this.timer = null;
  }

  carregar() {
    let bruto = null;
    let corrompido = false;
    const txt = this.storage.getItem(this.chave);
    try {
      bruto = txt ? JSON.parse(txt) : null;
    } catch {
      // Guarda o original antes que o app comece do zero e grave por cima.
      corrompido = true;
      try {
        this.storage.setItem(`${this.chave}:ilegivel`, txt);
      } catch {
        // Sem espaço para duas cópias: muda a original de lugar.
        this.storage.removeItem?.(this.chave);
        this.storage.setItem('pr:ilegivel', txt);
      }
    }
    this.estado = migrar(bruto);
    const removidos = purgarLixeira(this.estado);
    const antes = this.copiaAnterior();
    if (antes && !(diasEntre(hojeISO(new Date(antes.em)), hojeISO()) < LIXEIRA_DIAS)) this.storage.removeItem?.(`${this.chave}:antes`);
    return { novo: bruto === null, removidos, corrompido };
  }

  on(fn) {
    this.ouvintes.add(fn);
    return () => this.ouvintes.delete(fn);
  }

  emitir(status, detalhe) {
    for (const fn of this.ouvintes) fn(status, detalhe);
  }

  salvarAgora() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      this.storage.setItem(this.chave, JSON.stringify(this.estado));
      this.emitir('salvo', new Date());
      return true;
    } catch (e) {
      this.emitir('erro', e);
      return false;
    }
  }

  salvar() {
    this.emitir('salvando');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.salvarAgora(), this.atraso);
  }

  /** Cópia dos dados que não abriram, se houver (texto cru). */
  copiaIlegivel() {
    return this.storage.getItem(`${this.chave}:ilegivel`) ?? this.storage.getItem('pr:ilegivel');
  }

  /** O que havia antes da última restauração de backup ({ em, estado }), ou null. */
  copiaAnterior() {
    if (this.antes) return this.antes;
    try {
      const c = JSON.parse(this.storage.getItem(`${this.chave}:antes`));
      return c?.estado && c.em ? c : null;
    } catch {
      return null;
    }
  }

  /** Troca todos os dados guardando os atuais para desfazer. false = não coube e nada mudou. */
  substituir(novo) {
    const anterior = { em: new Date().toISOString(), estado: this.estado };
    const chaveAntes = `${this.chave}:antes`;
    this.storage.removeItem?.(chaveAntes);
    this.estado = novo;
    if (!this.salvarAgora()) {
      this.estado = anterior.estado;
      return false;
    }
    this.antes = null;
    try {
      this.storage.setItem(chaveAntes, JSON.stringify(anterior));
    } catch {
      this.antes = anterior; // não coube: dá para desfazer só até fechar o app
    }
    return true;
  }

  desfazerSubstituicao() {
    const c = this.copiaAnterior();
    if (!c) return false;
    const atual = this.estado;
    this.estado = migrar(c.estado);
    if (!this.salvarAgora()) {
      this.estado = atual;
      return false;
    }
    this.antes = null;
    this.storage.removeItem?.(`${this.chave}:antes`);
    return true;
  }

  /** Parte do espaço do navegador já usada (0 a 1). Os navegadores dão cerca de 5 milhões de caracteres. */
  ocupacao() {
    const s = this.storage;
    let total = 0;
    for (let i = 0; i < (s.length || 0); i++) {
      const k = s.key(i);
      total += k.length + (s.getItem(k)?.length || 0);
    }
    return total / LIMITE_STORAGE;
  }

  paciente(id) {
    if (id === 'avulso') {
      if (!this.estado.avulso) this.estado.avulso = novoPaciente({ id: 'avulso', avulso: true, status: 'ativo' });
      return this.estado.avulso;
    }
    return this.estado.pacientes.find((p) => p.id === id) || null;
  }

  atualizarPaciente(id, patch) {
    const p = this.paciente(id);
    if (!p) return null;
    Object.assign(p, patch, { atualizadoEm: new Date().toISOString() });
    this.salvar();
    return p;
  }
}
