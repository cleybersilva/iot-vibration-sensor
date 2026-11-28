// Balões de ajuda (ícone "i"): cada seção do painel explica o que mostra e como usar.
// SÓ APRESENTAÇÃO: não lê nem escreve dados e não toca a lógica de decisão.
// Usa a Popover API do navegador: camada superior (não é cortada pelas colunas com rolagem), fecha com Esc e ao clicar
// fora e devolve o foco ao botão. Sem suporte no navegador, nada é criado e o painel funciona igual.
// O texto é sempre inserido com textContent (nunca HTML).

const AJUDA = {
  estado: {
    titulo: "Estado do escoamento",
    oQue: "Resume, numa linha, se o escoamento sobre a asa está laminar ou turbulento. A regra: turbulento = dados fora da faixa padrão XOR flap acionado.",
    usos: [
      ["Laminar", "dados dentro da faixa, ou fora da faixa com o flap acionado compensando."],
      ["Turbulento", "dados fora da faixa com o flap recolhido (o alarme soa), ou flap acionado sem necessidade."],
      ["Sem dados", "a placa não está enviando. Sem renovação do painel, ela desliga o alarme e recolhe o flap em 20 s."],
    ],
    atencao: "O texto à direita explica o motivo do estado atual e o que fazer.",
  },
  asa: {
    titulo: "Asa e flap",
    oQue: "Animação ilustrativa do escoamento sobre a asa. Não é simulação física (CFD).",
    usos: [
      ["Linhas azuladas e retas", "escoamento laminar."],
      ["Linhas alaranjadas e onduladas", "escoamento turbulento."],
      ["Flap", "desce na animação quando o flap é acionado. O ângulo escrito embaixo é o da animação; o servo da placa vai a 40°."],
      ["Pausar", "tecla P ou menu Acessibilidade. Quem pede menos movimento ao sistema já começa com a animação pausada."],
    ],
  },
  sensores: {
    titulo: "Sensores × referência",
    oQue: "Compara a leitura atual da vibração e do ruído com a referência de cada um.",
    usos: [
      ["Vibração (RMS)", "nível atual em dB re 1 g e em g."],
      ["Ruído (nível)", "nível atual em dBFS (0 é o máximo do microfone)."],
      ["normal · limite", "a referência. Acima do limite os dados estão fora da faixa."],
      ["Barra", "a marca no meio é o limite. Só vira \"fora da faixa\" após 2 leituras seguidas acima dele."],
    ],
    atencao: "Borda tracejada e a etiqueta \"dados antigos\" indicam que não chega leitura nova. Com o buzzer tocando, o ruído mostra o último valor limpo, porque o microfone ouve o próprio alarme.",
  },
  graficos: {
    titulo: "Ruído e vibração no tempo",
    oQue: "Os últimos 5 minutos de cada sinal, para ver a medida se aproximando do limite antes do alarme.",
    usos: [
      ["Linha da medida", "o que a placa está lendo."],
      ["Normal e limite", "as duas linhas de referência. Entre elas fica a faixa normal."],
      ["Trechos acima do limite", "aparecem destacados."],
    ],
    atencao: "Cada gráfico tem a própria escala: vibração em dB re 1 g e ruído em dBFS.",
  },
  espectro: {
    titulo: "Espectro (FFT)",
    oQue: "Mostra quais frequências compõem a vibração e o ruído agora. É a impressão digital do sinal.",
    usos: [
      ["Linha atual", "o espectro mais recente (a placa envia a cada 5 s)."],
      ["Pico máximo", "o maior valor de cada frequência desde que a página abriu."],
      ["Picos detectados", "marcados pela placa, com a frequência em Hz."],
      ["Zerar pico máximo", "recomeça a marcação do máximo."],
    ],
    atencao: "Uma frequência nova e forte, que não existia antes, indica uma fonte nova de vibração ou de ruído.",
  },
  comando: {
    titulo: "Comando do flap",
    oQue: "É aqui que a pessoa operadora aciona ou recolhe o flap (o servo da placa).",
    usos: [
      ["Acionar ou Recolher flap", "envia o comando pelo Firebase. A placa confirma em seguida (veja \"Confirmação do comando\" em Placa)."],
      ["Botão pulsando em vermelho", "o escoamento está turbulento e o flap pede ação."],
      ["Assumir o controle", "só um painel comanda por vez. Se outro estiver no controle, este fica só observando até você assumir."],
      ["Tabela", "a regra do escoamento. A linha em destaque é a situação atual."],
    ],
    atencao: "O flap move um servo de verdade (40°). O painel renova o comando a cada 5 s: se ele fechar, a placa desliga o alarme e recolhe o flap em 20 s.",
  },
  placa: {
    titulo: "Placa (via Firebase)",
    oQue: "Estado da conexão e dos atuadores, como a própria placa informa.",
    usos: [
      ["ONLINE ou OFFLINE", "depende de a placa estar enviando dados."],
      ["Último batimento", "há quanto tempo a placa avisou que está viva."],
      ["Wi-Fi (RSSI)", "sinal da placa: perto de −50 dBm é ótimo, abaixo de −80 dBm é ruim."],
      ["Confirmação do comando", "quanto a placa levou para confirmar o último comando."],
      ["Alarme, Flap e Controlador", "o que a placa realmente está fazendo e quem a comanda."],
    ],
    atencao: "Se a placa não responde, o comando fica guardado no Firebase e é aplicado quando ela voltar.",
  },
  registro: {
    titulo: "Registro",
    oQue: "As últimas 10 mensagens desta sessão do painel: mudanças de estado, comandos e confirmações.",
    usos: [
      ["Ordem", "a mais recente fica em cima, cada uma com o horário."],
      ["Duração", "fica só nesta aba do navegador. Ao recarregar a página, recomeça."],
      ["Histórico da placa", "está na aba Eventos."],
    ],
    atencao: "As ações do operador também são gravadas no Firebase (auditoria), mas não aparecem aqui.",
  },
  tend1: {
    titulo: "Nível medido",
    oQue: "Vibração (linha cheia) e ruído (tracejada) ao longo do tempo, em dB.",
    usos: [
      ["Período", "escolha 15 min, 1 h, 6 h ou 24 h. Sete dias não é oferecido porque seria pesado demais."],
      ["Passe o mouse", "mostra os valores daquele instante, acima do gráfico."],
      ["Lacunas", "a linha se interrompe quando a placa ficou offline."],
      ["Faixa sob o gráfico", "cor do nível da placa: azul aviso, âmbar atenção, vermelho crítico. O triângulo marca uma mudança de nível."],
    ],
  },
  tend2: {
    titulo: "Desvio da referência da placa",
    oQue: "Quantos dB a vibração e o ruído estão acima da referência que a placa calibrou. Zero é igual ao normal.",
    usos: [
      ["Linhas tracejadas", "limites de atenção e crítico de cada sinal, lidos da placa."],
      ["Sem calibração", "o desvio fica em zero. Para calibrar, segure o botão da placa por 3 s."],
    ],
    atencao: "Esta é a referência da placa. A da Visão geral é a do painel, que é outra.",
  },
  eventos: {
    titulo: "Eventos",
    oQue: "O que a placa registrou: mudanças de nível, calibrações, reinícios e ações do flap, do alarme e do buzzer.",
    usos: [
      ["Mostrar", "filtre por alertas, atuadores ou sistema."],
      ["Ordem", "do mais novo para o mais antigo, até 200 eventos."],
      ["Selos de nível", "trazem texto e forma, não só cor."],
      ["Resumo", "conta os alertas entre os eventos carregados."],
    ],
    atencao: "Em telas estreitas a tabela rola na horizontal. Dá para usar as setas do teclado.",
  },
  espVib: {
    titulo: "Espectro da vibração",
    oQue: "A FFT calculada pela placa (0 a 405 Hz), lida do Firebase a cada 5 s.",
    usos: [
      ["Linha cheia", "espectro atual."],
      ["Tracejada cinza", "pico máximo desde que a aba abriu."],
      ["Triângulos", "picos, com a frequência escrita."],
      ["Pontilhado azul", "picos da referência calibrada na placa."],
      ["Espectrograma", "tempo na horizontal e frequência na vertical; quanto mais claro, mais forte."],
      ["Botões", "Pausar, Zerar pico máximo, Baixar PNG e Baixar CSV."],
    ],
    atencao: "O banco não guarda espectros. O espectrograma começa vazio e enche enquanto a aba está aberta.",
  },
  espSom: {
    titulo: "Espectro do som",
    oQue: "A FFT do microfone (0 a 4000 Hz), lida do Firebase a cada 5 s.",
    usos: [
      ["Linha cheia", "espectro atual."],
      ["Tracejada cinza", "pico máximo desde que a aba abriu."],
      ["ODR×n", "interferência elétrica do acelerômetro. Não é ruído da máquina (desligue em \"Interferência\")."],
      ["Pontilhado azul", "picos da referência calibrada na placa."],
      ["Espectrograma", "tempo na horizontal e frequência na vertical; quanto mais claro, mais forte."],
    ],
    atencao: "Com o buzzer tocando, o microfone ouve o alarme e o espectro muda.",
  },
  dispCon: {
    titulo: "Conexão da placa",
    oQue: "Dados de rede e de saúde da placa.",
    usos: [
      ["Ligada há", "tempo desde o último reinício."],
      ["Envios e falhas", "contadores da comunicação com o Firebase."],
      ["Fila e descartados", "eventos guardados enquanto a placa estava sem rede."],
      ["Amostras perdidas (overruns)", "leituras do acelerômetro que a placa não processou a tempo. O ideal é perto de zero."],
    ],
  },
  dispRef: {
    titulo: "Referência (calibração)",
    oQue: "A assinatura do que a placa considera normal, gravada quando ela foi calibrada.",
    usos: [
      ["Calibrada em", "data e hora. Aparece um aviso se passar de 7 dias."],
      ["Não calibrado", "segure o botão da placa por 3 s com a máquina em operação normal."],
      ["Picos da referência", "frequências que fazem parte do normal."],
    ],
    atencao: "É a referência da placa, usada nos níveis dela. O painel usa a própria referência (Visão geral).",
  },
  dispLim: {
    titulo: "Limites de alarme",
    oQue: "Os limites que a placa usa para os níveis aviso, atenção e crítico. Somente leitura.",
    usos: [
      ["Vibração e ruído", "desvio em dB para cada nível."],
      ["Corrente", "valores em % da nominal."],
      ["Onde mudar", "os limites vêm da placa (/config). Este painel só os exibe."],
    ],
  },
};

