# Preparar evolução e prescrição de outro dia — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Escolher uma data de trabalho (amanhã, depois de amanhã, outra data futura) e preparar a evolução e a prescrição de cada paciente para aquele dia, com um rascunho por dia que reaparece no dia real.

**Architecture:** `app.hoje()` já é a fonte única de data da UI; passa a devolver a data de trabalho válida. Um módulo novo `js/core/dias.js` (funções puras) valida a data de trabalho, gera rótulos ("hoje", "amanhã", "21/12") e troca os rascunhos por dia do paciente (`p.rascunhos`), chamado no início de `renderPaciente`. Seletor no topo + faixa âmbar em todas as telas.

**Tech Stack:** JS puro em módulos ES, sem dependências; testes `node --test`; e2e por CDP em `tests/e2e.mjs`; bundle `npm run build:claude`.

**Spec:** `docs/superpowers/specs/2026-12-17-preparar-dia-design.md`

## Global Constraints

- Uso pessoal, um só aparelho (celular pelo navegador); nada de sincronização.
- Datas sempre ISO `AAAA-MM-DD` em horário local (`hojeISO`, `somarDias`, `fmtData` de `js/core/util.js`).
- Data de trabalho só hoje ou futuro; expira quando o dia real muda (`definidaEm !== hoje real`).
- Lixeira, backup e `altaEm` usam sempre a data/hora real.
- Cores só dos tokens de `css/app.css` (`--ambar`, `--ambar-suave`, classes `.alerta.ambar`/`.etiqueta.ambar`); não há STYLEGUIDE neste projeto.
- Sem comentários óbvios; no máximo 1 linha explicando o porquê.
- Gate final: `npm run verify` (sintaxe + unitários + e2e) e `npm run build:claude`.

## Review Focus

- Aba do celular aberta de um dia para o outro com "Amanhã" escolhido: na manhã seguinte o app deve estar em Hoje (teste em Task 1: `dataTrabalhoValida` com `definidaEm` de ontem → `null`).
- Dados antigos (prescrição sem `dia`, paciente sem `rascunhos`) após atualizar: nada some e a prescrição atual vira a de hoje (teste em Task 1).
- Preparar 20/12 antes de voltar a 19/12, ida e volta várias vezes: cada dia mantém o seu rascunho (teste em Task 1).
- "Diferenças desde a última prescrição salva" e "Repetir evolução anterior" num dia real não podem usar algo preparado para um dia posterior (teste em Task 1: `ultimoDoTipo` com `ateODia`).
- Paciente novo cadastrado enquanto se prepara amanhã: ao voltar para hoje ele tem prescrição (fallback "dia mais próximo" em `abrirDia`, teste em Task 1).

---

### Task 1: Núcleo — data de trabalho, rótulos e rascunhos por dia

**Files:**
- Create: `js/core/dias.js`
- Modify: `js/core/store.js` (`migrar`, `historicoDe`, `ultimoDoTipo`)
- Test: `tests/unit/preparar-dia.test.mjs`

**Interfaces:**
- Produces (em `js/core/dias.js`):
  - `dataTrabalhoValida(config, hojeReal) -> string|null` — `config.dataTrabalho = { data, definidaEm }`; devolve `data` só se `validaISO(data)`, `definidaEm === hojeReal` e `data > hojeReal`.
  - `rotuloDia(dia, hojeReal) -> string` — `'hoje'`, `'amanhã'`, `'depois de amanhã'`, senão `'DD/MM'`.
  - `abrirDia(estado, p, dia, hojeReal) -> boolean` — garante que `p.evolucao`/`p.prescricao` sejam os rascunhos de `dia`; devolve `true` se mudou algo (para a UI chamar `app.salvar()`).
- Produces (em `js/core/store.js`):
  - `historicoDe(estado, pacienteId)` ordena por `dia` desc e depois `criadoEm` desc.
  - `ultimoDoTipo(estado, pacienteId, tipo, { antesDoDia, ateODia } = {})` — `ateODia` filtra `h.dia <= ateODia`.
  - `migrar` garante `p.rascunhos = { evolucao: {}, prescricao: {} }` (objetos válidos preservados).

- [ ] **Step 1: Escrever os testes que falham** em `tests/unit/preparar-dia.test.mjs` (importa de `../../js/core/dias.js`, `../../js/core/store.js`, `../../js/core/prescricao.js`):

