import { ErroIA, iaConfigurada, melhorarEncaminhamento } from '../ai.js';
import {
  ESPECIALIDADES_CFM,
  OBJETIVOS,
  OUTROS_SERVICOS,
  PRIORIDADES,
  TIPOS,
  encaminhamentoVazio,
  montarEncaminhamento,
  nomeEspecialidade,
  objetivoPadrao,
} from '../core/encaminhamento.js';
import { adicionarHistorico } from '../core/store.js';
import { digital, fmtData } from '../core/util.js';
import { app } from './app.js';
import { menuMais, anexar, autoAltura, botao, campo, copiar, escolhas, h, imprimir, ocupado, toast } from './dom.js';
import { botaoDitado } from './voz.js';

export function renderEncaminhamento(alvo, p) {
  // No mesmo objeto: a IA que responde depois de trocar de aba ainda grava aqui.
  p.encaminhamento = Object.assign(p.encaminhamento || {}, { ...encaminhamentoVazio(), ...p.encaminhamento });
  const enc = p.encaminhamento;
  const ctx = () => ({ hoje: app.hoje(), local: app.config.local });

  const saida = h('textarea', { class: 'saida', id: 'saida-encaminhamento', spellcheck: 'false', 'aria-label': 'Texto do encaminhamento' });
  // Só o texto editado à mão fica guardado; o resto é refeito com a data e os dados atuais.
  const avisoAntigo =
    enc.texto && enc.textoDia !== app.hoje()
      ? h('div', { class: 'alerta ambar', id: 'encaminhamento-antigo' }, `Texto guardado de ${enc.textoDia ? fmtData(enc.textoDia) : 'outro dia'}: confira a data e os dados, ou toque em "Montar".`)
      : enc.texto && enc.baseTexto && enc.baseTexto !== digital(montarEncaminhamento(p, enc, ctx()))
        ? h('div', { class: 'alerta', role: 'alert', id: 'encaminhamento-antigo' }, 'Os dados do paciente mudaram depois que você editou este texto: confira, ou toque em "Montar".')
        : null;
  const montar = () => {
    enc.texto = '';
    avisoAntigo?.remove();
    saida.value = montarEncaminhamento(p, enc, ctx());
    autoAltura(saida);
    app.salvar();
  };
  saida.value = enc.texto || montarEncaminhamento(p, enc, ctx());
  saida.addEventListener('input', () => {
    if (!enc.texto) enc.baseTexto = digital(montarEncaminhamento(p, enc, ctx()));
    enc.texto = saida.value;
    enc.textoDia = app.hoje();
    app.salvar();
  });
  const mudou = () => {
    app.salvar();
    montar();
  };

  const outra = h('input', { type: 'text', value: enc.outra, placeholder: 'Qual especialidade/serviço?', class: enc.especialidade === 'Outra' ? '' : 'ocultar' });
  outra.addEventListener('input', () => ((enc.outra = outra.value), mudou()));
  const objetivo = h('select', { value: enc.objetivo, id: 'objetivo' }, OBJETIVOS.map((o) => h('option', { value: o }, o)));
  objetivo.addEventListener('change', () => ((enc.objetivo = objetivo.value), mudou()));
  const especialidade = h(
    'select',
    { value: enc.especialidade, id: 'especialidade' },
    h('optgroup', { label: 'Especialidades médicas (CFM)' }, ESPECIALIDADES_CFM.map((e) => h('option', { value: e }, e))),
    h('optgroup', { label: 'Outros serviços' }, OUTROS_SERVICOS.map((e) => h('option', { value: e }, e))),
  );
  especialidade.addEventListener('change', () => {
    enc.especialidade = especialidade.value;
    enc.objetivo = objetivoPadrao(enc.especialidade);
    objetivo.value = enc.objetivo;
    outra.classList.toggle('ocultar', enc.especialidade !== 'Outra');
    mudou();
  });

  const grupo = (rotulo, opcoes, chave) => {
    const el = h('div', { class: 'campo' }, h('span', null, rotulo));
    const desenhar = () => {
      el.replaceChildren(h('span', null, rotulo), escolhas(opcoes, enc[chave], (v) => ((enc[chave] = v), desenhar(), mudou()), { rotulo }));
    };
    desenhar();
    return el;
  };

  const texto = (chave, rotulo, attrs = {}) => {
    const el = autoAltura(h('textarea', { rows: 2, value: enc[chave], id: `enc-${chave}`, ...attrs }));
    el.addEventListener('input', () => ((enc[chave] = el.value), mudou()));
    return el;
  };
  const modoHost = h('div', { id: 'enc-modo' });
  const desenharModo = () => {
    modoHost.replaceChildren(
      escolhas(
        [
          { id: 'ambulatorial', rotulo: 'Encaminhamento ambulatorial' },
          { id: 'parecer', rotulo: 'Solicitação de parecer (hospitalar)' },
        ],
        enc.modo || 'ambulatorial',
        (v) => {
          enc.modo = v;
          if (v === 'parecer') {
            enc.tipo = 'Interconsulta hospitalar';
            enc.objetivo = 'Parecer';
            if (enc.prioridade === 'Eletivo') enc.prioridade = 'Prioritário';
          } else {
            enc.tipo = 'Ambulatorial';
            enc.objetivo = objetivoPadrao(enc.especialidade);
          }
          enc.texto = '';
          app.salvar();
          app.render();
        },
        { rotulo: 'Formato' },
      ),
    );
  };
  desenharModo();

  const ehParecer = enc.modo === 'parecer';
  const motivo = texto('motivo', 'Motivo', { placeholder: ehParecer ? 'Quadro resumido e motivo do parecer' : 'Motivo do encaminhamento' });
  const cid = h('input', { type: 'text', value: enc.cid, placeholder: 'ex.: K35.8', id: 'enc-cid' });
  cid.addEventListener('input', () => ((enc.cid = cid.value), mudou()));

  const btnIA = botao('Melhorar com IA', {
    icone: 'ia',
    onClick: () =>
      ocupado(btnIA, async () => {
        if (!iaConfigurada(app.config)) {
          toast('IA não configurada (Configurações). Edite o texto à vontade.', 'erro');
          return;
        }
        try {
          const r = await melhorarEncaminhamento(app.config, p, enc, app.hoje());
          Object.assign(enc, r, { texto: '' });
          app.salvar();
          const aqui = app.redesenharSe(p.id, 'encaminhamento');
          toast(`Encaminhamento ${aqui ? '' : `de ${p.nome || 'paciente sem nome'} `}melhorado pela IA: revise antes de usar.`, 'ok', 4500);
        } catch (e) {
          toast(e instanceof ErroIA ? e.message : 'Falha na IA.', 'erro', 4500);
        }
      }),
  });

  anexar(alvo, [
    h(
      'div',
      { class: 'grade-2' },
      h(
        'section',
        { class: 'card pilha' },
        h('h2', null, ehParecer ? 'Solicitação de parecer' : 'Encaminhamento'),
        campo('Modo', modoHost),
        campo('Especialidade', h('div', { class: 'pilha' }, especialidade, outra)),
        ehParecer ? null : grupo('Tipo', TIPOS, 'tipo'),
        grupo('Prioridade', PRIORIDADES, 'prioridade'),
        ehParecer ? null : campo('Objetivo', objetivo),
        h('div', { class: 'campo' }, h('span', { class: 'acoes' }, h('span', { class: 'rotulo' }, ehParecer ? 'Quadro resumido / motivo' : 'Motivo'), botaoDitado(motivo, (v) => ((enc.motivo = v), mudou()))), motivo),
        h(
          'details',
          { class: 'secao' },
          h('summary', null, 'CID, exames e pedido ao colega'),
          h(
            'div',
            { class: 'pilha', style: { marginTop: '0.5rem' } },
            campo('CID-10', cid),
            campo('Exames relevantes', texto('exames', 'Exames relevantes', { placeholder: 'Exames relevantes' })),
            campo(ehParecer ? 'Dúvida / solicitação pontual' : 'Pedido ao colega', texto('pedido', 'Pedido ao colega', { placeholder: ehParecer ? 'O que você pergunta ou solicita ao especialista' : 'O que você pede ao colega' })),
          ),
        ),
      ),
      h(
        'section',
        { class: 'card' },
        h('header', null, h('h2', null, `Para ${nomeEspecialidade(enc)}`)),
        h(
          'div',
          { class: 'acoes', style: { marginBottom: '0.7rem' } },
          botao('Copiar e salvar', {
            icone: 'copiar',
            classe: 'pequeno primario',
            onClick: async () => {
              await copiar(saida.value, { aviso: 'Encaminhamento copiado e salvo' });
              adicionarHistorico(app.estado, {
                pacienteId: p.id,
                pacienteNome: p.nome,
                tipo: 'encaminhamento',
                titulo: `${ehParecer ? 'Parecer' : 'Encaminhamento'} - ${nomeEspecialidade(enc)}`,
                texto: saida.value,
              });
              app.salvar();
            },
          }),
          botao('Copiar', { icone: 'copiar', classe: 'pequeno', onClick: () => copiar(saida.value, { aviso: 'Encaminhamento copiado' }) }),
          menuMais([
          botao('Montar de novo', { icone: 'encaminhamento', classe: 'pequeno', onClick: () => (montar(), toast('Encaminhamento montado.')) }),
          btnIA,
          botao('Imprimir', { icone: 'imprimir', classe: 'pequeno', onClick: () => imprimir('Encaminhamento', saida.value) }),
          botao('Salvar no histórico', {
            icone: 'salvar',
            classe: 'pequeno',
            onClick: () => {
              adicionarHistorico(app.estado, {
                pacienteId: p.id,
                pacienteNome: p.nome,
                tipo: 'encaminhamento',
                titulo: `${ehParecer ? 'Parecer' : 'Encaminhamento'} - ${nomeEspecialidade(enc)}`,
                texto: saida.value,
              });
              app.salvar();
              toast('Encaminhamento salvo no histórico.');
            },
          }),
          ]),
        ),
        avisoAntigo,
        saida,
      ),
    ),
  ]);
  autoAltura(saida);
}
