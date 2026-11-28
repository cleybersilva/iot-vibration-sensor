# Plano de melhorias do dashboard (segurança primeiro)

> Estimativas em horas de uma pessoa, já com testes da própria tarefa. Buffer de 20% no total.
> Status: **planejado, nada implementado.** Origem: revisão do dashboard em 2026-11-28.

## Status do Marco A (2026-11-28, revisado após o PR #3)

O PR #3 (Lucas) mudou o canal de comando: o dashboard grava `cmd/atuadores` no Firebase e a placa obedece, com lease de 20 s. **Não há mais API HTTP na placa**, então a Fase 1 (HMAC, nonce, CORS, bloqueio por falhas) deixou de se aplicar e foi descartada. A segurança do comando passa a ser as **regras do Firebase** + login do operador. Ver `docs/seguranca.md`.

| Tarefa | Situação |
|---|---|
| 0.1 modelo de ameaças | feito e reescrito para o canal Firebase (`docs/seguranca.md`) |
| 0.2 rulesets, CODEOWNERS, secret scanning | CODEOWNERS feito; secret scanning e check obrigatório são **passo manual** |
| 0.3 gitleaks | feito no CI e no pre-commit (CI ainda não rodou no GitHub) |
| 0.4 restringir a chave | **passo manual** no Google Cloud |
| 1.1 a 1.6 (POST, HMAC, CORS, bloqueio) | **descartadas**: sem API HTTP |
| 1.7 dead-man switch | **já existe** no firmware do PR #3 (lease de 20 s) |
| 1.8 flap com botão físico | **não se aplica** ao desenho atual; decisão do grupo |
| 1.9 estado seguro no boot | tratado pelo firmware do PR #3 (`cmdPrimed`, controlador "nenhum") |
| 2.1 a 2.3, 2.6 regras e testes | feito: 19 testes no emulador + 8 nós com dados reais, **incluindo `cmd/`** |
| 2.4 App Check | **pendente** |
| 2.5 limpeza do `history` | **pendente** |
| 3.4 login de operador com lista `admin/operators` | **passa a ser prioridade**: é o que fecha o risco residual de `cmd/` |

## Status do Marco B (2026-11-28)

Reavaliado contra o dashboard do PR #3 (lógica da faixa padrão roda no navegador; o controle é pelo Firebase).

| Tarefa | Situação |
|---|---|
| 3.1 validar dados antes de usar | **feito** (`dashboard/validate.js`, 15 testes, 25 pontos reais aceitos) |
| 3.5 trilha de auditoria | **feito** (`audit/`, só criação, `uid` verificado nas regras, 5 testes) |
| 3.2 SDK do Firebase local, sem CDN | **feito** (`dashboard/vendor/firebase.js`, 298 KB, build reproduzível, conferido no CI). Sem Vite: o `python -m http.server` continua funcionando |
| 3.3 CSP | **feito**: script e estilo saíram do `index.html` para `app.js` e `style.css` (conteúdo movido sem alteração, só os imports mudaram). **Quem editava o script dentro do `index.html` agora edita `app.js`** |
| 3.4 login do operador e papéis | **pendente, depende do grupo** (quem são os operadores, e-mail e senha). É o que fecha o risco residual de `cmd/` |
| 4.1 estado do flap ao abrir | **a verificar no hardware**: o painel começa com `flap=false`; confira o que acontece se a placa estiver com o flap acionado e um painel novo assumir o controle |
| 4.2 persistência antes do alarme | **já existe** (`CONFIRMA = 3` leituras) |
| 4.3 retentativa de comando | **coberto** pela renovação a cada 5 s |
| 4.4 e 4.5 conexão e relógio | **cobertos** (`.info/serverTimeOffset`, idade dos dados, placa offline após 30 s) |
| 4.6 heartbeat | **coberto** (renovação de `cmd/atuadores` + lease de 20 s na placa) |
| 4.7 testes de falha | **pendente** (placa cai, rede cai, Firebase cai) |

## Status da Fase 6 (2026-11-28)

Só apresentação: nenhuma mudança na lógica de decisão nem no envio de comandos. Em `app.js` são 3 linhas (resolução do canvas) e 1 constante (tamanho da asa).

