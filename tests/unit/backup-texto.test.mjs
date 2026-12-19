import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupEmTexto, diasSemBackup, estadoParaBackup, lerBackupTexto, precisaBackupSemanal } from '../../js/core/backup.js';
import { Store, migrar, storageSeguro } from '../../js/core/store.js';

const estadoReal = () =>
  migrar({
    pacientes: [
      {
        id: 'p1',
        nome: 'Ana "Teste" Ção',
        leito: '204',
        alergias: 'Dipirona',
        evolucao: { dia: '2026-12-19', texto: 'SatO2 98% *ok* _sem_ # febre 😀' },
        rascunhos: { evolucao: { '2026-12-20': { dia: '2026-12-20', texto: 'depois' } }, prescricao: {}, aberto: '2026-12-19' },
      },
    ],
    historico: [{ id: 'h1', pacienteId: 'p1', tipo: 'evolucao', dia: '2026-12-18', texto: 'linha 1\nlinha 2' }],
    config: { local: 'RJ', dataTrabalho: { data: '2026-12-19', definidaEm: '2026-12-18' } },
  });

test('backup em texto volta idêntico, mesmo colado com quebras de linha e texto em volta', async () => {
  const estado = estadoReal();
  const texto = await backupEmTexto(estado);
  assert.match(texto, /^PRONTUARIO-BACKUP-1:[A-Za-z0-9+/=]+:FIM$/);
  assert.ok(texto.length < JSON.stringify(estado).length, 'texto compactado');
  const lerSemData = async (t) => {
    const { geradoEm, ...lido } = await lerBackupTexto(t);
    assert.ok(geradoEm);
    return lido;
  };
  assert.deepEqual(await lerSemData(texto), estado);
  const quebrado = `Backup de ontem:\n${texto.replace(/(.{40})/g, '$1\n ')}\n\nenviado do celular`;
  assert.deepEqual(await lerSemData(quebrado), estado);
});

test('aceita o JSON do arquivo de backup antigo e recusa texto que não é backup', async () => {
  const estado = estadoReal();
  assert.deepEqual(await lerBackupTexto(JSON.stringify(estado, null, 2)), estado);
  const texto = await backupEmTexto(estado);
  assert.equal(await lerBackupTexto(texto.slice(0, -30)), null);
  assert.equal(await lerBackupTexto('{"a": 1}'), null);
  assert.equal(await lerBackupTexto('oi'), null);
  assert.equal(await lerBackupTexto(''), null);
});

test('sem armazenamento do navegador (artefato do Claude) o Store avisa que não persiste', () => {
  const bloqueado = {
    setItem() {
      throw new Error('SecurityError');
    },
  };
  assert.equal(new Store({ storage: storageSeguro(bloqueado) }).persistente, false);
  const mem = new Map();
  const ok = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  assert.equal(new Store({ storage: storageSeguro(ok) }).persistente, true);
});

test('backup remove chaves de IA e PIN para não vazar nas notas ou no arquivo', async () => {
  const estado = migrar({
    pacientes: [{ id: 'p1', nome: 'Ana Teste' }],
    config: { iaChave: 'AIza-secreta', iaChaveOpenAI: 'sk-secreta', pinHash: btoa('9876'), local: 'RJ' },
  });
  const limpo = estadoParaBackup(estado);
  assert.equal(limpo.config.iaChave, '');
  assert.equal(limpo.config.iaChaveOpenAI, '');
  assert.equal(limpo.config.pinHash, '');
  assert.equal(limpo.config.local, 'RJ');
  // Não altera o estado original em memória.
  assert.equal(estado.config.iaChave, 'AIza-secreta');
  const lido = await lerBackupTexto(await backupEmTexto(estado));
  assert.equal(lido.config.iaChave, '');
  assert.equal(lido.config.iaChaveOpenAI, '');
  assert.equal(lido.config.pinHash, '');
});

test('lembrete de backup semanal dispara com 7+ dias e respeita adiamento', () => {
  const agora = new Date('2026-12-18T12:00:00');
  const recente = migrar({ pacientes: [{ id: 'p1', criadoEm: '2026-12-15T10:00:00.000Z' }] });
  assert.equal(diasSemBackup(recente, agora), 3);
  assert.equal(precisaBackupSemanal(recente, agora), false);

  const semBackup = migrar({ pacientes: [{ id: 'p1', criadoEm: '2026-12-10T10:00:00.000Z' }] });
  assert.equal(diasSemBackup(semBackup, agora), 8);
  assert.equal(precisaBackupSemanal(semBackup, agora), true);

  const backupAntigo = migrar({
    pacientes: [{ id: 'p1', criadoEm: '2026-12-01T10:00:00.000Z' }],
    config: { ultimoBackupEm: '2026-12-11T10:00:00.000Z' },
  });
  assert.equal(diasSemBackup(backupAntigo, agora), 7);
  assert.equal(precisaBackupSemanal(backupAntigo, agora), true);

  backupAntigo.config.lembreteBackupAdiadoAte = '2026-12-19';
  assert.equal(precisaBackupSemanal(backupAntigo, agora), false);

  assert.equal(diasSemBackup(migrar({ pacientes: [] }), agora), null);
});
