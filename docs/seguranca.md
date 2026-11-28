# Segurança do dashboard e da placa

> Complementa `plano-melhorias-dashboard.md`. O dashboard comanda um **atuador físico** (servo do flap) e um buzzer: falha de segurança é risco operacional.
> **Arquitetura atual (PR #3):** o dashboard grava `cmd/atuadores` e `cmd/buzzer` no Firebase; a placa lê `cmd/` a cada 1 s, obedece e confirma em `live`. Não há API HTTP na placa. Contrato em `docs/firebase-dashboard.md` §4.8.

> Procedimentos de operação (incidente, rotação de chave, atualização do SDK, política de dependências): `docs/runbook-seguranca.md`.

## 1. Ameaças e defesas

| # | Ameaça | Defesa | Onde | Testado |
|---|---|---|---|---|
| T1 | Dados falsos em `live`, `spectrum`, `history` fazem o dashboard ligar o alarme ou esconder turbulência | Escrita da telemetria só pelo uid de uma placa registrada em `admin/boards/<uid>` | `firebase/database.rules.json` | emulador (19 casos) |
| T2 | Leitura por quem não tem login | Leitura exige sessão autenticada | regras | emulador |
| T3 | Dado malformado ou abusivo (tipo, faixa, texto gigante, não-hex, nó desconhecido) | `.validate` por campo e `$other` rejeitado | regras | emulador + **dados reais** da placa |
| T4 | Comando forjado em `cmd/` (ligar alarme ou flap) | Escrita em `cmd/` exige login e valida tipos (`alarme`/`flap` booleanos, `acao` só `tocar`/`parar`, tamanhos) | regras | emulador |
| T5 | Painel some com o alarme ligado ou flap acionado | **Lease de 20 s na placa** (já existe no firmware): sem renovar `cmd/atuadores.ts`, desliga o alarme e recolhe o flap | `firmware/src/actuators.cpp` (PR #3) | não verificado aqui |
| T6 | Segredo no repositório público | `gitleaks` no CI e no pre-commit; chave só em `dashboard/config.js` (ignorado) | `.github/`, `.pre-commit-config.yaml` | histórico: 0 ocorrências |
| T10 | Script de terceiro (CDN) comprometido, ou XSS | SDK do Firebase **local** (`dashboard/vendor/firebase.js`, versão fixada e regenerável com `npm run vendor`; o CI confere que o arquivo é o build do fonte) e **CSP** restritiva: `script-src 'self'` (mais `https://*.firebaseio.com`, ver nota abaixo), `style-src 'self'`, `connect-src` só Firebase. Sem handlers inline, `innerHTML` nem `eval` | `dashboard/index.html`, `app.js`, `style.css`, `vendor/` | no navegador: script inline, script externo e `fetch` externo são bloqueados; página e Firebase funcionam |
| T8 | Amostra inválida (NaN, texto, absurdo) "ensina" um normal errado na janela de 2 min do dashboard ou esconde turbulência | `amostraValida()` descarta antes de entrar na janela; log "Amostra inválida descartada" (no máx. 1 por minuto) | `dashboard/validate.js` | 15 testes + 25 pontos reais aceitos |
| T9 | Sem rastro de quem acionou o flap ou assumiu o controle | Registro em `hums/<dev>/audit/<id>` (`flap_on`, `flap_off`, `assumir`; `teste_on` e `teste_off` continuam aceitos pelas regras, mas o painel não os gera mais desde que as opções de teste foram removidas) com `uid`, `origem` e horário do servidor. As regras só deixam **criar** (não alterar nem apagar) e exigem `uid` igual ao do login | `dashboard/index.html` (`auditar`) + regras | 5 casos no emulador |
| T7 | Regras que quebram o que funciona | Testes contra dados reais da placa antes de publicar | `firebase/tests/real-data.test.mjs` | 8/8 |

## 2. Risco residual (importante)

- **Qualquer pessoa com a URL do banco e a chave consegue entrar como "anônima" e gravar em `cmd/`.** A chave do Firebase não é segredo e o login anônimo é aberto. Com as regras atuais, `cmd/` só deixa de ser aberto a quem **não** tem sessão, e valida o formato. Isso é uma melhora sobre o modo de teste, **não** um controle de operador.
- **Fechar de verdade exige** (plano, Fase 3.4 e 2.4): login do operador (e-mail e senha) com lista `admin/operators/<uid>`, e App Check. Variante estrita pronta para quando o dashboard tiver login:
  ```json
  "cmd": { ".write": "auth != null && root.child('admin/operators').child(auth.uid).val() === true", ... }
  ```
  Não é o padrão porque o dashboard atual só faz login anônimo e **deixaria de comandar a placa**.
- O flap **não** exige confirmação física na placa (o servo obedece ao comando). Foi uma ideia do plano (1.8) que não se aplica ao desenho atual; fica como decisão do grupo.
- Conteúdo de `cmd/`, `live` etc. é dado não confiável. O dashboard deveria validar faixas antes de usar (plano 3.1, pendente).

**Sobre a CSP e o long-polling do Firebase:** o SDK usa WebSocket e, se ele falhar (rede ou proxy que bloqueia, ou uma falha anterior que o navegador "lembra" em `firebase:previous_websocket_failure`), cai para **long-polling**, que injeta `<script>` e `<iframe>` do próprio `*.firebaseio.com`. Com `script-src 'self'` puro o painel ficava **sem dados, em silêncio** (falha encontrada ao testar a Fase 8; a Fase 5 tinha esse defeito). Por isso a CSP libera `script-src` e `frame-src` só para `https://*.firebaseio.com`, o mesmo domínio já confiável para os dados. Verificado: em long-polling forçado e em WebSocket, zero violações; script inline, script de outra origem e iframe externo continuam bloqueados. Alternativa mais estrita: `forceWebSockets()` no SDK e CSP sem `firebaseio.com` em `script-src`, ao custo de não funcionar em redes que bloqueiam WebSocket.

**Sobre a auditoria:** é "melhor esforço": falha de gravação nunca bloqueia nem atrasa o comando. Com login anônimo o `uid` identifica a sessão do navegador, não uma pessoa; só vira trilha de pessoa com o login de operador (plano 3.4). A placa registrada, por herdar a permissão de escrita do dispositivo, também conseguiria alterar `audit`. Para ler: Console Firebase, `hums/<dev>/audit`.

## 3. Ordem de implantação das regras (não pular)

Publicar as regras **antes** de preparar a placa derruba telemetria **e** comandos (a placa também falharia ao ler `cmd/`):

1. Console Firebase, *Authentication, Sign-in method, Anônimo*: **ativar** (o dashboard já chama `signInAnonymously`; a placa faz login anônimo sozinha e mostra `auth: "anon"` em `/status`).
2. Reiniciar a placa e anotar o `uid` dela (Authentication, Usuários).
3. *Realtime Database, Dados*: criar `admin/boards/<uid da placa> = true`.
4. Só então publicar `firebase/database.rules.json`. Conferir: `live` continua atualizando, o dashboard lê, e o flap e o alarme respondem.
5. Se algo falhar, voltar as regras anteriores (modo de teste) no console. Com a placa sem acesso ao banco, o lease de 20 s a deixa em estado seguro.

## 4. Passos manuais (dependem de acesso às contas)

| Passo | Onde | Feito |
|---|---|---|
| Restringir a chave: *Restrições de aplicativo* por referenciador HTTP (`http://localhost:8080/*` e o domínio do Hosting) e *Restrições de API* só para Identity Toolkit e Realtime Database | Google Cloud, APIs e serviços, Credenciais | não |
| Ativar *Secret scanning* e *Push protection* | GitHub, Settings, Code security | não |
| Exigir o check `ci` no ruleset da `main` | GitHub, Settings, Rules | não |
| Registrar o uid da placa em `admin/boards` e publicar as regras (seção 3) | Console Firebase | não |

## 5. Como testar

```
cd firebase && npm ci
npx firebase emulators:exec --only database --project demo-hums --config ../firebase.json "node --test tests/rules.test.mjs"
```

`firebase/tests/real-data.test.mjs` confere dados reais contra as regras (`REAL_DIR=<pasta com live.json, status.json, config.json, baseline.json, spectrum.json, cmd.json, history.json, events.json>`). Rode antes de publicar regras novas, pois campos novos do firmware podem ser barrados.

## 6. O que não foi verificado

- Nenhum teste contra o hardware, nem do lease de 20 s.
- As regras **não foram publicadas** no projeto real.
- O CI (`.github/workflows/ci.yml`) não rodou no GitHub ainda; as actions estão fixadas por tag (`@v4`), não por hash.
- `gitleaks` não está instalado aqui; a varredura do histórico foi uma busca textual pelo padrão da chave.

## 7. Histórico

A primeira versão deste trabalho (branch `feat/seguranca-marco-a`, commit `f512011`) protegia uma **API HTTP** da placa com HMAC e nonce. O PR #3 trocou o canal de comando para o Firebase e removeu essa API, então esse código foi descartado ao resolver os conflitos (continua no histórico do git).
