/** Pedidos de material dos procedimentos. Só entram listas já conferidas pelo médico. */

const MATERIAIS = {
  p01: [
    {
      grupo: 'Drenagem',
      itens: [
        "Dreno de tórax 28 com sistema fechado em selo d'água",
        'Frasco para drenagem',
        'Kit central sem o cateter',
        'Lâmina 23',
        'Prolene 0',
        'Lidocaína 2% sem vasoconstritor',
      ],
    },
    {
      grupo: 'Preparo',
      itens: ['Bandeja de intracath', 'Campo de ferro', 'Clorexidina', 'Avental estéril'],
    },
  ],
  p05: [
    {
      grupo: 'Material',
      itens: [
        'Luva cirúrgica 8: uma para o cirurgião e a sua',
        'Lâmina 23',
        'Seringa descartável 20 mL luer, sem agulha',
        'Lidocaína 2% sem vasoconstritor',
        'Agulha 25 x 0,7 com dispositivo de segurança',
        'Sonda gástrica 16',
        'Cânula traqueal 8 e 9 (escolhe na hora qual quer)',
        'Kit cateter duplo lúmen 7F, sem o cateter',
      ],
    },
    {
      grupo: 'Se o cirurgião orientar',
      itens: ['Caneta de cautério e placa'],
    },
  ],
  p08: [
    {
      grupo: 'Equipe',
      itens: ['Avental / capote', 'Bandeja de intracath', 'Campo de ferro / auxiliar', 'Clorexidina alcoólica e degermante'],
    },
    {
      grupo: 'Sistema',
      itens: [
        'Kit cateter duplo lúmen 7F',
        'Soro fisiológico 100 mL',
        'Lidocaína 2% sem vasoconstritor',
        'Agulha com dispositivo de segurança 25 x 0,7',
        'Equipo comum',
      ],
    },
  ],
  p12: [
    {
      grupo: 'Punção',
      itens: [
        'Seringa de 20 mL com bico',
        'Lidocaína 2% sem vasoconstritor',
        'Agulha 25 x 0,7 com dispositivo de segurança',
        'Agulha de aspiração romba',
        'Jelco 14 (cateter venoso 14): pedir 2',
        'Luvas estéreis',
      ],
    },
    {
      grupo: 'Drenagem e coleta',
      itens: ['Equipo macro comum: 2', 'Frasco de 5 L', '2 potes de urina 50 mL estéreis'],
    },
  ],
};

export function materiaisDoProcedimento(id) {
  return MATERIAIS[id] || null;
}

function cabecalhoPedido(proc, p) {
  const out = [`PEDIDO DE MATERIAL - ${String(proc.titulo || '').toUpperCase()}`];
  if (!p.avulso) out.push(`Paciente: ${p.nome || '<nome>'} - Leito ${p.leito || '<leito>'}`);
  return out;
}

function linhasGrupo(grupo) {
  const out = [];
  if (grupo?.grupo) out.push(String(grupo.grupo).toUpperCase());
  for (const item of grupo?.itens || []) out.push(`- ${item}`);
  return out;
}

/** Texto de um grupo do pedido, pronto para copiar. Sem itens, devolve vazio. */
export function textoPedidoGrupo(proc, grupo, p = {}) {
  if (!grupo?.itens?.length) return '';
  return [...cabecalhoPedido(proc, p), '', ...linhasGrupo(grupo)].join('\n').trim();
}

/** Texto do pedido de material, pronto para copiar. Sem lista, devolve vazio. */
export function textoPedidoMaterial(proc, p = {}) {
  const grupos = Array.isArray(proc?.materiais) ? proc.materiais : materiaisDoProcedimento(proc?.id);
  if (!grupos?.length) return '';
  const out = cabecalhoPedido(proc, p);
  out.push('');
  for (const g of grupos) {
    out.push(...linhasGrupo(g));
    out.push('');
  }
  return out.join('\n').trim();
}
