# Segurança do dashboard e da placa

> Complementa `plano-melhorias-dashboard.md` (Marco A). O dashboard comanda um **atuador físico**: falha de segurança é risco operacional.

## 1. Ameaças e o que cobre cada defesa

| # | Ameaça | Defesa | Onde | Testado |
|---|---|---|---|---|
| T1 | Página qualquer dispara `GET /api/flap?on=1` (CSRF) | Só `POST` muda estado; origem restrita; assinatura obrigatória | `firmware/actuator_api` | revisão de código |
| T2 | Pessoa na Wi-Fi forja ou repete um comando | Desafio e resposta: nonce de uso único (10 s) assinado com HMAC-SHA256 | firmware + `dashboard/sign.js` | `dashboard/tests/sign.test.mjs` |
| T3 | Banco aberto: dados falsos, leitura por qualquer um | Regras: escrita só da placa registrada, leitura autenticada | `firebase/database.rules.json` | `firebase/tests/rules.test.mjs` (11 casos) |
| T4 | Dashboard confia em dado malformado | `.validate` por campo no banco (tipos, faixas, tamanhos, hex) | regras | idem + dados reais |
| T6 | Navegador cai com alarme ligado | Dead-man switch de 10 s: alarme e flap desligam | firmware | revisão de código |
| T7 | Flood trava a placa | 5 falhas de assinatura em 60 s bloqueiam por 60 s | firmware | revisão de código |
| T8 | Segredo no repositório público | `gitleaks` no CI e no pre-commit; segredos fora do git | `.github/`, `.pre-commit-config.yaml` | varredura manual do histórico: 0 ocorrências |
| Físico | Comando remoto aciona o atuador sozinho | Flap só liga com o **botão físico** da placa em até 10 s; recolher não exige | firmware | revisão de código |

**Fica para depois (Fase 3):** CSP, SDK local sem CDN, login de operador com papéis, trilha de auditoria.

## 2. Protocolo de comando da placa

```
1. GET  /api/challenge                  -> {"n":"<32 hex>"}           (nonce de uso único, 10 s)
2. sig = HMAC-SHA256(CMD_SECRET, "<n>|<alarm|flap>|<0|1>")           (hex minúsculo)
3. POST /api/<alarm|flap>?on=<0|1>&n=<n>&sig=<sig>                    -> estado atual da placa
```

- O nonce é consumido mesmo se a assinatura falhar. Repetir o mesmo POST dá 401.
- Sem relógio sincronizado: não depende de NTP.
- `GET /api/status` é só leitura e também funciona como heartbeat do dead-man switch.
- Respostas de erro: `400` parâmetros, `401` assinatura, `403` origem, `405` método, `429` bloqueado, `503` segredo não configurado.
- Flap: o `POST on=1` válido deixa `pend:true`; o flap só liga quando o botão físico é apertado em 10 s. O dashboard não reenvia enquanto `pend` for verdadeiro.
- **Limite conhecido:** é HTTP puro. Quem está na rede **vê** o tráfego, mas não consegue forjar nem repetir comandos. Não há confidencialidade. A origem restrita é defesa de navegador, não de rede (um `curl` sem `Origin` passa por ela e depende só da assinatura).

## 3. Segredo da placa

- Gere: `openssl rand -hex 32` (64 caracteres; a placa recusa menos de 32).
- Placa: `CMD_SECRET` em `firmware/include/secrets.h` (ignorado pelo git) ou, sem regravar, no monitor serial: `setsecret <segredo>` (fica na NVS).
- Dashboard: campo "Segredo da placa". Fica só no `sessionStorage` da aba e some ao fechá-la. Nunca vai para o git.
- Trocar o segredo: gerar outro, `setsecret` na placa e informar de novo na aba. Se vazou, troque na hora.
- A página precisa abrir por `http://localhost:8080` (contexto seguro, necessário para o WebCrypto) e esse é o `ALLOWED_ORIGIN` padrão.

## 4. Ordem de implantação das regras do Firebase (não pular)

Publicar as regras **antes** de preparar a placa derruba a telemetria. Na ordem:

1. Console Firebase, *Authentication, Sign-in method, Anônimo*: **ativar**.
2. A placa já faz login anônimo sozinha (`auth: "anon"` em `/status`). Reinicie-a e anote o `uid` dela (Authentication, Usuários).
3. *Realtime Database, Dados*: criar `admin/boards/<uid da placa> = true`.
4. Só então publicar `firebase/database.rules.json` (Regras). Confirme que `hums/esp32-3397e0/live` continua atualizando e que o dashboard continua lendo.
5. Reverter, se algo falhar: voltar o modo de teste anterior nas Regras.

Hoje o dashboard faz login anônimo, então a leitura continua funcionando com as regras novas. Quando o login de operador existir (Fase 3), a leitura passa a exigir conta real.

## 5. Passos manuais (dependem de acesso à conta)

| Passo | Onde | Feito |
|---|---|---|
| Restringir a chave do Firebase: *Restrições de aplicativo* por referenciador HTTP (`http://localhost:8080/*` e o domínio do Hosting) e *Restrições de API* só para Identity Toolkit e Realtime Database | Google Cloud Console, APIs e serviços, Credenciais | não |
| Ativar *Secret scanning* e *Push protection* | GitHub, Settings, Code security | não |
| Exigir o check `ci` no ruleset da `main` | GitHub, Settings, Rules | não |
| Registrar o uid da placa em `admin/boards` e publicar as regras (seção 4) | Console Firebase | não |
| Gerar o segredo e gravar na placa (seção 3) | local | não |

## 6. Como testar

```
node --test dashboard/tests/sign.test.mjs          # assinatura (sem dependências)
cd firebase && npm ci
npx firebase emulators:exec --only database --project demo-hums --config ../firebase.json "node --test tests/rules.test.mjs"
```

`firebase/tests/real-data.test.mjs` confere dados reais da placa contra as regras (use `REAL_DIR=<pasta com live.json, status.json, ...>`). Rode antes de publicar regras novas.

## 7. O que não foi verificado

- O firmware **não foi compilado nem gravado** (sem PlatformIO neste ambiente). A lógica HMAC foi validada em JavaScript contra o vetor oficial RFC 4231; o código C++ foi só revisado.
- Nenhum teste contra hardware: botão físico, dead-man e bloqueio por falhas precisam ser conferidos na placa.
- CI (`.github/workflows/ci.yml`) não rodou no GitHub ainda. As actions estão fixadas por tag (`@v4`), não por hash.
- `gitleaks` não está instalado aqui; a varredura do histórico foi uma busca textual pelo padrão da chave.
