import { escolhasPadrao, montarEvolucao, rascunhoEvolucao } from './evolucao.js';
import { prescricaoPos, prescricaoPre } from './prescricao.js';
import { adicionarHistorico, novoPaciente } from './store.js';
import { hojeISO, somarDias, uid } from './util.js';

/**
 * Pacientes de teste FICTÍCIOS (nunca dados reais), para o app abrir demonstrável.
 * Datas relativas ao dia em que o app é aberto pela primeira vez.
 */
export function semear(estado, agora = new Date()) {
  const hoje = hojeISO(agora);
  const ontem = somarDias(hoje, -1);

  const alfa = novoPaciente(
    {
      nome: 'Paciente Teste Alfa (fictício)',
      leito: '204',
      idade: '34',
      sexo: 'F',
      peso: '68',
      diagnostico: 'Apendicite aguda',
      cirurgia: 'Apendicectomia convencional',
      dataCirurgia: ontem,
      alergias: 'Dipirona',
      comorbidades: 'Nega',
      altaPrevista: somarDias(hoje, 1),
      pendencias: [
        { id: uid(), texto: 'Hemograma de controle', feita: false },
        { id: uid(), texto: 'Resultado do anatomopatológico', feita: false },
      ],
      resumo: {
        texto:
          'Paciente feminina, 34 anos, 68 kg. Dor em FID há 2 dias. HD: apendicite aguda. Submetida a apendicectomia convencional. Alergia a dipirona. Nega comorbidades. Leucócitos 14.500. Cefazolina na indução.',
        organizado: '',
      },
    },
    agora,
  );
  alfa.prescricao = prescricaoPos();
  alfa.prescricao.usoContinuo = '';

  const beta = novoPaciente(
    {
      nome: 'Paciente Teste Beta (fictício)',
      leito: '112',
      idade: '58',
      sexo: 'M',
      peso: '92',
      diagnostico: 'Colelitíase sintomática',
      cirurgia: 'Colecistectomia videolaparoscópica (programada)',
      dataCirurgia: '',
      alergias: 'Nega',
      comorbidades: 'HAS, DM2',
      altaPrevista: '',
      pendencias: [{ id: uid(), texto: 'Risco cirúrgico com a Cardiologia', feita: false }],
    },
    agora,
  );
  beta.prescricao = prescricaoPre();
  beta.prescricao.usoContinuo = 'Losartana 50 mg VO 12/12h\nMetformina 850 mg VO 12/12h';

  estado.pacientes.push(alfa, beta);

  const evOntem = { ...rascunhoEvolucao(ontem, alfa), escolhas: { ...escolhasPadrao(), alimentacao: 'zero', deambulacao: 'nao' }, conduta: 'Manter analgesia. Progredir dieta amanhã.' };
  adicionarHistorico(
    estado,
    {
      pacienteId: alfa.id,
      pacienteNome: alfa.nome,
      tipo: 'evolucao',
      titulo: 'Evolução',
      dia: ontem,
      texto: montarEvolucao(alfa, evOntem, { hoje: ontem }),
      meta: { escolhas: evOntem.escolhas, incluirExame: true },
    },
    new Date(agora.getTime() - 86400000),
  );

  const evBeta = { ...rascunhoEvolucao(hoje, beta), escolhas: escolhasPadrao(), conduta: 'Aguarda risco cirúrgico. Manter jejum a partir das 22h.' };
  evBeta.escolhas.fo = 'sem';
  adicionarHistorico(
    estado,
    {
      pacienteId: beta.id,
      pacienteNome: beta.nome,
      tipo: 'evolucao',
      titulo: 'Evolução',
      dia: hoje,
      texto: montarEvolucao(beta, evBeta, { hoje }),
      meta: { escolhas: evBeta.escolhas, incluirExame: true },
    },
    agora,
  );

  estado.semeadoEm = agora.toISOString();
  estado.config.ultimoPaciente = alfa.id;
  return [alfa, beta];
}