```js
test('data de trabalho expira quando o dia real muda e só aceita futuro', () => {
  const cfg = { dataTrabalho: { data: '2026-12-19', definidaEm: '2026-12-18' } };
  assert.equal(dataTrabalhoValida(cfg, '2026-12-18'), '2026-12-19');
  assert.equal(dataTrabalhoValida(cfg, '2026-12-19'), null);
  assert.equal(dataTrabalhoValida({ dataTrabalho: { data: '2026-12-17', definidaEm: '2026-12-18' } }, '2026-12-18'), null);
  assert.equal(dataTrabalhoValida({}, '2026-12-18'), null);
  assert.deepEqual(['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21'].map((d) => rotuloDia(d, '2026-12-18')), ['hoje', 'amanhã', 'depois de amanhã', '21/12']);
});

test('rascunhos por dia: ida e volta não perde nada e prescrição herda o dia anterior', () => {
  const estado = estadoVazio();
  const p = migrar({ pacientes: [{ id: 'a', nome: 'T', prescricao: { ...prescricaoVazia(), dieta: 'D18' }, evolucao: { dia: '2026-12-18', texto: 'evo 18' } }] }).pacientes[0];
  assert.deepEqual(p.rascunhos, { evolucao: {}, prescricao: {} });
  const real = '2026-12-18';
  abrirDia(estado, p, '2026-12-19', real);
  assert.equal(p.prescricao.dia, '2026-12-19');
  assert.equal(p.prescricao.dieta, 'D18');
  assert.equal(p.evolucao, null);
  p.prescricao.dieta = 'D19';
  p.evolucao = { dia: '2026-12-19', texto: 'evo 19' };
  abrirDia(estado, p, '2026-12-20', real);
  assert.equal(p.prescricao.dieta, 'D19');
  p.prescricao.dieta = 'D20';
  abrirDia(estado, p, '2026-12-19', real);
  assert.equal(p.prescricao.dieta, 'D19');
  assert.equal(p.evolucao.texto, 'evo 19');
  abrirDia(estado, p, '2026-12-18', real);
  assert.equal(p.prescricao.dieta, 'D18');
  assert.equal(p.evolucao.texto, 'evo 18');
  abrirDia(estado, p, '2026-12-19', '2026-12-19');
  assert.equal(p.evolucao.texto, 'evo 19');
  assert.equal(p.prescricao.dieta, 'D19');
  assert.deepEqual(Object.keys(p.rascunhos.prescricao), ['2026-12-20']);
});

test('sem rascunho guardado, a evolução salva no histórico daquele dia volta como rascunho', () => {
  const estado = estadoVazio();
  const p = migrar({ pacientes: [{ id: 'b', nome: 'U' }] }).pacientes[0];
  salvarDiario(estado, { pacienteId: 'b', tipo: 'evolucao', texto: 'salva 19', dia: '2026-12-19', meta: { escolhas: { x: 1 }, incluirExame: true, exameFisico: 'EF', drenos: '' } });
  abrirDia(estado, p, '2026-12-19', '2026-12-19');
  assert.equal(p.evolucao.dia, '2026-12-19');
  assert.equal(p.evolucao.texto, 'salva 19');
  assert.equal(p.evolucao.exameFisico, 'EF');
});

test('paciente sem prescrição de dias anteriores herda a do dia mais próximo', () => {
  const estado = estadoVazio();
  const p = migrar({ pacientes: [{ id: 'c', nome: 'V', prescricao: { ...prescricaoVazia(), dia: '2026-12-19', dieta: 'D19' } }] }).pacientes[0];
  abrirDia(estado, p, '2026-12-18', '2026-12-18');
  assert.equal(p.prescricao.dia, '2026-12-18');
  assert.equal(p.prescricao.dieta, 'D19');
});

test('última entrada salva ignora o que foi preparado para depois do dia aberto', () => {
  const estado = estadoVazio();
  salvarDiario(estado, { pacienteId: 'd', tipo: 'prescricao', texto: 'rx 18', dia: '2026-12-18' }, new Date('2026-12-18T08:00'));
  salvarDiario(estado, { pacienteId: 'd', tipo: 'prescricao', texto: 'rx 20', dia: '2026-12-20' }, new Date('2026-12-18T22:00'));
  assert.equal(ultimoDoTipo(estado, 'd', 'prescricao', { ateODia: '2026-12-19' }).texto, 'rx 18');
  assert.equal(ultimoDoTipo(estado, 'd', 'prescricao').texto, 'rx 20');
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `node --test tests/unit/preparar-dia.test.mjs`
Expected: FAIL (`Cannot find module .../js/core/dias.js`).

- [ ] **Step 3: Implementar `js/core/dias.js` e os ajustes em `store.js`**

Algoritmo de `abrirDia` (o resto as assinaturas e testes determinam):

```text
garantir p.rascunhos = { evolucao: {}, prescricao: {} }
EVOLUÇÃO, se p.evolucao?.dia !== dia:
  se p.evolucao?.dia >= hojeReal: rascunhos.evolucao[p.evolucao.dia] = p.evolucao
  p.evolucao = rascunhos.evolucao[dia]
            ?? da evolução salva no histórico (paciente, 'evolucao', dia):
               { dia, texto, escolhas, incluirExame, exameFisico, drenos, origem } vindos de texto + meta
            ?? null                       (a aba cria o rascunho novo, como hoje)
  delete rascunhos.evolucao[dia]
