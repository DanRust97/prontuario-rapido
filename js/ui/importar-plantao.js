import { ErroIA, iaConfigurada, imagemParaBloco, lerListaPlantao } from '../ai.js';
import { prescricaoPre } from '../core/prescricao.js';
import { novoPaciente } from '../core/store.js';
import { fmtData, normalizar, temAlergia } from '../core/util.js';
import { app } from './app.js';
import { botao, campo, confirmar, h, icone, modal, ocupado, toast } from './dom.js';
import { tarjarFotos } from './tarja.js';

const LARGURA = 'min(42rem, calc(100vw - 1.5rem))';
const CAMPOS = [
  ['leito', 'Leito', 'text'],
  ['idade', 'Idade', 'text', { inputmode: 'numeric' }],
  ['sexo', 'Sexo', 'select'],
  ['diagnostico', 'Diagnóstico', 'text'],
  ['cirurgia', 'Cirurgia realizada', 'text'],
  ['dataCirurgia', 'Data da cirurgia', 'date'],
  ['alergias', 'Alergias (separadas por vírgula)', 'text'],
  ['comorbidades', 'Comorbidades', 'text'],
];

const chaveLeito = (v) => normalizar(v).replace(/\bleito\b|[^a-z0-9]/g, '');
const alerta = (msg, classe = '') => h('div', { class: `alerta ${classe}`.trim(), role: 'alert' }, icone('alerta'), h('span', null, msg));

/** Passo 1: fotos da lista, com os nomes cobertos. Devolve os pacientes lidos ou null. */
async function escolherFotos() {
  const fotos = [];
  let dlgRef = null;
  let lidos = null;
  let lendo = false;
  const erro = h('div', { 'aria-live': 'polite' });
  const mostrarErro = (msg) => erro.replaceChildren(msg ? alerta(msg) : '');
  const previa = h('div', { class: 'fotos-previa', id: 'plantao-previa' });
  const desenhar = () =>
    previa.replaceChildren(
      ...fotos.map((f, i) =>
        h(
          'div',
          { class: 'foto-mini' },
          h('img', { src: f.url, alt: `Foto ${i + 1} da lista` }),
          h('span', { class: 'foto-nome' }, `Foto ${i + 1}`),
          h(
            'button',
            {
              type: 'button',
              class: 'btn fantasma icone pequeno remover',
              'aria-label': `Remover foto ${i + 1}`,
              onclick: () => {
                URL.revokeObjectURL(f.url);
                fotos.splice(i, 1);
                desenhar();
              },
            },
            icone('x'),
          ),
        ),
      ),
    );
  const entrada = (id, extra) => {
    const el = h('input', { type: 'file', accept: 'image/*', class: 'ocultar', id, ...extra });
    el.addEventListener('change', () => {
      const novos = [...el.files].filter((f) => !f.type || f.type.startsWith('image/'));
      el.value = '';
      mostrarErro('');
      tarjarFotos(
        novos,
        (file) => {
          fotos.push({ file, url: URL.createObjectURL(file) });
          desenhar();
        },
        'Cubra os nomes dos pacientes',
      );
    });
    return el;
  };
  const camera = entrada('plantao-camera', { capture: 'environment' });
  const galeria = entrada('plantao-fotos', { multiple: true });

  const ler = async () => {
    if (lendo) return;
    if (!fotos.length) return mostrarErro('Tire uma foto ou envie um print da lista primeiro.');
    if (!iaConfigurada(app.config)) return mostrarErro('A IA não está configurada neste aparelho: Configurações, IA (opcional).');
    mostrarErro('');
    lendo = true;
    try {
      await ocupado(dlgRef.querySelector('footer button[type="submit"]'), async () => {
        const imagens = await Promise.all(fotos.map((f) => imagemParaBloco(f.file)));
        const r = await lerListaPlantao(app.config, { imagens, hoje: app.hojeReal() });
        if (!r.length) throw new ErroIA('vazio', 'Não encontrei pacientes nesta foto. Tente outra mais de perto e sem reflexo.');
        if (!dlgRef.open) return;
        lidos = r;
        dlgRef.close();
      });
    } catch (e) {
      mostrarErro(e instanceof ErroIA ? e.message : 'Não consegui ler a lista. Tente de novo.');
    } finally {
      lendo = false;
    }
  };

  await modal({
    titulo: 'Adicionar pacientes pela lista',
    largura: LARGURA,
    corpo: h(
      'div',
      { class: 'pilha' },
      h('p', { class: 'dica' }, 'Fotografe a lista de internados. Cubra a coluna dos nomes arrastando o dedo de cima a baixo; depois você digita o nome de cada um pelo leito.'),
      h(
        'div',
        { class: 'acoes' },
        botao('Tirar foto', { icone: 'camera', classe: 'pequeno', onClick: () => camera.click() }),
        botao('Enviar print / foto', { icone: 'subir', classe: 'pequeno', onClick: () => galeria.click() }),
        camera,
        galeria,
      ),
      previa,
      erro,
    ),
    acoes: [
      { rotulo: 'Cancelar', valor: false },
      { rotulo: 'Ler lista', valor: true, classe: 'primario', submit: true, validar: () => (ler(), false) },
    ],
    aoAbrir: (d) => {
      dlgRef = d;
    },
  });
  for (const f of fotos) URL.revokeObjectURL(f.url);
  return lidos;
}

