import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupEmTexto, backupTemSenha, lerBackupTexto } from '../../js/core/backup.js';
import { novaInternacao } from '../../js/core/dias.js';
import { alertasAnticoagulante, alertasRenais, checarAlergia, clearanceCreatinina, med, prescricaoPos, prescricaoVazia, revisarPrescricao } from '../../js/core/prescricao.js';
import { estadoVazio, novoPaciente } from '../../js/core/store.js';
import { calcDPO } from '../../js/core/util.js';

test('anticoagulante de casa + enoxaparina avisa; suspenso não avisa', () => {
  const rx = { ...prescricaoPos(), usoContinuo: 'Losartana 50 mg\nXarelto 20 mg 1x/dia' };
  assert.equal(alertasAnticoagulante(rx).length, 1);
  assert.ok(revisarPrescricao({}, rx).some((a) => a.tipo === 'interacao' && /Xarelto.*Enoxaparina/.test(a.texto)));
  assert.deepEqual(alertasAnticoagulante({ ...rx, usoContinuo: 'Xarelto 20 mg - SUSPENSO' }), []);
  assert.deepEqual(alertasAnticoagulante({ ...rx, meds: rx.meds.map((m) => ({ ...m, suspensa: true })) }), []);
  assert.deepEqual(alertasAnticoagulante(prescricaoPos()), []);
  assert.deepEqual(alertasAnticoagulante(null), []);
});

test('ClCr por Cockcroft-Gault, usando a creatinina mais recente', () => {
  const p = { idade: '80', sexo: 'F', peso: '50', creatinina: '2,0', creatininaEm: '2026-12-10' };
  // (140 - 80) x 50 / (72 x 2) x 0,85 = 17,7
  assert.equal(clearanceCreatinina(p).valor, 18);
  assert.equal(clearanceCreatinina({ ...p, sexo: 'M' }).valor, 21);
  const labs = [{ nome: 'Creatinina', valor: '1 mg/dL', dia: '2026-12-12' }, { nome: 'PCR', valor: '9', dia: '2026-12-13' }];
  assert.equal(clearanceCreatinina({ ...p, labs }).valor, 35);
  for (const falta of [{ peso: '' }, { sexo: '' }, { idade: '8 meses' }, { idade: '12' }, { creatinina: '' }, { creatinina: '88' }])
    assert.equal(clearanceCreatinina({ ...p, ...falta }), null, JSON.stringify(falta));
});

test('função renal ruim avisa na enoxaparina e no AINE; normal não avisa', () => {
  const meds = [med('Enoxaparina', '40 mg', 'SC', '1x/dia'), med('Cetoprofeno', '100 mg', 'EV', '12/12h'), med('Cefazolina (profilaxia)', '2 g', 'EV', 'na indução')];
  const rx = { ...prescricaoVazia(), meds };
  const avisos = alertasRenais({ idade: '80', sexo: 'F', peso: '50', creatinina: '2' }, rx);
  assert.equal(avisos.length, 2);
  assert.match(avisos[0], /Enoxaparina: reduzir/);
  assert.match(avisos[1], /Cetoprofeno: evitar/);
  assert.deepEqual(alertasRenais({ idade: '30', sexo: 'M', peso: '80', creatinina: '0,9' }, rx), []);
});

test('nova internação zera contagens e guarda a anterior no histórico', () => {
  const e = estadoVazio();
  const p = novoPaciente({
    nome: 'X',
    status: 'alta',
    altaEm: '2026-12-01T15:00:00.000Z',
    dataInternacao: '2026-11-28',
    diagnostico: 'Apendicite',
    cirurgia: 'Apendicectomia',
    dataCirurgia: '2026-11-28',
    prescricao: { ...prescricaoPos(), usoContinuo: 'Losartana' },
  });
  e.pacientes.push(p);
  novaInternacao(e, p, { dia: '2026-12-19', outroProblema: true }, '2026-12-19');
  assert.equal(p.status, 'ativo');
  assert.equal(p.dataInternacao, '2026-12-19');
  assert.equal(calcDPO(p.dataCirurgia, '2026-12-19'), null);
  assert.equal(p.prescricao.modelo, 'pre');
  assert.equal(p.prescricao.usoContinuo, 'Losartana');
  assert.equal(e.historico.find((h) => h.tipo === 'prescricao').dia, '2026-12-01');
  assert.match(e.historico.find((h) => h.tipo === 'alta').texto, /Apendicectomia em 28\/11\/2026/);
});