| Tarefa | Situação |
|---|---|
| 6.1 hierarquia | **parcial**: faixa de estado redesenhada (sem borda lateral, ícone de formato + tom de fundo + texto) e, no celular, o comando do flap sobe para logo abaixo da asa. A reorganização completa do layout desktop não foi feita |
| 6.2 canvas | **feito**: nítido em telas HiDPI (DPR até 2) e asa maior (L 400 para 520). `ResizeObserver` não foi necessário: o canvas já escala por CSS |
| 6.3 linhas de corrente e vórtices | **não feito**: é a animação do PR #3; mexer nela é decisão do grupo |
| 6.4 tema claro e escuro | **feito**: segue o sistema, botão manual, escolha lembrada (`theme.js`). O canvas fica escuro nos dois temas |
| 6.5 mobile | **feito**: estado fixo no topo, ordem dos cartões, alvos de toque de 44 px, sem rolagem horizontal a 390 px |
| 6.6 favicon e transições | **feito** (favicon SVG; transições desligadas com `prefers-reduced-motion`). Fonte do sistema mantida: a CSP não permite fonte externa |
| Contraste | **medido**: texto ≥ 4,5:1 nos dois temas; o subtítulo do banner escuro estava em 4,3 e foi corrigido |

## Status da Fase 7 (2026-11-28)

Quase tudo em `a11y.js`, que só **observa** o DOM que o `app.js` já atualiza. Em `app.js` entrou 1 linha (pausa da animação; depois ampliada para 6, ver "Tela inteira").

| Tarefa | Situação |
|---|---|
| 7.1 `aria-live` só quando o estado muda | **feito**: o banner deixou de ser região viva (reescrevia o texto a cada 500 ms). Há regiões próprias: `polite` para estado, placa e flap; `alert` para turbulência. Subtítulo, contagem de amostras e graus do servo não geram anúncio |
| 7.2 descrição dinâmica do canvas | **feito**: `role="img"` e rótulo com o estado e o flap |
| 7.3 ícones, formas e contraste | **feito**: formas no banner e nas pílulas, `aria-current` na tabela, alto contraste manual. Não há modo específico de daltonismo: o estado não depende de cor |
| 7.4 teclado | **feito**: link "pular para o flap", `T` tema, `P` pausar, `A` painel. **Sem atalho para o flap, de propósito** (atuador físico) |
| 7.5 movimento | **feito**: pausa da animação (WCAG 2.2.2), lembrada; começa pausada para quem pede menos movimento no sistema |
| 7.6 alerta sonoro | **feito, opcional e desligado por padrão** (som no navegador, além do buzzer da placa) |
| 7.7 i18n pt/en | **adiado**: os textos estão espalhados no `render()` do `app.js`; extrair é mudança grande no arquivo do grupo. Fazer junto com a modularização (Fase 5) |
| 7.8 auditoria | **feito com axe-core**: 0 violações e 0 itens incompletos em 6 combinações (escuro, claro, alto contraste, celular). Corrigido: faltava `<main>`. Lighthouse não rodou |

**Observação do teste (Fase 4.1):** o painel abre com `flap = recolhido`, mas a placa estava reportando `ACIONADO` no último `live`. Vale conferir no hardware o que acontece ao abrir um painel novo nessa situação.

## Tela inteira no notebook (2026-11-28)

Antes: largura fixa de 1180 px (363 px de margem vazia em 1920; 86 px em 1366), asa sempre em 724×337 e página com 997 px de altura (rolava 340 px num notebook de 657 px).

| Mudança | Resultado medido |
|---|---|
| Largura fluida (sem `max-width`) | usa 100% da janela em 1024, 1366, 1536 e 1920 |
| Em telas de computador (≥ 1000 px de largura e ≥ 620 px de altura) a página se ajusta à altura | sem rolagem da página; a asa ocupa o espaço que sobra; a coluna da direita rola por dentro se não couber |
| Espaçamento compacto e sensores em duas colunas | asa de 161 px para 274 px de altura em 1366×657 (347 px em 1536×730; 567 px em 1920×950) |
| Botão "Tela cheia" (Fullscreen API) | alterna e esconde-se se o navegador não suportar |
| Acessibilidade vira menu suspenso no computador | não ocupa altura da página; `Esc` fecha |

Em janelas baixas (< 620 px de altura) e no celular volta o layout com rolagem de página.

**Bug da Fase 7 corrigido:** a pausa da animação, quando gravada, deixava a asa **vazia** ao recarregar (o `frame()` retornava sem desenhar). Agora, em pausa, a asa e o flap seguem desenhados e atualizados, só sem as partículas. Também: a pausa automática de quem pede "reduzir movimento" no sistema deixou de ser gravada como se fosse escolha da pessoa.

