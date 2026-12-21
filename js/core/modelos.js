import { ASSINATURA, MEDICO, enderecoLocal } from './config.js';
import { ehAntibioticoTerapeutico } from './prescricao.js';
import { fmtData, fmtHora, hojeISO, idadeSexo, linhas, num, paraTasy, ph, textoAlergias, textoDPO } from './util.js';

const LINHA_ASSINATURA = '__________________________________';

function cefazolinaPeloPeso(p) {
  const peso = num(String(p.peso ?? '').replace(/\s*kg$/i, ''));
  if (!Number.isFinite(peso)) return 'Cefazolina <2 g EV na indução se < 120 kg; 3 g se ≥ 120 kg (peso não informado)>; repique 4/4h.';
  return `Cefazolina ${peso >= 120 ? '3 g' : '2 g'} EV na indução anestésica (peso ${peso} kg); repique 4/4h.`;
}

function usoContinuo(p) {
  const l = linhas(p.prescricao?.usoContinuo);
  return l.length ? l.join('; ') : '<medicações em uso>';
}

function cabecalhoPaciente(p) {
  const partes = [`Paciente: ${ph(p.nome, 'nome')}`];
  const is = idadeSexo(p);
  partes.push(is || '<idade, sexo>');
  partes.push(`Leito ${ph(p.leito, 'x')}`);
  return partes.join(' - ');
}

function admissao(p, { hoje }) {
  return [
    `ADMISSÃO E PRÉ-OPERATÓRIO - CIRURGIA GERAL - ${fmtData(hoje)}`,
    cabecalhoPaciente(p),
    `Peso: ${p.peso ? `${String(p.peso).replace(/\s*kg$/i, '')} kg` : '<peso> kg'}`,
    '',
    'QP: <queixa principal>',
    'HDA: <história da doença atual>',
    `HPP: ${ph(p.comorbidades, 'comorbidades')}`,
    `MEDICAÇÕES EM USO: ${usoContinuo(p)}`,
    `ALERGIAS: ${textoAlergias(p.alergias)}`,
    '',
    'EXAME FÍSICO: <exame físico>',
    '',
    `HD: ${ph(p.diagnostico, 'diagnóstico')}`,
    `CIRURGIA PROPOSTA: ${ph(p.cirurgia, 'cirurgia')}`,
    '',
    'RISCO CIRÚRGICO',
    'ASA: <ASA>',
    'CAPRINI: <pontuação Caprini>',
    'APFEL: <pontuação Apfel>',
    '',
    'PREPARO',
    'Jejum: <jejum desde>',
    'Termo de consentimento: <assinado / pendente>',
    `Profilaxia antibiótica: ${cefazolinaPeloPeso(p)}`,
    'Profilaxia de TEV: conforme Caprini.',
    '',
    'CONDUTA: <conduta>',
    '',
    ASSINATURA,
  ].join('\n');
}

