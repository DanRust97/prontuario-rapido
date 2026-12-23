import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  ErroIA,
  chaveAtiva,
  checarEvolucao,
  iaConfigurada,
  importarPacienteIA,
  lerListaPlantao,
  melhorarEncaminhamento,
  organizarResumo,
  provedorIA,
  revisarPrescricaoIA,
  semNome,
  testarIA,
  transcreverEvolucao,
} from '../../js/ai.js';

const fetchOriginal = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

function validarSchemaGemini(schema, caminho = 'root') {
  assert.equal('additionalProperties' in schema, false, `${caminho}: responseSchema não deve ter additionalProperties`);
  if (schema.enum) {
    assert.ok(schema.enum.every((v) => typeof v === 'string' && v.length > 0), `${caminho}: enum não deve conter string vazia`);
  }
  if (schema.properties) {
    for (const [k, v] of Object.entries(schema.properties)) validarSchemaGemini(v, `${caminho}.${k}`);
  }
  if (schema.items) validarSchemaGemini(schema.items, `${caminho}[]`);
}

function mockGemini(respostaJson, { status = 200, corpoBruto = null } = {}) {
  const chamadas = [];
  globalThis.fetch = async (url, init) => {
    chamadas.push({ url, init, body: JSON.parse(init.body) });
    const payload =
      corpoBruto ??
      (status >= 400
        ? respostaJson
        : {
            candidates: [
              {
                finishReason: 'STOP',
                content: { parts: [{ text: JSON.stringify(respostaJson) }] },
              },
            ],
          });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => payload,
    };
  };
  return chamadas;
}

function validarSchemaOpenAI(schema, caminho = 'root') {
  assert.equal(schema.type, String(schema.type).toLowerCase(), `${caminho}: type OpenAI deve ser minúsculo`);
  if (schema.type === 'object') {
    assert.equal(schema.additionalProperties, false, `${caminho}: OpenAI strict exige additionalProperties: false`);
    assert.deepEqual(schema.required, Object.keys(schema.properties), `${caminho}: OpenAI strict exige todos os campos em required`);
    for (const [k, v] of Object.entries(schema.properties)) validarSchemaOpenAI(v, `${caminho}.${k}`);
  }
  if (schema.items) validarSchemaOpenAI(schema.items, `${caminho}[]`);
}

function mockOpenAI(respostaJson, { status = 200, corpoBruto = null } = {}) {
  const chamadas = [];
  globalThis.fetch = async (url, init) => {
    chamadas.push({ url, init, body: JSON.parse(init.body) });
    const payload =
      corpoBruto ??
      (status >= 400
        ? respostaJson
        : {
            status: 'completed',
            output_text: JSON.stringify(respostaJson),
          });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => payload,
    };
  };
  return chamadas;
}

test('iaConfigurada e semNome preservam privacidade e checagem de chave por provedor', () => {
  assert.equal(iaConfigurada({}), false);
  assert.equal(iaConfigurada({ iaChave: '   ' }), false);
  assert.equal(iaConfigurada({ iaProvedor: 'gemini', iaChave: 'AIza123', iaChaveOpenAI: '' }), true);
  assert.equal(iaConfigurada({ iaProvedor: 'openai', iaChave: 'AIza123', iaChaveOpenAI: '' }), false);
  assert.equal(iaConfigurada({ iaProvedor: 'openai', iaChave: '', iaChaveOpenAI: 'sk-123' }), true);
  assert.equal(provedorIA({ iaProvedor: 'openai' }), 'openai');
  assert.equal(provedorIA({ iaProvedor: 'outro' }), 'gemini');
  assert.equal(chaveAtiva({ iaProvedor: 'openai', iaChave: 'AIza1', iaChaveOpenAI: 'sk-1' }), 'sk-1');
  assert.equal(semNome('Paciente Maria Silva sem queixas. MARIA SILVA.', { nome: 'Maria Silva' }), 'Paciente <nome> sem queixas. <nome>.');
});

