// Verificação ponta a ponta sem dependências: sobe o servidor local, abre o app num
// Chrome/Edge headless (sem janela) via CDP, percorre as telas principais e salva
// capturas em tests/output/. Uso: node tests/e2e.mjs   (CHROME_PATH=... para outro navegador)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarServidor } from '../scripts/serve.mjs';

const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SAIDA = join(RAIZ, 'tests', 'output');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function acharNavegador() {
  const candidatos = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ].filter(Boolean);
  const achado = candidatos.find((c) => existsSync(c));
  if (!achado) throw new Error('Chrome/Edge não encontrado. Defina CHROME_PATH.');
  return achado;
}

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pendentes = new Map();
    this.ouvintes = [];
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pendentes.has(msg.id)) {
        const { ok, falha } = this.pendentes.get(msg.id);
        this.pendentes.delete(msg.id);
        if (msg.error) falha(new Error(`${msg.error.message} ${msg.error.data || ''}`));
        else ok(msg.result);
      } else if (msg.method) for (const fn of this.ouvintes) fn(msg);
    });
  }
  aberto() {
    return new Promise((ok, falha) => {
      this.ws.addEventListener('open', ok, { once: true });
      this.ws.addEventListener('error', falha, { once: true });
    });
  }
  enviar(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, falha) => this.pendentes.set(id, { ok, falha }));
  }
}

const resultados = [];
function verificar(nome, cond, detalhe = '') {
  resultados.push({ nome, ok: Boolean(cond), detalhe });
  console.log(`${cond ? 'OK  ' : 'FALHA'} ${nome}${!cond && detalhe ? `\n      ${String(detalhe).slice(0, 400)}` : ''}`);
}

