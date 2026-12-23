import { ErroIA, iaConfigurada, imagemParaBloco, organizarResumo } from '../ai.js';
import { organizarLocal, propostasCabecalho, textoResumo } from '../core/resumo.js';
import { fmtData, validaISO } from '../core/util.js';
import { app } from './app.js';
import { abrirEdicaoPaciente } from './cabecalho.js';
import { menuMais, anexar, autoAltura, botao, copiar, h, icone, ocupado, toast } from './dom.js';

// Fotos e propostas de cada paciente: a resposta da IA pode chegar com outro paciente já aberto.
const sessoes = new Map();

export function renderResumo(alvo, p) {
  if (!sessoes.has(p.id)) sessoes.set(p.id, { fotos: [], propostas: null });
  const sessao = sessoes.get(p.id);
  if (!p.resumo) p.resumo = { texto: '', organizado: '' };
  const entrada = autoAltura(
    h('textarea', {
      class: 'saida',
      style: { fontFamily: 'var(--fonte)', minHeight: '12rem' },
      value: p.resumo.texto,
      id: 'resumo-entrada',
      placeholder: 'Cole aqui o texto bagunçado (evoluções antigas, exames, anotações) ou um print da tela (Ctrl+V)…',
    }),
  );
  entrada.addEventListener('input', () => {
    p.resumo.texto = entrada.value;
    app.salvar();
  });

  const organizado = autoAltura(h('textarea', { class: 'saida', value: p.resumo.organizado, id: 'resumo-organizado', placeholder: 'O resumo organizado aparece aqui. Pode editar.' }));
  organizado.addEventListener('input', () => {
    p.resumo.organizado = organizado.value;
    app.salvar();
  });

  const listaFotos = h('div', { class: 'fotos-previa', style: { marginTop: '0.55rem' } });
  const avisoFotoIA = h('div');
  const atualizarAvisoFotoIA = () => {
    if (!sessao.fotos.length || iaConfigurada(app.config)) {
      avisoFotoIA.replaceChildren();
      return;
    }
    avisoFotoIA.replaceChildren(
      h(
        'div',
        { class: 'alerta ambar aviso-ia-modal', style: { marginTop: '0.55rem' } },
        icone('ia'),
        h('span', { style: { flex: '1' } }, 'Para ler fotos e prints, configure uma chave de IA (Gemini ou OpenAI) neste aparelho.'),
        botao('Configurar IA', {
          classe: 'pequeno primario',
          onClick: async () => {
            await app.abrirConfiguracoes?.({ abrirIA: true });
            atualizarAvisoFotoIA();
          },
        }),
      ),
    );
  };
  const desenharFotos = () => {
    listaFotos.replaceChildren(
      ...sessao.fotos.map((item, i) => {
        const f = item.file || item;
        if (!item.url) item.url = URL.createObjectURL(f);
        return h(
          'div',
          { class: 'foto-mini' },
          h('img', { src: item.url, alt: f.name || `Foto ${i + 1}` }),
          h('span', { class: 'foto-nome' }, f.name || `foto-${i + 1}.jpg`),
          h(
            'button',
            {
              type: 'button',
              class: 'btn fantasma icone pequeno remover',
              'aria-label': `Remover ${f.name || `foto ${i + 1}`}`,
              onclick: () => {
                if (item.url) URL.revokeObjectURL(item.url);
                sessao.fotos.splice(i, 1);
                desenharFotos();
              },
            },
            icone('x'),
          ),
        );
      }),
    );
    atualizarAvisoFotoIA();
  };
  const adicionarFotos = (arquivos) => {
    const novos = [...(arquivos || [])].filter((f) => f && (!f.type || f.type.startsWith('image/')));
    if (!novos.length) return;
    for (const file of novos) sessao.fotos.push({ file, url: URL.createObjectURL(file) });
    desenharFotos();
  };
  const arquivoCamera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'ocultar', id: 'resumo-camera' });
  arquivoCamera.addEventListener('change', () => {
    adicionarFotos(arquivoCamera.files);
    arquivoCamera.value = '';
  });
  const arquivo = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'ocultar', id: 'resumo-fotos' });
  arquivo.addEventListener('change', () => {
    adicionarFotos(arquivo.files);
    arquivo.value = '';
  });
  desenharFotos();

  // Textarea descarta imagens coladas; captura prints (Ctrl+V) como fotos. Se vier texto junto (Word/Tasy), o texto ganha.
  entrada.addEventListener('paste', (e) => {
    const dados = e.clipboardData;
    if (!dados || dados.types.includes('text/plain')) return;
    const imagens = [...dados.items].filter((it) => it.kind === 'file' && it.type.startsWith('image/')).map((it) => it.getAsFile()).filter(Boolean);
    if (!imagens.length) return;
    e.preventDefault();
    const base = sessao.fotos.length;
    adicionarFotos(imagens.map((f, i) => new File([f], `print-${base + i + 1}.${f.type.split('/')[1] || 'png'}`, { type: f.type })));
    toast(imagens.length > 1 ? `${imagens.length} prints colados.` : 'Print colado.');
  });

  const propostasHost = h('div');
  const desenharPropostas = () => {
    propostasHost.replaceChildren();
    if (!sessao.propostas?.length) return;
    const marcados = new Set(sessao.propostas.map((x) => x.campo));
    propostasHost.append(
      h(
        'section',
        { class: 'card', id: 'propostas' },
        h(
          'header',
          null,
          h('h2', null, p.avulso ? 'Dados encontrados — criar paciente' : 'Dados propostos para o cabeçalho'),
          h('span', { class: 'dica' }, p.avulso ? 'Revise e crie o paciente na lista.' : 'Só entram se você tocar em Aplicar.'),
        ),
        h(
          'ul',
          { class: 'achados' },
          sessao.propostas.map((x) =>
            h(
              'li',
              null,
              h('input', { type: 'checkbox', checked: true, 'aria-label': `Aplicar ${x.rotulo}`, onchange: (e) => (e.target.checked ? marcados.add(x.campo) : marcados.delete(x.campo)) }),
              h('span', null, h('strong', null, `${x.rotulo}: `), x.campo === 'dataCirurgia' && validaISO(x.proposto) ? fmtData(x.proposto) : x.proposto, x.atual ? h('span', { class: 'dica' }, ` (atual: ${x.atual})`) : null),
            ),
          ),
        ),
        h(
          'div',
          { class: 'acoes', style: { marginTop: '0.7rem' } },
          botao(p.avulso ? 'Criar paciente' : 'Aplicar', {
            icone: p.avulso ? 'mais' : 'check',
            classe: 'primario',
            onClick: async () => {
              const patch = Object.fromEntries(sessao.propostas.filter((x) => marcados.has(x.campo)).map((x) => [x.campo, x.proposto]));
              if (patch.dataCirurgia && !validaISO(patch.dataCirurgia)) delete patch.dataCirurgia;
              if (p.avulso) {
                const criado = await abrirEdicaoPaciente(null, {
                  ...patch,
                  resumo: { texto: p.resumo.texto, organizado: p.resumo.organizado },
                });
                if (criado) {
                  sessao.propostas = null;
                  toast('Paciente criado a partir do resumo.');
                  app.abrirPaciente(criado.id, 'evolucao');
                }
                return;
              }
              app.store.atualizarPaciente(p.id, patch);
              sessao.propostas = null;
              toast(`${Object.keys(patch).length} campo(s) aplicados ao cabeçalho.`);
              app.render();
            },
          }),
          botao('Descartar', { onClick: () => ((sessao.propostas = null), desenharPropostas()) }),
        ),
      ),
    );
  };

  const concluir = (r, origem) => {
    const dono = app.paciente(p.id);
    if (!dono) return;
    dono.resumo = { ...dono.resumo, organizado: textoResumo(r) };
    sessao.propostas = propostasCabecalho(dono, r.cabecalho);
    app.salvar();
    if (!organizado.isConnected || dono !== p) {
      if (!app.redesenharSe(p.id, 'resumo')) toast(`Resumo de ${dono.nome || 'paciente sem nome'} pronto: revise na aba Resumo.`, 'ok', 5000);
      return;
    }
    organizado.value = dono.resumo.organizado;
    organizado.dispatchEvent(new Event('input'));
    desenharPropostas();
    toast(origem === 'ia' ? 'Organizado pela IA: revise antes de usar.' : 'Organizado sem IA (por palavras-chave): revise.');
  };

  const semIA = () => {
    if (!entrada.value.trim()) {
      toast('Cole algum texto primeiro.', 'erro');
      return;
    }
    if (sessao.fotos.length) toast('Fotos só são lidas com a IA. Organizei apenas o texto.', 'erro', 4000);
    concluir(organizarLocal(entrada.value), 'local');
  };

  const btnIA = botao('Organizar com IA', {
    icone: 'ia',
    classe: 'primario',
    onClick: () =>
      ocupado(btnIA, async () => {
        const temTexto = Boolean(entrada.value.trim());
        const temFotos = sessao.fotos.length > 0;
        if (!temTexto && !temFotos) {
          toast('Cole um texto, tire uma foto ou envie um print.', 'erro');
          return;
        }
        if (!iaConfigurada(app.config)) {
          if (temFotos && !temTexto) {
            toast('Para ler fotos e prints, configure uma chave de IA (Gemini ou OpenAI) em Configurações.', 'erro', 6000);
            await app.abrirConfiguracoes?.({ abrirIA: true });
            atualizarAvisoFotoIA();
            return;
          }
          toast('IA não configurada: organizando sem IA.');
          semIA();
          return;
        }
        try {
          const imagens = await Promise.all(sessao.fotos.map((item) => imagemParaBloco(item.file || item)));
          concluir(await organizarResumo(app.config, { texto: entrada.value, imagens, p }), 'ia');
        } catch (e) {
          const msg = e instanceof ErroIA ? e.message : 'Falha ao ler com a IA.';
          if (temTexto) {
            toast(`${msg} Organizando o texto sem IA.`, 'erro', 5000);
            semIA();
          } else {
            toast(msg, 'erro', 6000);
          }
        }
      }),
  });

  anexar(alvo, [
    h(
      'div',
      { class: 'grade-2' },
      h(
        'section',
        { class: 'card' },
        h('h2', null, 'Material do paciente'),
        entrada,
        listaFotos,
        avisoFotoIA,
        h(
          'div',
          { class: 'acoes', style: { marginTop: '0.7rem' } },
          btnIA,
          botao('Organizar sem IA', { icone: 'resumo', onClick: semIA, id: 'organizar-sem-ia' }),
          botao('Tirar foto', { icone: 'camera', onClick: () => arquivoCamera.click() }),
          botao('Enviar print / foto', { icone: 'subir', onClick: () => arquivo.click() }),
          arquivoCamera,
          arquivo,
        ),
      ),
      h(
        'div',
        { class: 'pilha' },
        propostasHost,
        h(
          'section',
          { class: 'card' },
          h('header', null, h('h2', null, 'Resumo organizado'), h('div', { class: 'acoes' }, botao('Copiar', { icone: 'copiar', onClick: () => copiar(organizado.value, { aviso: 'Resumo copiado' }) }))),
          organizado,
        ),
      ),
    ),
  ]);
  desenharPropostas();
}