/** Um paciente lido: marcar, digitar o nome e, se preciso, corrigir. */
function linhaPaciente(lido, i, vistos, aoMudar) {
  const chave = chaveLeito(lido.leito);
  const jaExiste = chave && app.estado.pacientes.find((p) => p.status === 'ativo' && chaveLeito(p.leito) === chave);
  const repetido = chave && vistos.has(chave);
  if (chave) vistos.add(chave);

  const marcado = h('input', { type: 'checkbox', checked: !jaExiste && !repetido, 'aria-label': `Adicionar paciente ${i + 1}`, onchange: () => aoMudar() });
  const nome = h('input', { type: 'text', autocomplete: 'off', name: 'plantao-nome', 'aria-label': `Nome do paciente ${i + 1}` });
  const entradas = {};
  const titulo = h('strong');
  const resumo = h('p', { class: 'dica' });
  const alergia = h('p', { class: 'dica plantao-alergia' });
  const atualizar = () => {
    const v = (k) => entradas[k].value.trim();
    titulo.textContent = v('leito') ? `Leito ${v('leito')}` : `Paciente ${i + 1} (sem leito)`;
    resumo.textContent = [v('idade') && `${v('idade')} anos`, v('sexo'), v('diagnostico'), v('cirurgia'), v('dataCirurgia') && `operado em ${fmtData(v('dataCirurgia'))}`].filter(Boolean).join(' · ') || 'Nenhum outro dado lido';
    alergia.textContent = v('alergias') ? `Alergia: ${v('alergias')}` : 'Alergia não aparece na lista: confira.';
    alergia.classList.toggle('erro', temAlergia(v('alergias')));
  };
  const grade = h('div', { class: 'campos' });
  for (const [id, rotulo, tipo, attrs] of CAMPOS) {
    const el =
      tipo === 'select'
        ? h('select', { name: id, value: lido[id] || '' }, ['', 'F', 'M'].map((v) => h('option', { value: v }, v || '—')))
        : h('input', { type: tipo, name: id, value: lido[id] || '', autocomplete: 'off', ...attrs });
    el.addEventListener('input', atualizar);
    entradas[id] = el;
    grade.append(campo(rotulo, el));
  }
  atualizar();
  nome.addEventListener('input', () => {
    if (nome.value.trim() && !marcado.checked && !jaExiste && !repetido) marcado.checked = true;
    aoMudar();
  });

  const el = h(
    'section',
    { class: 'plantao-item' },
    h('label', { class: 'check' }, marcado, titulo),
    jaExiste ? alerta(`Já existe um paciente neste leito: ${jaExiste.nome || 'sem nome'}. Marque só se for outra pessoa.`, 'ambar') : null,
    repetido ? alerta('Este leito apareceu mais de uma vez na foto. Confira antes de marcar.', 'ambar') : null,
    lido.duvida ? alerta(`Confira, a IA teve dúvida: ${lido.duvida}`, 'ambar') : null,
    campo('Nome', nome),
    resumo,
    alergia,
    h('details', null, h('summary', null, 'Ver e corrigir os dados'), grade),
  );
  return { el, marcado, nome, dados: () => ({ nome: nome.value.trim(), ...Object.fromEntries(Object.entries(entradas).map(([k, x]) => [k, x.value.trim()])) }) };
}

/** Foto da lista de internados: a IA lê, o médico confere, digita os nomes e escolhe quem entra. */
export async function abrirImportacaoPlantao() {
  const lidos = await escolherFotos();
  if (!lidos) return 0;

  const erro = h('div', { 'aria-live': 'polite' });
  const contagem = h('p', { class: 'dica', 'aria-live': 'polite' });
  const vistos = new Set();
  const linhas = [];
  const marcados = () => linhas.filter((l) => l.marcado.checked);
  const contar = () => {
    contagem.textContent = `${lidos.length} paciente(s) na foto, ${marcados().length} marcado(s). Compare com a lista: a IA pode errar ou pular alguém.`;
    erro.replaceChildren();
  };
  lidos.forEach((l, i) => linhas.push(linhaPaciente(l, i, vistos, contar)));
  contar();
  const corpo = h('div', { class: 'pilha', id: 'plantao-revisao' }, contagem, ...linhas.map((l) => l.el), erro);

  while (true) {
    const ok = await modal({
      titulo: 'Conferir pacientes da lista',
      largura: LARGURA,
      corpo,
      acoes: [
        { rotulo: 'Cancelar', valor: false },
        {
          rotulo: 'Adicionar marcados',
          valor: true,
          classe: 'primario',
          submit: true,
          validar: () => {
            const sel = marcados();
            const semNome = sel.find((l) => !l.nome.value.trim());
            if (sel.length && !semNome) return true;
            erro.replaceChildren(alerta(sel.length ? 'Digite o nome de todos os marcados, ou desmarque quem não vai entrar.' : 'Marque pelo menos um paciente.'));
            semNome?.nome.focus();
            return false;
          },
        },
      ],
    });
    if (ok) break;
    if (!linhas.some((l) => l.nome.value.trim())) return 0;
    if (await confirmar({ titulo: 'Descartar a lista?', texto: 'Os nomes digitados e os dados lidos da foto serão perdidos. Nenhum paciente foi adicionado.', ok: 'Descartar', perigo: true })) return 0;
  }

  const novos = marcados().map((l) => {
    const p = novoPaciente(l.dados());
    p.prescricao = prescricaoPre();
    return p;
  });
  app.estado.pacientes.push(...novos);
  app.salvar();
  app.navegar('#/lista/todos');
  app.render();
  toast(`${novos.length} paciente(s) adicionado(s) pela lista.`, 'ok', 5000);
  return novos.length;
}
