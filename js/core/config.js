export const MEDICO = {
  nome: 'Dr. Daniel Rust Elias',
  crm: 'CRM 93656/MG',
  especialidade: 'Cirurgia Geral',
  cidade: 'Manhumirim',
};

export const ASSINATURA = `${MEDICO.nome} - ${MEDICO.crm}`;

export const LOCAIS = {
  HP: {
    sigla: 'HP',
    nome: 'HOSPITAL PADRE JÚLIO MARIA (HPJM)',
    curto: 'Hospital Padre Júlio Maria',
    linhas: [
      'HOSPITAL PADRE JÚLIO MARIA (HPJM)',
      'Rua Maria Olinda, nº 132, Centro, Manhumirim-MG',
      'Tel (33) 3341-1569',
    ],
  },
  RJ: {
    sigla: 'RJ',
    nome: 'CONSULTÓRIO',
    curto: 'Consultório (Rua José Costa)',
    linhas: ['CONSULTÓRIO', 'Rua José Costa, nº 228, sala 1, Manhumirim-MG'],
  },
};

export function enderecoLocal(sigla) {
  return (LOCAIS[sigla] || LOCAIS.HP).linhas.join('\n');
}

export const LIXEIRA_DIAS = 10;
export const ZOOM = { min: 70, max: 150, passo: 10, padrao: 100 };

export const MODELO_IA_PADRAO = 'gemini-4-hydrogen';

export const MODELOS_IA = [
  { id: 'gemini-4-hydrogen', rotulo: 'Gemini 4 Hydrogen (padrão — rápido)' },
  { id: 'gemini-4-neon', rotulo: 'Gemini 4 Neon (equilibrado)' },
  { id: 'gemini-4-carbon', rotulo: 'Gemini 4 Carbon (mais profundo)' },
  { id: 'gemini-3.8-flash', rotulo: 'Gemini 3.8 Flash (econômico)' },
];
