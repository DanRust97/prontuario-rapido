# Preparar evolução e prescrição de outro dia — design

Data: 2026-12-17 · Aprovado por Daniel na conversa (mesmo celular, navegador).

## Intenção

Na véspera, em casa, Daniel prepara a evolução e a prescrição de amanhã (ou depois de amanhã)
de cada paciente e salva. No hospital, no dia, abre o paciente, completa com o exame do dia e
copia para o Tasy. Hoje isso é impossível: o app usa sempre a data do relógio e descarta o
rascunho de evolução quando o dia vira.

## Metas

- Escolher a data de trabalho: Hoje · Amanhã · Depois de amanhã · outra data (futura).
- Tudo segue a data escolhida: data da evolução, DPO, D do antibiótico, prescrição, lista
  ("evoluído/prescrito" naquele dia), modo visita, "Copiar tudo para o Tasy", modelos,
  encaminhamento e o que é salvo no histórico.
- Cada dia tem sua evolução e sua prescrição preparadas; preparar 20/12 não apaga 19/12.
- No dia real, ao abrir o paciente, aparece o que foi preparado para aquele dia.
- Prescrição continua contínua: um dia novo começa da prescrição do dia anterior mais recente
  (preparada ou real).

## Não-metas

- Sincronizar entre aparelhos (Daniel usa o mesmo celular pelo navegador; dados em localStorage).
- Datas passadas (corrigir ontem): fora do escopo; o seletor só aceita hoje em diante.

## Anti-metas (seria falha mesmo funcionando)

- Evoluir no plantão com data errada sem perceber. Por isso: faixa colorida visível em todas
  as telas quando a data não é hoje, e a data escolhida expira quando o dia real muda.
- Perder um rascunho preparado ao alternar entre dias.

## Abordagens consideradas

1. **Data de trabalho global (escolhida).** Um seletor no topo muda `app.hoje()`, que já é a
   fonte única de data da UI; quase todas as telas passam a seguir a data sem mudança.
   Custo: precisa de rascunhos por dia e histórico ordenado por dia.
2. Campo de data por paciente dentro de Evolução e Prescrição. Rejeitada: Daniel prepara todos
   os pacientes de uma vez; trocar a data paciente a paciente é lento e deixa lista/visita
   desalinhadas.
3. Lista separada de "evoluções agendadas". Rejeitada: duplica as telas de evolução e
   prescrição e não aproveita DPO/ATB calculados.

## Desenho

**Data de trabalho.** Guardada em `config.dataTrabalho = { data, definidaEm }` (persistida com
o resto, sobrevive a recarregar a aba). Vale só enquanto `definidaEm` for o dia real de hoje e
`data` for depois de hoje; caso contrário o app está em "Hoje". `app.hoje()` devolve a data de
trabalho válida ou a data real; `app.hojeReal()` devolve sempre a real.

**Seletor e faixa.** No topo (celular e computador) um botão compacto mostra "Hoje" ou
"Amanhã · 19/12"; abre opções Hoje, Amanhã, Depois de amanhã e Outra data (campo de data, mínimo
amanhã). Fora de hoje, uma faixa âmbar logo abaixo do topo em todas as telas:
"Preparando para sex, 19/12 — não é hoje" + botão "Voltar para hoje". Seguir STYLEGUIDE/tokens.

**Rascunhos por dia.** Paciente ganha `rascunhos = { evolucao: {}, prescricao: {} }` (por dia
ISO). `p.evolucao` e `p.prescricao` continuam sendo "o rascunho do dia aberto" (com `dia`), então
o resto do código não muda. Ao abrir o dia D:
- Evolução: se `p.evolucao.dia !== D`, guarda o atual em `rascunhos.evolucao[dia antigo]` e
  restaura `rascunhos.evolucao[D]`; se não houver, reconstrói da evolução salva no histórico
  para D (meta + texto); se não houver, rascunho novo (comportamento atual).
- Prescrição: idem com `rascunhos.prescricao`; se não houver nada para D, copia a prescrição do
  dia anterior mais recente (< D) entre o rascunho aberto e os guardados, zerando `lancados`.
- Rascunhos guardados de dias anteriores ao dia real são descartados ao abrir (o que foi salvo
  continua no histórico). Prescrição sem `dia` (dados antigos) conta como do dia real de hoje.
- Lógica em função pura no core (testável), chamada pelas abas.

**Histórico.** Prescrição salva passa `dia: app.hoje()` (hoje usa a data real). Modelos idem.
`historicoDe`/`ultimoDoTipo` ordenam por `dia` e depois `criadoEm`; buscas da "última salva"
ignoram dias depois do dia aberto (um rascunho preparado para 20/12 não vira "anterior" no dia 19).

**Lista e cabeçalho.** Textos "hoje" passam a citar a data quando não é hoje ("evoluído 19/12",
"sem evolução 19/12", filtro de pendentes). Contagem da lixeira usa a data real.

## Testes

- Um teste unitário (risco de perda de dados): alternar D+1 → D+2 → D+1 preserva cada rascunho;
  dia novo herda a prescrição anterior mais recente; prescrição antiga sem `dia` migra.
- Jornada no `tests/e2e.mjs`: escolher Amanhã, ver faixa e DPO+1, salvar evolução, voltar para
  hoje e conferir que a de hoje não mudou; simular o dia seguinte e ver o rascunho preparado.
- Captura de tela em viewport de celular.

## Deixado para quem implementa

Texto exato dos rótulos, ícone do seletor, posição fina no topo do celular, e se a aba
Histórico marca entradas futuras como "preparado".
