import test from 'node:test';
import assert from 'node:assert/strict';
import { materiaisDoProcedimento, textoPedidoMaterial } from '../../js/core/materiais-procedimento.js';

const proc = (id, titulo) => ({ id, titulo, materiais: materiaisDoProcedimento(id) });

test('pedido de material dos quatro procedimentos fica em texto simples, com os itens da lista', () => {
  const avc = textoPedidoMaterial(proc('p08', 'Acesso venoso central'), { avulso: true });
  assert.match(avc, /^PEDIDO DE MATERIAL - ACESSO VENOSO CENTRAL/);
  assert.match(avc, /Kit cateter duplo lúmen 7F/);
  assert.match(avc, /Agulha com dispositivo de segurança 25 x 0,7/);
  assert.doesNotMatch(avc, /Paciente:/);

  const para = textoPedidoMaterial(proc('p12', 'Paracentese'), { nome: 'Paciente Fictício', leito: '12' });
  assert.match(para, /Paciente: Paciente Fictício - Leito 12/);
  assert.match(para, /Jelco 14 \(cateter venoso 14\): pedir 2/);
  assert.match(para, /2 potes de urina 50 mL estéreis/);

  const dreno = textoPedidoMaterial(proc('p01', 'Drenagem de tórax'), { avulso: true });
  assert.match(dreno, /Dreno de tórax 28 com sistema fechado em selo d'água/);
  assert.match(dreno, /Kit central sem o cateter/);

  const tqt = textoPedidoMaterial(proc('p05', 'Traqueostomia cirúrgica'), { avulso: true });
  assert.match(tqt, /Cânula traqueal 8 e 9/);
  assert.match(tqt, /Caneta de cautério e placa/);
});

test('procedimento sem lista de material não gera pedido', () => {
  assert.equal(materiaisDoProcedimento('p02'), null);
  assert.equal(textoPedidoMaterial(proc('p02', 'Toracocentese'), { avulso: true }), '');
});