function descricaoCirurgica(p, { hoje }) {
  return [
    `DESCRIÇÃO CIRÚRGICA - ${fmtData(p.dataCirurgia || hoje)}`,
    cabecalhoPaciente(p),
    '',
    'EQUIPE',
    `Cirurgião: ${ASSINATURA}`,
    'Auxiliar(es): <auxiliar>',
    'Anestesista: <anestesista>',
    'Instrumentador(a): <instrumentador>',
    '',
    'ANESTESIA: <tipo de anestesia>',
    `DIAGNÓSTICO PRÉ-OPERATÓRIO: ${ph(p.diagnostico, 'diagnóstico pré-operatório')}`,
    'DIAGNÓSTICO PÓS-OPERATÓRIO: <diagnóstico pós-operatório>',
    `CIRURGIA REALIZADA: ${ph(p.cirurgia, 'cirurgia realizada')}`,
    '',
    'HORÁRIOS',
    'Início da anestesia: <hh:mm>',
    'Início da cirurgia: <hh:mm>',
    'Término da cirurgia: <hh:mm>',
    '',
    `PROFILAXIA ANTIBIÓTICA: ${cefazolinaPeloPeso(p)}`,
    '',
    'DESCRIÇÃO',
    '1. Paciente em decúbito dorsal, sob <tipo de anestesia>.',
    '2. Antissepsia e assepsia; colocação de campos estéreis.',
    '3. <incisão / acesso>.',
    '4. <inventário da cavidade>.',
    '5. <tempo principal da cirurgia>.',
    '6. <revisão da hemostasia>.',
    '7. <lavagem / drenagem, se houver>.',
    '8. <fechamento por planos>.',
    '9. Curativo oclusivo.',
    '',
    'ACHADOS: <achados intraoperatórios>',
    'PEÇA: <enviada para anatomopatológico / sem peça>',
    'SANGRAMENTO: <estimado> mL',
    'CONTAGEM DE COMPRESSAS E INSTRUMENTAIS: <conferida e correta>',
    'INTERCORRÊNCIAS: <intercorrências>',
    'DESTINO: <RPA / enfermaria / CTI>',
    '',
    ASSINATURA,
  ].join('\n');
}

function plantao(p, { hoje, agora }) {
  const dpo = textoDPO(p, hoje);
  return [
    `EVOLUÇÃO DE PLANTÃO / INTERCORRÊNCIA - CIRURGIA GERAL - ${fmtData(hoje)} ${fmtHora(agora)}`,
    [ph(p.nome, 'nome'), `Leito ${ph(p.leito, 'x')}`, dpo || ph(p.diagnostico, 'diagnóstico')].join(' - '),
    `ALERGIAS: ${textoAlergias(p.alergias)}`,
    '',
    'Chamado por: <quem chamou>',
    'Motivo: <motivo do chamado>',
    'Avaliação: <achados>',
    'SSVV: PA <PA> mmHg, FC <FC> bpm, FR <FR> irpm, Tax <Tax> °C, SatO2 <SatO2>%.',
    'Conduta: <conduta>',
    'Reavaliação: <horário / plano>',
    '',
    ASSINATURA,
  ].join('\n');
}

function resumoAlta(p, { hoje }) {
  const rx = p.prescricao;
  return [
    'RESUMO DE ALTA - CIRURGIA GERAL',
    cabecalhoPaciente(p),
    `Data da internação: ${p.dataInternacao ? fmtData(p.dataInternacao) : '<data da internação>'}`,
    `Data da alta: ${fmtData(hoje)}`,
    '',
    `DIAGNÓSTICO: ${ph(p.diagnostico, 'diagnóstico')}`,
    `CIRURGIA REALIZADA: ${ph(p.cirurgia, 'cirurgia')}${p.dataCirurgia ? ` em ${fmtData(p.dataCirurgia)}` : ''}`,
    `COMORBIDADES: ${ph(p.comorbidades, 'comorbidades')}`,
    `ALERGIAS: ${textoAlergias(p.alergias)}`,
    `MEDICAÇÕES DE USO CONTÍNUO: ${linhas(rx?.usoContinuo).join('; ') || '<medicações de uso contínuo>'}`,
    '',
    'EVOLUÇÃO: <resumo da evolução na internação>',
    'CONDIÇÕES NA ALTA: <condições na alta>',
    'PRESCRIÇÃO DE ALTA: <medicações da receita>',
    '',
    'ORIENTAÇÕES',
    '- Dieta: <orientação de dieta>',
    '- Atividade: evitar esforço físico por <n> dias',
    '- Curativo: manter a ferida limpa e seca; lavar com água e sabão no banho',
    '- Retirada dos pontos: <data / dia de pós-operatório>',
    `- Retorno: com ${MEDICO.nome} em <n> dias`,
    '',
    'SINAIS DE ALARME (procurar a emergência do HPJM)',
    '- Febre (Tax ≥ 38 °C)',
    '- Dor abdominal forte ou que piora',
    '- Vômitos persistentes ou barriga muito distendida',
    '- Vermelhidão, calor, secreção ou abertura da ferida operatória',
    '- Falta de ar, dor ou inchaço nas pernas',
    '- Sangramento',
    '',
    ASSINATURA,
  ].join('\n');
}