test('checarEvolucao envia requisição ao endpoint oficial do Gemini sem o nome do paciente', async () => {
  const chamadas = mockGemini({ checar: ['**Conferir** SatO₂', 'Checar dreno'] });
  const cfg = { iaChave: 'AIzaTeste123', iaModelo: 'gemini-4-hydrogen' };
  const paciente = { nome: 'Maria Silva', alergias: 'Dipirona', cirurgia: 'Apendicectomia', dataCirurgia: '2026-12-16' };

  const checar = await checarEvolucao(cfg, paciente, 'EVOLUÇÃO\nMaria Silva - Leito 10', '2026-12-17');

  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent');
  assert.equal(chamadas[0].init.headers['x-goog-api-key'], 'AIzaTeste123');
  assert.equal(chamadas[0].body.generationConfig.responseMimeType, 'application/json');
  validarSchemaGemini(chamadas[0].body.generationConfig.responseSchema);
  assert.ok(!chamadas[0].body.contents[0].parts[0].text.includes('Maria Silva'));
  assert.deepEqual(checar, ['Conferir SatO2', 'Checar dreno']);
});

test('transcreverEvolucao normaliza "nao_identificado" para vazio e mantém schema válido para Gemini', async () => {
  const chamadas = mockGemini({
    leito: 'enfermaria',
    queixas: 'sem',
    alimentacao: 'nao_identificado',
    nauseas: 'sem',
    diurese: 'espontanea',
    evacuacao: 'nao_identificado',
    deambulacao: 'ativa',
    fo: 'boa',
    obs: '',
    conduta: 'Alta',
    pa: '120x80',
    fc: '78',
    fr: '',
    tax: '36.5',
    sat: '98',
    drenos: '',
    exames: '',
    faltando: ['Alimentação: ilegível'],
  });
  const cfg = { iaChave: 'AIzaTeste123', iaModelo: 'gemini-4-neon' };
  const img = { inlineData: { mimeType: 'image/jpeg', data: 'abc' } };

  const r = await transcreverEvolucao(cfg, img);

  assert.equal(chamadas[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent');
  assert.deepEqual(chamadas[0].body.contents[0].parts[0], img);
  validarSchemaGemini(chamadas[0].body.generationConfig.responseSchema);
  assert.equal(r.leito, 'enfermaria');
  assert.equal(r.alimentacao, '');
  assert.equal(r.evacuacao, '');
  assert.equal(r.conduta, 'Alta');
});

test('organizarResumo, revisarPrescricaoIA e melhorarEncaminhamento usam schemas compatíveis e limpam texto Tasy', async () => {
  const cfg = { iaChave: 'AIzaTeste123' };
  const paciente = { nome: 'João Teste', alergias: 'Dipirona' };

  const c1 = mockGemini({
    secoes: {
      identificacao: ['40 anos'],
      diagnostico: [],
      comorbidades: [],
      alergias: ['Dipirona'],
      medicacoes: [],
      cirurgia: [],
      exames: ['**SatO₂** 98%'],
      dispositivos: [],
      antibioticos: ['Ceftriaxona - D3'],
      pendencias: [],
      atencao: [],
    },
    faltando: ['Peso'],
    cabecalho: { nome: '', leito: '', idade: '40', sexo: 'M', peso: '', diagnostico: '', cirurgia: '', dataCirurgia: '', alergias: 'Dipirona', comorbidades: '' },
  });
  const res = await organizarResumo(cfg, { texto: 'SatO2 98%' });
  validarSchemaGemini(c1[0].body.generationConfig.responseSchema);
  assert.deepEqual(res.secoes.exames, ['SatO2 98%']);

  const c2 = mockGemini({ achados: [{ tipo: 'alergia', texto: '**Dipirona** contraindicada' }] });
  const rx = await revisarPrescricaoIA(cfg, paciente, '1- Dipirona 1 g', '2026-12-17');
  validarSchemaGemini(c2[0].body.generationConfig.responseSchema);
  assert.deepEqual(rx, [{ tipo: 'alergia', texto: 'Dipirona contraindicada' }]);

  const c3 = mockGemini({ motivo: 'Avaliação **cardiológica**', exames: 'ECG normal', pedido: 'Liberar cirurgia' });
  const enc = await melhorarEncaminhamento(cfg, paciente, { especialidade: 'Cardiologia', objetivo: 'Risco cirúrgico', motivo: 'Risco', exames: 'ECG', pedido: 'Parecer' }, '2026-12-17');
  validarSchemaGemini(c3[0].body.generationConfig.responseSchema);
  assert.equal(enc.motivo, 'Avaliação cardiológica');
});

test('erros do Gemini são traduzidos para ErroIA com mensagens claras', async () => {
  await assert.rejects(
    () => checarEvolucao({ iaChave: 'sk-ant-123' }, {}, 'texto', '2026-12-17'),
    (e) => e instanceof ErroIA && e.codigo === 'auth' && e.message.includes('Google Gemini'),
  );

  mockGemini(
    {
      error: {
        code: 400,
        message: 'API key not valid.',
        details: [{ reason: 'API_KEY_INVALID' }],
      },
    },
    { status: 400 },
  );
  await assert.rejects(
    () => checarEvolucao({ iaChave: 'AIzaRuim' }, {}, 'texto', '2026-12-17'),
    (e) => e instanceof ErroIA && e.codigo === 'auth',
  );

  mockGemini({ error: { code: 429, message: 'Quota exceeded' } }, { status: 429 });
  await assert.rejects(
    () => checarEvolucao({ iaChave: 'AIza123' }, {}, 'texto', '2026-12-17'),
    (e) => e instanceof ErroIA && e.codigo === 'limite',
  );

  mockGemini(null, { status: 200, corpoBruto: { candidates: [{ finishReason: 'SAFETY' }] } });
  await assert.rejects(
    () => checarEvolucao({ iaChave: 'AIza123' }, {}, 'texto', '2026-12-17'),
    (e) => e instanceof ErroIA && e.codigo === 'recusa',
  );
});

test('OpenAI / Codex envia requisição ao endpoint /v1/responses com schema estrito e imagem input_image', async () => {
  const chamadas = mockOpenAI({ checar: ['Conferir **SatO₂**', 'Avaliar FO'] });
  const cfg = {
    iaProvedor: 'openai',
    iaChave: 'AIzaGuardada',
    iaChaveOpenAI: 'sk-codex-123',
    iaModeloOpenAI: 'gpt-5.3-codex',
  };
  const paciente = { nome: 'Carlos Teste', cirurgia: 'Colecistectomia', dataCirurgia: '2026-12-16' };

  const checar = await checarEvolucao(cfg, paciente, 'EVOLUÇÃO\nCarlos Teste - Leito 12', '2026-12-17');

  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, 'https://api.openai.com/v1/responses');
  assert.equal(chamadas[0].init.headers.Authorization, 'Bearer sk-codex-123');
  assert.equal(chamadas[0].body.model, 'gpt-5.3-codex');
  assert.equal(chamadas[0].body.text.format.type, 'json_schema');
  assert.equal(chamadas[0].body.text.format.strict, true);
  validarSchemaOpenAI(chamadas[0].body.text.format.schema);
  assert.ok(!chamadas[0].body.input[0].content[0].text.includes('Carlos Teste'));
  assert.deepEqual(checar, ['Conferir SatO2', 'Avaliar FO']);

  const cFoto = mockOpenAI({
    leito: 'cti',
    queixas: 'com',
    alimentacao: 'zero',
    nauseas: 'nauseas',
    diurese: 'svd',
    evacuacao: 'nao_identificado',
    deambulacao: 'nao',
    fo: 'boa',
    obs: 'Dor leve',
    conduta: 'Analgesia',
    pa: '130x80',
    fc: '88',
    fr: '18',
    tax: '36.8',
    sat: '96',
    drenos: '',
    exames: '',
    faltando: ['Evacuação: não informada'],
  });
  const ev = await transcreverEvolucao(cfg, { mimeType: 'image/jpeg', base64: 'YWJj' });
  assert.deepEqual(cFoto[0].body.input[0].content[0], { type: 'input_image', image_url: 'data:image/jpeg;base64,YWJj' });
  validarSchemaOpenAI(cFoto[0].body.text.format.schema);
  assert.equal(ev.leito, 'cti');
  assert.equal(ev.evacuacao, '');
});

test('erros da OpenAI / Codex são traduzidos para ErroIA com mensagens claras', async () => {
  await assert.rejects(
    () => checarEvolucao({ iaProvedor: 'openai', iaChaveOpenAI: 'AIza123' }, {}, 'texto', '2026-12-17'),
    (e) => e instanceof ErroIA && e.codigo === 'auth' && e.message.includes('Google Gemini'),
  );

  mockOpenAI({ error: { code: 'invalid_api_key', message: 'Incorrect API key' } }, { status: 401 });
  await assert.rejects(
    () => checarEvolucao({ iaProvedor: 'openai', iaChaveOpenAI: 'sk-ruim' }, {}, 'texto', '2026-12-17'),
    (e) => e instanceof ErroIA && e.codigo === 'auth',
  );

  mockOpenAI(null, { status: 200, corpoBruto: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } });
  await assert.rejects(
    () => checarEvolucao({ iaProvedor: 'openai', iaChaveOpenAI: 'sk-ok' }, {}, 'texto', '2026-12-17'),
    (e) => e instanceof ErroIA && e.codigo === 'truncado',
  );

  mockOpenAI(null, { status: 200, corpoBruto: { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No' }] }] } });
  await assert.rejects(
    () => checarEvolucao({ iaProvedor: 'openai', iaChaveOpenAI: 'sk-ok' }, {}, 'texto', '2026-12-17'),
    (e) => e instanceof ErroIA && e.codigo === 'recusa',
  );
});

test('importarPacienteIA extrai cadastro, uso contínuo e resumo de fotos/prints com schemas válidos (Gemini e OpenAI)', async () => {
  const resposta = {
    secoes: {
      identificacao: ['52 anos, masculino, leito 210'],
      diagnostico: ['Colelitíase sintomática'],
      comorbidades: ['HAS'],
      alergias: ['Dipirona'],
      medicacoes: ['Losartana 50 mg'],
      cirurgia: ['Colecistectomia videolaparoscópica'],
      exames: ['Creatinina 1,1'],
      dispositivos: [],
      antibioticos: [],
      pendencias: [],
      atencao: [],
    },
    faltando: ['Peso'],
    cabecalho: {
      nome: 'José Fictício',
      leito: '210',
      idade: '52',
      sexo: 'm',
      peso: '',
      creatinina: '1,1',
      dataInternacao: '2026-12-20',
      diagnostico: 'Colelitíase sintomática',
      cirurgia: 'Colecistectomia videolaparoscópica',
      dataCirurgia: '2026-12-21',
      alergias: 'Dipirona',
      comorbidades: 'HAS',
    },
    usoContinuo: ['Losartana 50 mg VO 12/12h', 'Hidroclorotiazida 25 mg VO 1x/dia'],
  };

  const cGem = mockGemini(resposta);
  const rGem = await importarPacienteIA(
    { iaProvedor: 'gemini', iaChave: 'AIza123' },
    { texto: '', imagens: [{ mimeType: 'image/jpeg', base64: 'YWJj' }] },
  );
  validarSchemaGemini(cGem[0].body.generationConfig.responseSchema);
  assert.equal(rGem.cabecalho.nome, undefined, 'nome não vem da foto: o médico digita');
  assert.equal(rGem.cabecalho.sexo, 'M');
  assert.equal(rGem.cabecalho.creatinina, undefined, 'creatinina de foto pode ser antiga: não entra no cadastro com a data de hoje');
  assert.ok(rGem.secoes.exames.includes('Creatinina 1,1'));
  assert.equal(rGem.cabecalho.dataInternacao, '2026-12-20');
  assert.equal(rGem.usoContinuo, 'Losartana 50 mg VO 12/12h\nHidroclorotiazida 25 mg VO 1x/dia');

  const cOai = mockOpenAI(resposta);
  const rOai = await importarPacienteIA(
    { iaProvedor: 'openai', iaChaveOpenAI: 'sk-123' },
    { texto: '', imagens: [{ mimeType: 'image/jpeg', base64: 'YWJj' }] },
  );
  validarSchemaOpenAI(cOai[0].body.text.format.schema);
  assert.equal(rOai.cabecalho.leito, '210');

  const cTeste = mockGemini({ ok: 'sim' });
  assert.equal(await testarIA({ iaProvedor: 'gemini', iaChave: 'AIza123' }), true);
  validarSchemaGemini(cTeste[0].body.generationConfig.responseSchema);
  assert.ok(cTeste[0].body.generationConfig.maxOutputTokens >= 1024, 'modelo que raciocina precisa de folga');
});

test('IA sobrecarregada, fora do ar ou no limite: passa para outro modelo; se todos falharem, avisa em português', async (t) => {
  const esperas = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    esperas.push(ms);
    queueMicrotask(fn);
  });
  const erro = (status) => ({ ok: false, status, json: async () => ({ error: { message: 'This model is currently experiencing high demand.' } }) });
  const bom = { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":"sim"}' }] } }] }) };
  const cfg = { iaProvedor: 'gemini', iaChave: 'AIza123', iaModelo: 'gemini-3.8-flash' };
  let usados = [];
  const servidor = (resposta) => {
    usados = [];
    globalThis.fetch = async (url) => {
      const modelo = /models\/([^:]+):/.exec(url)?.[1] || 'openai';
      usados.push(modelo);
      return resposta(modelo, usados.length);
    };
  };

  for (const status of [503, 404, 429]) {
    servidor((m) => (m === 'gemini-3.8-flash' ? erro(status) : bom));
    assert.equal(await testarIA(cfg), true);
    assert.deepEqual(usados, ['gemini-3.8-flash', 'gemini-4-hydrogen'], `status ${status}`);
  }
  assert.deepEqual(esperas, [], 'trocar de modelo não espera');

  servidor((m, n) => (n <= 3 ? erro(503) : bom));
  assert.equal(await testarIA(cfg), true);
  assert.deepEqual(esperas, [3000], 'todos cheios: espera e dá mais uma volta');

  const emPortugues = (e) => e instanceof ErroIA && e.codigo === 'sobrecarga' && /sobrecarregada/.test(e.message) && !/high demand/.test(e.message);
  servidor(() => erro(503));
  await assert.rejects(testarIA(cfg), emPortugues);
  assert.equal(usados.length, 6);
  servidor(() => erro(503));
  await assert.rejects(testarIA({ iaProvedor: 'openai', iaChaveOpenAI: 'sk-123' }), emPortugues);
  assert.equal(usados.length, 3);

  servidor(() => erro(429));
  await assert.rejects(testarIA(cfg), (e) => e.codigo === 'limite');
  assert.equal(usados.length, 3, 'limite não dá segunda volta');

  servidor(() => erro(401));
  await assert.rejects(testarIA(cfg), (e) => e.codigo === 'auth');
  assert.equal(usados.length, 1, 'chave errada não insiste');
});

test('lerListaPlantao devolve um item por paciente, limpa os campos e não aceita data impossível ou futura', async () => {
  const vazio = { leito: '', idade: '', sexo: '', diagnostico: '', cirurgia: '', dataCirurgia: '', alergias: '', comorbidades: '', duvida: '' };
  const resposta = {
    pacientes: [
      { ...vazio, leito: 'Leito 412', idade: '60 anos', sexo: 'feminino', diagnostico: 'Colelitíase', dataCirurgia: '2026-12-20', alergias: 'Dipirona' },
      { ...vazio, leito: '413', dataCirurgia: '2026-12-30' },
      { ...vazio, leito: '414', dataCirurgia: '2026-02-31', duvida: 'idade' },
      { ...vazio, duvida: 'linha ilegível' },
    ],
  };
  const imagens = [{ mimeType: 'image/jpeg', base64: 'YWJj' }];
  const c = mockGemini(resposta);
  const r = await lerListaPlantao({ iaProvedor: 'gemini', iaChave: 'AIza123' }, { imagens, hoje: '2026-12-23' });
  validarSchemaGemini(c[0].body.generationConfig.responseSchema);
  assert.equal(r.length, 3);
  assert.deepEqual([r[0].leito, r[0].idade, r[0].sexo, r[0].dataCirurgia, r[0].alergias], ['412', '60', 'F', '2026-12-20', 'Dipirona']);
  assert.equal(r[1].dataCirurgia, '');
  assert.match(r[1].duvida, /2026-12-30/);
  assert.equal(r[2].dataCirurgia, '');
  assert.match(r[2].duvida, /^idade; data da cirurgia/);
  const o = mockOpenAI(resposta);
  await lerListaPlantao({ iaProvedor: 'openai', iaChaveOpenAI: 'sk-123' }, { imagens, hoje: '2026-12-23' });
  validarSchemaOpenAI(o[0].body.text.format.schema);
});

test('foto: pensa pouco (e vai sem o ajuste se o modelo recusar); ligação que cai é refeita; sem internet avisa na hora', async (t) => {
  const esperas = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    esperas.push(ms);
    queueMicrotask(fn);
  });
  const cfg = { iaProvedor: 'gemini', iaChave: 'AIza123', iaModelo: 'gemini-helium' };
  const foto = { imagens: [{ mimeType: 'image/jpeg', base64: 'YWJj' }], hoje: '2026-12-23' };
  const bom = { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"pacientes":[]}' }] } }] }) };
  let pedidos = [];
  const servidor = (resposta) => {
    pedidos = [];
    globalThis.fetch = async (url, init) => {
      pedidos.push({ modelo: /models\/([^:]+):/.exec(url)[1], nivel: JSON.parse(init.body).generationConfig.thinkingConfig?.thinkingLevel });
      return resposta(pedidos.length);
    };
  };
  const cair = () => {
    throw new TypeError('Load failed');
  };

  servidor((n) => (n === 1 ? { ok: false, status: 400, json: async () => ({ error: { message: 'thinking level not supported' } }) } : bom));
  await lerListaPlantao(cfg, foto);
  assert.deepEqual(pedidos, [{ modelo: 'gemini-helium', nivel: 'LOW' }, { modelo: 'gemini-helium', nivel: undefined }]);

  servidor((n) => (n === 1 ? cair() : bom));
  await lerListaPlantao(cfg, foto);
  assert.equal(pedidos.length, 2);
  assert.notEqual(pedidos[1].modelo, 'gemini-helium');

  servidor(cair);
  await assert.rejects(lerListaPlantao(cfg, foto), (e) => e.codigo === 'conexao' && /deixe o app aberto/.test(e.message));
  assert.equal(pedidos.length, 6);

  // Cada queda demorada conta: depois do prazo não começa outra tentativa.
  let agora = 0;
  const relogio = t.mock.method(Date, 'now', () => agora);
  servidor(() => {
    agora += 60000;
    cair();
  });
  await assert.rejects(lerListaPlantao(cfg, foto), (e) => e.codigo === 'conexao');
  assert.equal(pedidos.length, 2);
  relogio.mock.restore();

  const antes = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  try {
    servidor(cair);
    await assert.rejects(lerListaPlantao(cfg, foto), (e) => e.codigo === 'sem-internet');
    assert.equal(pedidos.length, 1);
  } finally {
    if (antes) Object.defineProperty(globalThis, 'navigator', antes);
    else delete globalThis.navigator;
  }

  servidor(() => bom);
  await testarIA(cfg).catch(() => {});
  assert.equal(pedidos[0].nivel, undefined, 'sem foto, o modelo pensa como sempre');
});