// Ajuda da aba ativa (botão "Sobre esta aba").
const AJUDA_ABAS = {
  visao: {
    titulo: "Visão geral",
    oQue: "A tela de operação: o estado do escoamento, a asa, os sensores, o comando do flap e a conexão com a placa.",
    usos: [
      ["Fique de olho", "no estado no topo. Se virar turbulento, o alarme soa na placa."],
      ["Acione o flap", "no cartão Comando do flap. O estado volta a laminar quando o flap compensa."],
      ["Gráficos", "mostram os últimos 5 minutos e o espectro, para entender o que está acontecendo."],
    ],
    atencao: "Cada cartão tem o próprio balão de ajuda, no canto superior direito.",
  },
  tend: {
    titulo: "Tendências",
    oQue: "O histórico de vibração e ruído, para ver como o escoamento evoluiu.",
    usos: [
      ["Período", "15 min, 1 h, 6 h ou 24 h."],
      ["Leitura", "passe o mouse sobre o gráfico para ver os valores de cada instante."],
      ["Lacunas", "indicam que a placa ficou offline."],
    ],
  },
  ev: {
    titulo: "Eventos",
    oQue: "O registro do que a placa fez: mudanças de nível, calibrações, reinícios e ações dos atuadores.",
    usos: [
      ["Filtro", "mostre só alertas, atuadores ou eventos do sistema."],
      ["Ordem", "do mais novo para o mais antigo."],
    ],
  },
  esp: {
    titulo: "Espectros",
    oQue: "As frequências da vibração e do ruído, com o espectrograma dos últimos 5 minutos.",
    usos: [
      ["Pausar", "congela os gráficos para olhar com calma."],
      ["Zerar pico máximo", "recomeça a marcação do máximo."],
      ["Baixar PNG ou CSV", "guarda o espectro atual."],
      ["Picos da referência e interferência", "podem ser ligados ou desligados."],
    ],
    atencao: "Os dados só chegam enquanto esta aba está aberta.",
  },
  disp: {
    titulo: "Dispositivo",
    oQue: "Informações da placa: conexão, calibração e limites de alarme. Somente leitura.",
    usos: [
      ["Conexão", "rede, tempo ligada e contadores."],
      ["Calibração", "quando a referência da placa foi gravada."],
      ["Limites", "os valores que a placa usa para os níveis de alerta."],
    ],
  },
};

