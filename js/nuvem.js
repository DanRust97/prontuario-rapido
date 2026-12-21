/**
 * Dentro do Claude, guarda tudo na conta do médico (área privada do banco do artefato).
 * Regras: só grava depois de ler o que está lá; nunca grava por cima do que não conseguiu abrir;
 * antes de gravar, junta o que outro aparelho salvou.
 */
import { backupEmTexto, lerBackupTexto } from './core/backup.js';
import { aplicarNoLugar, canonico, igual, juntarEstados } from './core/juntar.js';
import { purgarLixeira } from './core/store.js';
import { hojeISO } from './core/util.js';

const NOME = 'prontuario';
/** O banco aceita 256 KiB por documento; acima disto o texto vai em partes. */
const TAMANHO_PARTE = 200000;
const ESPERA_ENVIO = 600;
const ESPERA_LEITURA = 10000;
/** Nunca saem deste aparelho. */
const SO_AQUI = ['iaChave', 'iaChaveOpenAI', 'pinHash', 'backupSenha', 'ultimoPaciente'];
/** Vêm da conta ao abrir, mas outro aparelho não muda a tela que está em uso. */
const DA_TELA = ['zoom', 'tema', 'local', 'dataTrabalho'];
const CAMPOS_AUTO = ['evolucao', 'prescricao', 'rascunhos', 'encaminhamento', 'procedimentos', 'resumo'];
const FICTICIO = /fict[ií]cio/i;

const copia = (v) => JSON.parse(JSON.stringify(v));
/** Chamada que não volta não pode travar a fila de gravação. */
const prazo = (promessa, ms = 30000) =>
  Promise.race([promessa, new Promise((_, nao) => setTimeout(() => nao(new Error('demorou')), ms))]);
/** Uma cópia por dia de uso; a mais antiga sai quando passa disto. */
const COPIAS = `${NOME}-copias`;
const DIAS_DE_COPIA = 10;
const COPIAS_ANTES = 3;
const novoId = () => Math.random().toString(36).slice(2, 10);

/** O estado como vai para a conta: sem chaves, PIN e o que é só da tela. */
function limpo(estado) {
  const e = copia(estado);
  delete e.geradoEm;
  e.config = { ...e.config };
  for (const k of SO_AQUI) delete e.config[k];
  return e;
}

export class Nuvem {
  constructor(store, { dadosDaqui = false, aoMudarSituacao, aoReceber, aoConflitar, aoErro, aoSalvar }) {
    Object.assign(this, { store, dadosDaqui, aoMudarSituacao, aoReceber, aoConflitar, aoErro, aoSalvar });
    this.situacao = 'sem';
    this.inicial = limpo(store.estado);
    this.bases = []; // [{ v, estado }], da mais nova para a mais antiga
    this.autos = {};
    this.vistos = [];
    this.partes = [];
    this.fila = Promise.resolve();
    this.timer = null;
    this.falhas = 0;
    this.copiaPendente = null;
    this.filaCopias = Promise.resolve();
  }

  mudar(situacao) {
    if (this.situacao === situacao) return;
    this.situacao = situacao;
    this.aoMudarSituacao(situacao);
  }

  get pronta() {
    return this.situacao === 'ok';
  }

  async ligar() {
    if (!globalThis.claude?.use) return;
    globalThis.addEventListener('online', () => this.falhas && this.agendar());
    this.mudar('buscando');
    const demora = setTimeout(() => {
      if (this.situacao !== 'buscando') return;
      this.mudar('sem-resposta');
      this.tentarLer();
    }, ESPERA_LEITURA);
    try {
      const [db, user] = await Promise.all([globalThis.claude.use('db'), globalThis.claude.use('user')]);
      const id = db && user ? await user.id() : null;
      if (!id) throw new Error('sem conta');
      this.col = db.collection(`data/users/${id}`);
      this.ref = this.col.doc(NOME);
      this.conta = id;
      await this.lembrarBase();
      this.assinar();
    } catch {
      clearTimeout(demora);
      this.mudar('sem-conta');
    }
  }