function receitaSimples(p, { hoje, local }) {
  return [
    'RECEITUÁRIO',
    '',
    `Paciente: ${ph(p.nome, 'nome')}`,
    '',
    'USO <ORAL>:',
    '',
    '1- <medicamento e concentração> ------------------ <quantidade>',
    '<posologia>',
    '',
    `${MEDICO.cidade}, ${fmtData(hoje)}`,
    '',
    LINHA_ASSINATURA,
    ASSINATURA,
    '',
    enderecoLocal(local),
  ].join('\n');
}

/** Texto exato pedido pelo médico; só os campos entre < > são preenchidos. */
function altaApendicectomia(p, { hoje, local }) {
  return [
    'RECEITUARIO',
    '',
    `Paciente: ${ph(p.nome, 'nome')}`,
    '',
    'USO ORAL:',
    '',
    '1- Dipirona 1 g ------------------------- 1 cx',
    'Tomar 01 cp de 6/6h, se dor.',
    '',
    '2- Ondansetrona 8 mg -------------------- 1 cx',
    'Tomar 01 cp de 8/8h, se náuseas ou vômitos.',
    '',
    '3- Clavulin 875/125 mg ------------------ 1 cx',
    'Tomar 01 cp de 12/12h, por 10 dias.',
    '',
    '# Orientações:',
    '-- Retirar os pontos a partir do 10º dia de pós-operatório;',
    `-- Retorno com ${MEDICO.nome} em 30 dias ou antes, em caso de complicações;`,
    '-- Retornar à emergência do HPJM em caso de alterações do quadro geral.',
    '',
    `Manhumirim, ${fmtData(hoje)}`,
    '',
    LINHA_ASSINATURA,
    'Dr. Daniel Rust Elias - CRM 93656/MG',
    '',
    enderecoLocal(local),
  ].join('\n');
}

function altaLaparotomia(p, { hoje, local }) {
  return [
    'RECEITUARIO',
    '',
    `Paciente: ${ph(p.nome, 'nome')}`,
    '',
    'USO ORAL:',
    '',
    '1- Dipirona 1 g ------------------------- 1 cx',
    'Tomar 01 cp de 6/6h, se dor.',
    '',
    '2- Ondansetrona 8 mg -------------------- 1 cx',
    'Tomar 01 cp de 8/8h, se náuseas ou vômitos.',
    '',
    '3- Clavulin 875/125 mg ------------------ 1 cx',
    'Tomar 01 cp de 12/12h, por 5 dias',
    '',
    '# Orientações:',
    '-- Retirar os pontos a partir do 15º dia de pós-operatório no ESF local.',
    '-- Lavar bem a ferida com água e sabão, secar bem e realizar curativo.',
    '-- Evitar esforço físico intenso por no mínimo 60 dias.',
    '-- Retornar à emergência do HPJM em caso de alterações do quadro geral.',
    '',
    `Manhumirim, ${fmtData(hoje)}`,
  ].join('\n');
}