## Status da Fase 8 (2026-11-28)

Quatro abas novas, **somente leitura** (não escrevem no banco nem tocam a lógica de decisão). Cada aba só assina o Firebase enquanto está aberta. Sem biblioteca de gráficos: canvas próprio (`charts.js`), porque a CSP não permite CDN.

| Tarefa | Situação |
|---|---|
| 8.1 Tendências | **feito**: 15 min, 1 h, 6 h e 24 h (atualização incremental a cada 15 s, só o que é novo); vibração e ruído em dB, desvio da referência com os limites lidos de `/config`, faixa de nível, marcas ▲ de eventos, lacunas quando a placa fica offline, leitura ao passar o mouse. **7 dias não foi oferecido**: baixaria ~21 MB por abertura (plano gratuito: 10 GB/mês); exige agregação no servidor |
| 8.2 Eventos | **feito**: últimos 200, filtros (todos, alertas, atuadores, sistema), selos de nível com forma, contagem por nível. Inclui os canais novos do PR #3 (`flap`, `alarme`, `buzzer`) |
| 8.3 Espectros | **feito**: espectro atual, pico máximo, picos ▼ com a frequência, picos da referência, interferência ODR×n no som, espectrograma de 5 min, pausar, zerar, PNG e CSV |
| 8.4 Limiares e dispositivo | **feito**: conexão da placa, calibração (com aviso se > 7 dias) e limites, tudo somente leitura |

**Segurança operacional:** se o escoamento virar TURBULENTO enquanto a pessoa olha outra aba **e este painel é o controlador**, a tela volta para o comando do flap (quem só observa não é interrompido).

**Defeito encontrado nos testes e corrigido (da Fase 5):** a CSP bloqueava o long-polling do Firebase e o painel ficava sem dados quando o WebSocket falhava. Detalhes em `docs/seguranca.md`.

**Acessibilidade das abas (axe-core):** 0 violações em 10 combinações (2 temas × 5 abas, com hover) e em 3 abas no celular. O axe achou e foi corrigido o contraste do botão de aba com o mouse em cima no tema escuro (4,4 para 5,3). Itens "incompletos" restantes: link de salto (fora de foco) e cabeçalho fixo da tabela de eventos.

**Testes:** 25 unitários novos (`dashboard/tests/dados.test.mjs`) com dados reais da placa, incluindo as chaves de horário do Firebase e os harmônicos de interferência conferidos com a documentação.

## Status da Fase 9 (2026-11-28)

| Tarefa | Situação |
|---|---|
| 9.1 testes unitários da lógica | **parcial**: 40 unitários (`node --test`) para validação, chaves do Firebase, espectro e harmônicos, com dados reais. A regra de turbulência (faixa, histerese, XOR do flap) mora dentro do `app.js` e é testada **por e2e**, não por unitário; separá-la em módulo é a Fase 5 e continua pendente |
| 9.2 e2e com a placa simulada | **feito**: 45 testes Playwright (`dashboard/e2e/`) contra um SDK do Firebase falso, sem rede e sem tocar o banco real. Layout em 5 notebooks, janela baixa e celular; ciclo laminar, turbulência, alarme, flap e auditoria; amostra inválida; "só visualizar"; painel que não controla; abas, teclado e downloads; CSP; axe em dois temas, alto contraste e celular |
| 9.3 CI | **feito, ainda não rodou no GitHub**: jobs `e2e` e `dependencias` novos. **Lighthouse não foi configurado** |
| 9.4 CodeQL, Dependabot e `npm audit` | **feito, ainda não rodou no GitHub**. Política: o CI falha em vulnerabilidade **crítica** e verifica que o bundle do navegador não contém `undici` nem `grpc-js` (onde estão as altas do SDK). `firebase-tools` subiu para 15.37.0 (crítica do `node-tar`; 24/24 regras passam) |
| 9.5 runbook | **feito**: `docs/runbook-seguranca.md` |

**O que os e2e acharam e foi corrigido nesta fase** (nenhum desses foi visto pelas auditorias manuais anteriores):
1. **Tabela de eventos** rolava na horizontal no celular sem ser alcançável pelo teclado (WCAG 2.1.1).
2. **Estado "dados antigos"** esmaecia o cartão de sensores com opacidade 45% (contraste ~2,7:1, ilegível justo quando a placa está offline). Agora usa borda tracejada e a etiqueta "dados antigos".