  assinar() {
    this.ref.onSnapshot(
      (sn) => {
        // Cópia guardada pelo navegador pode ser velha; só vale o que o banco confirmou.
        if (sn.metadata?.fromCache || sn.metadata?.hasPendingWrites) return;
        this.enfileirar(async () => {
          await this.receber(sn);
          if (this.pronta && this.temMudanca()) this.agendar();
        });
      },
      (e) => {
        if (!this.pronta) this.mudar('sem-resposta');
        if (e?.code === 'unavailable' && !this.reassinou) {
          this.reassinou = true;
          setTimeout(() => {
            this.reassinou = false;
            this.assinar();
          }, 15000);
        }
      },
    );
  }

  enfileirar(fn) {
    this.fila = this.fila.then(fn).catch((e) => this.falhou(e));
    return this.fila;
  }

  /** Abre o documento da conta. null = existe, mas não deu para ler. */
  async abrir(sn) {
    let d = sn.data() || {};
    for (let i = 0; i < 2; i++) {
      if (!Array.isArray(d.partes)) return { d, estado: await lerBackupTexto(d.backup) };
      const docs = await Promise.all(d.partes.map((p) => prazo(this.col.doc(p).get())));
      if (docs.every((x) => x.exists)) return { d, estado: await lerBackupTexto(docs.map((x) => x.data().texto).join('')) };
      // Outro aparelho pode ter acabado de trocar as partes: lê o índice de novo.
      const deNovo = await prazo(this.ref.get());
      d = deNovo.data() || {};
    }
    return { d, estado: null };
  }

  async receber(sn) {
    if (!sn.exists) {
      this.partes = [];
      if (!this.pronta) this.primeiraLeitura(false);
      return;
    }
    const versao = (d) => d.v || d.salvoEm || 'antiga';
    // Já conhecida (a mais nova ou uma anterior que chegou atrasada): nada a juntar.
    const conhecida = (d) => this.pronta && this.vistos.includes(versao(d));
    if (conhecida(sn.data() || {})) return;
    const { d, estado } = await this.abrir(sn);
    if (!estado) {
      this.mudar('ilegivel');
      return;
    }
    const v = versao(d);
    if (conhecida(d)) return;
    const remoto = limpo(estado);
    const primeira = !this.pronta;
    const semBase = !this.bases.length;
    const local = limpo(this.store.estado);
    const base = semBase ? this.baseInicial(remoto) : this.baseComum(v, d, remoto, local);
    if (!semBase) for (const k of DA_TELA) if (igual(local.config[k], base.config?.[k])) remoto.config[k] = local.config[k];

    const nomes = [];
    const junto = juntarEstados(base, local, remoto, { autos: this.autos, aoConflitar: (p) => nomes.push(p.nome || 'paciente sem nome') });
    const mudouAqui = !igual(junto, local);
    if (mudouAqui) {
      const cfg = this.store.estado.config;
      for (const k of SO_AQUI) if (k in cfg) junto.config[k] = cfg[k];
      aplicarNoLugar(this.store.estado, copia(junto));
    }
    this.guardarBase(v, remoto);
    this.vistos = [v, ...(d.vistos || [])].slice(0, 200);
    this.partes = d.partes || [];
    if (primeira) this.primeiraLeitura(true);
    if (mudouAqui) {
      this.gravarLocal();
      this.persistirBase();
      this.aoReceber({ primeira, antes: local });
    }
    if (nomes.length) this.aoConflitar(nomes);
  }

  primeiraLeitura(existe) {
    const tirados = purgarLixeira(this.store.estado);
    if (tirados) this.gravarLocal();
    this.existe = existe;
    this.mudar('ok');
    if (this.temMudanca()) this.agendar();
  }