const ALVOS = [   // [seletor, índice, chave do conteúdo]
  ["#banner", 0, "estado"],
  ["#p-visao .wing", 0, "asa"],
  ["#sensors", 0, "sensores"],
  ["#p-visao .charts", 0, "graficos"],
  ["#p-visao .charts", 1, "espectro"],
  ["#p-visao .cmd", 0, "comando"],
  ["#p-visao .plate", 0, "placa"],
  ["#p-visao .logc", 0, "registro"],
  ["#p-tend .card", 0, "tend1"],
  ["#p-tend .card", 1, "tend2"],
  ["#p-ev .barra", 0, "eventos"],
  ["#p-esp .esp-grid > .card", 0, "espVib"],
  ["#p-esp .esp-grid > .card", 1, "espSom"],
  ["#p-disp .card", 0, "dispCon"],
  ["#p-disp .card", 1, "dispRef"],
  ["#p-disp .card", 2, "dispLim"],
];
const NOME_ABA = { visao: "Visão geral", tend: "Tendências", ev: "Eventos", esp: "Espectros", disp: "Dispositivo" };

function h(tag, atributos = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v);
  for (const f of filhos) e.append(f);   // string vira nó de texto, nunca HTML
  return e;
}

function balao(id, c) {
  const corpo = h("div", { class: "aj-corpo" },
    h("p", { class: "aj-oque" }, c.oQue),
    h("ul", { class: "aj-lista" }, ...c.usos.map(([r, t]) => h("li", {}, h("strong", {}, r), " ", t))));
  if (c.atencao) corpo.append(h("p", { class: "aj-atencao" }, h("span", { class: "aj-i", "aria-hidden": "true" }, "!"), h("span", {}, c.atencao)));
  return h("div", { id: `aj-${id}`, class: "aj", popover: "auto", role: "dialog", "aria-labelledby": `aj-${id}-t` },
    h("div", { class: "aj-cab" },
      h("span", { class: "aj-i aj-i-grande", "aria-hidden": "true" }, "i"),
      h("h3", { id: `aj-${id}-t`, class: "aj-titulo" }, c.titulo),
      h("button", { type: "button", class: "aj-fechar", popovertarget: `aj-${id}`, popovertargetaction: "hide", "aria-label": "Fechar ajuda", autofocus: "" }, "×")),
    corpo);
}