test('backup com senha só abre com a senha certa', async () => {
  const e = estadoVazio();
  e.pacientes.push(novoPaciente({ nome: 'Fulano' }));
  e.config.backupSenha = 'segredo';
  const t = await backupEmTexto(e, 'segredo');
  assert.ok(backupTemSenha(t));
  assert.equal(await lerBackupTexto(t), null);
  assert.equal(await lerBackupTexto(t, 'errada'), null);
  const volta = await lerBackupTexto(t.replace(/(.{70})/g, '$1\n'), 'segredo');
  assert.equal(volta.pacientes[0].nome, 'Fulano');
  assert.equal(volta.config.backupSenha, '');
  assert.equal(backupTemSenha(await backupEmTexto(e)), false);
});

test('reação cruzada entre penicilina, cefalosporina e carbapenêmico avisa', () => {
  assert.equal(checarAlergia('Penicilina', 'Cefalosporina')[0]?.tipo, 'cruzada');
  assert.equal(checarAlergia('Amoxicilina', 'Ceftriaxona')[0]?.tipo, 'cruzada');
  assert.equal(checarAlergia('Meropenem', 'Penicilina')[0]?.tipo, 'cruzada');
  assert.equal(checarAlergia('Ertapenem', 'Penicilina')[0]?.tipo, 'cruzada');
  assert.equal(checarAlergia('Meropenem', 'Cefalosporina')[0]?.tipo, 'cruzada');
});

test('nomes comerciais geram os mesmos avisos de duplicidade, interação e ajuste renal', () => {
  const rxDup = { ...prescricaoVazia(), meds: [med('Clexane', '40 mg', 'SC', '1x/dia'), med('Heparina', '5.000 UI', 'SC', '8/8h')] };
  assert.ok(revisarPrescricao({ peso: '70' }, rxDup).some((a) => a.tipo === 'duplicidade' && /clexane.*heparina/i.test(a.texto)));

  const rxInt = { ...prescricaoVazia(), meds: [med('Clexane', '40 mg', 'SC', '1x/dia'), med('Voltaren', '50 mg', 'VO', '8/8h')] };
  assert.ok(revisarPrescricao({ peso: '70' }, rxInt).some((a) => a.tipo === 'interacao' && /AINE \+ anticoagulante/.test(a.texto)));

  const rxRenal = { ...prescricaoVazia(), meds: [med('Clexane', '40 mg', 'SC', '1x/dia'), med('Nisulid', '100 mg', 'VO', '12/12h'), med('Toragesic', '30 mg', 'EV', '12/12h')] };
  const avisosRenais = alertasRenais({ idade: '80', sexo: 'F', peso: '50', creatinina: '2' }, rxRenal);
  assert.equal(avisosRenais.length, 3);
  assert.match(avisosRenais[0], /Clexane: reduzir/);
  assert.match(avisosRenais[1], /Nisulid: evitar/);
  assert.match(avisosRenais[2], /Toragesic: evitar/);
});

test('nova internação ignora creatinina antiga registrada nos exames', () => {
  const p = {
    idade: '80',
    sexo: 'F',
    peso: '50',
    dataInternacao: '2026-12-19',
    creatinina: '',
    labs: [{ nome: 'Creatinina', valor: '2,0', dia: '2026-12-01' }],
  };
  assert.equal(clearanceCreatinina(p), null);
  p.labs.push({ nome: 'Creatinina', valor: '1,0', dia: '2026-12-19' });
  assert.equal(clearanceCreatinina(p).creatinina, 1);
  // Sem data de internação cadastrada, mantém o comportamento anterior.
  assert.equal(clearanceCreatinina({ ...p, dataInternacao: '', labs: [{ nome: 'Creatinina', valor: '2,0', dia: '2026-12-01' }] }).creatinina, 2);
});