  /**
   * Antes da primeira leitura não há versão em comum. Paciente que só existe aqui fica (menos os de
   * exemplo); no que existe nos dois, vale a conta, a não ser que tenha sido mexido desde que abriu.
   */
  baseInicial(remoto) {
    const b = copia(this.inicial);
    const la = new Set(remoto.pacientes.map((p) => p.id));
    const regs = new Set(remoto.historico.map((h) => h.id));
    const soAqui = new Set(b.pacientes.filter((p) => !la.has(p.id) && !FICTICIO.test(p.nome || '')).map((p) => p.id));
    const exemplos = new Set(b.pacientes.filter((p) => FICTICIO.test(p.nome || '')).map((p) => p.id));
    b.pacientes = b.pacientes.filter((p) => !soAqui.has(p.id));
    b.historico = b.historico.filter((h) => regs.has(h.id) || exemplos.has(h.pacienteId));
    for (const k of ['modelosUsuario', 'prescricoesFavoritas']) {
      const ids = new Set((remoto[k] || []).map((x) => x.id));
      b[k] = (b[k] || []).filter((x) => ids.has(x.id));
    }
    return b;
  }

  /** Última versão que este aparelho e quem gravou a versão nova tinham em comum. */
  baseComum(v, d, remoto, local) {
    if (!Array.isArray(d.vistos)) return this.bases[0]?.estado || this.baseInicial(remoto);
    const achada = this.bases.find((b) => d.vistos.includes(b.v));
    if (achada) return achada.estado;
    // Sem versão em comum: só some o que os dois já não têm.
    const ids = (l) => new Set((l || []).map((x) => x.id));
    const b = copia(this.bases[0]?.estado || local);
    for (const k of ['pacientes', 'historico', 'modelosUsuario', 'prescricoesFavoritas']) {
      const [a, c] = [ids(local[k]), ids(remoto[k])];
      b[k] = (b[k] || []).filter((x) => a.has(x.id) && c.has(x.id));
    }
    return b;
  }

  guardarBase(v, estado) {
    this.bases = [{ v, estado: copia(estado) }, ...this.bases].slice(0, 6);
  }

  /** Só onde o navegador guarda dados: lembra a versão em comum para juntar certo o que ficou sem enviar. */
  async persistirBase() {
    const s = this.store.storage;
    if (s.memoria || !this.bases.length) return;
    const chave = `${this.store.chave}:nuvem`;
    try {
      const { v, estado } = this.bases[0];
      const texto = await backupEmTexto(estado);
      // Base mais nova que os dados daqui pareceria "apaguei tudo": sem gravar os dados, não guarda a base.
      if (this.bases[0].v !== v) return;
      if (!this.gravarLocal()) throw new Error('cheio');
      s.setItem(chave, JSON.stringify({ conta: this.conta, v, vistos: this.vistos.slice(0, 50), texto }));
    } catch {
      s.removeItem(chave);
    }
  }

  async lembrarBase() {
    const s = this.store.storage;
    if (s.memoria) return;
    const chave = `${this.store.chave}:nuvem`;
    try {
      const g = JSON.parse(s.getItem(chave));
      const estado = g && this.dadosDaqui && g.conta === this.conta ? await lerBackupTexto(g.texto) : null;
      if (!estado) {
        s.removeItem(chave);
        return;
      }
      this.bases = [{ v: g.v, estado: limpo(estado) }];
      this.vistos = g.vistos || [g.v];
    } catch {
      s.removeItem(chave);
    }
  }

  temMudanca() {
    const agora = limpo(this.store.estado);
    const deLa = new Map((this.bases[0]?.estado || this.inicial).pacientes.map((p) => [p.id, p]));
    // O que a tela preencheu sozinha não é novidade para a conta (dois aparelhos abertos ficariam se respondendo).
    for (const p of agora.pacientes)
      for (const [k, c] of Object.entries(deLa.has(p.id) ? this.autos[p.id] || {} : {})) if (canonico(p[k]) === c) p[k] = deLa.get(p.id)[k];
    if (this.bases.length) return !igual(agora, this.bases[0].estado);
    // Conta vazia: só cria o primeiro registro quando há algo do médico (não os exemplos).
    return !igual(agora, this.inicial) || agora.pacientes.some((p) => !FICTICIO.test(p.nome || ''));
  }

