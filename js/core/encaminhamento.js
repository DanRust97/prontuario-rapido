import { ASSINATURA, MEDICO, enderecoLocal } from './config.js';
import { fmtData, hojeISO, idadeSexo, linhas, paraTasy, ph, textoAlergias, textoDPO } from './util.js';

/** As 55 especialidades médicas reconhecidas pelo CFM. */
export const ESPECIALIDADES_CFM = [
  'Acupuntura',
  'Alergia e Imunologia',
  'Anestesiologia',
  'Angiologia',
  'Cardiologia',
  'Cirurgia Cardiovascular',
  'Cirurgia da Mão',
  'Cirurgia de Cabeça e Pescoço',
  'Cirurgia do Aparelho Digestivo',
  'Cirurgia Geral',
  'Cirurgia Oncológica',
  'Cirurgia Pediátrica',
  'Cirurgia Plástica',
  'Cirurgia Torácica',
  'Cirurgia Vascular',
  'Clínica Médica',
  'Coloproctologia',
  'Dermatologia',
  'Endocrinologia e Metabologia',
  'Endoscopia',
  'Gastroenterologia',
  'Genética Médica',
  'Geriatria',
  'Ginecologia e Obstetrícia',
  'Hematologia e Hemoterapia',
  'Homeopatia',
  'Infectologia',
  'Mastologia',
  'Medicina de Emergência',
  'Medicina de Família e Comunidade',
  'Medicina do Trabalho',
  'Medicina de Tráfego',
  'Medicina Esportiva',
  'Medicina Física e Reabilitação',
  'Medicina Intensiva',
  'Medicina Legal e Perícia Médica',
  'Medicina Nuclear',
  'Medicina Preventiva e Social',
  'Nefrologia',
  'Neurocirurgia',
  'Neurologia',
  'Nutrologia',
  'Oftalmologia',
  'Oncologia Clínica',
  'Ortopedia e Traumatologia',
  'Otorrinolaringologia',
  'Patologia',
  'Patologia Clínica/Medicina Laboratorial',
  'Pediatria',
  'Pneumologia',
  'Psiquiatria',
  'Radiologia e Diagnóstico por Imagem',
  'Radioterapia',
  'Reumatologia',
  'Urologia',
];

export const OUTROS_SERVICOS = [
  'Fisioterapia',
  'Nutrição',
  'Psicologia',
  'Fonoaudiologia',
  'Estomaterapia',
  'Serviço Social',
  'Bucomaxilofacial',
  'UBS / Contrarreferência',
  'Outra',
];

export const TIPOS = ['Ambulatorial', 'Interconsulta hospitalar', 'Urgência', 'Transferência', 'Contrarreferência'];
export const PRIORIDADES = ['Eletivo', 'Prioritário', 'Urgente'];
export const OBJETIVOS = [
  'Avaliação e conduta',
  'Risco cirúrgico pré-operatório',
  'Parecer',
  'Acompanhamento conjunto',
  'Seguimento após alta',
  'Exame/procedimento',
];

export function objetivoPadrao(especialidade) {
  return especialidade === 'Cardiologia' ? 'Risco cirúrgico pré-operatório' : 'Avaliação e conduta';
}

export function encaminhamentoVazio() {
  return {
    modo: 'ambulatorial',
    especialidade: 'Cardiologia',
    outra: '',
    tipo: TIPOS[0],
    prioridade: PRIORIDADES[0],
    objetivo: objetivoPadrao('Cardiologia'),
    motivo: '',
    cid: '',
    exames: '',
    pedido: '',
    texto: '',
  };
}

export function nomeEspecialidade(enc) {
  if (enc.especialidade === 'Outra') return ph(enc.outra, 'especialidade / serviço');
  return enc.especialidade || '<especialidade>';
}

