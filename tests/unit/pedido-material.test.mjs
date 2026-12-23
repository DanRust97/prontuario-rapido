import test from 'node:test';
import assert from 'node:assert/strict';
import { materiaisDoProcedimento, textoPedidoGrupo, textoPedidoMaterial } from '../../js/core/materiais-procedimento.js';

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

test('cada grupo do pedido pode ser copiado sozinho', () => {
  const p = proc('p08', 'Acesso venoso central');
  const equipe = textoPedidoGrupo(p, p.materiais[0], { avulso: true });
  assert.match(equipe, /^PEDIDO DE MATERIAL - ACESSO VENOSO CENTRAL/);
  assert.match(equipe, /EQUIPE/);
  assert.match(equipe, /Avental \/ capote/);
  assert.doesNotMatch(equipe, /Kit cateter duplo lúmen 7F/);

  const sistema = textoPedidoGrupo(p, p.materiais[1], { nome: 'Paciente Fictício', leito: '12' });
  assert.match(sistema, /Paciente: Paciente Fictício - Leito 12/);
  assert.match(sistema, /SISTEMA/);
  assert.match(sistema, /Kit cateter duplo lúmen 7F/);
  assert.doesNotMatch(sistema, /Avental \/ capote/);
});

test('os quatro pedidos de material incluem a lidocaína, uma vez só', () => {
  for (const id of ['p01', 'p05', 'p08', 'p12']) {
    const texto = textoPedidoMaterial(proc(id, 'Procedimento'), { avulso: true });
    assert.equal(texto.split('- Lidocaína 2% sem vasoconstritor').length - 1, 1, id);
  }
});