function controleEspecial(p, { hoje, local }) {
  const via = (n, destino) => [
    `RECEITUÁRIO DE CONTROLE ESPECIAL - ${n}ª VIA (${destino})`,
    '',
    'IDENTIFICAÇÃO DO EMITENTE',
    `Nome: ${MEDICO.nome}`,
    `CRM: 93656/MG`,
    `Endereço: ${enderecoLocal(local).split('\n').slice(1).join(' - ') || '<endereço>'}`,
    'Cidade: Manhumirim - UF: MG',
    '',
    `Paciente: ${ph(p.nome, 'nome')}`,
    'Endereço do paciente: <endereço do paciente>',
    '',
    'PRESCRIÇÃO',
    '1- <medicamento e concentração> ------------------ <quantidade por extenso>',
    '<posologia>',
    '',
    `${MEDICO.cidade}, ${fmtData(hoje)}`,
    '',
    LINHA_ASSINATURA,
    ASSINATURA,
    '',
    'IDENTIFICAÇÃO DO COMPRADOR',
    'Nome: ______________________________',
    'RG: _______________ Órgão emissor: ______',
    'Endereço: ___________________________',
    'Cidade: ______________ UF: ____',
    'Telefone: ___________________',
    '',
    'IDENTIFICAÇÃO DO FORNECEDOR',
    'Assinatura do farmacêutico: ______________________',
    'Data: ____/____/______',
  ];
  return [...via(1, 'RETENÇÃO DA FARMÁCIA'), '', '------------------------------------------------------------', '', ...via(2, 'ORIENTAÇÃO AO PACIENTE')].join('\n');
}

export const MODELOS = [
  { id: 'admissao', titulo: 'Admissão e pré-operatório', gerar: admissao },
  { id: 'descricao', titulo: 'Descrição cirúrgica', gerar: descricaoCirurgica },
  { id: 'plantao', titulo: 'Evolução de plantão / intercorrência', gerar: plantao },
  { id: 'resumoAlta', titulo: 'Resumo de alta', gerar: resumoAlta },
  { id: 'receita', titulo: 'Receita simples do HPJM', gerar: receitaSimples },
  { id: 'altaApendicectomia', titulo: 'Alta - Apendicectomia convencional', gerar: altaApendicectomia },
  { id: 'altaLaparotomia', titulo: 'Alta - Laparotomia', gerar: altaLaparotomia },
  { id: 'controleEspecial', titulo: 'Receita de controle especial (2 vias)', gerar: controleEspecial },
];

export function gerarModelo(id, p, { hoje = hojeISO(), agora = new Date(), local = 'HP' } = {}) {
  const m = MODELOS.find((x) => x.id === id);
  if (!m) return '';
  return paraTasy(m.gerar(p, { hoje, agora, local }), { markdown: false });
}

/** Preenche marcadores {{campo}} em modelos personalizados do médico, sem inventar dados. */
export function aplicarCamposModelo(template, p = {}, { hoje = hojeISO(), agora = new Date(), local = 'HP' } = {}) {
  const dpo = textoDPO(p, hoje);
  const mapa = {
    nome: ph(p.nome, 'nome'),
    leito: ph(p.leito, 'x'),
    idade: ph(p.idade, 'idade'),
    sexo: ph(p.sexo, 'sexo'),
    peso: p.peso ? `${String(p.peso).replace(/\s*kg$/i, '')} kg` : '<peso> kg',
    diagnostico: ph(p.diagnostico, 'diagnóstico'),
    cirurgia: ph(p.cirurgia, 'cirurgia'),
    dpo: dpo || '<DPO>',
    alergias: textoAlergias(p.alergias),
    comorbidades: ph(p.comorbidades, 'comorbidades'),
    uso_continuo: usoContinuo(p),
    data: fmtData(hoje),
    hora: fmtHora(agora),
    local: enderecoLocal(local),
    medico: MEDICO.nome,
    crm: MEDICO.crm,
    assinatura: ASSINATURA,
  };
  const preenchido = String(template || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (orig, chave) => {
    const k = chave.toLowerCase();
    return k in mapa ? mapa[k] : orig;
  });
  return paraTasy(preenchido, { markdown: false });
}

