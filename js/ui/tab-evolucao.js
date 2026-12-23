import { checarEvolucao, ErroIA, iaConfigurada, imagemParaBloco, transcreverEvolucao } from '../ai.js';
import { CAMPOS_EVOLUCAO, CONDUTAS_ALTA, PROCEDIMENTOS_EVOLUCAO, UTI_OPCOES, acertarFerida, calcGlasgow, calcPAM, checarLocal, diferencasEvolucao, entradaEvolucao, escolhasPadrao, escolhasRepetidas, exameFisicoPadrao, foPadrao, identificacaoAntiga, linhaIdentificacao, montarEvolucao, opcaoValida, rascunhoEvolucao, utiPadrao } from '../core/evolucao.js';
import { historicoDe, proximoPacienteVisita, salvarDiario, ultimoDoTipo } from '../core/store.js';
import { fmtData } from '../core/util.js';
import { app } from './app.js';
import { tarjarFoto } from './tarja.js';
import { menuMais, anexar, autoAltura, botao, campo, confirmar, copiar, h, icone, ocupado, toast } from './dom.js';
import { botaoDitado } from './voz.js';

/** Rascunho do dia (novo dia = rascunho novo; "Repetir" traz as escolhas anteriores). */
function rascunho(p) {
  const hoje = app.hoje();
  const base = rascunhoEvolucao(hoje, p);
  const atual = p.evolucao && p.evolucao.dia === hoje ? p.evolucao : null;
  if (!atual) {
    p.evolucao = base;
    return p.evolucao;
  }
  const escolhas = { ...base.escolhas };
  for (const c of CAMPOS_EVOLUCAO) {
    const v = atual.escolhas?.[c.chave];
    if (v === '' || opcaoValida(c.chave, v)) escolhas[c.chave] = v;
  }
  // No mesmo objeto: foto e IA que respondem depois de trocar de aba ainda gravam aqui.
  Object.assign(atual, {
    ...base,
    ...atual,
    escolhas,
    condutaAlta: Array.isArray(atual.condutaAlta) ? atual.condutaAlta : [],
    sinais: { ...base.sinais, ...atual.sinais },
    uti: { ...utiPadrao(), ...atual.uti },
  });
  acertarFerida(atual, p, hoje);
  return atual;
}

/** Botões de um toque estilo segmented control que atualizam aria-pressed no lugar. */
function grupoEscolha(rotulo, opcoes, obter, definir, { curto = false } = {}) {
  const grupo = h('div', { class: 'opcoes segmentado', role: 'group', 'aria-label': rotulo });
  const desenhar = () => {
    for (const b of grupo.children) b.setAttribute('aria-pressed', String(b.dataset.valor === String(obter())));
  };
  for (const o of opcoes) {
    const valor = typeof o === 'object' ? o.id : o;
    grupo.append(
      h(
        'button',
        {
          type: 'button',
          class: 'opcao',
          'data-valor': String(valor),
          onclick: () => {
            definir(valor);
            desenhar();
          },
        },
        typeof o === 'object' ? (curto && o.curto) || o.rotulo : String(o),
      ),
    );
  }
  desenhar();
  return grupo;
}

/** Uma linha por item: mostra só o marcado; clica para abrir as opções, escolhe e fecha. */
function linhaEscolha(c, obter, definir, padrao = c.opcoes[0].id) {
  const det = h('details', { class: 'linha-escolha', 'data-campo': c.chave });
  const valor = h('span', { class: 'valor' });
  const pintar = () => {
    // Vazio = a foto não deu para ler: não pode parecer que o padrão foi marcado.
    if (obter() === '') {
      valor.textContent = 'não informado';
      det.classList.add('alterado');
      return;
    }
    const o = c.opcoes.find((x) => x.id === obter()) || c.opcoes[0];
    valor.textContent = o.curto || o.rotulo;
    det.classList.toggle('alterado', o.id !== padrao);
  };
  det.append(
    h('summary', { title: c.titulo }, h('span', { class: 'nome' }, c.curto || c.titulo), valor, h('span', { class: 'seta', 'aria-hidden': 'true' }, '▾')),
    grupoEscolha(c.titulo, c.opcoes, obter, (v) => {
      definir(v);
      pintar();
      det.open = false;
    }, { curto: true }),
  );
  det.addEventListener('toggle', () => {
    if (!det.open) return;
    for (const outro of det.parentElement?.querySelectorAll('details.linha-escolha[open]') || []) if (outro !== det) outro.open = false;
  });
  pintar();
  return det;
}