PRESCRIÇÃO, se existir p.prescricao:
  se não tem dia: p.prescricao.dia = hojeReal          (dado antigo)
  se p.prescricao.dia !== dia:
    rascunhos.prescricao[p.prescricao.dia] = p.prescricao
    se rascunhos.prescricao[dia]: p.prescricao = ele
    senão: base = guardado de maior dia < dia; se não houver, o de menor dia > dia
           p.prescricao = { ...structuredClone(base), dia, lancados: { dia, itens: {} } }
    delete rascunhos.prescricao[dia]
apagar de rascunhos.evolucao e rascunhos.prescricao as chaves < hojeReal
```

- [ ] **Step 4: Rodar e ver passar**

Run: `node --test tests/unit/` (todos, para pegar efeito da nova ordenação do histórico)
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add js/core/dias.js js/core/store.js tests/unit/preparar-dia.test.mjs
git commit -m "feat: núcleo de data de trabalho e rascunhos por dia"
```

### Task 2: Ligar a data de trabalho no app

**Files:**
- Modify: `js/ui/app.js`, `js/ui/paciente.js`, `js/ui/tab-prescricao.js`, `js/ui/tab-evolucao.js`, `js/ui/tab-modelos.js`, `js/ui/cabecalho.js`, `js/ui/lista.js`

**Interfaces:**
- Consumes: `dataTrabalhoValida`, `rotuloDia`, `abrirDia` (Task 1); `ultimoDoTipo(..., { ateODia })`.
- Produces (em `app`): `hoje() -> ISO` (data de trabalho válida ou real), `hojeReal() -> ISO`, `definirDataTrabalho(iso|null)` — grava `config.dataTrabalho = iso > real ? { data: iso, definidaEm: real } : null`, `salvar()`, `render()`.

- [ ] **Step 1: `app.js`** — `hoje()`, `hojeReal()`, `definirDataTrabalho()` como acima.
- [ ] **Step 2: `paciente.js`** — primeira linha de `renderPaciente`: `if (abrirDia(app.estado, p, app.hoje(), app.hojeReal())) app.salvar();` (antes de `renderCabecalho`, que usa `p.prescricao`).
- [ ] **Step 3: Salvar com a data aberta** — `salvarRx` em `tab-prescricao.js` e os dois `adicionarHistorico` de `tab-modelos.js` passam `dia: app.hoje()`; em `prescricao(p)`, prescrição criada ganha `dia: app.hoje()`; `ultimaRxSalva` usa `{ ateODia: hoje }`; em `tab-evolucao.js` o fallback do "Repetir evolução anterior" (linha ~498) usa `{ ateODia: hoje }`.
- [ ] **Step 4: Textos "hoje"** — trocar pelo `rotuloDia(hoje, app.hojeReal())`: etiquetas "evoluído/sem evolução/prescrito hoje" em `cabecalho.js` (~435-438) e `lista.js` (~181-182), texto do filtro `#filtro-pendentes-hoje` (~317), toasts de salvar/repetir e título "data e DPO de hoje" em `tab-evolucao.js`. Contagem da lixeira em `lista.js` (~228) passa a usar `app.hojeReal()`.
- [ ] **Step 5: Verificar** — Run: `npm run check:syntax && node --test tests/unit/ && node tests/e2e.mjs` → Expected: tudo OK (nada muda quando a data é hoje).
- [ ] **Step 6: Commit** — `git commit -m "feat: telas seguem a data de trabalho"` com os arquivos acima.

### Task 3: Seletor, faixa e jornada e2e