/** Junta receita + orientações gerais e sinais de alarme para impressão em 1 clique na alta. */
export function textoReceitaEOrientacoes(textoReceita, p = {}, { hoje = hojeISO(), local = 'HP' } = {}) {
  const base = String(textoReceita || '').trim() || gerarModelo('receita', p, { hoje, local });
  if (/# Orientações:|SINAIS DE ALARME/i.test(base)) return paraTasy(base, { markdown: false });
  const orientacoes = [
    '',
    '============================================================',
    '',
    'ORIENTAÇÕES DE ALTA E SINAIS DE ALARME - CIRURGIA GERAL',
    `Paciente: ${ph(p.nome, 'nome')}`,
    `Cirurgia: ${ph(p.cirurgia, 'cirurgia')}${p.dataCirurgia ? ` (${fmtData(p.dataCirurgia)})` : ''}`,
    '',
    '- Manter a ferida operatória limpa e seca; lavar com água e sabão durante o banho.',
    '- Evitar esforço físico intenso e carregar peso por <n> dias.',
    '- Retirada dos pontos: <data / dia de pós-operatório>.',
    `- Retorno com ${MEDICO.nome} em <n> dias.`,
    '',
    'PROCURAR A EMERGÊNCIA DO HPJM SE:',
    '- Febre (Tax >= 38 °C) ou calafrios;',
    '- Dor abdominal intensa ou progressiva;',
    '- Vômitos persistentes ou distensão abdominal;',
    '- Vermelhidão, calor, secreção purulenta ou abertura da ferida;',
    '- Falta de ar, dor torácica ou inchaço/dor assimétrica nas pernas.',
    '',
    `${MEDICO.cidade}, ${fmtData(hoje)}`,
    ASSINATURA,
    enderecoLocal(local),
  ].join('\n');
  return paraTasy(`${base}\n${orientacoes}`, { markdown: false });
}

export const CIRURGIAS_ALTA = [
  { id: 'geral', rotulo: 'Geral (padrão)', repouso: '30 dias', pontos: '15 dias na ESF local', dieta: 'Dieta leve, progredir conforme tolerância', receita: '1- Analgésico conforme prescrição médica.' },
  { id: 'apendicectomia', rotulo: 'Apendicectomia', repouso: '30 dias', pontos: '10 a 15 dias na ESF local', dieta: 'Dieta leve, evitar alimentos gordurosos na primeira semana', receita: '1- Dipirona 1 g VO 6/6h se dor.\n2- Ondansetrona 8 mg VO 8/8h se náuseas/vômitos.\n3- Antibioticoterapia domiciliar: <conforme achado intraoperatório>.' },
  { id: 'colecistectomia', rotulo: 'Colecistectomia VLP', repouso: '15 a 30 dias', pontos: '10 a 15 dias na ESF local', dieta: 'Dieta hipolipídica (evitar frituras, gorduras e condimentos por 30 dias)', receita: '1- Dipirona 1 g VO 6/6h se dor.\n2- Ondansetrona 8 mg VO 8/8h se náuseas/vômitos.\n3- Simeticona 40 gotas VO 8/8h se gases.' },
  { id: 'hernioplastia', rotulo: 'Hernioplastia inguinal', repouso: '30 a 45 dias (não carregar peso)', pontos: '10 a 15 dias na ESF local', dieta: 'Dieta rica em fibras e boa hidratação (evitar constipação/esforço evacuatório)', receita: '1- Dipirona 1 g VO 6/6h se dor.\n2- Anti-inflamatório / analgésico adicional: <se indicado>.' },
  { id: 'laparotomia', rotulo: 'Laparotomia exploratória', repouso: '45 a 60 dias', pontos: '15 dias na ESF local (ou conforme retorno)', dieta: 'Dieta leve fracionada; manter boa hidratação', receita: '1- Analgesia e medicações domiciliares conforme receita anexa.' },
];

/** Prepara rascunho completo de Alta Hospitalar aproveitando todos os dados já registrados na internação. */
export function gerarRascunhoAlta(p = {}, estado = {}, { hoje = hojeISO(), local = 'HP', cirurgiaModelo = 'geral' } = {}) {
  const mod = CIRURGIAS_ALTA.find((c) => c.id === cirurgiaModelo) || CIRURGIAS_ALTA[0];
  const hist = (estado?.historico || [])
    .filter((h) => h.pacienteId === p.id && !(h.dia > hoje))
    .sort((a, b) => String(b.dia).localeCompare(String(a.dia)) || String(b.criadoEm).localeCompare(String(a.criadoEm)));
  const ultEv = hist.find((h) => h.tipo === 'evolucao');
  const dpo = textoDPO(p, hoje);
  const uso = linhas(p.prescricao?.usoContinuo);
  const atbs = (p.prescricao?.meds || [])
    .filter((m) => !m.suspensa && ehAntibioticoTerapeutico(m))
    .map((m) => m.nome);

  const resumoEv = ultEv?.texto
    ? ultEv.texto
        .split('\n')
        .filter((l) => l.trim() && !/^(EVOLUÇÃO|CHECAR|FALTANDO|Conduta:|Obs\.:)/.test(l.trim()) && !l.includes(p.nome || '___'))
        .slice(0, 8)
        .join(' ')
    : '<resumo da evolução na internação>';

  return paraTasy(
    [
      'RESUMO E ORIENTAÇÕES DE ALTA HOSPITALAR - CIRURGIA GERAL',
      enderecoLocal(local),
      '',
      `Paciente: ${ph(p.nome, 'nome')} | ${idadeSexo(p) || '<idade, sexo>'} | Leito ${ph(p.leito, 'x')}`,
      `Internação: ${p.dataInternacao ? fmtData(p.dataInternacao) : '<data da internação>'} | Alta: ${fmtData(hoje)}`,
      `DIAGNÓSTICO: ${ph(p.diagnostico, 'diagnóstico')}`,
      `PROCEDIMENTO REALIZADO: ${dpo || ph(p.cirurgia, 'procedimento')}`,
      `COMORBIDADES: ${ph(p.comorbidades, 'comorbidades')}`,
      `ALERGIAS: ${textoAlergias(p.alergias)}`,
      atbs.length ? `ANTIBIOTICOTERAPIA NA INTERNAÇÃO: ${atbs.join(', ')}` : null,
      '',
      'EVOLUÇÃO CLÍNICA E CONDIÇÕES DE ALTA:',
      resumoEv,
      'Condições de alta: <estável, afebril, aceitando dieta, diurese presente>',
      '',
      'PRESCRIÇÃO DOMICILIAR:',
      mod.receita,
      uso.length ? `Manter medicações de uso contínuo: ${uso.join('; ')}.` : null,
      '',
      'CUIDADOS COM A FERIDA E ORIENTAÇÕES PÓS-OPERATÓRIAS:',
      `- Dieta: ${mod.dieta}.`,
      '- Ferida operatória: lavar no banho com água e sabão, secar delicadamente com toalha limpa e manter limpa e seca.',
      `- Retirada dos pontos: em ${mod.pontos}.`,
      `- Atividade física: restrição de atividades físicas intensas e peso por, no mínimo, ${mod.repouso}.`,
      `- Retorno ambulatorial: com ${MEDICO.nome} em <15 a 30> dias (levar resultado de anatomopatológico/exames, se houver).`,
      '',
      'SINAIS DE ALARME (procurar emergência do HPJM imediatamente se):',
      '- Febre (Tax >= 38 °C) ou calafrios;',
      '- Dor intensa sem melhora com analgesia prescrita;',
      '- Náuseas/vômitos persistentes ou distensão abdominal;',
      '- Vermelhidão progressiva, calor local, saída de pus ou abertura dos pontos;',
      '- Falta de ar, dor no peito ou inchaço/dor assimétrica nas pernas.',
      '',
      `${MEDICO.cidade}, ${fmtData(hoje)}`,
      LINHA_ASSINATURA,
      ASSINATURA,
    ]
      .filter((x) => x !== null)
      .join('\n'),
    { markdown: false },
  );
}