export function montarParecer(p, enc, { hoje = hojeISO(), local = 'HP' } = {}) {
  const dpo = textoDPO(p, hoje);
  const uso = linhas(p.prescricao?.usoContinuo);
  const out = [
    enderecoLocal(local),
    '',
    `SOLICITAÇÃO DE PARECER HOSPITALAR - ${nomeEspecialidade(enc).toUpperCase()}`,
    `Data: ${fmtData(hoje)} - Prioridade: ${String(enc.prioridade || 'Prioritário').toUpperCase()}`,
    '',
    `Paciente: ${ph(p.nome, 'nome')} | ${idadeSexo(p) || '<idade, sexo>'} | Leito ${ph(p.leito, 'x')}`,
    `Diagnóstico: ${ph(p.diagnostico, 'diagnóstico')}`,
  ];
  if (dpo) out.push(`Cirurgia / DPO: ${dpo}${p.dataCirurgia ? ` (${fmtData(p.dataCirurgia)})` : ''}`);
  out.push(
    `Comorbidades: ${ph(p.comorbidades, 'comorbidades')}`,
    `Alergias: ${textoAlergias(p.alergias)}`,
    `Em uso: ${uso.length ? uso.join('; ') : '<medicações em uso>'}`,
    '',
    `Quadro resumido / motivo do parecer: ${ph(enc.motivo, 'motivo')}`,
  );
  if ((enc.cid || '').trim()) out.push(`CID-10: ${enc.cid.trim().toUpperCase()}`);
  out.push(
    `Exames relevantes: ${ph(enc.exames, 'exames relevantes')}`,
    `Dúvida / solicitação pontual: ${ph(enc.pedido, 'pedido ao colega')}`,
    '',
    'Agradeço a avaliação conjunta e coloco-me à disposição.',
    '',
    `${MEDICO.cidade}, ${fmtData(hoje)}`,
    '',
    '__________________________________',
    ASSINATURA,
    MEDICO.especialidade,
  );
  return paraTasy(out.join('\n'), { markdown: false });
}

export function montarEncaminhamento(p, enc, { hoje = hojeISO(), local = 'HP' } = {}) {
  if (enc?.modo === 'parecer') return montarParecer(p, enc, { hoje, local });
  const dpo = textoDPO(p, hoje);
  const uso = linhas(p.prescricao?.usoContinuo);
  const ident = [ph(p.nome, 'nome'), idadeSexo(p) || '<idade, sexo>'];
  if ((p.leito || '').trim()) ident.push(`leito ${p.leito.trim()}`);
  const out = [
    enderecoLocal(local),
    '',
    `ENCAMINHAMENTO - ${String(enc.tipo || '<tipo>').toUpperCase()}`,
    `Data: ${fmtData(hoje)} - Prioridade: ${String(enc.prioridade || '<prioridade>').toUpperCase()}`,
    '',
    `Ao(À) colega de ${nomeEspecialidade(enc)}`,
    '',
    'Prezado(a) colega,',
    '',
    `Encaminho o(a) paciente ${ident.join(', ')}.`,
    `Diagnóstico: ${ph(p.diagnostico, 'diagnóstico')}`,
  ];
  if (dpo) out.push(`Cirurgia: ${dpo}${p.dataCirurgia ? ` (realizada em ${fmtData(p.dataCirurgia)})` : ''}`);
  out.push(
    `Comorbidades: ${ph(p.comorbidades, 'comorbidades')}`,
    `Alergias: ${textoAlergias(p.alergias)}`,
    `Uso contínuo: ${uso.length ? uso.join('; ') : '<medicações de uso contínuo>'}`,
    '',
    `Motivo do encaminhamento: ${ph(enc.motivo, 'motivo')}`,
  );
  if ((enc.cid || '').trim()) out.push(`CID-10: ${enc.cid.trim().toUpperCase()}`);
  out.push(
    `Exames relevantes: ${ph(enc.exames, 'exames relevantes')}`,
    `Objetivo: ${enc.objetivo || '<objetivo>'}`,
    `Solicitação: ${ph(enc.pedido, 'pedido ao colega')}`,
    '',
    'Agradeço a atenção e coloco-me à disposição.',
    '',
    `${MEDICO.cidade}, ${fmtData(hoje)}`,
    '',
    '__________________________________',
    ASSINATURA,
    MEDICO.especialidade,
  );
  return paraTasy(out.join('\n'), { markdown: false });
}