**Prova de que o teste de layout protege:** com o CSS de antes da correção do #18 restaurado, 10 dos 13 testes de layout **falham**; com o CSS atual, passam. (Minha primeira tentativa dessa prova usou o CSS errado, porque a `main` já tinha a correção; só reparei ao conferir o arquivo servido.)

## 1. Modelo de ameaças (resumo)

O dashboard comanda um **atuador físico** (flap) e um alarme. Qualquer falha de segurança vira risco operacional, não só vazamento de dados.

| # | Ameaça | Hoje | Impacto |
|---|---|---|---|
| T1 | Página qualquer no navegador da rede dispara `GET /api/flap?on=1` (CSRF) | API sem autenticação e muda estado com GET | Atuação indevida |
| T2 | Pessoa na mesma Wi-Fi chama a API direto ou repete um comando capturado (HTTP em texto puro) | sem token, sem anti-replay | Atuação indevida |
| T3 | Firebase em modo de teste: qualquer um lê e **escreve** em `hums/` | regras abertas, expiram em 30 dias | Dados falsos fazem o dashboard ligar o alarme ou esconder turbulência real |
| T4 | Dashboard confia cegamente nos dados do Firebase | sem validação de tipo e faixa | Valores absurdos, XSS por texto injetado, travamento |
| T5 | Scripts de CDN sem SRI e sem CSP | Firebase SDK carregado de terceiro | Cadeia de suprimentos, XSS |
| T6 | Navegador fecha ou cai com alarme ligado | placa mantém o estado | Alarme preso, ou flap fora do estado esperado |
| T7 | Abuso de comandos (flood) na ESP32 | WebServer de thread única, sem limite | Placa trava e para de enviar telemetria |
| T8 | Segredos no repositório público | chave em `config.js` ignorado; já houve quase vazamento via `.playwright-mcp` | Vazamento de chave/segredo |
| T9 | Sem rastro de quem acionou o flap | só log local na tela | Sem auditoria |
| T10 | Dependências e código sem varredura | nenhuma | Vulnerabilidades conhecidas |

**Princípios:** negar por padrão, menor privilégio, falhar para estado seguro (alarme desliga/flap recolhe quando perde contato), confirmação física para ação de risco, nada de segredo no git.

## 2. Decisões que precisam do grupo (antes da Fase 1)

| Decisão | Opções | Recomendação |
|---|---|---|
| Canal de comando | A) LAN direto com HMAC; B) nó `cmd` no Firebase com login | **A agora**, B depois (resolve HTTPS e acesso remoto) |
| Onde roda a API da placa | integrada ao firmware HUMS, ou segunda placa | Integrar ao HUMS (mesmo IP); sketch atual é só referência |
| Papéis | só "operador", ou "visualizador" + "operador" | Dois papéis |
| Hospedagem | só local, ou Firebase Hosting (HTTPS) | Local até o canal B existir |

## 3. Fases e tarefas

### Fase 0: Fundação de segurança do repositório (8 h)
| ID | Tarefa | h | Pronto quando |
|---|---|---|---|
| 0.1 | Documentar o modelo de ameaças (seção 1) em `docs/seguranca.md` e revisar com o grupo | 3 | Aprovado pelo grupo |
| 0.2 | Push protection e secret scanning no GitHub; CODEOWNERS; ruleset da `main` | 2 | Push com chave de teste é bloqueado |
| 0.3 | `gitleaks` como pre-commit e no CI | 2 | Commit com padrão de chave falha |
| 0.4 | Restringir a chave do Firebase (referrer HTTP e APIs permitidas) no Google Cloud | 1 | Chave não funciona fora dos domínios definidos |