  agendar(ms = ESPERA_ENVIO) {
    if (!this.pronta) return;
    clearTimeout(this.timer);
    // Digitando sem parar, envia pelo menos a cada 5 segundos.
    this.desde ||= Date.now();
    const espera = ms > ESPERA_ENVIO ? ms : Math.max(0, Math.min(ms, this.desde + 5000 - Date.now()));
    this.timer = setTimeout(() => this.enviarJa(), espera);
  }

  enviarJa() {
    clearTimeout(this.timer);
    this.timer = null;
    this.desde = 0;
    return this.enfileirar(() => this.enviar());
  }

  async enviar() {
    if (!this.pronta) return;
    if (!this.temMudanca()) {
      this.deuCerto();
      return;
    }
    const la = await prazo(this.ref.get());
    if (la.metadata?.fromCache) throw new Error('sem conexão');
    await this.receber(la);
    if (!this.pronta || !this.temMudanca()) {
      if (this.pronta) this.deuCerto();
      return;
    }
    this.copiarDiaAnterior(la);
    const estado = limpo(this.store.estado);
    const backup = await backupEmTexto(estado);
    const v = novoId();
    const antigas = this.partes;
    const doc = { v, vistos: this.vistos, salvoEm: new Date().toISOString() };
    if (backup.length <= TAMANHO_PARTE) doc.backup = backup;
    else {
      doc.partes = [];
      for (let i = 0; i * TAMANHO_PARTE < backup.length; i++) {
        const nome = `${NOME}-${v}-${i}`;
        await prazo(this.col.doc(nome).set({ texto: backup.slice(i * TAMANHO_PARTE, (i + 1) * TAMANHO_PARTE) }));
        doc.partes.push(nome);
      }
    }
    await prazo(this.ref.set(doc));
    this.guardarBase(v, estado);
    this.vistos = [v, ...this.vistos].slice(0, 200);
    this.partes = doc.partes || [];
    this.autos = {};
    this.persistirBase();
    this.deuCerto();
    for (const p of antigas) this.col.doc(p).delete().catch(() => {});
    if (this.temMudanca()) this.agendar();
  }

  /**
   * Antes da primeira gravação de um dia novo, guarda como a conta ficou no fim do último dia de uso.
   * Vai em paralelo: não atrasa nem impede salvar os dados de hoje. Se falhar, tenta na próxima gravação.
   */
  async copiarDiaAnterior(la) {
    const em = la.exists ? new Date(la.data().salvoEm) : null;
    if (em && !Number.isNaN(em.getTime()) && hojeISO(em) < hojeISO() && this.bases[0])
      this.copiaPendente = { id: hojeISO(em), dia: hojeISO(em), em: em.toISOString(), estado: this.bases[0].estado };
    const pendente = this.copiaPendente;
    if (!pendente) return;
    try {
      await this.guardarCopia(pendente);
      if (this.copiaPendente === pendente) this.copiaPendente = null;
    } catch {
      /* tenta na próxima gravação */
    }
  }

  async indiceCopias() {
    const sn = await prazo(this.col.doc(COPIAS).get());
    if (sn.metadata?.fromCache) throw new Error('sem conexão');
    const lista = sn.exists ? sn.data().lista : [];
    return Array.isArray(lista) ? copia(lista) : [];
  }

  /** Uma de cada vez: todas mexem no mesmo índice. */
  guardarCopia(c) {
    const vez = this.filaCopias.then(() => this.gravarCopia(c));
    this.filaCopias = vez.catch(() => {});
    return vez;
  }