async function principal() {
  mkdirSync(SAIDA, { recursive: true });
  const servidor = criarServidor();
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}/`;
  const perfil = mkdtempSync(join(tmpdir(), 'pr-e2e-'));
  const nav = spawn(
    acharNavegador(),
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${perfil}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-gpu',
      '--window-size=1366,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  try {
    let porta;
    for (let i = 0; i < 100 && !porta; i += 1) {
      await espera(100);
      const f = join(perfil, 'DevToolsActivePort');
      if (existsSync(f)) porta = readFileSync(f, 'utf8').split('\n')[0].trim();
    }
    if (!porta) throw new Error('Navegador não abriu a porta de depuração.');
    const alvos = await (await fetch(`http://127.0.0.1:${porta}/json/list`)).json();
    const pagina = alvos.find((t) => t.type === 'page');
    const cdp = new CDP(pagina.webSocketDebuggerUrl);
    await cdp.aberto();

    const errosConsole = [];
    cdp.ouvintes.push((m) => {
      if (m.method === 'Runtime.exceptionThrown') errosConsole.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errosConsole.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errosConsole.push(`${m.params.entry.text} ${m.params.entry.url || ''}`);
    });
    await cdp.enviar('Runtime.enable');
    await cdp.enviar('Page.enable');
    await cdp.enviar('Log.enable');
    await cdp.enviar('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.enviar('Browser.grantPermissions', { origin: base.slice(0, -1), permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {});

    const js = async (fn, ...args) => {
      const r = await cdp.enviar('Runtime.evaluate', {
        expression: `(${fn})(...${JSON.stringify(args)})`,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const irPara = async (url) => {
      await cdp.enviar('Page.navigate', { url });
      for (let i = 0; i < 100; i += 1) {
        await espera(100);
        if (await js(() => document.readyState === 'complete' && Boolean(document.querySelector('.lateral a')))) return;
      }
      throw new Error(`Página não carregou: ${url}`);
    };
    const captura = async (nome) => {
      const { data } = await cdp.enviar('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      writeFileSync(join(SAIDA, `${nome}.png`), Buffer.from(data, 'base64'));
    };
    const tecla = async (code, key, vk, alt = true) => {
      const base2 = { modifiers: alt ? 1 : 0, code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
      await cdp.enviar('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base2 });
      if (!alt) await cdp.enviar('Input.dispatchKeyEvent', { type: 'char', text: key, ...base2 });
      await cdp.enviar('Input.dispatchKeyEvent', { type: 'keyUp', ...base2 });
      await espera(150);
    };
    // Utilitários dentro da página.
    const prep = () =>
      js(() => {
        window.abrirConfig = async () => {
          document.querySelector('[aria-label="Configurações"]').click();
          await new Promise((r) => setTimeout(r, 80));
        };
        window.fecharConfig = () => document.querySelector('dialog[open]')?.close();
        window.$ = (s) => document.querySelector(s);
        window.$$ = (s) => [...document.querySelectorAll(s)];
        window.botaoComTexto = (t, raiz = document) => [...raiz.querySelectorAll('button')].find((b) => b.textContent.trim() === t) || [...raiz.querySelectorAll('button')].find((b) => b.title === t);
        window.confirmarDialogo = async (t) => {
          await new Promise((r) => setTimeout(r, 50));
          const dlg = document.querySelector('dialog[open]');
          if (!dlg) throw new Error('diálogo não abriu');
          window.botaoComTexto(t, dlg).click();
          await new Promise((r) => setTimeout(r, 120));
        };
        window.digitar = (el, v) => {
          el.value = v;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        return true;
      });

    /* ---------------- 1. Abertura e lista ---------------- */
    await irPara(base);
    await prep();
    const topo = await js(() => ({
      titulo: document.title,
      texto: document.querySelector('.topbar').textContent,
      locais: $$('.locais button').map((b) => b.textContent),
      logo: Boolean($('.marca img[src="icons/logo.svg"]')),
      fonte: getComputedStyle(document.body).fontFamily,
      fundo: getComputedStyle(document.body).backgroundColor,
      menu: $$('.lateral a').map((a) => a.textContent.trim()),
      novoVermelho: getComputedStyle($('.lateral .novo')).backgroundColor,
    }));
    verificar('título e logo próprio', topo.titulo === 'Prontuário rápido' && topo.logo);
    verificar('seletor de local HP / RJ', JSON.stringify(topo.locais) === '["HP","RJ"]', topo.locais);
    verificar('fonte Quicksand e fundo branco no tema claro', topo.fonte.includes('Quicksand') && topo.fundo === 'rgb(255, 255, 255)', `${topo.fonte} ${topo.fundo}`);
    verificar(
      'menu lateral completo',
      ['Novo', 'Pacientes', 'Plantão', 'Resumo', 'Evolução', 'Prescrição', 'Modelos', 'Encaminhamento', 'Histórico', 'Históricos (altas)'].every((x) => topo.menu.includes(x)),
      topo.menu,
    );
    verificar('botão + novo paciente em vermelho', topo.novoVermelho === 'rgb(208, 20, 47)', topo.novoVermelho);
    await espera(400);
    const fonteCarregou = await js(() => document.fonts.check('16px Quicksand'));
    verificar('fonte Quicksand carregada localmente', fonteCarregou);

    const lista = await js(() => ({
      cartoes: $$('.cartao-paciente').map((c) => c.textContent),
      pilulas: Object.fromEntries($$('.pilula').map((p) => [p.dataset.filtro, Number(p.querySelector('.n').textContent)])),
      alergiaVermelha: getComputedStyle($('.cartao-paciente .alergia-texto')).color,
    }));
    verificar('2 pacientes fictícios pré-carregados', lista.cartoes.length === 2 && lista.cartoes.every((t) => t.includes('fictício')), lista.cartoes);
    verificar(
      'filtros com contagem',
      JSON.stringify(lista.pilulas) === JSON.stringify({ todos: 2, posop: 1, alergia: 1, semResumo: 1, lixeira: 0 }),
      JSON.stringify(lista.pilulas),
    );
    verificar('cartão mostra DPO e alergia em vermelho', lista.cartoes.some((t) => t.includes('1º DPO') && t.includes('Alergia: Dipirona')) && lista.alergiaVermelha === 'rgb(208, 20, 47)');
    await captura('01-lista');

    /* ---------------- 2. Lista do plantão ---------------- */
    await tecla('Digit7', '7', 55);
    const plantao = await js(() => ({
      hash: location.hash,
      leitos: $$('.tabela-plantao tbody .leito').map((t) => t.textContent),
      status: $$('.tabela-plantao tbody [data-evolucao]').map((t) => t.textContent),
      pend: $('.tabela-plantao tbody').textContent,
    }));
    verificar('Alt+7 abre a lista do plantão', plantao.hash === '#/lista/plantao', plantao.hash);
    verificar('plantão ordenado por leito', JSON.stringify(plantao.leitos) === '["112","204"]', plantao.leitos);
    verificar('evoluído hoje (verde) / sem evolução hoje (vermelho)', JSON.stringify(plantao.status) === '["evoluído hoje","sem evolução hoje"]', plantao.status);
    verificar('plantão mostra pendências abertas', plantao.pend.includes('Hemograma de controle'));
    await captura('02-plantao');

    /* ---------------- 3. Evolução ---------------- */
    const idAlfa = await js(() => JSON.parse(localStorage.getItem('prontuario-rapido:v1')).pacientes.find((p) => p.nome.includes('Alfa')).id);
    await irPara(`${base}#/p/${idAlfa}/evolucao`);
    await prep();
    const ev1 = await js(() => $('#saida-evolucao').value);
    const hojeBR = new Date().toLocaleDateString('pt-BR');
    verificar('evolução com data de hoje e DPO', ev1.startsWith(`EVOLUÇÃO - CIRURGIA GERAL - ${hojeBR}\nPaciente Teste Alfa (fictício) - Leito 204 - 1º DPO de Apendicectomia convencional`), ev1);
    verificar(
      'frases padrão do PDF e exame físico incluído por padrão',
      ev1.includes('Paciente em leito de enfermaria, sem queixas álgicas espontâneas.\nAceitando bem dieta líquida.\nSem náuseas ou vômitos.\nDiurese presente e espontânea.\nEvacuação presente.\nDeambulando ativamente, sem auxílio.\nFerida operatória de bom aspecto, seca.') &&
        ev1.includes('EXAME FÍSICO:\nBom estado geral, lúcida, afebril.\nEstável hemodinamicamente.\nEupneica em AA.\nAbdome flácido, indolor, sem sinais de irritação peritoneal.') &&
        (await js(() => $('#incluir-exame').checked === true)),
      ev1,
    );
    const ev2 = await js(async () => {
      botaoComTexto('náuseas + vômitos').click();
      $('#incluir-exame').click();
      digitar($('[data-sinal="sat"]'), '97');
      digitar($('#ev-conduta'), 'Manter conduta');
      $('#condutas-alta input[type="checkbox"]').click();
      const semExame = $('#saida-evolucao').value;
      $('#incluir-exame').click();
      return { semExame, comExame: $('#saida-evolucao').value };
    });
    verificar('um toque muda a frase e conduta de alta entra', ev2.semExame.includes('Presença de náuseas e vômitos.') && ev2.semExame.includes('Alta hospitalar com antibioticoterapia, se indicada.'), ev2.semExame);
    verificar('desmarcar exame físico remove e marcar restaura', !ev2.semExame.includes('EXAME FÍSICO:') && ev2.comExame.includes('Bom estado geral, lúcida, afebril.'));
    verificar('SatO2 sem subscrito', ev2.comExame.includes('SatO2 97%') && !ev2.comExame.includes('₂'));
    const ev3 = await js(async () => {
      botaoComTexto('Redigir com IA').click();
      await new Promise((r) => setTimeout(r, 300));
      return { texto: $('#saida-evolucao').value, icone: !!botaoComTexto('Redigir com IA')?.querySelector('.ico svg') };
    });
    verificar('Redigir sem chave usa regras locais e acrescenta CHECAR', /\nCHECAR:\n1- Alergia: Dipirona/.test(ev3.texto), ev3.texto);
    verificar('botão mantém o ícone depois de "Aguarde…"', ev3.icone);
    verificar('sem a parte de UTI na evolução (pedido do médico)', !(await js(() => Boolean($('#uti')))));
    const telaDiv = await js(async () => {
      $('#btn-tela-dividida')?.click();
      await new Promise((r) => setTimeout(r, 100));
      const aberto = Boolean($('#painel-tela-dividida'));
      $('#btn-tela-dividida')?.click();
      return aberto;
    });
    verificar('Modo tela dividida mostra histórico ao lado da evolução', telaDiv);
    await captura('03-evolucao');
    const copia = await js(async () => {
      botaoComTexto('Copiar', $('#saida-evolucao').closest('.card')).click();
      await new Promise((r) => setTimeout(r, 200));
      try {
        return await navigator.clipboard.readText();
      } catch (e) {
        return `ERRO ${e.message}`;
      }
    });
    verificar('Copiar leva o texto da evolução para a área de transferência', copia.startsWith('EVOLUÇÃO - CIRURGIA GERAL'), copia.slice(0, 120));
    const salvo = await js(async () => {
      botaoComTexto('Salvar no histórico').click();
      await new Promise((r) => setTimeout(r, 200));
      botaoComTexto('Salvar no histórico').click();
      await new Promise((r) => setTimeout(r, 450));
      const est = JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
      const hoje = new Date();
      const iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
      return {
        cab: $('.cabecalho').textContent,
        evolHoje: est.historico.filter((h) => h.pacienteId === est.config.ultimoPaciente && h.tipo === 'evolucao' && h.dia === iso).length,
      };
    });
    verificar('salvar marca "evoluído hoje" e salvar de novo atualiza a mesma evolução', salvo.cab.includes('evoluído hoje') && salvo.evolHoje === 1, JSON.stringify(salvo));

    /* ---------------- 4. Prescrição ---------------- */
    await tecla('Digit3', '3', 51);
    await prep();
    const rx = await js(() => ({
      hash: location.hash,
      alerta: $('#alerta-alergia')?.textContent || '',
      corAlerta: $('#alerta-alergia') ? getComputedStyle($('#alerta-alergia')).color : '',
      texto: $('#saida-prescricao').value,
      linhaAlergica: $$('.tabela-meds tr.alergico').length,
    }));
    verificar('Alt+3 abre a Prescrição', rx.hash.endsWith('/prescricao'), rx.hash);
    verificar('alerta vermelho de alergia (Dipirona)', rx.alerta.includes('ALERTA DE ALERGIA') && rx.alerta.includes('Dipirona') && rx.corAlerta === 'rgb(208, 20, 47)' && rx.linhaAlergica >= 1, rx.alerta);
    verificar(
      'texto por grupos do Tasy',
      ['\nDIETA\n', '\nSOLUÇÕES\n', '\nMEDICAMENTOS\n', '\nRECOMENDAÇÕES\n'].every((g) => rx.texto.includes(g)) && rx.texto.includes('Tramadol 50 mg/mL 100 mg (2 mL) diluído em SF 0,9% 100 mL EV 8/8h se necessário (dor forte)'),
      rx.texto,
    );
    const tasy = await js(async () => {
      $('#modo-tasy').click();
      const painel = $('#painel-tasy');
      const tramadol = [...painel.querySelectorAll('.item-tasy')].find((i) => i.textContent.includes('Tramadol'));
      const campos = Object.fromEntries([...tramadol.querySelectorAll('.campo-tasy')].map((c) => [c.querySelector('small').textContent, c.querySelector('b').textContent]));
      const destaque = Boolean(tramadol.querySelector('.campo-tasy.destaque'));
      tramadol.querySelector('input[type=checkbox]').click();
      return { campos, destaque, lancados: $('#painel-tasy header .etiqueta').textContent, ordem: [...tramadol.querySelectorAll('.campo-tasy small')].map((s) => s.textContent) };
    });
    verificar(
      'modo Tasy: campos na ordem da tela, horários e "se necessário" destacado',
      JSON.stringify(tasy.ordem) === JSON.stringify(['Medicamento', 'Unidade', 'Dose', 'Intervalo', 'Horários', 'Via', 'Diluição', 'Se necessário']) &&
        tasy.campos['Horários'] === '06 14 22' &&
        tasy.campos.Dose === '100' &&
        tasy.campos.Unidade === 'mg' &&
        tasy.destaque,
      JSON.stringify(tasy),
    );
    verificar('caixinha "lançado" conta itens', /^1\/\d+ lançados$/.test(tasy.lancados), tasy.lancados);
    const revisao = await js(async () => {
      botaoComTexto('Revisar com IA').click();
      await new Promise((r) => setTimeout(r, 300));
      return $('#revisao')?.textContent || '';
    });
    verificar('revisão aponta alergia e interação (sem IA configurada)', revisao.includes('ALERGIA') && revisao.includes('INTERAÇÃO') && revisao.includes('IA não configurada'), revisao.slice(0, 300));
    const atalho = await js(async () => {
      digitar($('#busca-med'), 'cefazolina');
      await new Promise((r) => setTimeout(r, 80));
      botaoComTexto('Cefazolina profilaxia 2 g EV na indução').click();
      await new Promise((r) => setTimeout(r, 100));
      return $('#saida-prescricao').value;
    });
    verificar('atalho de medicação adiciona item', atalho.includes('Cefazolina (profilaxia) 2 g EV na indução - 3 g se ≥ 120 kg; repique 4/4h'), atalho);
    const buscaMed = await js(async () => {
      digitar($('#busca-med'), 'ceftriaxona');
      await new Promise((r) => setTimeout(r, 80));
      const qtd = $$('#atalhos-med .opcao').length;
      digitar($('#busca-med'), '');
      return qtd;
    });
    verificar('busca inteligente de medicamentos filtra atalhos', buscaMed === 1, buscaMed);
    const troca = await js(async () => {
      $('#btn-substituir-alergia')?.click();
      await new Promise((r) => setTimeout(r, 120));
      return { texto: $('#saida-prescricao').value, alerta: $('#alerta-alergia')?.textContent || '' };
    });
    verificar('substituir alergênico troca Dipirona por Paracetamol', troca.texto.includes('Paracetamol 750 mg VO 6/6h') && !troca.alerta, JSON.stringify(troca));
    await captura('04-prescricao');

    /* ---------------- 5. Modelos ---------------- */
    await tecla('Digit4', '4', 52);
    await prep();
    const modelo = await js(async () => {
      $('[data-modelo="altaApendicectomia"]').click();
      await new Promise((r) => setTimeout(r, 100));
      return { total: $$('[data-modelo]').length, texto: $('#texto-modelo').value };
    });
    verificar('8 modelos disponíveis', modelo.total === 8, modelo.total);
    verificar(
      'Alta - Apendicectomia preenchida com paciente e local',
      modelo.texto.startsWith('RECEITUARIO\n\nPaciente: Paciente Teste Alfa (fictício)\n\nUSO ORAL') && modelo.texto.endsWith('HOSPITAL PADRE JÚLIO MARIA (HPJM)\nRua Maria Olinda, nº 132, Centro, Manhumirim-MG\nTel (33) 3341-1569'),
      modelo.texto,
    );
    const meuMod = await js(async () => {
      $('#btn-novo-meu-modelo').click();
      await new Promise((r) => setTimeout(r, 80));
      const dlg = $('dialog[open]');
      digitar(dlg.querySelector('#meu-modelo-titulo'), 'Termo rápido');
      digitar(dlg.querySelector('#meu-modelo-texto'), 'Paciente: {{nome}} - Leito {{leito}}');
      botaoComTexto('Salvar modelo', dlg).click();
      await new Promise((r) => setTimeout(r, 150));
      return { texto: $('#texto-modelo').value, qtd: $$('[data-meu-modelo]').length };
    });
    verificar('Meus modelos cria e preenche variáveis do paciente', meuMod.qtd === 1 && meuMod.texto === 'Paciente: Paciente Teste Alfa (fictício) - Leito 204', JSON.stringify(meuMod));
    await captura('05-modelos');

    /* ---------------- 6. Encaminhamento ---------------- */
    await tecla('Digit8', '8', 56);
    await prep();
    const enc = await js(() => ({
      esp: $$('#especialidade optgroup')[0].children.length,
      outros: $$('#especialidade optgroup')[1].children.length,
      texto: $('#saida-encaminhamento').value,
    }));
    verificar('55 especialidades CFM + outros serviços', enc.esp === 55 && enc.outros === 9, `${enc.esp}/${enc.outros}`);
    verificar(
      'encaminhamento formatado (Cardiologia = risco cirúrgico)',
      enc.texto.includes('ENCAMINHAMENTO - AMBULATORIAL') && enc.texto.includes('Ao(À) colega de Cardiologia') && enc.texto.includes('Objetivo: Risco cirúrgico pré-operatório') && enc.texto.includes('Agradeço a atenção e coloco-me à disposição.'),
      enc.texto,
    );
    const parecerTxt = await js(async () => {
      botaoComTexto('Solicitação de parecer (hospitalar)').click();
      await new Promise((r) => setTimeout(r, 120));
      const txt = $('#saida-encaminhamento').value;
      botaoComTexto('Encaminhamento ambulatorial').click();
      await new Promise((r) => setTimeout(r, 120));
      return txt;
    });
    verificar('modo Solicitação de parecer (hospitalar) gera parecer', parecerTxt.includes('SOLICITAÇÃO DE PARECER HOSPITALAR - CARDIOLOGIA'), parecerTxt);
    await captura('06-encaminhamento');

    /* ---------------- 7. Resumo ---------------- */
    await tecla('Digit1', '1', 49);
    await prep();
    const resumo = await js(async () => {
      $('#organizar-sem-ia').click();
      await new Promise((r) => setTimeout(r, 200));
      return { texto: $('#resumo-organizado').value, propostas: $('#propostas')?.textContent || '' };
    });
    verificar('Resumo organiza em seções + FALTANDO NO PRONTUÁRIO', ['IDENTIFICAÇÃO', 'ALERGIAS', 'ANTIBIÓTICOS (dia de uso)', 'FALTANDO NO PRONTUÁRIO'].every((s) => resumo.texto.includes(s)), resumo.texto);
    verificar('propostas para o cabeçalho só com "Aplicar"', resumo.propostas.includes('Aplicar'), resumo.propostas);
    await captura('07-resumo');

    /* ---------------- 8. Histórico ---------------- */
    await tecla('Digit5', '5', 53);
    await prep();
    const hist = await js(() => ({ tipos: $$('.entrada-historico').map((e) => e.dataset.tipo), dias: $$('.pasta-dia').map((d) => d.dataset.dia) }));
    verificar('histórico do mais novo ao mais antigo, por dia', hist.tipos.filter((t) => t === 'evolucao').length === 2 && hist.dias.length === 2, JSON.stringify(hist));
    const apagou = await js(async () => {
      $('#btn-registrar-evento')?.click();
      await new Promise((r) => setTimeout(r, 80));
      const dlg = $('dialog[open]');
      digitar(dlg.querySelector('#hist-lab-nome'), 'Hb');
      digitar(dlg.querySelector('#hist-lab-valor'), '11,8');
      botaoComTexto('Registrar', dlg).click();
      await new Promise((r) => setTimeout(r, 120));
      const temLab = $('[data-aba="historico"]').textContent.includes('Hb: 11,8');
      const antes = $$('.entrada-historico').length;
      botaoComTexto('Apagar', $('.entrada-historico')).click();
      await confirmarDialogo('Apagar');
      return [temLab, antes, $$('.entrada-historico').length];
    });
    verificar('Histórico registra exame lab no comparativo e Apagar pede confirmação', apagou[0] && apagou[2] === apagou[1] - 1, apagou);
    await captura('08-historico');

    /* ---------------- 9. Atalhos, zoom, tema e local ---------------- */
    await tecla('Slash', '/', 191, false);
    verificar('"/" foca a busca', await js(() => document.activeElement?.id === 'busca'));
    await js(() => document.activeElement.blur());
    await tecla('Equal', '=', 187);
    const zoom = await js(async () => {
      await abrirConfig();
      const r = { z: getComputedStyle(document.documentElement).fontSize, rotulo: $$('.zoom button')[1].textContent };
      fecharConfig();
      return r;
    });
    verificar('Alt+= aumenta o zoom (110%)', zoom.rotulo === '110%' && zoom.z === '17.6px', JSON.stringify(zoom));
    await tecla('Minus', '-', 189);
    const tema = await js(async () => {
      await abrirConfig();
      $('#btn-tema').click();
      const escuro = { tema: document.documentElement.dataset.tema, fundo: getComputedStyle(document.body).backgroundColor, botao: $('#btn-tema').textContent };
      fecharConfig();
      return escuro;
    });
    verificar('tema escuro', tema.tema === 'escuro' && tema.fundo !== 'rgb(255, 255, 255)' && tema.botao.includes('Tema claro'), JSON.stringify(tema));
    await irPara(`${base}#/p/${idAlfa}/evolucao`);
    await prep();
    await captura('09-tema-escuro');
    await js(async () => {
      await abrirConfig();
      $('#btn-tema').click();
      fecharConfig();
    });
    const local = await js(async () => {
      botaoComTexto('RJ', $('.locais')).click();
      location.hash = location.hash.replace('/evolucao', '/encaminhamento');
      await new Promise((r) => setTimeout(r, 200));
      return $('#saida-encaminhamento').value.split('\n')[0];
    });
    verificar('local RJ muda o endereço nos textos', local === 'CONSULTÓRIO', local);
    await js(() => botaoComTexto('HP', $('.locais')).click());

    /* ---------------- 10. Lixeira, alta e reinternar ---------------- */
    const ciclo = await js(async () => {
      const est = () => JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
      const idBeta = est().pacientes.find((p) => p.nome.includes('Beta')).id;
      const idA = est().pacientes.find((p) => p.nome.includes('Alfa')).id;
      const aguardar = () => new Promise((r) => setTimeout(r, 400));
      location.hash = `#/p/${idBeta}/evolucao`;
      await aguardar();
      botaoComTexto('Mover para a lixeira').click();
      await confirmarDialogo('Mover para a lixeira');
      await aguardar();
      const naLixeira = est().pacientes.find((p) => p.id === idBeta).status;
      location.hash = '#/lista/lixeira';
      await aguardar();
      const textoLixeira = $('.cartoes').textContent;
      botaoComTexto('Restaurar').click();
      await aguardar();
      const restaurado = est().pacientes.find((p) => p.id === idBeta).status;
      location.hash = `#/p/${idA}/evolucao`;
      await aguardar();
      botaoComTexto('Dar alta').click();
      await confirmarDialogo('Dar alta');
      await aguardar();
      const alta = { hash: location.hash, status: est().pacientes.find((p) => p.id === idA).status, n: String(est().pacientes.filter((p) => p.status === 'alta').length) };
      botaoComTexto('Reinternar').click();
      await confirmarDialogo('Reinternar');
      await aguardar();
      return { naLixeira, textoLixeira, restaurado, alta, reinternado: est().pacientes.find((p) => p.id === idA).status };
    });
    verificar('mover para a lixeira (com confirmação) e restaurar', ciclo.naLixeira === 'lixeira' && ciclo.textoLixeira.includes('apaga em 10 dia(s)') && ciclo.restaurado === 'ativo', JSON.stringify(ciclo));
    verificar('dar alta leva a Históricos (altas) e Reinternar devolve', ciclo.alta.status === 'alta' && ciclo.alta.n === '1' && ciclo.reinternado === 'ativo', JSON.stringify(ciclo.alta));

    /* ---------------- 11. Novo paciente (Alt+N) ---------------- */
    await tecla('KeyN', 'n', 78);
    const novo = await js(async () => {
      const dlg = $('dialog[open]');
      digitar(dlg.querySelector('[name="nome"]'), 'Paciente Teste Gama (fictício)');
      digitar(dlg.querySelector('[name="leito"]'), '301');
      digitar(dlg.querySelector('[name="alergias"]'), 'Penicilina');
      botaoComTexto('Criar paciente', dlg).click();
      // A gravação é adiada: num computador lento 400 ms não bastavam.
      let est;
      let p;
      for (let i = 0; i < 50 && !p; i += 1) {
        await new Promise((r) => setTimeout(r, 100));
        est = JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
        p = est.pacientes.find((x) => x.nome.includes('Gama'));
      }
      return { hash: location.hash, modelo: p?.prescricao?.modelo, total: est.pacientes.length };
    });
    verificar('Alt+N cria paciente que começa no pré-operatório', novo.modelo === 'pre' && novo.total === 3 && novo.hash.endsWith('/resumo'), JSON.stringify(novo));

    /* ---------------- 11b. Colar do Tasy ---------------- */
    await irPara(`${base}#/lista/todos`);
    await prep();
    const importado = await js(async () => {
      $('#btn-colar-tasy').click();
      await new Promise((r) => setTimeout(r, 80));
      const d1 = $('dialog[open]');
      digitar(d1.querySelector('#importar-tasy-texto'), 'Paciente: Teste Tasy (fictício), 45 anos, sexo M, Leito 305, peso 82 kg.\nHD: Hérnia inguinal.\nAlergia: Sulfa.');
      botaoComTexto('Extrair e revisar', d1).click();
      await new Promise((r) => setTimeout(r, 120));
      const d2 = $('dialog[open]');
      const pre = { nome: d2?.querySelector('[name="nome"]')?.value, leito: d2?.querySelector('[name="leito"]')?.value };
      botaoComTexto('Cancelar', d2).click();
      return pre;
    });
    verificar('Colar do Tasy extrai dados para novo paciente', importado.nome === 'Teste Tasy (fictício)' && importado.leito === '305', JSON.stringify(importado));

    /* ---------------- 11c. Configurações (Gemini + OpenAI / Codex) ---------------- */
    const cfgModal = await js(async () => {
      $('[aria-label="Configurações"]').click();
      await new Promise((r) => setTimeout(r, 80));
      const dlg = $('dialog[open]');
      const texto = dlg?.textContent || '';
      const phGemini = dlg?.querySelector('#cfg-chave-gemini')?.getAttribute('placeholder') || '';
      const phOpenAI = dlg?.querySelector('#cfg-chave-openai')?.getAttribute('placeholder') || '';
      const modelosGemini = [...(dlg?.querySelectorAll('#cfg-modelo-ia option') || [])].map((o) => o.value);
      const modelosOpenAI = [...(dlg?.querySelectorAll('#cfg-modelo-openai option') || [])].map((o) => o.value);
      const selGemini = dlg?.querySelector('#cfg-modelo-ia')?.value || '';
      const selOpenAI = dlg?.querySelector('#cfg-modelo-openai')?.value || '';
      botaoComTexto('OpenAI / Codex', dlg).click();
      botaoComTexto('Salvar', dlg).click();
      await new Promise((r) => setTimeout(r, 350));
      const est = JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
      $('[aria-label="Configurações"]').click();
      await new Promise((r) => setTimeout(r, 80));
      const dlg2 = $('dialog[open]');
      const ativoOpenAI = botaoComTexto('OpenAI / Codex', dlg2)?.getAttribute('aria-pressed');
      botaoComTexto('Google Gemini', dlg2).click();
      botaoComTexto('Salvar', dlg2).click();
      await new Promise((r) => setTimeout(r, 350));
      return { texto, phGemini, phOpenAI, modelosGemini, modelosOpenAI, selGemini, selOpenAI, provedorSalvo: est.config.iaProvedor, ativoOpenAI };
    });
    verificar(
      'Configurações suporta Google Gemini e OpenAI / Codex juntos',
      cfgModal.texto.includes('Google Gemini') &&
        cfgModal.texto.includes('OpenAI / Codex') &&
        cfgModal.phGemini === 'AIza…' &&
        cfgModal.phOpenAI === 'sk-…' &&
        cfgModal.selGemini === 'gemini-3.8-flash' &&
        cfgModal.selOpenAI === 'gpt-6.1-terra' &&
        cfgModal.modelosGemini.every((m) => m.startsWith('gemini-')) &&
        cfgModal.modelosOpenAI.every((m) => m.startsWith('gpt-')) &&
        cfgModal.provedorSalvo === 'openai' &&
        cfgModal.ativoOpenAI === 'true',
      JSON.stringify(cfgModal),
    );

    /* ---------------- 12. Persistência ---------------- */
    await js(async () => {
      await abrirConfig();
      $$('.zoom button')[2].click();
      fecharConfig();
    });
    await espera(400);
    await irPara(base);
    await prep();
    const persistiu = await js(async () => {
      await abrirConfig();
      const r = { cartoes: $$('.cartao-paciente').length, zoom: $$('.zoom button')[1].textContent };
      fecharConfig();
      return r;
    });
    verificar('dados e zoom continuam após recarregar', persistiu.cartoes === 3 && persistiu.zoom === '110%', JSON.stringify(persistiu));
    await js(async () => {
      await abrirConfig();
      $$('.zoom button')[1].click();
      fecharConfig();
    });

    /* ---------------- 13. Celular ---------------- */
    await cdp.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await irPara(`${base}#/p/${idAlfa}/evolucao`);
    await prep();
    const celular = await js(() => {
      const nav = getComputedStyle($('.lateral'));
      const visiveis = $$('.lateral a').filter((a) => getComputedStyle(a).display !== 'none');
      const abasDisplay = getComputedStyle($('.abas')).display;
      const voltarVisivel = getComputedStyle($('#btn-voltar-lista')).display !== 'none';
      return {
        pos: nav.position,
        bottom: nav.bottom,
        largura: document.documentElement.scrollWidth,
        navOverflow: $('.lateral').scrollWidth,
        itensVisiveis: visiveis.length,
        abasDisplay,
        voltarVisivel,
      };
    });
    verificar(
      'celular: barra inferior de 5 itens sem corte, grade de abas 3 colunas e botão voltar',
      celular.pos === 'fixed' &&
        celular.bottom === '0px' &&
        celular.largura <= 390 &&
        celular.navOverflow <= 390 &&
        celular.itensVisiveis === 5 &&
        celular.abasDisplay === 'grid' &&
        celular.voltarVisivel,
      JSON.stringify(celular),
    );
    await captura('10-celular-evolucao');
    await irPara(`${base}#/p/${idAlfa}/prescricao`);
    await captura('12-celular-prescricao');
    await irPara(`${base}#/lista/todos`);
    await captura('11-celular-lista');

    /* ---------------- 14. Preparar amanhã (celular) ---------------- */
    const dataBR = (desloc) => {
      const d = new Date();
      d.setDate(d.getDate() + desloc);
      return d.toLocaleDateString('pt-BR');
    };
    const aba = (nome) => js((id, n) => { location.hash = `#/p/${id}/${n}`; }, idAlfa, nome).then(() => espera(400)).then(prep);
    const isoHoje = (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();
    await irPara(`${base}#/p/${idAlfa}/prescricao`);
    await prep();
    const dietaHojeAntes = await js(() => $('#dieta')?.value);
    await aba('evolucao');
    const dpoHoje = await js(() => parseInt($('.etiqueta.petroleo')?.textContent || 'NaN', 10));
    await js(async () => {
      $('#btn-data-trabalho').click();
      await new Promise((r) => setTimeout(r, 200));
      [...$('dialog[open]').querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Amanhã')).click();
      await new Promise((r) => setTimeout(r, 400));
    });
    await prep();
    const prepAmanha = await js(() => ({
      faixa: Boolean($('.faixa-preparo')),
      dpo: parseInt($('.etiqueta.petroleo')?.textContent || 'NaN', 10),
      titulos: $$('h2').map((e) => e.textContent),
    }));
    verificar(
      'preparar amanhã: faixa, DPO+1 e data de amanhã',
      prepAmanha.faixa && prepAmanha.dpo === dpoHoje + 1 && prepAmanha.titulos.some((t) => t.includes(`Evolução - ${dataBR(1)}`)),
      JSON.stringify({ dpoHoje, ...prepAmanha }),
    );
    await js(async () => {
      const obs = $('#ev-obs');
      obs.value = 'PREPARADO-AMANHA';
      obs.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 100));
      botaoComTexto('Salvar no histórico').click();
    });
    await aba('prescricao');
    const dietaAmanha = await js(async (antes) => {
      botaoComTexto('Pós-operatório (rascunho)').click();
      await new Promise((r) => setTimeout(r, 200));
      const dlg = $('dialog[open]');
      if (dlg) botaoComTexto('Substituir', dlg).click();
      await new Promise((r) => setTimeout(r, 300));
      const sel = $('#dieta');
      const valor = [...sel.options].map((o) => o.value).findLast((v) => v && v !== '__outra' && v !== sel.value && v !== antes);
      sel.value = valor;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 150));
      botaoComTexto('Salvar no histórico').click();
      await new Promise((r) => setTimeout(r, 200));
      const alerta = $('dialog[open]');
      if (alerta) botaoComTexto('Confirmar assim mesmo', alerta)?.click();
      await new Promise((r) => setTimeout(r, 200));
      return valor;
    }, dietaHojeAntes);
    await captura('13-celular-preparando-amanha');
    await aba('historico');
    const histDia = await js(async () => {
      $('#btn-registrar-evento').click();
      await new Promise((r) => setTimeout(r, 200));
      const v = $('#hist-evento-dia')?.value;
      $('dialog[open]')?.close();
      await new Promise((r) => setTimeout(r, 100));
      return v;
    });
    await js(async () => {
      $('#btn-voltar-hoje').click();
      await new Promise((r) => setTimeout(r, 400));
    });
    await aba('prescricao');
    const hojeDieta = await js(() => ({ faixa: Boolean($('.faixa-preparo')), dieta: $('#dieta')?.value }));
    await aba('evolucao');
    const hojeObs = await js(() => $('#ev-obs')?.value || '');
    verificar(
      'voltar para hoje não mistura os dias (nem após Pós-operatório)',
      !hojeDieta.faixa && hojeDieta.dieta === dietaHojeAntes && !hojeObs.includes('PREPARADO-AMANHA'),
      JSON.stringify({ hojeDieta, dietaHojeAntes, dietaAmanha, hojeObs }),
    );
    const resumo10 = await js(() => $('.resumo-10s')?.textContent || '');
    verificar(
      'em hoje, resumo 10s e data de exame não usam o dia preparado',
      histDia === isoHoje && !resumo10.includes(`Última evolução (${dataBR(1)})`),
      JSON.stringify({ histDia, isoHoje, resumo10: resumo10.slice(0, 240) }),
    );
    await aba('prescricao');
    const dietaRepetida = await js(async () => {
      botaoComTexto('Repetir a última prescrição').click();
      await new Promise((r) => setTimeout(r, 200));
      const dlg = $('dialog[open]');
      const carregar = dlg && botaoComTexto('Carregar', dlg);
      if (dlg && !carregar) return `dialogo: ${dlg.textContent.slice(0, 120)}`;
      carregar?.click();
      await new Promise((r) => setTimeout(r, 300));
      return $('#dieta')?.value;
    });
    verificar('"Repetir a última prescrição" em hoje não traz a preparada para amanhã', dietaRepetida !== dietaAmanha && !String(dietaRepetida).startsWith('dialogo'), JSON.stringify({ dietaRepetida, dietaAmanha }));
    await espera(400);
    const { identifier: scriptAmanha } = await cdp.enviar('Page.addScriptToEvaluateOnNewDocument', {
      source: '(() => { const R = Date; const off = 864e5; class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off); } static now() { return R.now() + off; } } window.Date = D; })();',
    });
    await irPara(`${base}?dia-seguinte#/p/${idAlfa}/evolucao`);
    await prep();
    const diaSeguinte = await js(() => ({ faixa: Boolean($('.faixa-preparo')), obs: $('#ev-obs')?.value || '', agora: new Date().toDateString() }));
    await aba('prescricao');
    diaSeguinte.dieta = await js(() => $('#dieta')?.value);
    verificar(
      'no dia seguinte aparece o que foi preparado',
      !diaSeguinte.faixa && diaSeguinte.obs === 'PREPARADO-AMANHA' && diaSeguinte.dieta === dietaAmanha,
      JSON.stringify({ ...diaSeguinte, dietaAmanha }),
    );
    await cdp.enviar('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptAmanha });

    /* ---------------- 15. Artefato do Claude (sem armazenamento): backup por texto ---------------- */
    await cdp.enviar('Emulation.setFocusEmulationEnabled', { enabled: true });
    const { identifier: scriptClaude } = await cdp.enviar('Page.addScriptToEvaluateOnNewDocument', {
      source: "Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('bloqueado', 'SecurityError'); } });",
    });
    const idsLista = () => js(() => $$('.cartao-paciente a[href$="/evolucao"]').map((a) => a.getAttribute('href')).sort().join(' '));
    await irPara(`${base}?claude#/lista/todos`);
    await prep();
    const idsAntes = await idsLista();
    const copiaBackup = await js(async () => {
      $('#btn-backup-rapido').click();
      await new Promise((r) => setTimeout(r, 200));
      botaoComTexto('Copiar backup', $('dialog[open]')).click();
      await new Promise((r) => setTimeout(r, 600));
      return navigator.clipboard.readText().catch((e) => `ERRO ${e.message}`);
    });
    verificar(
      'no Claude aparece o aviso (sem "Salvo") e "Copiar backup" copia o texto inteiro',
      (await js(() => Boolean($('.faixa-memoria')) && !$('.status-salvo'))) && /^PRONTUARIO-BACKUP-1:[A-Za-z0-9+/=]+:FIM$/.test(copiaBackup),
      copiaBackup.slice(0, 120),
    );
    // O quadro do Claude recusa a API de cópia: o segundo jeito precisa copiar mesmo com uma janela aberta.
    const copiaBloqueada = await js(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      await navigator.clipboard.writeText('vazio');
      const execOriginal = document.execCommand;
      navigator.clipboard.writeText = () => Promise.reject(new DOMException('bloqueado', 'NotAllowedError'));
      $('button[aria-label="Configurações"]').click();
      await w(300);
      $('#btn-copiar-backup').click();
      await w(600);
      const copiado = await navigator.clipboard.readText();
      const sobrou = $$('dialog[open]').length;
      // Navegador que responde "copiei" sem ter copiado: tem de aparecer o texto para copiar à mão.
      $('#toasts').replaceChildren();
      document.execCommand = () => true;
      $('#btn-copiar-backup').click();
      await w(600);
      const manual = $('#backup-manual')?.value || '';
      const aviso = $('#toasts').textContent;
      document.execCommand = execOriginal;
      delete navigator.clipboard.writeText;
      for (const d of $$('dialog[open]')) d.close();
      await w(100);
      return { copiado: copiado.slice(0, 40), inteiro: /^PRONTUARIO-BACKUP-1:[A-Za-z0-9+/=]+:FIM$/.test(copiado), sobrou, manual: manual.endsWith(':FIM'), aviso };
    });
    verificar(
      'com a cópia bloqueada, "Copiar backup" nas Configurações copia de verdade',
      copiaBloqueada.inteiro && copiaBloqueada.sobrou === 1,
      JSON.stringify(copiaBloqueada),
    );
    verificar(
      'se nada foi copiado, o app não diz "copiado" e mostra o texto do backup',
      copiaBloqueada.manual && copiaBloqueada.aviso.includes('Não foi possível copiar'),
      JSON.stringify(copiaBloqueada),
    );
    await captura('14-celular-modo-claude');
    await irPara(`${base}?claude-reaberto#/lista/todos`);
    await prep();
    const idsReaberto = await idsLista();
    const restaurado = await js(async (texto) => {
      $('#btn-backup-rapido').click();
      await new Promise((r) => setTimeout(r, 200));
      botaoComTexto('Colar backup', $('dialog[open]')).click();
      await new Promise((r) => setTimeout(r, 200));
      $('#backup-texto').value = texto;
      botaoComTexto('Restaurar', $('dialog[open]')).click();
      await new Promise((r) => setTimeout(r, 400));
      const confirmacao = $('dialog[open]');
      if (!confirmacao) return { abertos: 0, semConfirmacao: true };
      botaoComTexto('Substituir', confirmacao).click();
      await new Promise((r) => setTimeout(r, 400));
      return { abertos: $$('dialog[open]').length };
    }, `Backup de ontem:\n${copiaBackup.replace(/(.{50})/g, '$1\n')}\nenviado do celular`);
    const idsDepois = await idsLista();
    verificar(
      '"Colar backup" devolve os pacientes depois de reabrir o Claude',
      idsAntes && idsReaberto !== idsAntes && idsDepois === idsAntes && restaurado.abertos === 0,
      JSON.stringify({ idsAntes, idsReaberto, idsDepois, ...restaurado }),
    );
    await cdp.enviar('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptClaude });
    await irPara(`${base}?navegador#/lista/todos`);
    await prep();
    verificar('no navegador normal o aviso do Claude não aparece', !(await js(() => Boolean($('.faixa-memoria')))));

    /* ---------------- 16. Segurança clínica e virada do dia (celular) ---------------- */
    await js(() => localStorage.clear());
    await irPara(`${base}?seguranca#/lista/todos`);
    await prep();
    const ids = await js(() => Object.fromEntries(JSON.parse(localStorage.getItem('prontuario-rapido:v1')).pacientes.map((p) => [p.nome.includes('Alfa') ? 'alfa' : 'beta', p.id])));
    const abrir = async (nome) => {
      await js((id, n) => { location.hash = `#/p/${id}/${n}`; }, ids.alfa, nome);
      await espera(400);
      await prep();
    };
    const copiaTudo = await js(async (id) => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      await navigator.clipboard.writeText('vazio');
      botaoComTexto('Copiar evolução + prescrição', $(`[data-paciente="${id}"]`)).click();
      await w(250);
      const aviso = $('dialog[open]')?.textContent || '';
      const antes = await navigator.clipboard.readText();
      botaoComTexto('Copiar assim mesmo', $('dialog[open]'))?.click();
      await w(250);
      return { aviso, antes, depois: await navigator.clipboard.readText() };
    }, ids.alfa);
    verificar(
      '"Copiar tudo" avisa alergia e evolução ainda não feita antes de copiar',
      copiaTudo.aviso.includes('alergia cadastrada') && copiaTudo.aviso.includes('ainda não foi feita') && copiaTudo.antes === 'vazio' && copiaTudo.depois.startsWith('EVOLUÇÃO'),
      JSON.stringify(copiaTudo),
    );
    const avisoAlta = await js(async () => {
      $('.cartao-paciente .perigo').click();
      await new Promise((r) => setTimeout(r, 250));
      const texto = $('#alerta-alergia-alta')?.textContent || '';
      botaoComTexto('Cancelar', $('dialog[open]')).click();
      return texto;
    });
    verificar('alta avisa quando a receita cita remédio da alergia', /Dipirona/.test(avisoAlta), avisoAlta);

    await abrir('prescricao');
    const etiquetaRx = await js(async () => {
      botaoComTexto('Salvar no histórico').click();
      await new Promise((r) => setTimeout(r, 200));
      botaoComTexto('Confirmar assim mesmo', $('dialog[open]')).click();
      await new Promise((r) => setTimeout(r, 300));
      return $('.cabecalho').textContent;
    });
    verificar('salvar a prescrição já marca "prescrito hoje"', etiquetaRx.includes('prescrito hoje'), etiquetaRx);

    await abrir('historico');
    const labApagado = await js(async () => {
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      $('#btn-registrar-evento').click();
      await w(150);
      digitar($('#hist-lab-nome'), 'Hb');
      digitar($('#hist-lab-valor'), '1,14');
      botaoComTexto('Registrar', $('dialog[open]')).click();
      await w(250);
      const antes = $('[data-aba]').textContent.includes('Hb: 1,14');
      botaoComTexto('Apagar', $('[data-tipo="exame_lab"]')).click();
      await confirmarDialogo('Apagar');
      await w(150);
      return { antes, depois: $('#principal').textContent.includes('1,14') };
    });
    verificar('apagar exame do histórico tira do comparativo', labApagado.antes && !labApagado.depois, JSON.stringify(labApagado));

    await abrir('modelos');
    const receitaAlergia = await js(async () => {
      $('[data-modelo="altaApendicectomia"]').click();
      await new Promise((r) => setTimeout(r, 200));
      const alerta = $('#alerta-alergia-modelo')?.textContent || '';
      $('[data-modelo="receita"]').click();
      await new Promise((r) => setTimeout(r, 200));
      return { alerta, semAlerta: !$('#alerta-alergia-modelo') };
    });
    verificar('modelo de receita avisa alergia', receitaAlergia.alerta.includes('Dipirona 1 g') && receitaAlergia.semAlerta, JSON.stringify(receitaAlergia));
    await js(async () => {
      $('[data-modelo="admissao"]').click();
      await new Promise((r) => setTimeout(r, 200));
      digitar($('#texto-modelo'), `${$('#texto-modelo').value}\nEDITADO À MÃO`);
      $('[data-modelo="receita"]').click();
    });
    await abrir('evolucao');
    await js(() => digitar($('#ev-obs'), 'RASCUNHO NAO SALVO'));
    await espera(400);
    // O celular guarda o app aberto: o dia vira sem recarregar a página.
    await js(() => {
      const R = Date;
      const off = 864e5;
      window.Date = class extends R {
        constructor(...a) {
          if (a.length) super(...a);
          else super(R.now() + off);
        }
        static now() {
          return R.now() + off;
        }
      };
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await espera(300);
    const virou = await js(() => ({ texto: $('#saida-evolucao').value.split('\n')[0], obs: $('#ev-obs').value }));
    await abrir('historico');
    const resgatado = await js(() => $('#principal').textContent);
    verificar(
      'o dia vira com o app aberto: data nova na tela e rascunho de ontem no Histórico',
      virou.texto.endsWith(dataBR(1)) && virou.obs === '' && resgatado.includes('Evolução (rascunho não salvo)') && resgatado.includes('RASCUNHO NAO SALVO'),
      JSON.stringify(virou),
    );
    await abrir('modelos');
    const modelosAmanha = await js(async () => {
      const receita = $('#texto-modelo').value;
      $('[data-modelo="admissao"]').click();
      await new Promise((r) => setTimeout(r, 200));
      const guardado = { texto: $('#texto-modelo').value.includes('EDITADO À MÃO'), aviso: Boolean($('#modelo-antigo')) };
      botaoComTexto('Preencher de novo').click();
      await new Promise((r) => setTimeout(r, 200));
      return { receita, guardado, refeito: $('#texto-modelo').value.split('\n')[0], aviso: Boolean($('#modelo-antigo')) };
    });
    verificar(
      'receita sai com a data do dia; texto editado em outro dia é mantido com aviso',
      modelosAmanha.receita.includes(`Manhumirim, ${dataBR(1)}`) && modelosAmanha.guardado.texto && modelosAmanha.guardado.aviso && modelosAmanha.refeito.endsWith(dataBR(1)) && !modelosAmanha.aviso,
      JSON.stringify(modelosAmanha),
    );
    await espera(400);

    await js(() => {
      const e = JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
      e.config.pinHash = btoa('1234');
      localStorage.setItem('prontuario-rapido:v1', JSON.stringify(e));
    });
    await irPara(`${base}?pin#/lista/todos`);
    await prep();
    await captura('15-celular-pin');
    const pin = await js(async () => {
      const visivel = () => getComputedStyle($('.cartao-paciente')).visibility;
      const bloqueado = visivel();
      digitar($('#pin-desbloqueio'), '1234');
      botaoComTexto('Desbloquear', $('dialog[open]')).click();
      await new Promise((r) => setTimeout(r, 200));
      return { bloqueado, liberado: visivel() };
    });
    verificar('PIN esconde os pacientes até desbloquear', pin.bloqueado === 'hidden' && pin.liberado === 'visible', JSON.stringify(pin));

    /* ---------------- 17. Melhorias: topo compacto, lembrete de backup, chaves e ATB nos pacotes ---------------- */
    await js(() => {
      const e = JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
      e.config.pinHash = '';
      localStorage.setItem('prontuario-rapido:v1', JSON.stringify(e));
    });
    await irPara(`${base}?compacto#/p/${ids.alfa}/evolucao`);
    await prep();
    const topoCompacto = await js(() => {
      const dl = getComputedStyle($('.cabecalho dl')).display;
      const evTopo = $('.conteudo-aba')?.getBoundingClientRect().top ?? 9999;
      const alergiaVisivel = $('.cabecalho .etiqueta.alergia') !== null;
      return { dl, evTopo, altura: window.innerHeight, alergiaVisivel };
    });
    verificar(
      'celular: topo do paciente compacto deixa alergia visível e recolhe detalhes',
      topoCompacto.dl === 'none' && topoCompacto.alergiaVisivel && topoCompacto.evTopo < topoCompacto.altura * 0.65,
      JSON.stringify(topoCompacto),
    );
    await captura('17-celular-topo-compacto');

    await espera(350);
    await js(() => {
      const e = JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
      const d = new Date();
      d.setDate(d.getDate() - 10);
      e.config.ultimoBackupEm = d.toISOString();
      e.config.lembreteBackupAdiadoAte = '';
      localStorage.setItem('prontuario-rapido:v1', JSON.stringify(e));
    });
    await irPara(`${base}?lembrete-backup#/lista/todos`);
    await prep();
    const lembrete = await js(async () => {
      const apareceu = Boolean($('#lembrete-backup'));
      $('#btn-adiar-backup')?.click();
      await new Promise((r) => setTimeout(r, 150));
      return { apareceu, sumiu: !$('#lembrete-backup') };
    });
    verificar('lembrete de backup semanal aparece e some ao adiar', lembrete.apareceu && lembrete.sumiu, JSON.stringify(lembrete));

    const cfgPin = await js(async () => {
      $('button[aria-label="Configurações"]').click();
      await new Promise((r) => setTimeout(r, 150));
      const temTimeout = Boolean($('#cfg-pin-timeout'));
      $('dialog[open] button[value="false"]')?.click();
      await new Promise((r) => setTimeout(r, 100));
      return { temTimeout };
    });
    verificar('configurações trazem tempo de bloqueio automático do PIN', cfgPin.temTimeout, JSON.stringify(cfgPin));

    /* ---------------- 17b. Sugestões: barra fixa, remédio recolhido, desfazer, anticoagulante, reinternar, senha ---------------- */
    await irPara(`${base}?barra#/p/${ids.alfa}/evolucao`);
    await prep();
    await captura('18-celular-evolucao-barra');
    const barra = await js(async () => {
      const b = $('.barra-fixa').getBoundingClientRect();
      const baixos = $$('.conteudo-aba .opcao, .cabecalho .btn').filter((x) => x.offsetParent && x.getBoundingClientRect().height < 43).length;
      const s = $('#saida-evolucao');
      digitar(s, 'TEXTO A MAO');
      botaoComTexto('náuseas').click();
      const refeito = s.value;
      botaoComTexto('Desfazer').click();
      const topbar = $('.topbar').offsetHeight;
      const acoes = $('.acoes-cab').offsetHeight;
      return { topbar, acoes, topo: b.top, base: b.bottom, nav: $('.lateral').getBoundingClientRect().top, baixos, refeito: refeito !== 'TEXTO A MAO', voltou: s.value, largura: document.documentElement.scrollWidth };
    });
    verificar(
      'celular: barra com "Copiar e salvar" sempre à mão, logo acima do menu, e botões de 44px',
      barra.topo > 600 && Math.abs(barra.base - barra.nav) <= 3 && barra.baixos === 0 && barra.topbar < 70 && barra.acoes < 60 && barra.largura <= 390,
      JSON.stringify(barra),
    );
    verificar('"Desfazer" devolve o texto editado à mão', barra.refeito && barra.voltou === 'TEXTO A MAO', JSON.stringify(barra));

    await irPara(`${base}?barra2#/p/${ids.alfa}/prescricao`);
    await prep();
    const meds = await js(async () => {
      const visiveis = () => $$('.tabela-meds [data-campo="dose"]').filter((x) => x.offsetParent).length;
      const fechados = visiveis();
      const linhas = $$('.resumo-med button').filter((x) => x.offsetParent).length;
      $('.resumo-med button').click();
      const abertos = visiveis();
      digitar($('#uso-continuo'), 'Rivaroxabana 20 mg 1x/dia');
      return { fechados, linhas, total: $$('[data-med]').length, abertos, aviso: $('#alerta-seguranca')?.textContent || '', rx: $('#saida-prescricao').value.includes('Enoxaparina') };
    });
    verificar('celular: remédio em uma linha, abre ao tocar', meds.fechados === 0 && meds.linhas === meds.total && meds.linhas > 0 && meds.abertos === 1, JSON.stringify(meds));
    verificar('anticoagulante de casa + enoxaparina avisa na prescrição', !meds.rx || meds.aviso.includes('Dois anticoagulantes'), JSON.stringify(meds));
    const cabe = [];
    for (const largura of [360, 390]) {
      await cdp.enviar('Emulation.setDeviceMetricsOverride', { width: largura, height: 844, deviceScaleFactor: 2, mobile: true });
      await espera(150);
      cabe.push(
        await js(() => {
          const t = $('.tabela-meds').parentElement;
          return t.scrollWidth <= t.clientWidth + 1 && $('.barra-fixa').scrollWidth <= innerWidth && $$('.tabela-meds tr.aberta input').every((i) => i.getBoundingClientRect().right <= innerWidth);
        }),
      );
    }
    verificar('celular (360 e 390 px): remédio aberto cabe na tela', cabe.every(Boolean), JSON.stringify(cabe));
    await js(() => $('.tabela-meds').scrollIntoView());
    await captura('19-celular-remedios');
    await cdp.enviar('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    await irPara(`${base}?barra360#/p/${ids.alfa}/evolucao`);
    await prep();
    const barra360 = await js(() => ({ topo: $('.topbar').offsetHeight, barra: $('.barra-fixa').scrollWidth, botoes: $$('.barra-fixa .btn').map((b) => Math.round(b.getBoundingClientRect().right)) }));
    verificar('celular de 360 px: topo em uma linha e os três botões da barra cabem', barra360.topo < 70 && barra360.barra <= 360 && barra360.botoes.every((x) => x <= 360), JSON.stringify(barra360));
    await captura('20-celular-360');
    await cdp.enviar('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

    await espera(350);
    await js((id) => {
      const e = JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
      const p = e.pacientes.find((x) => x.id === id);
      const d = new Date();
      d.setDate(d.getDate() - 20);
      Object.assign(p, { status: 'alta', altaEm: d.toISOString(), dataInternacao: '2026-01-01' });
      localStorage.setItem('prontuario-rapido:v1', JSON.stringify(e));
    }, ids.alfa);
    await irPara(`${base}?reinternar#/lista/altas`);
    await prep();
    const nova = await js(async (id) => {
      botaoComTexto('Reinternar', $(`[data-paciente="${id}"]`)).click();
      await new Promise((r) => setTimeout(r, 150));
      $('#reinternar-outro').click();
      botaoComTexto('Reinternar', $('dialog[open]')).click();
      await new Promise((r) => setTimeout(r, 900));
      const p = JSON.parse(localStorage.getItem('prontuario-rapido:v1')).pacientes.find((x) => x.id === id);
      return { status: p.status, dia: p.dataInternacao, cirurgia: p.cirurgia, texto: $('.cabecalho').textContent };
    }, ids.alfa);
    verificar('reinternar em outro dia começa internação nova (1º DIH, sem DPO antigo)', nova.status === 'ativo' && nova.cirurgia === '' && nova.texto.includes('1º DIH') && !nova.texto.includes('DPO'), JSON.stringify(nova));

    /* ---------------- 17c. Mudança de hoje chega ao amanhã preparado; aviso de espaço ---------------- */
    const levou = await js(async (id) => {
      const { app } = await import('/js/ui/app.js');
      const { prescricaoPos } = await import('/js/core/prescricao.js');
      const { hojeISO, somarDias } = await import('/js/core/util.js');
      const pausa = (ms = 300) => new Promise((r) => setTimeout(r, ms));
      const hoje = hojeISO();
      const p = app.paciente(id);
      p.prescricao = { ...prescricaoPos(), dia: hoje };
      p.rascunhos = { evolucao: {}, prescricao: {}, aberto: hoje };
      app.abrirPaciente(id, 'prescricao');
      await pausa();
      app.definirDataTrabalho(somarDias(hoje, 1));
      await pausa();
      const uso = $('#uso-continuo');
      uso.value = 'Losartana 50 mg';
      uso.dispatchEvent(new Event('input', { bubbles: true }));
      app.definirDataTrabalho(null);
      await pausa();
      const linha = $$('tr[data-med]').find((t) => [...t.querySelectorAll('input')].some((i) => i.value === 'Enoxaparina'));
      botaoComTexto('Suspender', linha).click();
      await pausa();
      const aviso = $('[data-mudanca]')?.textContent || '';
      botaoComTexto('Levar para amanhã', $('[data-mudanca]')).click();
      await pausa();
      const sobrou = $$('[data-mudanca]').length;
      app.definirDataTrabalho(somarDias(hoje, 1));
      await pausa();
      const texto = $('#saida-prescricao').value;
      app.definirDataTrabalho(null);
      await pausa();
      return { aviso, sobrou, texto };
    }, ids.alfa);
    verificar(
      'suspender hoje avisa e leva para o amanhã já preparado',
      levou.aviso.includes('Suspender: Enoxaparina') && levou.sobrou === 0 && !levou.texto.includes('Enoxaparina') && levou.texto.includes('Losartana'),
      JSON.stringify(levou),
    );
    const espaco = await js(async () => {
      const { app } = await import('/js/ui/app.js');
      const pausa = () => new Promise((r) => setTimeout(r, 300));
      app.navegar('#/lista/todos');
      await pausa();
      const antes = Boolean($('#aviso-espaco'));
      localStorage.setItem('e2e-cheio', 'x'.repeat(4.4 * 1024 * 1024));
      app.render();
      $('#btn-liberar-espaco')?.click();
      await pausa();
      const dialogo = $('dialog[open]')?.textContent || '';
      $('dialog[open]')?.close();
      localStorage.removeItem('e2e-cheio');
      app.render();
      return { antes, dialogo, depois: Boolean($('#aviso-espaco')) };
    });
    verificar('espaço quase cheio avisa na lista e abre "Arquivar altas antigas"', !espaco.antes && espaco.dialogo.includes('Arquivar altas antigas') && !espaco.depois, JSON.stringify(espaco));

    const senha = await js(async () => {
      const ate = async (f) => {
        for (let i = 0; i < 50 && !f(); i += 1) await new Promise((r) => setTimeout(r, 100));
        return f();
      };
      $('button[aria-label="Configurações"]').click();
      await ate(() => $('#cfg-senha-backup'));
      $('#cfg-senha-backup').value = 'minha senha';
      $('#cfg-senha-backup').dispatchEvent(new Event('change'));
      $('#btn-copiar-backup').click();
      await ate(() => $('#toasts').textContent.includes('Backup copiado com senha'));
      const texto = await navigator.clipboard.readText();
      // Simula outro aparelho: sem a senha guardada, o app precisa perguntar.
      $('#cfg-senha-backup').value = '';
      $('#cfg-senha-backup').dispatchEvent(new Event('change'));
      $('#btn-colar-backup').click();
      (await ate(() => $('#backup-texto'))).value = texto;
      botaoComTexto('Restaurar', $('#backup-texto').closest('dialog')).click();
      (await ate(() => $('#backup-senha-abrir'))).value = 'minha senha';
      botaoComTexto('Abrir backup', $('#backup-senha-abrir').closest('dialog')).click();
      const sub = await ate(() => $$('dialog[open]').map((d) => botaoComTexto('Substituir', d)).find(Boolean));
      const pergunta = sub?.closest('dialog').textContent || '';
      sub?.click();
      await ate(() => $('#toasts').textContent.includes('Backup restaurado'));
      return { inicio: texto.slice(0, 20), pergunta, restaurado: $('#toasts').textContent.includes('Backup restaurado') };
    });
    verificar('backup com senha copia, pergunta a senha e restaura', senha.inicio === 'PRONTUARIO-BACKUP-2:' && senha.pergunta.includes('paciente(s)') && senha.restaurado, JSON.stringify(senha));

    const desfeito = await js(async () => {
      const lido = () => JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
      const antes = JSON.parse(localStorage.getItem('prontuario-rapido:v1:antes'));
      for (const d of $$('dialog[open]')) d.close();
      $('button[aria-label="Configurações"]').click();
      await new Promise((r) => setTimeout(r, 300));
      $('#btn-desfazer-restauracao').click();
      await confirmarDialogo2('Voltar aos dados anteriores');
      return { tinhaCopia: Boolean(antes), copiaSaiu: localStorage.getItem('prontuario-rapido:v1:antes') === null, pacientes: lido().pacientes.length === antes.estado.pacientes.length, aviso: $('#toasts').textContent.includes('Dados anteriores de volta') };
      async function confirmarDialogo2(t) {
        for (let i = 0; i < 30 && !$$('dialog[open]').some((d) => botaoComTexto(t, d)); i += 1) await new Promise((r) => setTimeout(r, 100));
        $$('dialog[open]').map((d) => botaoComTexto(t, d)).find(Boolean).click();
        await new Promise((r) => setTimeout(r, 300));
      }
    });
    verificar('restauração de backup pode ser desfeita', Object.values(desfeito).every(Boolean), JSON.stringify(desfeito));

    /* ---------------- 17b. IA que responde depois de trocar de tela ---------------- */
    await js((alfa) => {
      const e = JSON.parse(localStorage.getItem('prontuario-rapido:v1'));
      e.config.iaChave = 'CHAVE-FALSA-DE-TESTE';
      e.config.iaProvedor = 'gemini';
      const a = e.pacientes.find((p) => p.id === alfa);
      Object.assign(a, { status: 'ativo', evolucao: null });
      localStorage.setItem('prontuario-rapido:v1', JSON.stringify(e));
    }, ids.alfa);
    await irPara(`${base}?ia#/p/${ids.alfa}/resumo`);
    await prep();
    const corrida = await js(async (alfa) => {
      const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
      const lido = (id) => JSON.parse(localStorage.getItem('prontuario-rapido:v1')).pacientes.find((p) => p.id === id);
      const vai = async (h) => ((location.hash = h), await pausa(250));
      let responder;
      const original = window.fetch;
      window.fetch = () => new Promise((ok) => (responder = (obj) => ok(new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200 }))));
      const pedido = async () => {
        for (let i = 0; i < 50 && !responder; i += 1) await pausa(100);
        const r = responder;
        responder = null;
        return r;
      };
      const beta = JSON.parse(localStorage.getItem('prontuario-rapido:v1')).pacientes.find((p) => p.id !== alfa && p.status === 'ativo').id;
      const secoes = Object.fromEntries(['identificacao', 'diagnostico', 'comorbidades', 'alergias', 'medicacoes', 'cirurgia', 'exames', 'dispositivos', 'antibioticos', 'pendencias', 'atencao'].map((k) => [k, []]));

      // Resumo pedido no paciente A, resposta chega com o B aberto.
      digitar($('#resumo-entrada'), 'texto fictício');
      botaoComTexto('Organizar com IA').click();
      const r1 = await pedido();
      await vai(`#/p/${beta}/resumo`);
      r1({ secoes, faltando: [], cabecalho: { diagnostico: 'DIAGNOSTICO DO PACIENTE A', alergias: 'ALERGIA DO PACIENTE A' } });
      await pausa(600);
      await vai(`#/p/${beta}/evolucao`);
      await vai(`#/p/${beta}/resumo`);
      const noB = $('#principal').textContent.includes('PACIENTE A');
      await vai(`#/p/${alfa}/resumo`);
      const noA = $('#propostas')?.textContent.includes('ALERGIA DO PACIENTE A') || false;

      // Foto da evolução: troca de aba e volta enquanto a IA lê.
      await vai(`#/p/${alfa}/evolucao`);
      const c = document.createElement('canvas');
      c.width = c.height = 20;
      const blob = await new Promise((ok) => c.toBlob(ok));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], 'f.png', { type: 'image/png' }));
      $('#foto-evolucao').files = dt.files;
      $('#foto-evolucao').dispatchEvent(new Event('change'));
      for (let i = 0; i < 50 && !$('#tarja-sem-nome'); i += 1) await pausa(50);
      $('#tarja-sem-nome').click();
      const r2 = await pedido();
      await vai(`#/p/${alfa}/prescricao`);
      await vai(`#/p/${alfa}/evolucao`);
      r2({ leito: 'enfermaria', queixas: 'com', alimentacao: 'zero', nauseas: 'vomitos', diurese: 'svd', evacuacao: 'ausente', deambulacao: 'nao', fo: 'purulenta', obs: 'OBS LIDA DA FOTO', conduta: '', pa: '', fc: '', fr: '', tax: '', sat: '', drenos: '', exames: '', faltando: [] });
      await pausa(700);
      const foto = $('#saida-evolucao').value.includes('OBS LIDA DA FOTO') && lido(alfa).evolucao.obs === 'OBS LIDA DA FOTO';

      // Texto editado à mão e cadastro corrigido depois.
      digitar($('#saida-evolucao'), `${$('#saida-evolucao').value}\nLINHA ESCRITA A MAO`);
      botaoComTexto('Editar dados').click();
      await pausa(200);
      digitar($('dialog[open] [name=leito]'), '777');
      await confirmarDialogo('Salvar');
      await pausa(300);
      const avisou = Boolean($('#dados-mudaram'));
      botaoComTexto('Copiar e salvar', $('.barra-fixa')).click();
      await confirmarDialogo('Atualizar e copiar');
      await pausa(300);
      const copiado = await navigator.clipboard.readText();
      const texto = $('#saida-evolucao').value;
      const atualizado = copiado.includes('Leito 777') && texto.includes('Leito 777') && texto.includes('LINHA ESCRITA A MAO') && !$('#dados-mudaram');

      // Filtro do histórico não passa para o próximo paciente.
      await vai(`#/p/${alfa}/historico`);
      const data = $('input[aria-label="Filtrar histórico por data"]');
      data.value = '2020-01-01';
      data.dispatchEvent(new Event('change'));
      await vai(`#/p/${beta}/historico`);
      const filtroLimpo = $('input[aria-label="Filtrar histórico por data"]').value === '';

      // PIN curto é recusado.
      $('button[aria-label="Configurações"]').click();
      await pausa(300);
      $('#cfg-pin').value = '7';
      botaoComTexto('Salvar', $('dialog[open]')).click();
      await pausa(200);
      const pinRecusado = Boolean($('dialog[open] #cfg-pin')) && !JSON.parse(localStorage.getItem('prontuario-rapido:v1')).config.pinHash;
      for (const d of $$('dialog[open]')) d.close();
      window.fetch = original;
      return { noB, noA, foto, avisou, atualizado, filtroLimpo, pinRecusado };
    }, ids.alfa);
    verificar('resposta da IA de um paciente nunca aparece em outro', !corrida.noB && corrida.noA, JSON.stringify(corrida));
    verificar('foto da evolução não se perde ao trocar de aba', corrida.foto, JSON.stringify(corrida));
    verificar('texto editado avisa quando os dados do paciente mudam', corrida.avisou && corrida.atualizado, JSON.stringify(corrida));
    verificar('filtro do histórico é de cada paciente; PIN curto é recusado', corrida.filtroLimpo && corrida.pinRecusado, JSON.stringify(corrida));

    /* ---------------- 17c. Novo paciente por foto ---------------- */
    await irPara(`${base}?foto#/lista/todos`);
    await prep();
    const porFoto = await js(async () => {
      const ate = async (f) => {
        for (let i = 0; i < 60; i += 1) {
          const v = f();
          if (v) return v;
          await new Promise((r) => setTimeout(r, 50));
        }
        return null;
      };
      const original = window.fetch;
      const pedidos = [];
      let falhar = true;
      const secoes = Object.fromEntries(['identificacao', 'diagnostico', 'comorbidades', 'alergias', 'medicacoes', 'cirurgia', 'exames', 'dispositivos', 'antibioticos', 'pendencias', 'atencao'].map((k) => [k, []]));
      const dados = { secoes: { ...secoes, exames: ['Creatinina 1,9'] }, faltando: [], cabecalho: { nome: 'Foto Teste (fictício)', leito: '412', idade: '60', sexo: 'F', alergias: 'Dipirona' }, usoContinuo: ['Losartana 50 mg'] };
      window.fetch = async (url, o) => {
        pedidos.push(JSON.parse(o.body));
        if (falhar) return new Response(JSON.stringify({ error: { message: 'x' } }), { status: 429 });
        return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(dados) }] } }] }), { status: 200 });
      };
      try {
        $('#btn-importar-foto').click();
        const inp = await ate(() => $('#importar-tasy-fotos'));
        const tela = document.createElement('canvas');
        tela.width = 300;
        tela.height = 200;
        const cx = tela.getContext('2d');
        cx.fillStyle = '#ff0000';
        cx.fillRect(0, 0, 300, 200);
        const png = await new Promise((r) => tela.toBlob(r, 'image/png'));
        const dt = new DataTransfer();
        dt.items.add(new File([png], 'print.png', { type: 'image/png' }));
        inp.files = dt.files;
        inp.dispatchEvent(new Event('change'));
        // Sem tarja a foto não passa; com o traço, a faixa preta fica pintada na imagem.
        const lona = await ate(() => $('#tarja-tela'));
        const dlgTarja = lona.closest('dialog');
        botaoComTexto('Usar com a tarja', dlgTarja).click();
        const barrou = dlgTarja.open && dlgTarja.querySelector('.tarja-aviso').textContent.includes('primeiro');
        const q = lona.getBoundingClientRect();
        const dedo = (tipo, fx, fy) => lona.dispatchEvent(new PointerEvent(tipo, { pointerId: 1, isPrimary: true, bubbles: true, clientX: q.left + q.width * fx, clientY: q.top + q.height * fy }));
        dedo('pointerdown', 0.2, 0.2);
        dedo('pointermove', 0.8, 0.2);
        dedo('pointerup', 0.8, 0.2);
        const parada = lona.getBoundingClientRect().top === q.top;
        botaoComTexto('Usar com a tarja', dlgTarja).click();
        await ate(() => $('#importar-tasy-previa .foto-mini'));
        const extrair = () => botaoComTexto('Extrair e revisar', inp.closest('dialog')).click();
        extrair();
        const erro = await ate(() => inp.closest('dialog').querySelector('[role="alert"]'));
        const falhou = Boolean(erro?.textContent.includes('Limite de uso')) && $$('#importar-tasy-previa .foto-mini').length === 1;
        falhar = false;
        await ate(() => !$('dialog[open] [aria-busy="true"]'));
        extrair();
        const nome = await ate(() => $('dialog[open] [name="nome"]'));
        const lido = nome?.value;
        digitar(nome, 'Foto Teste (fictício)');
        botaoComTexto('Criar paciente', nome.closest('dialog')).click();
        const salvo = await ate(() => JSON.parse(localStorage.getItem('prontuario-rapido:v1')).pacientes.find((p) => p.nome === 'Foto Teste (fictício)'));
        const imagem = pedidos.at(-1).contents[0].parts.find((x) => x.inlineData)?.inlineData;
        const enviada = new Image();
        enviada.src = `data:image/jpeg;base64,${imagem.data}`;
        await enviada.decode();
        cx.drawImage(enviada, 0, 0);
        const cor = (x, y) => [...cx.getImageData(x, y, 1, 1).data].slice(0, 3);
        const tarja = barrou && parada && cor(150, 40).every((v) => v < 40) && cor(150, 150)[0] > 200;
        return { falhou, tarja, medidas: { barrou, parada, faixa: cor(150, 40), fora: cor(150, 150), tamanho: [enviada.width, enviada.height] }, lido, leito: salvo?.leito, alergias: salvo?.alergias, creatinina: salvo?.creatinina, exameNoResumo: Boolean(salvo?.resumo?.organizado.includes('Creatinina 1,9')), imagem: imagem?.mimeType === 'image/jpeg' && imagem.data.length > 100 };
      } finally {
        window.fetch = original;
      }
    });
    verificar(
      'foto vai com a tarja sobre o nome e vira paciente depois da revisão; se a IA falha, avisa e mantém a foto',
      porFoto.falhou && porFoto.tarja && porFoto.lido === '' && porFoto.leito === '412' && porFoto.alergias === 'Dipirona' && !porFoto.creatinina && porFoto.exameNoResumo && porFoto.imagem,
      JSON.stringify(porFoto),
    );

    /* ---------------- 17d. Vários pacientes pela foto da lista ---------------- */
    await irPara(`${base}?plantao-foto#/lista/todos`);
    await prep();
    const porLista = await js(async () => {
      const ate = async (f) => {
        for (let i = 0; i < 60; i += 1) {
          const v = f();
          if (v) return v;
          await new Promise((r) => setTimeout(r, 50));
        }
        return null;
      };
      const lidos = () => JSON.parse(localStorage.getItem('prontuario-rapido:v1')).pacientes;
      const antes = lidos().length;
      const ocupado = lidos().find((p) => p.status === 'ativo' && p.leito);
      const item = (x) => ({ leito: '', idade: '', sexo: '', diagnostico: '', cirurgia: '', dataCirurgia: '', alergias: '', comorbidades: '', duvida: '', ...x });
      const original = window.fetch;
      window.fetch = async () =>
        new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ pacientes: [item({ leito: '901', idade: '50', sexo: 'M', alergias: 'Penicilina' }), item({ leito: ocupado.leito }), item({ leito: '902', diagnostico: 'Apendicite', duvida: 'idade' }), item({ leito: '901' })] }) }] } }] }), { status: 200 });
      try {
        $('#btn-foto-plantao').click();
        const inp = await ate(() => $('#plantao-fotos'));
        const c = document.createElement('canvas');
        c.width = c.height = 60;
        const png = await new Promise((r) => c.toBlob(r));
        const dt = new DataTransfer();
        dt.items.add(new File([png], 'l.png', { type: 'image/png' }));
        inp.files = dt.files;
        inp.dispatchEvent(new Event('change'));
        (await ate(() => $('#tarja-sem-nome'))).click();
        await ate(() => $('#plantao-previa .foto-mini'));
        botaoComTexto('Ler lista', inp.closest('dialog')).click();
        const rev = await ate(() => $('#plantao-revisao'));
        const itens = $$('.plantao-item');
        const marcas = itens.map((x) => x.querySelector('.check input').checked).join();
        const nomes = itens.map((x) => x.querySelector('[name="plantao-nome"]'));
        digitar(nomes[0], 'Lista Um (fictício)');
        const adicionar = () => botaoComTexto('Adicionar marcados', rev.closest('dialog')).click();
        adicionar();
        const exigiuNome = rev.closest('dialog').open && rev.textContent.includes('Digite o nome de todos') && lidos().length === antes;
        // Cancelar com nome digitado pergunta antes; desistir de descartar mantém o que foi digitado.
        botaoComTexto('Cancelar', rev.closest('dialog')).click();
        const pergunta = await ate(() => $$('dialog[open]').find((d) => d.textContent.includes('Descartar a lista')));
        botaoComTexto('Cancelar', pergunta).click();
        await ate(() => $('dialog[open] #plantao-revisao'));
        const manteve = nomes[0].value === 'Lista Um (fictício)';
        digitar(nomes[2], 'Lista Dois (fictício)');
        const transborda = rev.scrollWidth > rev.clientWidth + 1;
        adicionar();
        await ate(() => lidos().length > antes);
        const novos = lidos().filter((p) => p.nome.startsWith('Lista '));
        return { marcas, exigiuNome, manteve, transborda, total: lidos().length - antes, novos: novos.map((p) => [p.leito, p.alergias, p.diagnostico, Boolean(p.prescricao)].join('|')).join(' ; '), abertos: $$('dialog[open]').length };
      } finally {
        window.fetch = original;
      }
    });
    verificar(
      'foto da lista: leito ocupado ou repetido vem desmarcado, exige nome e adiciona só os marcados',
      porLista.marcas === 'true,false,true,false' && porLista.exigiuNome && porLista.manteve && !porLista.transborda && porLista.total === 2 && porLista.novos === '901|Penicilina||true ; 902||Apendicite|true' && porLista.abertos === 0,
      JSON.stringify(porLista),
    );

    verificar('sem erros no console', errosConsole.length === 0, errosConsole.join('\n'));

    /* ---------------- 18. Duas abas e sem internet (por último: gera erros de rede esperados) ---------------- */
    await irPara(`${base}?aba1#/p/${ids.alfa}/evolucao`);
    const alvo2 = await (await fetch(`http://127.0.0.1:${porta}/json/new?${encodeURIComponent(`${base}?aba2#/lista/todos`)}`, { method: 'PUT' })).json();
    const cdp2 = new CDP(alvo2.webSocketDebuggerUrl);
    await cdp2.aberto();
    await espera(1500);
    await js(() => {
      const o = document.querySelector('#ev-obs');
      o.value = 'ESCRITO NA ABA 1';
      o.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await espera(600);
    await cdp2.enviar('Page.bringToFront');
    const naAba2 = await cdp2.enviar('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        for (let i = 0; i < 100 && !document.querySelector('[aria-label="Configurações"]'); i += 1) await new Promise((r) => setTimeout(r, 100));
        window.dispatchEvent(new Event('focus'));
        document.querySelector('[aria-label="Configurações"]').click();
        await new Promise((r) => setTimeout(r, 200));
        document.querySelector('#btn-tema').click();
        await new Promise((r) => setTimeout(r, 600));
        return localStorage.getItem('prontuario-rapido:v1').includes('ESCRITO NA ABA 1');
      })()`,
    });
    verificar('usar outra aba não apaga o que foi escrito na primeira', naAba2.result.value === true, JSON.stringify(naAba2));
    await cdp2.enviar('Page.close').catch(() => {});
    cdp2.ws.close();
    await cdp.enviar('Page.bringToFront');

    servidor.closeAllConnections();
    await new Promise((r) => servidor.close(r));
    await cdp.enviar('Network.enable');
    await cdp.enviar('Network.clearBrowserCache');
    await irPara(`${base}?offline#/lista/todos`).catch(() => {});
    const offline = await js(() => document.querySelectorAll('.cartao-paciente').length);
    verificar('abre sem internet e mostra os pacientes', offline > 0, String(offline));
    cdp.ws.close();
  } finally {
    nav.kill();
    servidor.close();
    await espera(300);
    try {
      rmSync(perfil, { recursive: true, force: true });
    } catch {
      /* o navegador pode segurar arquivos por alguns ms no Windows */
    }
  }

  const falhas = resultados.filter((r) => !r.ok);
  console.log(`\n${resultados.length - falhas.length}/${resultados.length} verificações OK. Capturas em tests/output/`);
  process.exit(falhas.length ? 1 : 0);
}

principal().catch((e) => {
  console.error(e);
  process.exit(1);
});
