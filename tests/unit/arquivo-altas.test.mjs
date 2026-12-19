// Arquivar altas antigas para liberar espaço. Só pacientes fictícios.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { altasAntigas, arquivoEmTexto, juntarArquivo, lerBackupTexto, removerArquivados } from '../../js/core/backup.js';
import { adicionarHistorico, estadoVazio, novoPaciente } from '../../js/core/store.js';

const HOJE = '2026-12-19';

function cenario() {
  const e = estadoVazio();
  const por = (id, dados) => {
    e.pacientes.push(novoPaciente({ id, nome: `${id} FICTICIO`, ...dados }));
    adicionarHistorico(e, { pacienteId: id, tipo: 'evolucao', dia: '2026-10-01', texto: `EVOLUCAO DE ${id}` });
  };
  por('antiga', { status: 'alta', altaEm: '2026-10-02T12:00:00Z' });
  por('recente', { status: 'alta', altaEm: '2026-12-10T12:00:00Z' });
  por('internado', { status: 'ativo' });
  por('lixo', { status: 'lixeira', altaEm: '2026-10-02T12:00:00Z', lixeiraEm: '2026-12-18T12:00:00Z' });
  return e;
}

test('só altas com mais dias que o pedido entram no arquivo', () => {
  const e = cenario();
  assert.deepEqual(altasAntigas(e, 30, HOJE).map((p) => p.id), ['antiga']);
  assert.deepEqual(altasAntigas(e, 5, HOJE).map((p) => p.id), ['antiga', 'recente']);
});

test('o arquivo leva só os escolhidos, sem chaves de IA, e volta inteiro', async () => {
  const e = cenario();
  e.config.iaChave = 'CHAVE-FALSA-DE-TESTE';
  for (const senha of ['', 'senha-ficticia']) {
    const texto = await arquivoEmTexto(e, ['antiga'], senha);
    assert.ok(!texto.includes('CHAVE-FALSA-DE-TESTE'));
    const lido = await lerBackupTexto(texto, senha);
    assert.equal(lido.arquivo, true, 'marcado como arquivo, para somar em vez de substituir');
    assert.deepEqual(lido.pacientes.map((p) => p.id), ['antiga']);
    assert.deepEqual(lido.historico.map((h) => h.texto), ['EVOLUCAO DE antiga']);
  }
});

test('backup comum não é tratado como arquivo', async () => {
  const lido = await lerBackupTexto(JSON.stringify(cenario()));
  assert.equal(lido.arquivo, undefined);
});

test('remover os arquivados não toca em mais ninguém', () => {
  const e = cenario();
  removerArquivados(e, ['antiga']);
  assert.deepEqual(e.pacientes.map((p) => p.id), ['recente', 'internado', 'lixo']);
  assert.ok(!e.historico.some((h) => h.pacienteId === 'antiga'));
  assert.equal(e.historico.length, 3);
});

test('importar o arquivo soma os pacientes sem mexer nos atuais nem duplicar', async () => {
  const e = cenario();
  const arq = await lerBackupTexto(await arquivoEmTexto(e, ['antiga']));
  removerArquivados(e, ['antiga']);
  e.pacientes.find((p) => p.id === 'recente').leito = '77';
  assert.equal(juntarArquivo(e, arq), 1);
  assert.equal(juntarArquivo(e, arq), 0, 'importar de novo não duplica');
  assert.equal(e.pacientes.length, 4);
  assert.equal(e.historico.length, 4);
  assert.equal(e.pacientes.find((p) => p.id === 'recente').leito, '77');
});
