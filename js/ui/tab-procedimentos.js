import { ASSINATURA } from '../core/config.js';
import { materiaisDoProcedimento, textoPedidoGrupo, textoPedidoMaterial } from '../core/materiais-procedimento.js';
import { adicionarHistorico } from '../core/store.js';
import { contarPlaceholders, fmtData, normalizar, proximoPlaceholder } from '../core/util.js';
import { app } from './app.js';
import { menuMais, anexar, autoAltura, botao, copiar, h, imprimir, toast } from './dom.js';

/** 34 modelos de documentação (não são protocolos de execução); os marcados como rascunho ainda não foram revisados pelo médico. Campos a completar entre < >. */
export const CATEGORIAS = [
 {
  "id": "toracicos",
  "nome": "Torácicos",
  "ref": "British Thoracic Society — procedimentos pleurais",
  "itens": [
   {
    "id": "p01",
    "titulo": "Drenagem de tórax",
    "texto": "Realizada antissepsia e colocação de campos estéreis. Anestesia local com lidocaína. Realizada incisão no \u003cpreencher>º espaço intercostal à \u003cdireita/esquerda>, seguida de dissecção romba por planos e acesso à cavidade pleural. Introduzido dreno torácico nº \u003cpreencher>, conectado ao sistema de selo d'água, com saída de \u003cconteúdo> e débito inicial de \u003cpreencher> mL. Fixação do dreno à pele e curativo estéril. Controle radiológico: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p02",
    "titulo": "Toracocentese",
    "texto": "Realizada antissepsia local, colocação de campos estéreis e anestesia local com lidocaína. Realizada punção pleural à \u003cdireita/esquerda>, guiada por ultrassonografia, com retirada de \u003cpreencher> mL de líquido de aspecto \u003cpreencher>. Encaminhamento de material para análise laboratorial: \u003cpreencher>. Retirado dispositivo de punção e realizado curativo local. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p03",
    "titulo": "Retirada de dreno torácico",
    "texto": "Realizada retirada de dreno torácico à \u003cdireita/esquerda>, após avaliação clínica e dos critérios de retirada. Realizada antissepsia local, retirada da fixação e remoção do dreno, seguida de fechamento do orifício conforme indicado e curativo oclusivo. Controle clínico e radiológico conforme indicação. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p04",
    "titulo": "Avaliação de dreno torácico",
    "texto": "Dreno torácico à \u003cdireita/esquerda>, conectado ao sistema de selo d'água, apresentando débito de \u003cpreencher> mL nas últimas 24 horas, de aspecto \u003cpreencher>. Oscilação \u003cpresente/ausente>, fuga aérea \u003cpresente/ausente>. Sítio de inserção \u003cpreencher>. Conduta: \u003cpreencher>."
   }
  ]
 },
 {
  "id": "via_aerea",
  "nome": "Via aérea",
  "ref": "Intensive Care Society — cuidados com traqueostomia",
  "itens": [
   {
    "id": "p05",
    "titulo": "Traqueostomia cirúrgica",
    "texto": "Paciente em decúbito dorsal, sob \u003ctipo de anestesia>. Realizada antissepsia e colocação de campos estéreis. Incisão cervical anterior, dissecção por planos e exposição da traqueia. Realizada abertura traqueal e introdução de cânula de traqueostomia nº \u003cpreencher>. Posicionamento e ventilação confirmados por \u003cmétodo>. Realizadas hemostasia, fixação da cânula e curativo local. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p06",
    "titulo": "Troca de cânula de traqueostomia",
    "texto": "Realizada troca de cânula de traqueostomia nº \u003cpreencher> por cânula nº \u003cpreencher>, tipo \u003cmetálica/plástica>, \u003ccom/sem cuff>. Avaliado o estoma traqueal e realizada higiene local. Confirmados posicionamento e permeabilidade da nova cânula por \u003cmétodo>. Realizados fixação e curativo. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p07",
    "titulo": "Decanulação de traqueostomia",
    "texto": "Após avaliação clínica e preenchimento dos critérios de decanulação, realizada retirada da cânula de traqueostomia. Realizados higiene local e curativo oclusivo. Paciente mantido sob observação, com padrão respiratório \u003cpreencher> e SpO₂ de \u003cpreencher>%. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p34",
    "titulo": "Cricotireoidostomia de emergência",
    "rascunho": true,
    "texto": "Procedimento de emergência por \u003cindicação>. Paciente em decúbito dorsal, com \u003cextensão cervical/estabilização cervical>. Identificada a membrana cricotireóidea e realizada antissepsia. Realizadas incisão \u003cvertical/transversa> e abertura da membrana, com introdução de cânula nº \u003cpreencher>. Posicionamento e ventilação confirmados por \u003cmétodo>. SpO₂ após o procedimento: \u003cpreencher>%. Realizadas hemostasia e fixação da cânula. Plano para via aérea definitiva: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   }
  ]
 },
 {
  "id": "vasculares",
  "nome": "Acessos vasculares",
  "ref": "ANVISA — prevenção de infecção associada a acessos vasculares; Manual Merck — procedimentos vasculares",
  "itens": [
   {
    "id": "p08",
    "titulo": "Acesso venoso central",
    "texto": "Realizada antissepsia, paramentação com barreira estéril máxima e anestesia local com lidocaína. Puncionada veia \u003cjugular interna/subclávia/femoral> à \u003cdireita/esquerda>, utilizando técnica de Seldinger, \u003ccom/sem> auxílio de ultrassonografia. Introduzido cateter venoso central de \u003cpreencher> lúmens, com retirada completa do fio-guia. Verificados refluxo sanguíneo e permeabilidade das vias. Cateter fixado à pele, seguido de curativo estéril. Controle de posicionamento: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p09",
    "titulo": "Cateter para hemodiálise",
    "texto": "Realizada antissepsia, paramentação com barreira estéril máxima e anestesia local. Puncionada veia \u003cpreencher> à \u003cdireita/esquerda>, pela técnica de Seldinger, \u003ccom/sem> auxílio de ultrassonografia. Introduzido cateter de hemodiálise nº \u003cpreencher>, com retirada completa do fio-guia e verificação de refluxo e permeabilidade das vias. Realizados fixação e curativo estéril. Controle de posicionamento: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p10",
    "titulo": "Retirada de acesso venoso central",
    "texto": "Realizada antissepsia local, retirada dos pontos de fixação e remoção de cateter venoso central localizado em \u003cpreencher>. Verificada integridade do cateter após retirada. Realizadas compressão local, hemostasia e curativo oclusivo. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p11",
    "titulo": "Punção arterial (PAI)",
    "texto": "Realizada antissepsia local e punção da artéria \u003cradial/femoral> à \u003cdireita/esquerda>. Introduzido cateter arterial nº \u003cpreencher>, conectado ao sistema de monitorização invasiva, com curva pressórica \u003cpreencher>. Realizados fixação e curativo estéril. Perfusão distal: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   }
  ]
 },
 {
  "id": "abdominais",
  "nome": "Abdominais",
  "ref": "Manual Merck — paracentese e sondagem nasogástrica; AASLD — manejo da ascite",
  "itens": [
   {
    "id": "p12",
    "titulo": "Paracentese",
    "texto": "Realizada antissepsia, colocação de campos estéreis e anestesia local com lidocaína. Realizada punção abdominal em \u003clocal>, \u003ccom/sem> auxílio de ultrassonografia, com drenagem de \u003cpreencher> mL de líquido ascítico de aspecto \u003cpreencher>. Encaminhamento de material para análise: \u003cpreencher>. Retirado dispositivo de punção e realizado curativo local. Reposição de albumina: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p13",
    "titulo": "Troca de sonda de gastrostomia",
    "texto": "Realizada retirada de sonda de gastrostomia nº \u003cpreencher> por \u003cindicação>. Avaliado o estoma e introduzida nova sonda nº \u003cpreencher> por trajeto maduro. Posicionamento confirmado por \u003cmétodo>. Realizados teste de permeabilidade, ajuste da fixação externa e curativo local. Liberação para uso: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p14",
    "titulo": "Retirada de dreno abdominal",
    "texto": "Realizada avaliação do débito e aspecto da secreção do dreno abdominal. Após indicação de retirada, realizada antissepsia local, remoção da fixação e retirada do dreno, verificando sua integridade. Realizado curativo local. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p15",
    "titulo": "Sonda nasogástrica / nasoenteral",
    "texto": "Realizada passagem de sonda \u003cnasogástrica/nasoenteral> nº \u003cpreencher>, pela narina \u003cdireita/esquerda>, com fixação externa. Posicionamento confirmado por \u003cmétodo> ou aguardando confirmação. Finalidade: \u003cdescompressão/alimentação>. Liberação para uso: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   }
  ]
 },
 {
  "id": "urinarios",
  "nome": "Vias urinárias",
  "ref": "rascunhos a revisar",
  "itens": [
   {
    "id": "p23",
    "titulo": "Cistostomia suprapúbica",
    "rascunho": true,
    "texto": "Realizada antissepsia, colocação de campos estéreis e anestesia local com lidocaína. Bexiga distendida confirmada por \u003cmétodo>. Realizado acesso suprapúbico por \u003cpunção/incisão>, com introdução de cateter nº \u003cpreencher> e saída de \u003cpreencher> mL de urina de aspecto \u003cpreencher>. Cateter fixado à pele e conectado a sistema coletor fechado, seguido de curativo estéril. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p24",
    "titulo": "Sondagem vesical de demora",
    "rascunho": true,
    "texto": "Indicação: \u003cindicação>. Realizadas higiene e antissepsia da região genital e colocação de campos estéreis. Introduzida sonda vesical de demora nº \u003cpreencher>, com técnica asséptica e lubrificação uretral, com saída de \u003cpreencher> mL de urina de aspecto \u003cpreencher>. Balonete insuflado com \u003cpreencher> mL de água destilada. Sonda fixada e conectada a sistema coletor fechado. Intercorrências: \u003cpreencher>."
   }
  ]
 },
 {
  "id": "pequenos",
  "nome": "Pequenos procedimentos",
  "ref": "Manual MSD — pequenos procedimentos cirúrgicos",
  "itens": [
   {
    "id": "p16",
    "titulo": "Drenagem de abscesso",
    "texto": "Realizada antissepsia, colocação de campos estéreis e anestesia local. Realizada incisão sobre região de abscesso em \u003clocal>, com drenagem de conteúdo purulento, desfazimento de loculações e irrigação com SF 0,9%. Coleta de material para cultura: \u003cpreencher>. Cavidade mantida aberta, com curativo local. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p17",
    "titulo": "Sutura de ferimento",
    "texto": "Realizada avaliação de ferimento em \u003clocal>, medindo aproximadamente \u003cpreencher> cm, com exploração e avaliação das estruturas adjacentes. Realizadas antissepsia, anestesia local e irrigação com SF 0,9%. Realizada sutura com fio \u003cpreencher>, através de \u003cpreencher> pontos. Hemostasia e curativo local. Avaliada profilaxia antitetânica. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p18",
    "titulo": "Desbridamento cirúrgico",
    "texto": "Realizada antissepsia e anestesia \u003cpreencher>. Procedido desbridamento de ferida em \u003clocal>, com retirada de tecidos desvitalizados até o plano \u003cpreencher>. Área desbridada de aproximadamente \u003cpreencher> cm². Realizadas irrigação com SF 0,9%, hemostasia e curativo com \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p19",
    "titulo": "Drenagem de seroma",
    "texto": "Realizada antissepsia local e punção de coleção serosa em \u003clocal>, com aspiração de aproximadamente \u003cpreencher> mL de conteúdo de aspecto \u003cpreencher>. Realizado curativo local. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p20",
    "titulo": "Drenagem de hematoma",
    "texto": "Realizada antissepsia e anestesia local. Realizada abertura de ferida em \u003clocal>, com evacuação de hematoma e retirada de coágulos. Procedidas revisão da hemostasia, irrigação com SF 0,9% e realização de curativo local. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p21",
    "titulo": "Retirada de pontos",
    "texto": "Ferida operatória em \u003clocal>, apresentando \u003caspecto>. Realizada antissepsia local e retirada \u003cparcial/total> dos pontos de sutura. Realizado curativo, conforme necessidade. Orientados cuidados locais. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p22",
    "titulo": "Biópsia de lesão cutânea",
    "texto": "Realizada antissepsia, colocação de campos estéreis e anestesia local. Realizada biópsia \u003cincisional/excisional/punch> de lesão localizada em \u003clocal>. Material acondicionado em recipiente apropriado e encaminhado para exame anatomopatológico. Realizadas hemostasia, síntese quando indicada e curativo local. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p25",
    "titulo": "Retirada de corpo estranho superficial",
    "rascunho": true,
    "texto": "Realizada antissepsia, colocação de campos estéreis e anestesia local com lidocaína. Realizada \u003cincisão/exploração> em \u003clocal>, com retirada de corpo estranho \u003ctipo>, \u003cíntegro/fragmentado>. Realizadas irrigação com SF 0,9%, revisão da ferida e hemostasia. Síntese: \u003cpreencher>. Curativo local. Profilaxia antitetânica: \u003cpreencher>. Controle de imagem: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p26",
    "titulo": "Exérese de lipoma",
    "rascunho": true,
    "texto": "Realizada antissepsia, colocação de campos estéreis e anestesia local com lidocaína. Realizada incisão sobre nódulo subcutâneo em \u003clocal>, medindo aproximadamente \u003cpreencher> cm, seguida de dissecção e exérese da lesão, cápsula \u003cíntegra/rota>. Realizadas hemostasia, síntese por planos com fio \u003cpreencher> e curativo local. Encaminhamento para exame anatomopatológico: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p27",
    "titulo": "Exérese de cisto epidérmico",
    "rascunho": true,
    "texto": "Realizada antissepsia, colocação de campos estéreis e anestesia local com lidocaína. Realizada incisão \u003celíptica/linear> sobre lesão cística em \u003clocal>, medindo aproximadamente \u003cpreencher> cm, seguida de dissecção e exérese do cisto, cápsula \u003cíntegra/rota>. Realizadas irrigação com SF 0,9%, hemostasia, síntese com fio \u003cpreencher> e curativo local. Encaminhamento para exame anatomopatológico: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p28",
    "titulo": "Cantoplastia",
    "rascunho": true,
    "texto": "Realizada antissepsia, colocação de campos estéreis e bloqueio digital com \u003canestésico> em \u003cdedo> do pé \u003cdireito/esquerdo>. Garrote: \u003cnão utilizado/utilizado e retirado>. Realizada ressecção da borda ungueal \u003cmedial/lateral>. Tecido de granulação: \u003cpreencher>. Matriz ungueal: \u003cpreencher>. Realizadas hemostasia e curativo local. Perfusão do dedo ao final: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   }
  ]
 },
 {
  "id": "feridas",
  "nome": "Feridas e ostomias",
  "ref": "rascunhos a revisar",
  "itens": [
   {
    "id": "p29",
    "titulo": "Curativo a vácuo",
    "rascunho": true,
    "texto": "Ferida em \u003clocal>, medindo aproximadamente \u003cpreencher> cm, com leito de aspecto \u003caspecto>. Realizada limpeza com SF 0,9%, \u003ccom/sem> desbridamento. Aplicado curativo a vácuo com \u003cespuma/gaze>, \u003cnúmero> peça(s), vedado com película adesiva, com pressão de \u003cpreencher> mmHg, modo \u003ccontínuo/intermitente>. Vedação e funcionamento: \u003cpreencher>. Próxima troca: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p30",
    "titulo": "Troca de curativo complexo",
    "rascunho": true,
    "texto": "Ferida em \u003clocal>, medindo aproximadamente \u003cpreencher> cm. Retirado curativo anterior, com exsudato \u003caspecto>. Realizada limpeza com SF 0,9%. Leito: \u003cpreencher>. Bordas e pele ao redor: \u003cpreencher>. Sinais de infecção: \u003cpresentes/ausentes>. Aplicados cobertura \u003cpreencher> e curativo secundário. Analgesia: \u003cpreencher>. Próxima troca: \u003cpreencher>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p31",
    "titulo": "Revisão de ferida operatória",
    "rascunho": true,
    "texto": "Realizada revisão de ferida operatória em \u003clocal>. Aspecto: \u003caspecto>. Secreção: \u003cpreencher>. Deiscência: \u003cpresente/ausente>. Procedimento realizado: \u003climpeza/abertura de pontos/drenagem/ressutura>. Coleta de material para cultura: \u003cpreencher>. Curativo: \u003cpreencher>. Conduta: \u003cconduta>. Intercorrências: \u003cpreencher>."
   },
   {
    "id": "p32",
    "titulo": "Avaliação de ostomia",
    "rascunho": true,
    "texto": "\u003cColostomia/ileostomia/outra> em \u003clocal>. Estoma de coloração \u003cpreencher>, \u003cprotruso/plano/retraído>. Efluente de aspecto \u003caspecto>, com débito de \u003cpreencher> mL nas últimas 24 horas. Pele periestomal: \u003cpreencher>. Complicações: \u003cpreencher>. Troca da bolsa coletora: \u003cpreencher>. Conduta: \u003cconduta>."
   },
   {
    "id": "p33",
    "titulo": "Avaliação de fístula enterocutânea",
    "rascunho": true,
    "texto": "Fístula enterocutânea em \u003clocal>, com débito de \u003cpreencher> mL nas últimas 24 horas, de aspecto \u003caspecto>. Pele ao redor: \u003cpreencher>. Sinais de infecção: \u003cpresentes/ausentes>. Sistema coletor e proteção da pele: \u003cpreencher>. Suporte nutricional: \u003cpreencher>. Reposição hidroeletrolítica: \u003cpreencher>. Conduta: \u003cconduta>."
   }
  ]
 }
];
const TODOS = CATEGORIAS.flatMap((c) => c.itens.map((i) => ({ ...i, cat: c, materiais: materiaisDoProcedimento(i.id) })));

let busca = '';

function gerarTexto(proc, p) {
  const agora = new Date();
  const hora = agora.toTimeString().slice(0, 5);
  return [
    `PROCEDIMENTO: ${proc.titulo.toUpperCase()} - ${fmtData(app.hoje())} ${hora}`,
    ...(p.avulso ? [] : [`Paciente: ${p.nome || '<nome>'} - Leito ${p.leito || '<leito>'}`]),
    '',
    proc.texto,
    '',
    ASSINATURA,
  ].join('\n');
}

function combinaBusca(item, qq) {
  if (!qq) return true;
  if (normalizar(item.titulo).includes(qq)) return true;
  return (materiaisDoProcedimento(item.id) || []).some(
    (g) => normalizar(g.grupo || '').includes(qq) || (g.itens || []).some((nome) => normalizar(nome).includes(qq)),
  );
}

function blocoPedido(proc, p) {
  const texto = textoPedidoMaterial(proc, p);
  if (!texto) return null;
  return h(
    'div',
    { class: 'pedido-material', id: 'pedido-material' },
    h(
      'div',
      { class: 'pedido-topo' },
      h('h3', null, 'Pedido de material'),
      botao('Copiar pedido', {
        icone: 'copiar',
        classe: 'pequeno primario',
        onClick: () => copiar(textoPedidoMaterial(proc, p), { aviso: 'Pedido de material copiado' }),
      }),
    ),
    proc.materiais.map((g) =>
      h(
        'div',
        { class: 'pedido-grupo' },
        h(
          'div',
          { class: 'pedido-grupo-topo' },
          g.grupo ? h('strong', null, g.grupo) : h('strong', null, 'Material'),
          botao('Copiar pedido', {
            icone: 'copiar',
            classe: 'pequeno',
            onClick: () => copiar(textoPedidoGrupo(proc, g, p), { aviso: `${g.grupo || 'Material'} copiado` }),
          }),
        ),
        h(
          'ul',
          null,
          (g.itens || []).map((item) => h('li', null, item)),
        ),
      ),
    ),
  );
}

export function renderProcedimentos(alvo, p) {
  if (!p.procedimentos || typeof p.procedimentos !== 'object') p.procedimentos = { atual: null, textos: {} };
  const st = p.procedimentos;
  st.textos ||= {};
  const proc = TODOS.find((x) => x.id === st.atual) || null;

  /* ---------- lista ---------- */
  const q = normalizar(busca);
  const listaHost = h('div', { class: 'proc-lista' });
  const desenharLista = () => {
    const qq = normalizar(busca);
    listaHost.replaceChildren(
      ...CATEGORIAS.map((c) => {
        const itens = c.itens.filter((i) => combinaBusca(i, qq));
        if (!itens.length) return null;
        return h(
          'details',
          { class: 'proc-cat', open: Boolean(qq) || c.itens.some((i) => i.id === st.atual) },
          h('summary', { title: `Referência: ${c.ref}` }, h('span', null, c.nome), h('span', { class: 'n' }, String(itens.length))),
          itens.map((i) =>
            h(
              'button',
              {
                type: 'button',
                class: 'proc-item',
                'aria-pressed': String(i.id === st.atual),
                onclick: () => {
                  st.atual = i.id;
                  app.salvar();
                  app.render();
                },
              },
              i.titulo,
              materiaisDoProcedimento(i.id)?.length ? h('span', { class: 'proc-material' }, 'material') : null,
              i.rascunho ? h('span', { class: 'proc-rascunho' }, 'rascunho') : null,
            ),
          ),
        );
      }).filter(Boolean),
    );
  };
  const inpBusca = h('input', { type: 'search', class: 'entrada', placeholder: 'Buscar procedimento…', value: busca, id: 'busca-procedimento' });
  inpBusca.addEventListener('input', () => {
    busca = inpBusca.value;
    desenharLista();
  });
  desenharLista();

  const cardLista = h('section', { class: 'card pilha' }, h('h2', null, 'Procedimentos'), inpBusca, listaHost);

  /* ---------- texto ---------- */
  let cardTexto;
  if (!proc) {
    cardTexto = h('section', { class: 'card vazio' }, h('p', null, 'Escolha um procedimento à esquerda.'));
  } else {
    const texto = h('textarea', { class: 'saida', id: 'texto-procedimento', spellcheck: 'false', 'aria-label': proc.titulo });
    // Só guarda o que foi editado: texto não mexido sai sempre com a data, a hora e o leito de agora.
    texto.value = st.textos[proc.id] || gerarTexto(proc, p);
    const contador = h('span', { class: 'etiqueta ambar', 'aria-live': 'polite' });
    const atualizar = () => {
      const n = contarPlaceholders(texto.value);
      contador.textContent = n ? `${n} campo(s) a completar` : 'Completo';
      contador.className = `etiqueta ${n ? 'ambar' : 'verde'}`;
    };
    texto.addEventListener('input', () => {
      st.textos[proc.id] = texto.value;
      atualizar();
      app.salvar();
    });
    atualizar();
    const proximo = () => {
      const pos = proximoPlaceholder(texto.value, texto.selectionEnd || 0);
      if (!pos) return toast('Nenhum campo < > pendente.');
      texto.focus();
      texto.setSelectionRange(pos.inicio, pos.fim);
    };
    texto.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey && contarPlaceholders(texto.value)) {
        e.preventDefault();
        proximo();
      }
    });
    const salvarHist = () =>
      adicionarHistorico(app.estado, { pacienteId: p.id, pacienteNome: p.nome, tipo: 'procedimento', titulo: proc.titulo, texto: texto.value, dia: app.hoje() });
    const avisoPendente = () => contarPlaceholders(texto.value) && toast('Atenção: ainda há campos < > a completar.', 'erro', 3500);
    cardTexto = h(
      'section',
      { class: 'card' },
      h('header', null, h('h2', null, proc.titulo), contador),
      h(
        'div',
        { class: 'acoes', style: { marginBottom: '0.6rem' } },
        botao('Próximo campo', { icone: 'proximo', classe: 'pequeno', onClick: proximo, titulo: 'Também com a tecla Tab dentro do texto' }),
        botao('Copiar e salvar', {
          icone: 'copiar',
          classe: 'pequeno primario',
          onClick: async () => {
            avisoPendente();
            await copiar(texto.value, { aviso: `${proc.titulo} copiado e salvo` });
            salvarHist();
            app.salvar();
          },
        }),
        botao('Copiar', { icone: 'copiar', classe: 'pequeno', onClick: () => copiar(texto.value, { aviso: `${proc.titulo} copiado` }) }),
        menuMais([
          botao('Salvar no histórico', {
            icone: 'salvar',
            classe: 'pequeno',
            onClick: () => {
              avisoPendente();
              salvarHist();
              app.salvar();
              toast('Salvo no histórico.');
            },
          }),
          botao('Recomeçar o texto (data e hora de agora)', {
            icone: 'repetir',
            classe: 'pequeno',
            onClick: () => {
              texto.value = gerarTexto(proc, p);
              texto.dispatchEvent(new Event('input'));
              delete st.textos[proc.id];
            },
          }),
          botao('Imprimir', { icone: 'imprimir', classe: 'pequeno', onClick: () => imprimir(proc.titulo, texto.value) }),
        ]),
      ),
      blocoPedido(proc, p),
      proc.materiais?.length ? h('h3', { class: 'proc-evolucao-titulo' }, 'Evolução') : null,
      proc.rascunho ? h('p', { class: 'dica' }, 'Rascunho: este modelo ainda não foi revisado. Confira o texto antes de usar.') : null,
      texto,
    );
    setTimeout(() => autoAltura(texto), 0);
  }

  anexar(alvo, [h('div', { class: 'grade-2 grade-modelos' }, cardLista, cardTexto)]);
}
