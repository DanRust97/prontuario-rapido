import { MODELOS, gerarModelo } from '../core/modelos.js';
import { adicionarHistorico } from '../core/store.js';
import { contarPlaceholders, proximoPlaceholder } from '../core/util.js';
import { app } from './app.js';
import { anexar, autoAltura, botao, copiar, h, imprimir, toast } from './dom.js';

function rascunhos(p) {
  if (!p.modelos || typeof p.modelos !== 'object') p.modelos = { atual: MODELOS[0].id, textos: {} };
  p.modelos.textos ||= {};
  if (!MODELOS.some((m) => m.id === p.modelos.atual)) p.modelos.atual = MODELOS[0].id;
  return p.modelos;
}

export function renderModelos(alvo, p) {
  const r = rascunhos(p);
  const modelo = MODELOS.find((m) => m.id === r.atual);
  const gerar = () => gerarModelo(modelo.id, p, { hoje: app.hoje(), local: app.config.local });
  if (!r.textos[modelo.id]) r.textos[modelo.id] = gerar();

  const texto = h('textarea', { class: 'saida', value: r.textos[modelo.id], id: 'texto-modelo', spellcheck: 'false', 'aria-label': modelo.titulo });
  const contador = h('span', { class: 'etiqueta ambar', 'aria-live': 'polite' });
  const atualizarContador = () => {
    const n = contarPlaceholders(texto.value);
    contador.textContent = n ? `${n} campo(s) a completar < >` : 'Sem campos pendentes';
    contador.className = `etiqueta ${n ? 'ambar' : 'verde'}`;
  };
  texto.addEventListener('input', () => {
    r.textos[modelo.id] = texto.value;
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

  anexar(alvo, [
    h(
      'div',
      { class: 'grade-2 grade-modelos' },
      h(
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
      ),
      h(
        'section',
        { class: 'card' },
        h('header', null, h('h2', null, modelo.titulo), contador),
        h(
          'div',
          { class: 'acoes', style: { marginBottom: '0.7rem' } },
          botao('Próximo campo < >', { icone: 'proximo', onClick: proximo, titulo: 'Seleciona o próximo campo a completar' }),
          botao('Preencher de novo', {
            icone: 'repetir',
            onClick: () => {
              texto.value = gerar();
              texto.dispatchEvent(new Event('input'));
              toast('Modelo preenchido de novo com os dados atuais.');
            },
          }),
          botao('Copiar e salvar', {
            icone: 'copiar',
            classe: 'pequeno primario',
            onClick: async () => {
              if (contarPlaceholders(texto.value)) toast('Atenção: ainda há campos < > a completar.', 'erro', 3500);
              await copiar(texto.value, { aviso: `${modelo.titulo} copiado e salvo` });
              adicionarHistorico(app.estado, { pacienteId: p.id, pacienteNome: p.nome, tipo: 'modelo', titulo: modelo.titulo, texto: texto.value });
              app.salvar();
            },
          }),
          botao('Copiar', { icone: 'copiar', classe: 'pequeno', onClick: () => copiar(texto.value, { aviso: `${modelo.titulo} copiado` }) }),
          botao('Imprimir', { icone: 'imprimir', classe: 'pequeno', onClick: () => imprimir(modelo.titulo, texto.value) }),
          botao('Salvar no histórico', {
            icone: 'salvar',
            classe: 'pequeno',
            onClick: () => {
              if (contarPlaceholders(texto.value)) toast('Atenção: ainda há campos < > a completar.', 'erro', 3500);
              adicionarHistorico(app.estado, { pacienteId: p.id, pacienteNome: p.nome, tipo: 'modelo', titulo: modelo.titulo, texto: texto.value });
              app.salvar();
              toast('Salvo no histórico.');
            },
          }),
        ),
        texto,
      ),
    ),
  ]);
  autoAltura(texto);
}
