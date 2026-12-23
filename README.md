# Prontuário rápido

App web para Cirurgia Geral que monta textos prontos para colar no Tasy: evolução, prescrição, modelos de documentos e encaminhamentos. Feito para o computador do hospital e para o celular.

- Médico: Dr. Daniel Rust Elias - CRM 93656/MG
- Locais: **HP** (Hospital Padre Júlio Maria) e **RJ** (consultório). A escolha fica salva.
- HTML, CSS e JavaScript (módulos ES) puros: sem build, sem dependências.

## Como abrir

No celular: abra **https://danrust97.github.io/prontuario-rapido/** no navegador e use "Adicionar à tela inicial". Abra sempre pelo ícone: os dados ficam só naquele navegador. No artefato do Claude os dados ficam na conta do Claude; os dois não se conversam (use o backup para levar de um para o outro).

Antes de publicar qualquer mudança, rode `npm run build:claude` e `npm run verify`: o primeiro carimba a versão no `sw.js` e, sem esse carimbo, os celulares continuam na versão antiga.

No computador, para desenvolver: precisa do Node 22 ou mais novo.

```bash
npm start                       # http://127.0.0.1:8080/
node scripts/serve.mjs 9000     # outra porta
node scripts/serve.mjs --host 0.0.0.0   # acessível pelo celular na mesma rede
```

Abra o endereço no navegador. Pelo celular, use `http://<IP-do-computador>:8080/`. Sem HTTPS o navegador bloqueia a área de transferência moderna, e o app usa um modo alternativo de cópia que funciona igual.

Na primeira abertura entram dois pacientes **fictícios** de teste (Paciente Teste Alfa e Beta). Eles podem ir para a lixeira como qualquer paciente e voltar pelo botão de Configurações.

## Regras do texto

- Nada de dado clínico inventado: o que falta aparece como `<campo>` ou `[não informado]`.
- Texto para o Tasy sem markdown, sem emoji e sem subscrito (SatO2, não SatO₂). Títulos em maiúsculas.
- A IA só sugere. Tudo é revisado antes de salvar ou copiar.

## Telas

| Tela | O que faz |
| --- | --- |
| Lista | Filtros (todos, pós-op, alergia, sem resumo), lista do plantão por leito com quem já foi evoluído hoje, lixeira (apaga sozinha em 10 dias) e históricos de altas |
| Cabeçalho | Dados do paciente, DPO, alergia em destaque, pendências, alta prevista, função renal (ClCr por Cockcroft-Gault), copiar tudo para o Tasy; alta e lixeira em "⋯" |
| Resumo | Cola o texto (ou fotos) do prontuário e organiza por seções; propõe dados para o cabeçalho |
| Evolução | Escolha rápida em um toque, formato curto, UTI (PAM e Glasgow calculados), ditado por voz, foto de papel transcrita pela IA |
| Prescrição | Pré e pós-operatório, atalhos de medicamentos, alerta de alergia (direta, por classe e cruzada), de anticoagulante de casa e de função renal, grupos do Tasy, Modo Tasy item por item, revisão |
| Modelos | Admissão, descrição cirúrgica, passagem de plantão, resumo de alta, receita simples, alta de apendicectomia, controle especial |
| Encaminhamento | 55 especialidades do CFM e outros serviços, com tipo, prioridade, objetivo e CID |
| Procedimentos | 34 modelos de descrição de procedimento; os 12 marcados como rascunho ainda precisam de revisão médica. Acesso venoso central, paracentese, dreno de tórax e traqueostomia mostram o pedido de material para copiar |
| Histórico | Tudo que foi salvo, em pastas por dia |

## Atalhos

| Tecla | Ação |
| --- | --- |
| `Alt+N` | Novo paciente |
| `Alt+0` | Lista de pacientes |
| `Alt+1` … `Alt+5` | Resumo, Evolução, Prescrição, Modelos, Histórico do paciente aberto |
| `Alt+6` / `Alt+7` | Históricos (altas) / Lista do plantão |
| `Alt+8` | Encaminhamento |
| `/` | Buscar paciente |
| `Alt+-` / `Alt+=` | Diminuir / aumentar o texto (70% a 150%) |

## IA (opcional)

Sem chave, tudo funciona com regras locais. Para usar a IA (organizar resumo, transcrever foto, CHECAR da evolução, revisar prescrição, melhorar encaminhamento), configure em **Configurações** o provedor ativo: **Google Gemini** (`gemini-3.8-flash` padrão, `gemini-4-hydrogen`, `gemini-helium`; se um falhar, o app tenta os outros) ou **OpenAI / Codex** (`gpt-6.1-terra` padrão, `gpt-6.2-sol`, `gpt-5.6-luna`, `gpt-5.4`). As duas chaves e modelos ficam salvos no `localStorage` deste navegador.

Use apenas em computador de uso pessoal. O nome do paciente é retirado dos textos enviados à IA; nas fotos e prints, o médico cobre o nome com uma tarja antes do envio (`js/ui/tarja.js`) e digita o nome no cadastro. A foto da lista do plantão cria vários pacientes de uma vez, depois da conferência (`js/ui/importar-plantao.js`).

## Privacidade e dados

Os dados ficam no `localStorage` do navegador, neste computador. Nada vai para servidor, exceto o que for enviado à IA quando ela estiver ligada. Em Configurações há backup por texto (copiar e colar, compactado, começa com `PRONTUARIO-BACKUP-1:` e termina com `:FIM`) e por arquivo (JSON). Com senha (mínimo de 6 caracteres) o backup sai criptografado (`PRONTUARIO-BACKUP-2:`). Restaurar guarda os dados anteriores por até 10 dias: Configurações, "Desfazer restauração". Quando o espaço passa de 80%, a lista avisa; "Arquivar altas antigas" guarda as altas num arquivo separado e tira do app (importar esse arquivo soma os pacientes, sem substituir os atuais). O PIN só esconde a tela; não criptografa o que está guardado no aparelho.

No artefato do Claude os dados ficam na área privada da conta (`js/nuvem.js`, `js/core/juntar.js`), com uma cópia por dia de uso (últimos 10): Configurações, Backup, "⋯", "Voltar a um dia anterior". Lá a IA, o ditado e o PDF usam os recursos do próprio Claude (`js/claude.js`); neste app do navegador nada disso é usado. Se a conta não responder, o app avisa com uma faixa e o botão Backup copia e cola os dados. Passo a passo em `COMO-USAR-NO-CLAUDE.txt`.

## Verificações

```bash
npm run check:syntax   # node --check em todos os arquivos e imports relativos
npm test               # testes de lógica (node --test)
npm run e2e            # abre o app num Chrome/Edge sem janela (headless) e confere todas as telas
npm run verify         # os três
```

O `e2e` sobe um servidor temporário, conduz o navegador via DevTools Protocol, salva capturas em `tests/output/` e encerra tudo no final. Para escolher o navegador: `CHROME_PATH=/caminho/do/chrome npm run e2e`.

## Estrutura

```
index.html, manifest.webmanifest, sw.js
css/app.css            tema claro/escuro, layout de celular, impressão
fonts/                 Quicksand (OFL)
icons/logo.svg
js/main.js             barra superior, menu lateral, rotas, atalhos, configurações
js/ai.js               chamadas à IA (APIs REST do Google Gemini e OpenAI / Codex), sempre com plano B local
js/core/               regras e textos (sem DOM, testáveis no Node)
js/ui/                 telas
scripts/               servidor local e verificação de sintaxe
tests/                 testes de lógica e e2e
```