function botaoCopiarValor(obter, rotulo) {
  return h(
    'button',
    {
      type: 'button',
      class: 'btn fantasma icone pequeno',
      title: `Copiar ${rotulo}`,
      'aria-label': `Copiar ${rotulo}`,
      onclick: () => {
        const v = String(obter() ?? '').trim();
        if (!v) toast(`${rotulo}: sem valor`, 'erro');
        else copiar(v, { aviso: `${rotulo} copiado` });
      },
    },
    icone('copiar'),
  );
}

let telaDividida = false;

export function renderEvolucao(alvo, p) {
  const hoje = app.hoje();
  const ev = rascunho(p);
  const ativo = p.status === 'ativo';
  const antEvolucao = ultimoDoTipo(app.estado, p.id, 'evolucao', { antesDoDia: hoje }) || ultimoDoTipo(app.estado, p.id, 'evolucao', { ateODia: hoje });

  const saida = h('textarea', { class: 'saida', id: 'saida-evolucao', 'aria-label': 'Texto da evolução para o Tasy', spellcheck: 'false' });
  const aviso = h('div', { class: 'pilha' });

  const gerar = () => montarEvolucao(p, ev, { hoje, uti: ev.incluirUti ? ev.uti : null });
  const identVelha = () => identificacaoAntiga(p, ev, hoje);
  const atualizarIdentificacao = () => {
    const nova = linhaIdentificacao(p, hoje);
    ev.texto = ev.texto.replace(identVelha(), () => nova);
    ev.identTexto = nova;
    atualizarSaida({ manterManual: true });
  };
  const atualizarAviso = () => {
    aviso.replaceChildren();
    if (ev.origem === 'foto') aviso.append(h('div', { class: 'alerta ambar' }, icone('camera'), 'Montada a partir da foto. Revise e complete o que estiver em FALTANDO.'));
    if (ev.origem === 'repetida') aviso.append(h('div', { class: 'alerta ambar' }, icone('repetir'), 'Recuperada da evolução anterior — confirme cada campo alterado hoje antes de salvar.'));
    if (ev.checar?.length) aviso.append(h('div', { class: 'alerta info' }, icone('ia'), 'CHECAR é sugestão: revise antes de salvar.'));
    if (ev.textoManual && !ev.texto)
      aviso.append(
        h(
          'div',
          { class: 'alerta ambar', id: 'desfazer-evolucao' },
          h('span', { style: { flex: '1' } }, 'O texto que você editou à mão foi refeito ao mudar um campo.'),
          botao('Desfazer', {
            icone: 'restaurar',
            classe: 'pequeno',
            titulo: 'Volta ao seu texto editado (sem a última mudança de campo)',
            onClick: () => {
              ev.texto = ev.textoManual;
              delete ev.textoManual;
              atualizarSaida({ manterManual: true });
              toast('Seu texto voltou. Ele não inclui os campos mudados depois.', 'ok', 4000);
            },
          }),
        ),
      );
    const identAtual = linhaIdentificacao(p, hoje);
    const velha = identVelha();
    if (velha) {
      const da = ev.texto.includes(velha);
      aviso.append(
        h(
          'div',
          { class: 'alerta', role: 'alert', id: 'dados-mudaram' },
          icone('alerta'),
          h('span', { style: { flex: '1' } }, `Os dados do paciente mudaram depois que você editou este texto. Agora: ${identAtual}.${da ? '' : ' Corrija no texto.'}`),
          da
            ? botao('Atualizar no texto', { classe: 'pequeno', onClick: atualizarIdentificacao })
            : null,
        ),
      );
    }
    const diffs = diferencasEvolucao(ev, antEvolucao?.meta);
    if (diffs.length) {
      aviso.append(
        h(
          'details',
          { class: 'diff-compacto', id: 'diff-evolucao' },
          h('summary', null, `${diffs.length} alteração(ões) vs ${fmtData(antEvolucao.dia).slice(0, 5)}`),
          h('div', { class: 'dica' }, diffs.map((d) => `${d.campo}: ${d.antes} → ${d.depois}`).join(' · ')),
        ),
      );
    }
  };
  // Mudar um campo refaz o texto: guarda o que foi escrito à mão para poder voltar.
  const guardarManual = () => {
    if (ev.texto) ev.textoManual = ev.texto;
  };
  const atualizarSaida = ({ manterManual = false } = {}) => {
    if (!manterManual) {
      guardarManual();
      ev.texto = '';
    }
    saida.value = ev.texto || gerar();
    atualizarAviso();
    app.salvar();
  };
  const mudou = () => {
    ev.mexido = true;
    atualizarSaida();
  };
  saida.addEventListener('input', () => {
    ev.mexido = true;
    if (!ev.texto) ev.identTexto = linhaIdentificacao(p, hoje);
    ev.texto = saida.value;
    if (ev.textoManual) {
      delete ev.textoManual;
      atualizarAviso();
    }
    app.salvar();
  });

  /* ---------- escolhas rápidas ---------- */
  const detalhesUti = h('details', { class: 'card secao', id: 'uti', open: ev.incluirUti || ev.escolhas.leito === 'cti' ? true : null });
  const procedimentosGrupo = h('div', { class: 'opcoes', role: 'group', 'aria-label': 'Procedimento (atalho)' });
  const desenharProcedimentos = () => {
    procedimentosGrupo.replaceChildren(
      ...PROCEDIMENTOS_EVOLUCAO.map((proc) =>
        h(
          'button',
          {
            type: 'button',
            class: 'opcao',
            'aria-pressed': String(p.cirurgia === proc),
            onclick: () => {
              app.store.atualizarPaciente(p.id, { cirurgia: proc });
              app.render();
            },
          },
          proc,
        ),
      ),
    );
  };
  desenharProcedimentos();

  const cardEscolhas = h(
    'section',
    { class: 'card' },
    h('h2', null, 'Evolução diária'),
    h(
      'details',
      { class: 'proc-atalho', open: !p.cirurgia ? true : null },
      h('summary', null, h('span', { class: 'nome' }, 'Procedimento'), h('span', { class: 'valor' }, p.cirurgia || 'escolher'), h('span', { class: 'seta', 'aria-hidden': 'true' }, '▾')),
      procedimentosGrupo,
    ),
    h(
      'div',
      { class: 'linhas-escolha' },
      CAMPOS_EVOLUCAO.map((c) =>
        linhaEscolha(c, () => ev.escolhas[c.chave], (v) => {
          ev.escolhas[c.chave] = v;
          if (c.chave === 'fo') ev.foMarcada = true;
          if (c.chave === 'leito' && v === 'cti') detalhesUti.open = true;
          mudou();
        }, c.chave === 'fo' ? foPadrao(p, hoje) : undefined),
      ),
    ),
  );

  /* ---------- obs e conduta ---------- */
  const obs = autoAltura(h('textarea', { rows: 2, value: ev.obs, id: 'ev-obs', placeholder: 'Observações livres (opcional)' }));
  obs.addEventListener('input', () => {
    ev.obs = obs.value;
    mudou();
  });
  const conduta = autoAltura(h('textarea', { rows: 2, value: ev.conduta, id: 'ev-conduta', placeholder: 'Conduta' }));
  conduta.addEventListener('input', () => {
    ev.conduta = conduta.value;
    mudou();
  });
  const condutaAlta = Array.isArray(ev.condutaAlta) ? ev.condutaAlta : (ev.condutaAlta = []);
  const checksAlta = h(
    'details',
    { class: 'pilha condutas-alta', id: 'condutas-alta', open: condutaAlta.length > 0 },
    h('summary', null, `Conduta de alta hospitalar (opcional)${condutaAlta.length ? ` · ${condutaAlta.length} marcada(s)` : ''}`),
    CONDUTAS_ALTA.map((item) =>
      h(
        'label',
        { class: 'check' },
        h('input', {
          type: 'checkbox',
          checked: condutaAlta.includes(item),
          onchange: (e) => {
            if (e.target.checked) {
              if (!ev.condutaAlta.includes(item)) ev.condutaAlta.push(item);
            } else {
              ev.condutaAlta = ev.condutaAlta.filter((x) => x !== item);
            }
            mudou();
          },
        }),
        item,
      ),
    ),
  );
  const cardTexto = h(
    'section',
    { class: 'card pilha' },
    h('div', { class: 'campo' }, h('span', { class: 'acoes' }, h('span', { class: 'rotulo' }, 'Obs.'), botaoDitado(obs, (v) => ((ev.obs = v), mudou()))), obs),
    h('div', { class: 'campo' }, h('span', { class: 'acoes' }, h('span', { class: 'rotulo' }, 'Conduta'), botaoDitado(conduta, (v) => ((ev.conduta = v), mudou()))), conduta),
    checksAlta,
  );

  /* ---------- mais campos ---------- */
  const sinal = (chave, rotulo, unidade) => {
    const inp = h('input', { type: 'text', value: ev.sinais[chave], inputmode: chave === 'pa' ? 'text' : 'decimal', placeholder: unidade, 'data-sinal': chave });
    inp.addEventListener('input', () => {
      ev.sinais[chave] = inp.value;
      mudou();
    });
    return campo(rotulo, inp);
  };
  const incluirExame = h('input', { type: 'checkbox', checked: ev.incluirExame !== false, id: 'incluir-exame' });
  const exame = autoAltura(h('textarea', { rows: 5, value: ev.exameFisico || exameFisicoPadrao(p) }));
  incluirExame.addEventListener('change', () => {
    ev.incluirExame = incluirExame.checked;
    mudou();
  });
  exame.addEventListener('input', () => {
    ev.exameFisico = exame.value;
    mudou();
  });
  const drenos = h('input', { type: 'text', value: ev.drenos, placeholder: 'ex.: dreno de Blake com 50 mL serossanguinolento' });
  drenos.addEventListener('input', () => {
    ev.drenos = drenos.value;
    mudou();
  });
  const exames = autoAltura(h('textarea', { rows: 2, value: ev.exames, placeholder: 'ex.: Hb 12,1; leucócitos 9.800' }));
  exames.addEventListener('input', () => {
    ev.exames = exames.value;
    mudou();
  });
  const maisCampos = h(
    'details',
    { class: 'card secao', open: Object.values(ev.sinais).some(Boolean) || ev.drenos || ev.exames ? true : null },
    h('summary', null, 'Exame físico e mais campos'),
    h('div', { class: 'campos' }, sinal('pa', 'PA', 'mmHg'), sinal('fc', 'FC', 'bpm'), sinal('fr', 'FR', 'irpm'), sinal('tax', 'Tax', '°C'), sinal('sat', 'SatO2', '%')),
    h('div', { class: 'pilha', style: { marginTop: '0.8rem' } },
      h('label', { class: 'check' }, incluirExame, 'Incluir o exame físico na evolução'),
      campo('Exame físico padrão (adaptado por sexo; editável)', exame),
      campo('Drenos/sondas', drenos),
      campo('Exames do dia', exames),
    ),
  );

  /* ---------- foto da evolução escrita à mão ---------- */
  const previa = h('div');
  const arquivoCamera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'ocultar', id: 'foto-evolucao-camera' });
  const arquivo = h('input', { type: 'file', accept: 'image/*', class: 'ocultar', id: 'foto-evolucao' });
  const btnCamera = botao('Tirar foto', { icone: 'camera', classe: 'pequeno', onClick: () => arquivoCamera.click() });
  const btnFoto = botao('Enviar print / foto', { icone: 'subir', classe: 'pequeno', onClick: () => arquivo.click() });
  const processarFoto = async (original, btnAtivo) => {
    const f = original && (await tarjarFoto(original));
    if (!f) return;
    const url = URL.createObjectURL(f);
    const blocoPrevia = [h('img', { src: url, alt: 'Foto da evolução', style: { maxWidth: '100%', maxHeight: '22rem', borderRadius: '10px', marginTop: '0.6rem' } })];
    if (!iaConfigurada(app.config)) {
      blocoPrevia.push(
        h(
          'div',
          { class: 'alerta ambar aviso-ia-modal', style: { marginTop: '0.55rem' } },
          icone('ia'),
          h('span', { style: { flex: '1' } }, 'A transcrição automática precisa de uma chave de IA neste aparelho. Preencha olhando a foto ou configure agora.'),
          botao('Configurar IA', { classe: 'pequeno primario', onClick: () => app.abrirConfiguracoes?.({ abrirIA: true }) }),
        ),
      );
      previa.replaceChildren(...blocoPrevia);
      toast('Transcrição automática precisa da IA (Configurações).', 'erro', 5000);
      return;
    }
    previa.replaceChildren(...blocoPrevia);
    await ocupado(btnAtivo, async () => {
      try {
        const r = await transcreverEvolucao(app.config, await imagemParaBloco(f));
        if (app.paciente(p.id) !== p) throw new ErroIA('mudou', 'Os dados mudaram em outra aba enquanto a foto era lida. Envie a foto de novo.');
        const faltando = [...(r.faltando || [])];
        const escolhas = escolhasPadrao(p, hoje);
        for (const c of CAMPOS_EVOLUCAO) {
          if (opcaoValida(c.chave, r[c.chave])) escolhas[c.chave] = r[c.chave];
          else if (c.chave !== 'fo' || foPadrao(p, hoje) !== 'sem') {
            escolhas[c.chave] = '';
            if (!faltando.some((x) => x.toLowerCase().startsWith(c.titulo.toLowerCase()))) faltando.push(`${c.titulo}: não identificado na foto`);
          }
        }
        guardarManual();
        Object.assign(ev, {
          escolhas,
          foMarcada: opcaoValida('fo', r.fo),
          obs: r.obs || '',
          conduta: r.conduta || '',
          sinais: { pa: r.pa || '', fc: r.fc || '', fr: r.fr || '', tax: r.tax || '', sat: r.sat || '' },
          drenos: r.drenos || '',
          exames: r.exames || '',
          faltando,
          checar: [],
          origem: 'foto',
          mexido: true,
          texto: '',
        });
        salvar({ silencioso: true });
        const aqui = app.redesenharSe(p.id, 'evolucao');
        toast(`Evolução ${aqui ? '' : `de ${p.nome || 'paciente sem nome'} `}transcrita e salva. Revise os itens FALTANDO.`, 'ok', 5000);
      } catch (e) {
        toast(e instanceof ErroIA ? e.message : 'Falha ao transcrever a foto.', 'erro', 5000);
      }
    });
  };
  arquivoCamera.addEventListener('change', () => {
    const f = arquivoCamera.files?.[0];
    arquivoCamera.value = '';
    processarFoto(f, btnCamera);
  });
  arquivo.addEventListener('change', () => {
    const f = arquivo.files?.[0];
    arquivo.value = '';
    processarFoto(f, btnFoto);
  });
  const cardFoto = h(
    'section',
    { class: 'card' },
    h('div', { class: 'acoes', style: { alignItems: 'center' } }, h('strong', { title: 'Você cobre o nome na foto antes do envio. A IA transcreve, preenche os campos e salva.' }, 'Foto da evolução escrita à mão'), btnCamera, btnFoto, arquivoCamera, arquivo),
    previa,
  );

  /* ---------- UTI ---------- */
  const u = ev.uti;
  const pamEl = h('span', { class: 'calculado', 'data-calc': 'pam' });
  const gcsEl = h('span', { class: 'calculado', 'data-calc': 'glasgow' });
  const recalcular = () => {
    pamEl.textContent = calcPAM(u.pas, u.pad) ?? '—';
    gcsEl.textContent = calcGlasgow(u.ocular, u.motora, u.verbal) ?? '—';
  };
  const mudouUti = () => {
    recalcular();
    if (ev.incluirUti) mudou();
    else app.salvar();
  };
  const numUti = (chave, rotulo, unidade) => {
    const inp = h('input', { class: 'entrada', type: 'text', inputmode: 'decimal', value: u[chave], placeholder: unidade, 'data-uti': chave, 'aria-label': rotulo });
    inp.addEventListener('input', () => {
      u[chave] = inp.value.trim();
      mudouUti();
    });
    return h('div', { class: 'uti-campo' }, campo(`${rotulo}${unidade ? ` (${unidade})` : ''}`, inp), botaoCopiarValor(() => u[chave], rotulo));
  };
  const escUti = (chave, rotulo) =>
    h(
      'div',
      { class: 'uti-campo' },
      h('div', { class: 'campo' }, h('span', null, rotulo), grupoEscolha(rotulo, UTI_OPCOES[chave], () => u[chave], (v) => ((u[chave] = v), mudouUti()))),
      botaoCopiarValor(() => u[chave], rotulo),
    );
  const calc = (rotulo, el, obter) => h('div', { class: 'uti-campo' }, h('div', { class: 'campo' }, h('span', null, rotulo), el), botaoCopiarValor(obter, rotulo));
  recalcular();
  anexar(detalhesUti, [
    h('summary', null, 'Evolução de UTI (campos na ordem do Tasy)'),
    h(
      'div',
      { class: 'uti-grade' },
      h('div', { class: 'uti-bloco' }, h('h3', null, 'TURNO'), escUti('turno', 'Turno')),
      h('div', { class: 'uti-bloco' }, h('h3', null, 'SISTEMA RESPIRATÓRIO'), numUti('fr', 'FR', 'irpm'), escUti('musculatura', 'Uso de musculatura acessória'), escUti('expansibilidade', 'Expansibilidade torácica'), escUti('padrao', 'Padrão respiratório')),
      h('div', { class: 'uti-bloco' }, h('h3', null, 'VENTILAÇÃO'), escUti('ventilacao', 'Ventilação')),
      h('div', { class: 'uti-bloco' }, h('h3', null, 'GASOMETRIA'), numUti('sat', 'Sat', '%'), numUti('fio2', 'FiO2', '%')),
      h(
        'div',
        { class: 'uti-bloco' },
        h('h3', null, 'SISTEMA CARDIOVASCULAR'),
        numUti('fc', 'FC', 'BPM'),
        escUti('ritmo', 'Ritmo'),
        numUti('pas', 'PAS', 'mmHg'),
        numUti('pad', 'PAD', 'mmHg'),
        calc('PAM calculada = (PAS + 2×PAD)/3', pamEl, () => calcPAM(u.pas, u.pad)),
        escUti('pulso', 'Pulso'),
        escUti('aminas', 'Aminas'),
      ),
      h(
        'div',
        { class: 'uti-bloco' },
        h('h3', null, 'GLASGOW'),
        escUti('ocular', 'Abertura ocular (4-1)'),
        escUti('motora', 'Resposta motora (6-1)'),
        escUti('verbal', 'Resposta verbal (5-1)'),
        calc('Total', gcsEl, () => calcGlasgow(u.ocular, u.motora, u.verbal)),
      ),
    ),
    h(
      'div',
      { class: 'acoes', style: { marginTop: '0.8rem' } },
      botao('Montar evolução de UTI', {
        icone: 'evolucao',
        classe: 'primario',
        id: 'montar-uti',
        onClick: () => {
          ev.incluirUti = true;
          mudou();
          toast('Evolução de UTI juntada à evolução curta.');
        },
      }),
      botao('Tirar UTI do texto', {
        classe: 'pequeno',
        onClick: () => {
          ev.incluirUti = false;
          mudou();
        },
      }),
    ),
  ]);

  /* ---------- ações ---------- */
  function salvar({ silencioso = false } = {}) {
    const { atualizado } = salvarDiario(app.estado, entradaEvolucao(p, ev));
    app.salvar();
    if (!silencioso) toast(atualizado ? `Evolução de ${app.rotuloHoje()} atualizada no histórico.` : 'Evolução salva no histórico.');
  }

  const btnIA = botao('Redigir com IA', {
    icone: 'ia',
    classe: 'pequeno',
    titulo: 'Mantém o formato curto e acrescenta CHECAR (até 5 itens)',
    onClick: () =>
      ocupado(btnIA, async () => {
        ev.checar = [];
        const base = montarEvolucao(p, ev, { hoje, uti: ev.incluirUti ? ev.uti : null });
        let itens;
        if (iaConfigurada(app.config)) {
          try {
            itens = await checarEvolucao(app.config, p, base, hoje);
          } catch (e) {
            toast(`${e instanceof ErroIA ? e.message : 'Falha na IA.'} Usando regras locais.`, 'erro', 4500);
          }
        } else {
          toast('IA não configurada: CHECAR gerado por regras locais.');
        }
        ev.checar = (itens ?? checarLocal(p, ev, hoje)).slice(0, 5);
        if (!ev.checar.length) toast('Nada para checar.');
        mudou();
        if (!saida.isConnected) app.redesenharSe(p.id, 'evolucao');
      }),
  });

  const { proximo, faltam } = proximoPacienteVisita(app.estado, p.id, hoje);

  // Nome, leito ou cirurgia antigos não podem ir para o Tasy sem aviso (no celular o alerta fica fora da tela).
  const dadosConferidos = async () => {
    const velha = identVelha();
    if (!velha) return true;
    const troca = ev.texto.includes(velha);
    const ok = await confirmar({
      titulo: 'Os dados do paciente mudaram',
      texto: `No texto está: ${velha}. No cadastro: ${linhaIdentificacao(p, hoje)}.${troca ? '' : ' Você mudou essa linha à mão: confira.'}`,
      ok: troca ? 'Atualizar e copiar' : 'Copiar assim',
    });
    if (ok && troca) atualizarIdentificacao();
    return ok;
  };
  const copiarESalvar = async () => {
    if (!(await dadosConferidos())) return;
    await copiar(saida.value, { aviso: 'Evolução copiada e salva' });
    salvar({ silencioso: true });
    app.render();
  };
  const salvarEProximo = async () => {
    if (!(await dadosConferidos())) return;
    const copiou = await copiar(saida.value, { aviso: `Copiada e salva. Abrindo leito ${proximo.leito || '-'}` });
    salvar({ silencioso: true });
    // Sem cópia, fica neste paciente: senão o próximo "colar" no Tasy seria o texto de outro.
    if (copiou) app.abrirPaciente(proximo.id, 'evolucao');
    else app.render();
  };
  // Na barra fixa o texto pode nem ter aparecido na tela: confirma se ainda é o padrão.
  const seFoiFeita = (fn) => async () => {
    const pergunta = {
      titulo: 'Evolução ainda no padrão',
      texto: `Nada foi marcado na evolução de ${app.rotuloHoje()}: o texto diz que está tudo normal. Copiar e salvar assim?`,
      ok: 'Está tudo normal',
    };
    if (ev.mexido || (await confirmar(pergunta))) await fn();
  };
  const barraFixa = ativo
    ? h(
        'div',
        { class: 'barra-fixa', role: 'group', 'aria-label': 'Ações da evolução' },
        botao('Copiar e salvar', { icone: 'copiar', classe: 'primario', onClick: seFoiFeita(copiarESalvar) }),
        proximo ? botao(`Próximo (${proximo.leito || 'leito'})`, { icone: 'proximo', titulo: 'Copia, salva e abre o próximo leito', onClick: seFoiFeita(salvarEProximo) }) : null,
        botao('Ver texto', { onClick: () => saida.scrollIntoView({ behavior: 'smooth', block: 'center' }) }),
      )
    : null;

  const acoes = h(
    'div',
    { class: 'acoes' },
    botao('Copiar e salvar', {
      icone: 'copiar',
      classe: 'pequeno primario',
      titulo: 'Copia para o Tasy e salva no histórico em 1 clique',
      disabled: !ativo,
      onClick: copiarESalvar,
    }),
    proximo && !p.avulso
      ? botao(`Salvar e próximo (${proximo.leito || 'leito'})`, {
          icone: 'proximo',
          classe: 'pequeno',
          id: 'btn-proximo-leito',
          titulo: `Copia, salva e abre ${proximo.nome || 'próximo paciente'} na Evolução`,
          disabled: !ativo,
          onClick: salvarEProximo,
        })
      : null,
    botao('Copiar', { icone: 'copiar', classe: 'pequeno', onClick: async () => (await dadosConferidos()) && copiar(saida.value, { aviso: 'Evolução copiada' }) }),
    menuMais([
    botao('Salvar no histórico', {
      icone: 'salvar',
      classe: 'pequeno',
      onClick: () => {
        salvar();
        app.render();
      },
      disabled: !ativo,
    }),
    botao('Repetir evolução anterior', {
      icone: 'repetir',
      classe: 'pequeno',
      titulo: `Mesmas escolhas; data e DPO de ${app.rotuloHoje()}`,
      onClick: () => {
        const ant = ultimoDoTipo(app.estado, p.id, 'evolucao', { antesDoDia: hoje }) || ultimoDoTipo(app.estado, p.id, 'evolucao', { ateODia: hoje });
        if (!ant?.meta?.escolhas) {
          toast('Nenhuma evolução anterior salva.', 'erro');
          return;
        }
        guardarManual();
        Object.assign(ev, {
          escolhas: escolhasRepetidas(p, ant.meta, ant.dia, hoje),
          foMarcada: Boolean(ant.meta.foMarcada),
          incluirExame: ant.meta.incluirExame !== undefined ? Boolean(ant.meta.incluirExame) : true,
          exameFisico: ant.meta.exameFisico || exameFisicoPadrao(p),
          drenos: ant.meta.drenos || '',
          checar: [],
          faltando: [],
          origem: 'repetida',
          mexido: true,
          texto: '',
        });
        app.salvar();
        toast(`Escolhas de ${fmtData(ant.dia)} repetidas com a data de ${app.rotuloHoje()}.`);
        app.render();
      },
    }),
    botao('Montar sem IA', {
      icone: 'evolucao',
      classe: 'pequeno',
      onClick: () => {
        ev.checar = [];
        mudou();
        toast('Evolução montada.');
      },
    }),
    btnIA,
    botao(telaDividida ? 'Ocultar histórico ao lado' : 'Tela dividida (histórico ao lado)', {
      icone: 'historico',
      classe: 'pequeno',
      id: 'btn-tela-dividida',
      onClick: () => ((telaDividida = !telaDividida), app.render()),
    }),
    ], { id: 'menu-mais-evolucao' }),
  );

  atualizarSaida({ manterManual: true });

  const painelDividido = telaDividida
    ? h(
        'section',
        { class: 'card', id: 'painel-tela-dividida' },
        h('header', null, h('h3', null, 'Histórico recente (consulta rápida)'), botao('Fechar', { classe: 'pequeno', onClick: () => ((telaDividida = false), app.render()) })),
        (() => {
          const hist = historicoDe(app.estado, p.id).slice(0, 4);
          if (!hist.length) return h('p', { class: 'dica' }, 'Nenhum registro salvo ainda.');
          return h(
            'div',
            { class: 'pilha' },
            hist.map((it) =>
              h(
                'details',
                { class: 'secao' },
                h('summary', null, `${fmtData(it.dia)} · ${it.titulo || it.tipo}`),
                h('pre', { class: 'saida', style: { maxHeight: '10rem', fontSize: '0.78rem' } }, it.texto),
              ),
            ),
          );
        })(),
      )
    : null;

  anexar(alvo, [
    h(
      'div',
      { class: 'grade-2' },
      h('div', { class: 'pilha' }, cardEscolhas, cardTexto, maisCampos, cardFoto),
      h(
        'div',
        { class: 'pilha', style: { position: 'sticky', top: 'calc(var(--topo) + 0.8rem)' } },
        h(
          'section',
          { class: 'card' },
          h(
            'header',
            null,
            h('h2', null, `Evolução - ${fmtData(hoje)}`),
            ativo && !p.avulso ? h('span', { class: `etiqueta ${faltam ? 'ambar' : 'verde'}` }, faltam ? `${faltam} outro(s) sem evolução` : 'Visita em dia') : null,
          ),
          acoes,
          h('div', { style: { marginTop: '0.6rem' } }, aviso),
          h('div', { style: { marginTop: '0.6rem' } }, saida),
        ),
        painelDividido,
      ),
    ),
    barraFixa,
  ]);
  autoAltura(saida);
}
