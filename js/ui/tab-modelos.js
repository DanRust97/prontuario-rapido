import { MODELOS, aplicarCamposModelo, gerarModelo, textoReceitaEOrientacoes } from '../core/modelos.js';
import { adicionarHistorico } from '../core/store.js';
import { contarPlaceholders, digital, fmtData, proximoPlaceholder, uid } from '../core/util.js';
import { app } from './app.js';
import { avisoAlergiaTexto } from './cabecalho.js';
import { anexar, autoAltura, botao, campo, confirmar, copiar, h, imprimir, modal, toast } from './dom.js';

function rascunhos(p) {
  if (!p.modelos || typeof p.modelos !== 'object') p.modelos = { atual: MODELOS[0].id, textos: {} };
  p.modelos.textos ||= {};
  p.modelos.dias ||= {};
  p.modelos.bases ||= {};
  return p.modelos;
}

function meusModelos() {
  if (!Array.isArray(app.estado.modelosUsuario)) app.estado.modelosUsuario = [];
  return app.estado.modelosUsuario;
}

async function abrirEditorMeuModelo(existente = null, textoInicial = '') {
  const titulo = h('input', {
    type: 'text',
    value: existente?.titulo || '',
    placeholder: 'Ex.: Alta Colecistectomia VLP / Termo de consentimento',
    id: 'meu-modelo-titulo',
  });
  const corpoTxt = h('textarea', {
    class: 'saida',
    style: { minHeight: '14rem' },
    value: existente?.texto ?? textoInicial,
    placeholder: 'Cole aqui o texto pronto. Variáveis opcionais: {{nome}}, {{leito}}, {{idade}}, {{diagnostico}}, {{cirurgia}}, {{dpo}}, {{alergias}}, {{data}}, {{local}}, {{assinatura}}',
    id: 'meu-modelo-texto',
  });
  const ok = await modal({
    titulo: existente ? 'Editar meu modelo' : 'Novo modelo pessoal',
    corpo: h(
      'div',
      { class: 'pilha' },
      campo('Título do modelo', titulo),
      campo('Texto do modelo', corpoTxt, {
        dica: 'Variáveis aceitas: {{nome}}, {{leito}}, {{idade}}, {{sexo}}, {{peso}}, {{diagnostico}}, {{cirurgia}}, {{dpo}}, {{alergias}}, {{comorbidades}}, {{uso_continuo}}, {{data}}, {{hora}}, {{local}}, {{assinatura}}',
      }),
    ),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      {
        rotulo: 'Salvar modelo',
        valor: true,
        classe: 'primario',
        submit: true,
        validar: () => {
          if (!titulo.value.trim()) {
            toast('Informe um título para o modelo.', 'erro');
            titulo.focus();
            return false;
          }
          return true;
        },
      },
    ],
    aoAbrir: () => titulo.focus(),
  });
  if (!ok) return null;
  return { titulo: titulo.value.trim(), texto: corpoTxt.value };
}