  async gravarCopia({ id, dia, em, estado, antes = false }) {
    const lista = await this.indiceCopias();
    if (lista.some((c) => c.id === id)) return;
    const texto = await backupEmTexto(estado);
    const partes = [];
    for (let i = 0; i * TAMANHO_PARTE < texto.length; i++) {
      const nome = `${NOME}-copia-${id}-${i}`;
      await prazo(this.col.doc(nome).set({ texto: texto.slice(i * TAMANHO_PARTE, (i + 1) * TAMANHO_PARTE) }));
      partes.push(nome);
    }
    lista.push({ id, dia, em, antes, partes, pacientes: estado.pacientes.length, registros: estado.historico.length });
    lista.sort((a, b) => (a.em < b.em ? 1 : -1));
    const ficam = new Set([...lista.filter((c) => !c.antes).slice(0, DIAS_DE_COPIA), ...lista.filter((c) => c.antes).slice(0, COPIAS_ANTES)]);
    await prazo(this.col.doc(COPIAS).set({ lista: lista.filter((c) => ficam.has(c)) }));
    for (const c of lista) if (!ficam.has(c)) for (const p of c.partes || []) this.col.doc(p).delete().catch(() => {});
  }

  /** Guarda como está agora, antes de trocar tudo por uma cópia ou por um backup. */
  guardarAntes() {
    const em = new Date();
    return this.guardarCopia({ id: `antes-${novoId()}`, dia: hojeISO(em), em: em.toISOString(), estado: limpo(this.store.estado), antes: true });
  }

  /** Dados de uma cópia, ou null se não deu para ler. */
  async lerCopia(c) {
    const docs = await Promise.all((c.partes || []).map((p) => prazo(this.col.doc(p).get())));
    if (!docs.length || !docs.every((x) => x.exists)) return null;
    return lerBackupTexto(docs.map((x) => x.data().texto).join(''));
  }

  deuCerto() {
    this.falhas = 0;
    this.aoSalvar();
  }

  /** Enquanto a conta não responde, pergunta de novo de tempos em tempos (sem gravar nada). */
  async tentarLer() {
    if (this.pronta || this.situacao === 'ilegivel' || this.situacao === 'sem-conta' || this.tentando) return;
    this.tentando = true;
    try {
      if (!this.ref) throw new Error('sem conta ainda');
      const sn = await prazo(this.ref.get());
      if (sn.metadata?.fromCache) throw new Error('sem conexão');
      this.enfileirar(() => this.pronta || this.receber(sn));
    } catch {
      setTimeout(() => this.tentarLer(), 15000);
    } finally {
      this.tentando = false;
    }
  }

  falhou(e) {
    if (!this.pronta) {
      // Não conseguiu nem ler: tenta de novo daqui a pouco, sem gravar nada.
      this.mudar('sem-resposta');
      setTimeout(() => this.tentarLer(), 15000);
      return;
    }
    this.falhas += 1;
    this.aoErro(e, this.falhas === 1);
    this.agendar(Math.min(60000, 3000 * 2 ** (this.falhas - 1)));
  }

  /** Marca o que a própria tela preencheu ao abrir (dia novo, evolução em branco). */
  aoDesenhar(p, desenhar) {
    if (this.situacao === 'sem' || !p) return desenhar();
    const foto = () => Object.fromEntries(CAMPOS_AUTO.map((k) => [k, canonico(p[k])]));
    const antes = foto();
    const r = desenhar();
    const depois = foto();
    const base = (this.bases[0]?.estado || this.inicial).pacientes.find((x) => x.id === p.id);
    const jaAuto = this.autos[p.id] || {};
    const novos = {};
    for (const k of CAMPOS_AUTO) {
      const intocado = antes[k] === jaAuto[k] || antes[k] === canonico(base?.[k]);
      if (intocado && (depois[k] !== antes[k] || antes[k] === jaAuto[k])) novos[k] = depois[k];
    }
    this.autos[p.id] = novos;
    return r;
  }

  gravarLocal() {
    this.recebendo = true;
    try {
      return this.store.salvarAgora();
    } finally {
      this.recebendo = false;
    }
  }
}