function iniciar() {
  const botaoDe = new Map();   // balão -> botão que o abriu (para posicionar)

  function posicionar(b) {
    const btn = botaoDe.get(b), r = btn.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, M = 10;
    b.classList.remove("aj-acima");
    if (vw <= 560) { b.style.left = b.style.top = ""; b.classList.add("aj-folha", "aj-pos"); return; }   // celular: painel inferior
    b.classList.remove("aj-folha");
    const w = b.offsetWidth, hh = b.offsetHeight;
    const left = Math.min(Math.max(M, r.left + r.width / 2 - w / 2), vw - w - M);
    const abaixo = r.bottom + 12 + hh <= vh - M;
    b.style.left = `${left}px`;
    b.style.top = `${abaixo ? r.bottom + 12 : Math.max(M, r.top - 12 - hh)}px`;
    b.style.setProperty("--seta-x", `${Math.min(Math.max(18, r.left + r.width / 2 - left), w - 18)}px`);
    b.classList.toggle("aj-acima", !abaixo);
    b.classList.add("aj-pos");
  }
  function ligar(b, btn) {
    botaoDe.set(b, btn);
    b.addEventListener("beforetoggle", e => { btn.classList.toggle("aberto", e.newState === "open"); if (e.newState === "open") b.classList.remove("aj-pos"); });
    b.addEventListener("toggle", e => { if (e.newState === "open") posicionar(b); });
  }

  // um botão por seção (cartão, faixa de estado ou barra de ferramentas)
  for (const [sel, n, chave] of ALVOS) {
    const alvo = document.querySelectorAll(sel)[n];
    if (!alvo || !AJUDA[chave]) continue;
    const c = AJUDA[chave], b = balao(chave, c), barra = alvo.matches(".barra");
    const btn = h("button", { type: "button", class: "aj-btn" + (barra ? " aj-inline" : ""), popovertarget: b.id, "aria-label": `Ajuda: ${c.titulo}`, title: `Ajuda: ${c.titulo}` }, h("span", { "aria-hidden": "true" }, "i"));
    alvo.classList.add("tem-ajuda");
    const h2 = alvo.querySelector(":scope > h2");
    if (h2) h2.after(btn, b); else if (barra) alvo.append(btn, b); else alvo.prepend(btn, b);
    ligar(b, btn);
  }

  // "Sobre esta aba": explica a aba que está aberta
  const linha = document.querySelector('[role="tablist"]')?.parentElement;
  if (linha) {
    const btnAba = h("button", { type: "button", class: "aj-btn aj-abas" }, h("span", { class: "aj-i aj-i-css", "aria-hidden": "true" }), h("span", { class: "aj-txt" }, "Sobre esta aba"))   // o "i" vem do CSS: não entra no texto do botão;
    linha.append(btnAba);
    for (const [id, c] of Object.entries(AJUDA_ABAS)) { const b = balao(`aba-${id}`, c); linha.append(b); ligar(b, btnAba); }
    const ativa = () => document.querySelector('[role="tab"][aria-selected="true"]')?.id.replace(/^t-/, "") ?? "visao";
    const atualizar = () => {
      const id = ativa();
      btnAba.setAttribute("popovertarget", `aj-aba-${id}`);
      // o nome acessível CONTÉM o texto visível ("Sobre esta aba"), para quem aciona por voz (WCAG 2.5.3)
      btnAba.setAttribute("aria-label", `Sobre esta aba: ${NOME_ABA[id] ?? id}`);
      btnAba.title = `Sobre esta aba: ${NOME_ABA[id] ?? id}`;
    };
    atualizar();
    new MutationObserver(() => { fechar(); atualizar(); }).observe(linha, { attributes: true, attributeFilter: ["aria-selected"], subtree: true });
  }

  // o balão fica ancorado ao botão: se a tela rola ou muda de tamanho, fecha em vez de ficar solto
  function fechar() { document.querySelectorAll(".aj:popover-open").forEach(b => b.hidePopover()); }
  addEventListener("resize", fechar);
  addEventListener("scroll", e => { if (!(e.target.closest?.(".aj"))) fechar(); }, true);
}

if ("popover" in HTMLElement.prototype) iniciar();