export function renderModelos(alvo, p) {
  const r = rascunhos(p);
  const listaCustom = meusModelos();
  const todos = [...MODELOS.map((m) => ({ ...m, custom: false })), ...listaCustom.map((m) => ({ ...m, custom: true }))];
  const modelo = todos.find((m) => m.id === r.atual) || todos[0];
  r.atual = modelo.id;

  const gerar = () => {
    const ctx = { hoje: app.hoje(), local: app.config.local };
    return modelo.custom ? aplicarCamposModelo(modelo.texto, p, ctx) : gerarModelo(modelo.id, p, ctx);
  };
  const esquecerEdicao = (id) => {
    delete r.textos[id];
    delete r.dias[id];
    delete r.bases[id];
  };
  // Só o que foi editado à mão fica guardado; o resto é refeito com a data e os dados atuais.
  const editado = r.textos[modelo.id];
  const avisoAntigo =
    editado && r.dias[modelo.id] !== app.hoje()
      ? h('div', { class: 'alerta ambar', id: 'modelo-antigo' }, `Texto guardado de ${r.dias[modelo.id] ? fmtData(r.dias[modelo.id]) : 'outro dia'}: confira a data e os dados, ou toque em "Preencher de novo".`)
      : editado && r.bases[modelo.id] && r.bases[modelo.id] !== digital(gerar())
        ? h('div', { class: 'alerta', role: 'alert', id: 'modelo-antigo' }, 'Os dados do paciente mudaram depois que você editou este texto: confira, ou toque em "Preencher de novo".')
        : null;

  const texto = h('textarea', { class: 'saida', value: editado || gerar(), id: 'texto-modelo', spellcheck: 'false', 'aria-label': modelo.titulo });
  const contador = h('span', { class: 'etiqueta ambar', 'aria-live': 'polite' });
  const atualizarContador = () => {
    const n = contarPlaceholders(texto.value);
    contador.textContent = n ? `${n} campo(s) a completar < >` : 'Sem campos pendentes';
    contador.className = `etiqueta ${n ? 'ambar' : 'verde'}`;
  };
  const alergia = avisoAlergiaTexto(p, 'alerta-alergia-modelo');
  alergia.atualizar(texto.value);
  texto.addEventListener('input', () => {
    if (!r.textos[modelo.id]) r.bases[modelo.id] = digital(gerar());
    r.textos[modelo.id] = texto.value;
    r.dias[modelo.id] = app.hoje();
    alergia.atualizar(texto.value);
    atualizarContador();
    app.salvar();
  });
  atualizarContador();

  const proximo = () => {
    const pos = proximoPlaceholder(texto.value, texto.selectionEnd || 0);
    if (!pos) {
      toast('Nenhum campo < > pendente.');
      return;
    }
    texto.focus();
    texto.setSelectionRange(pos.inicio, pos.fim);
  };

  const cardFixos = h(
    'section',
    { class: 'card' },
    h('h2', null, 'Modelos'),
    h('p', { class: 'dica' }, 'Preenchidos com os dados do paciente e do local escolhido no topo.'),
    h(
      'div',
      { class: 'pilha', role: 'list' },
      MODELOS.map((m, i) =>
        h(
          'button',
          {
            type: 'button',
            class: 'opcao',
            style: { width: '100%', borderRadius: '12px' },
            'aria-pressed': String(m.id === modelo.id),
            'data-modelo': m.id,
            onclick: () => {
              r.atual = m.id;
              app.salvar();
              app.render();
            },
          },
          `${i + 1}. ${m.titulo}`,
        ),
      ),
    ),
  );

  const cardCustom = h(
    'section',
    { class: 'card' },
    h(
      'header',
      null,
      h('h2', null, 'Meus modelos'),
      botao('Novo', {
        icone: 'mais',
        classe: 'pequeno primario',
        id: 'btn-novo-meu-modelo',
        onClick: async () => {
          const dados = await abrirEditorMeuModelo();
          if (!dados) return;
          const novo = { id: `custom_${uid()}`, ...dados };
          meusModelos().push(novo);
          r.atual = novo.id;
          app.salvar();
          toast('Modelo pessoal criado.');
          app.render();
        },
      }),
    ),
    listaCustom.length
      ? h(
          'div',
          { class: 'pilha' },
          listaCustom.map((m) =>
            h(
              'button',
              {
                type: 'button',
                class: 'opcao',
                style: { width: '100%', borderRadius: '12px' },
                'aria-pressed': String(m.id === modelo.id),
                'data-meu-modelo': m.id,
                onclick: () => {
                  r.atual = m.id;
                  app.salvar();
                  app.render();
                },
              },
              m.titulo,
            ),
          ),
        )
      : h('p', { class: 'dica' }, 'Salve aqui seus modelos prontos (prescrição, alta, atestados, termos). Eles entram no backup JSON.'),
  );

  const acoesModelo = [
    botao('Próximo campo < >', { icone: 'proximo', classe: 'pequeno', onClick: proximo, titulo: 'Seleciona o próximo campo a completar' }),
    botao('Preencher de novo', {
      icone: 'repetir',
      classe: 'pequeno',
      onClick: () => {
        esquecerEdicao(modelo.id);
        app.salvar();
        app.render();
        toast('Modelo preenchido de novo com os dados atuais.');
      },
    }),
    botao('Copiar e salvar', {
      icone: 'copiar',
      classe: 'pequeno primario',
      onClick: async () => {
        if (contarPlaceholders(texto.value)) toast('Atenção: ainda há campos < > a completar.', 'erro', 3500);
        await copiar(texto.value, { aviso: `${modelo.titulo} copiado e salvo` });
        adicionarHistorico(app.estado, { pacienteId: p.id, pacienteNome: p.nome, tipo: 'modelo', titulo: modelo.titulo, texto: texto.value, dia: app.hoje() });
        app.salvar();
      },
    }),
    botao('Copiar', { icone: 'copiar', classe: 'pequeno', onClick: () => copiar(texto.value, { aviso: `${modelo.titulo} copiado` }) }),
    botao('Imprimir', { icone: 'imprimir', classe: 'pequeno', onClick: () => imprimir(modelo.titulo, texto.value) }),
    botao('Imprimir receita + orientações', {
      icone: 'imprimir',
      classe: 'pequeno',
      id: 'btn-imprimir-alta-completa',
      onClick: () => imprimir(`${modelo.titulo} + Orientações`, textoReceitaEOrientacoes(texto.value, p, { hoje: app.hoje(), local: app.config.local })),
    }),
    botao('Salvar no histórico', {
      icone: 'salvar',
      classe: 'pequeno',
      onClick: () => {
        if (contarPlaceholders(texto.value)) toast('Atenção: ainda há campos < > a completar.', 'erro', 3500);
        adicionarHistorico(app.estado, { pacienteId: p.id, pacienteNome: p.nome, tipo: 'modelo', titulo: modelo.titulo, texto: texto.value, dia: app.hoje() });
        app.salvar();
        toast('Salvo no histórico.');
      },
    }),
    botao(modelo.custom ? 'Editar meu modelo' : 'Salvar como meu modelo', {
      icone: 'editar',
      classe: 'pequeno',
      onClick: async () => {
        const dados = await abrirEditorMeuModelo(modelo.custom ? modelo : null, modelo.custom ? modelo.texto : texto.value);
        if (!dados) return;
        if (modelo.custom) {
          const alvoM = meusModelos().find((x) => x.id === modelo.id);
          if (alvoM) Object.assign(alvoM, dados);
          esquecerEdicao(modelo.id);
          toast('Modelo pessoal atualizado.');
        } else {
          const novo = { id: `custom_${uid()}`, ...dados };
          meusModelos().push(novo);
          r.atual = novo.id;
          toast('Salvo em Meus modelos.');
        }
        app.salvar();
        app.render();
      },
    }),
  ];

  if (modelo.custom) {
    acoesModelo.push(
      botao('Excluir modelo', {
        icone: 'lixo',
        classe: 'pequeno perigo',
        onClick: async () => {
          const ok = await confirmar({
            titulo: 'Excluir modelo pessoal',
            texto: `Excluir "${modelo.titulo}" de Meus modelos?`,
            ok: 'Excluir',
            perigo: true,
          });
          if (!ok) return;
          app.estado.modelosUsuario = meusModelos().filter((x) => x.id !== modelo.id);
          esquecerEdicao(modelo.id);
          r.atual = MODELOS[0].id;
          app.salvar();
          toast('Modelo pessoal excluído.');
          app.render();
        },
      }),
    );
  }

  anexar(alvo, [
    h(
      'div',
      { class: 'grade-2 grade-modelos' },
      h('div', { class: 'pilha' }, cardFixos, cardCustom),
      h(
        'section',
        { class: 'card' },
        h('header', null, h('h2', null, modelo.titulo), contador),
        h('div', { class: 'acoes', style: { marginBottom: '0.7rem' } }, acoesModelo),
        avisoAntigo,
        alergia.host,
        texto,
      ),
    ),
  ]);
  autoAltura(texto);
}