### Fase 1: Endurecer comandos da placa (24 h) · mitiga T1, T2, T6, T7
| ID | Tarefa | h | Pronto quando |
|---|---|---|---|
| 1.1 | Comandos só por `POST`; `GET` mutante retorna 405 | 1 | `GET /api/flap?on=1` não muda estado |
| 1.2 | Assinatura HMAC-SHA256 do comando com timestamp e contador (anti-replay) no firmware | 6 | Comando repetido ou antigo é recusado |
| 1.3 | Assinar no navegador com WebCrypto; segredo digitado pelo operador e guardado só em `sessionStorage` | 4 | Segredo nunca vai para o git nem para o disco |
| 1.4 | Segredo da placa em NVS (não em código); provisionamento documentado | 2 | Troca de segredo sem regravar firmware |
| 1.5 | CORS restrito à origem do dashboard; remover `*` | 1 | Origem estranha recebe 403 |
| 1.6 | Limite de taxa e bloqueio temporário após falhas de assinatura | 2 | 20 requisições inválidas bloqueiam por 60 s sem travar a telemetria |
| 1.7 | Dead-man switch: alarme desliga e flap recolhe se não houver heartbeat válido por N s | 3 | Fechar o navegador em teste desliga o alarme |
| 1.8 | Acionar flap exige confirmação no botão físico da placa (janela de 10 s) | 4 | Comando remoto sozinho não move o atuador |
| 1.9 | Estado seguro no boot (alarme e flap desligados) e log de comandos recusados na serial | 1 | Reiniciar a placa não aciona nada |

### Fase 2: Endurecer o Firebase (14 h) · mitiga T3
| ID | Tarefa | h | Pronto quando |
|---|---|---|---|
| 2.1 | Habilitar login anônimo para a placa e login por e-mail para pessoas | 2 | Placa grava com token |
| 2.2 | Regras: leitura só autenticada; escrita só do uid da placa; `.indexOn` em `ts` | 3 | Teste com emulador: usuário comum não escreve |
| 2.3 | `.validate` por nó (tipos, faixas, tamanho máximo do espectro) | 3 | Payload malformado é rejeitado |
| 2.4 | Firebase App Check (reCAPTCHA v3) no dashboard | 3 | Requisição sem token é recusada |
| 2.5 | Limpeza de `history` com mais de 7 dias (Cloud Function agendada ou rotina manual documentada) | 2 | Banco não cresce sem limite |
| 2.6 | Testes das regras com o Firebase Emulator no CI | 1 | CI falha se alguém abrir as regras |

### Fase 3: Segurança do dashboard (16 h) · mitiga T4, T5, T9
| ID | Tarefa | h | Pronto quando |
|---|---|---|---|
| 3.1 | Validar e limitar os dados do Firebase antes de usar (esquema e faixas; ignorar fora do padrão) | 3 | Valor absurdo não liga alarme nem quebra a tela |
| 3.2 | Empacotar Firebase SDK localmente (npm), sem CDN | 3 | Nenhum script de terceiro em tempo de execução |
| 3.3 | Content-Security-Policy restritiva (`default-src 'self'`, `connect-src` só Firebase e IP da placa) | 3 | Sem `unsafe-inline`; página funciona |
| 3.4 | Login do operador (e-mail e senha) e papéis visualizador/operador; botão do flap só para operador | 5 | Visualizador não vê o botão e a regra do banco também bloqueia |
| 3.5 | Trilha de auditoria: gravar no Firebase quem, quando e qual comando, com resultado | 2 | Cada acionamento aparece no log com uid e horário |

### Fase 4: Robustez operacional (12 h) · mitiga T6
| ID | Tarefa | h |
|---|---|---|
| 4.1 | Ao abrir, assumir o estado do flap informado pela placa (hoje assume "recolhido") | 2 |
| 4.2 | Exigir 2 ou 3 leituras seguidas acima do limiar antes de ligar o alarme | 2 |
| 4.3 | Retentativa com limite e erro destacado quando o comando falha | 2 |
| 4.4 | Indicador de conexão do Firebase (`.info/connected`) separado de "placa parada" | 1 |
| 4.5 | Detectar desvio de relógio comparando `live.ts` com a hora local | 1 |
| 4.6 | Heartbeat do dashboard para a placa (alimenta o dead-man switch) | 2 |
| 4.7 | Testes de falha: placa cai, rede cai, Firebase cai, dado velho | 2 |

### Fase 5: Arquitetura (14 h)
| ID | Tarefa | h |
|---|---|---|
| 5.1 | Migrar para Vite e dividir em módulos (`firebase`, `board`, `logic`, `simulation`, `ui`) | 6 |
| 5.2 | Estado centralizado simples | 2 |
| 5.3 | Tipos (JSDoc ou TypeScript) para o contrato do Firebase | 3 |
| 5.4 | Separar a lógica de turbulência (pura, testável) da interface | 3 |