**Files:**
- Modify: `js/main.js` (`renderTopo`, `render`), `js/ui/icones.js`, `css/app.css`, `tests/e2e.mjs`

**Interfaces:**
- Consumes: `app.hoje/hojeReal/definirDataTrabalho` (Task 2), `rotuloDia` (Task 1), `modal`/`escolhas`/`botao` de `js/ui/dom.js`.
- Produces (ids usados pelo e2e): `#btn-data-trabalho`, `.faixa-preparo`, `#btn-voltar-hoje`.

- [ ] **Step 1: Ícone** — `calendario` em `js/ui/icones.js` (mesmo estilo de traço dos demais).
- [ ] **Step 2: Seletor** — em `.ferramentas` do `renderTopo` (visível no celular): botão `#btn-data-trabalho`, ícone `calendario`, texto `Hoje` ou `Amanhã · 19/12` / `21/12`. Abre `modal` "Preparar para qual dia?" com `escolhas` Hoje / Amanhã (DD/MM) / Depois de amanhã (DD/MM) e `input type="date"` "Outra data" (`min` = amanhã). Escolher chama `app.definirDataTrabalho` e fecha.
- [ ] **Step 3: Faixa** — em `render()`, se `app.hoje() !== app.hojeReal()`, primeiro filho de `principal`: `div.faixa-preparo[role=status]` com ícone, "Preparando para sex, 19/12 — não é hoje" e `botao('Voltar para hoje', { id: 'btn-voltar-hoje' })` → `app.definirDataTrabalho(null)`. CSS: `--ambar-suave`/`--ambar`, borda `--ambar`, `position: sticky; top: var(--topo)`, acima do conteúdo.
- [ ] **Step 4: Jornada e2e** — nova seção em `tests/e2e.mjs` depois de "13. Celular" e antes de "sem erros no console", no viewport de celular, paciente `idAlfa`:
  1. Na Evolução, guardar o texto da etiqueta de DPO do cabeçalho (`.etiqueta.petroleo`).
  2. Clicar `#btn-data-trabalho` → no `dialog[open]` clicar a opção que começa com "Amanhã".
  3. `verificar('preparar amanhã: faixa, DPO+1 e data de amanhã', ...)`: `.faixa-preparo` existe; DPO = anterior + 1; `h2` da evolução contém `Evolução - <data de amanhã>`.
  4. Em `#ev-obs` pôr `PREPARADO-AMANHA` (+ evento `input`), clicar "Salvar no histórico"; na Prescrição pôr `#dieta` = `Dieta pastosa (amanhã)` (+ `input`/`change`) e "Salvar no histórico". `captura('12-celular-preparando-amanha')`.
  5. Clicar `#btn-voltar-hoje`: `verificar('voltar para hoje não mistura os dias', ...)` — sem faixa, `#dieta` ≠ valor de amanhã, `#ev-obs` sem o marcador.
  6. Dia seguinte: `Page.addScriptToEvaluateOnNewDocument` com `Date` adiantado 24 h (construtor sem argumentos e `Date.now`), `irPara` a evolução do paciente; `verificar('no dia seguinte aparece o que foi preparado', ...)` — sem faixa, `#ev-obs` = marcador, e na Prescrição `#dieta` = `Dieta pastosa (amanhã)`. Remover o script (`Page.removeScriptToEvaluateOnNewDocument`).
- [ ] **Step 5: Rodar e ver a captura** — Run: `ORCA_BACKGROUND_LAUNCH=1 npm run verify` → Expected: `N/N verificações OK` incluindo as 3 novas; abrir `tests/output/12-celular-preparando-amanha.png` e conferir faixa, seletor e textos sem corte no celular.
- [ ] **Step 6: Commit** — `git commit -m "feat: seletor de dia, faixa de preparo e jornada e2e"`.

### Task 4: Bundle do Claude e entrega

**Files:**
- Modify: `prontuario-rapido-claude.html` (gerado; `.prompt.txt` sai junto e é ignorado)

- [ ] **Step 1:** Run: `npm run build:claude` → Expected: `Bundle gerado: ... + .prompt.txt`.
- [ ] **Step 2:** Run: `grep -c "btn-data-trabalho" prontuario-rapido-claude.html` → Expected: `1` ou mais.
- [ ] **Step 3: Commit** — `git commit -m "build: bundle do Claude com preparo de outro dia" -- prontuario-rapido-claude.html`. Push e atualização da `main` só se Daniel pedir.