### Fase 6: Visual e responsividade (26 h)
| ID | Tarefa | h |
|---|---|---|
| 6.1 | Nova hierarquia: banner e botão do flap em destaque, sensores em segundo plano | 6 |
| 6.2 | Canvas com `ResizeObserver` e `devicePixelRatio`; asa maior e legendas | 6 |
| 6.3 | Linhas de corrente contínuas, vórtices e descolamento visíveis; efeito do flap | 8 |
| 6.4 | Tema claro e escuro com alternância | 3 |
| 6.5 | Layout mobile: banner e flap fixos, alvos de toque de 44 px | 2 |
| 6.6 | Fonte, favicon, logotipo e transições de estado | 1 |

### Fase 7: Acessibilidade e inclusão (14 h)
| ID | Tarefa | h |
|---|---|---|
| 7.1 | `aria-live` atualizado só quando o estado muda | 1 |
| 7.2 | Texto alternativo dinâmico do canvas | 1 |
| 7.3 | Ícones e padrões além da cor; modo alto contraste e daltonismo | 3 |
| 7.4 | Navegação por teclado, atalhos e foco visível | 2 |
| 7.5 | Modo sem animação e botão de pausa | 2 |
| 7.6 | Alerta sonoro opcional | 1 |
| 7.7 | Textos separados para i18n (português e inglês) | 2 |
| 7.8 | Auditoria axe e Lighthouse com correções | 2 |

### Fase 8: Funcionalidades de diferencial (34 h)
| ID | Tarefa | h |
|---|---|---|
| 8.1 | Tendências de 15 min a 7 dias com linhas de limite | 10 |
| 8.2 | Linha do tempo de eventos e alarmes com filtros | 6 |
| 8.3 | Espectros FFT e espectrograma (conforme `dashboard-ideia.md`) | 14 |
| 8.4 | Painel de limiares somente leitura, vindo de `/config` | 4 |

Opcionais (fora do total): relatório em PDF/CSV (4 h), notificações externas (6 h), replay de incidente (10 h), PWA (4 h), multi-placa (6 h).

### Fase 9: Qualidade e DevSecOps (16 h) · mitiga T10
| ID | Tarefa | h |
|---|---|---|
| 9.1 | Testes unitários da lógica (histerese, limiares, validação) com Vitest | 4 |
| 9.2 | Testes ponta a ponta com Playwright usando a placa simulada | 5 |
| 9.3 | CI no GitHub Actions: lint, testes, regras do Firebase, Lighthouse | 3 |
| 9.4 | CodeQL, Dependabot e `npm audit` | 2 |
| 9.5 | Runbook de segurança: rotação de segredo, resposta a incidente, como recuperar a placa | 2 |

## 4. Resumo e ordem

| Fase | Foco | h |
|---|---|---|
| 0 | Fundação do repositório | 8 |
| 1 | Comandos da placa | 24 |
| 2 | Firebase | 14 |
| 3 | Dashboard seguro | 16 |
| 4 | Robustez | 12 |
| 5 | Arquitetura | 14 |
| 6 | Visual e responsivo | 26 |
| 7 | Acessibilidade | 14 |
| 8 | Funcionalidades | 34 |
| 9 | Qualidade e DevSecOps | 16 |
| | **Subtotal** | **178** |
| | **Com buffer de 20%** | **≈ 214** |

**Ordem recomendada:** 0, 1, 2, 3, 4 (segurança e segurança operacional, ≈ 74 h) antes de qualquer melhoria visual. Em seguida 5, 9, 6, 7 e por fim 8. Dá para entregar valor em três marcos:
- **Marco A (Fases 0 a 2, ≈ 46 h):** comandos e banco protegidos.
- **Marco B (Fases 3 e 4, ≈ 28 h):** dashboard seguro e robusto.
- **Marco C (Fases 5 a 9, ≈ 104 h):** profissionalização, visual, inclusão e funcionalidades.

## 5. Riscos e dependências
- Fase 1 depende de integrar a API ao firmware HUMS, ou de uma segunda placa (decisão da seção 2).
- 1.8 exige definir qual botão físico da placa será usado para confirmar o flap.
- 2.2 e 3.4 precisam de contas de e-mail das pessoas operadoras.
- HTTPS no ESP32 foi descartado por custo de memória e certificados; o HMAC cobre integridade e anti-replay, mas **não** confidencialidade. Os comandos não são secretos, mas a rede local continua sendo uma fronteira de confiança.
- Estimativas assumem uma pessoa e nenhum imprevisto de hardware.
