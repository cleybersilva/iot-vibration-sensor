# Runbook de segurança e qualidade

> Para quem mantém o dashboard e as regras do Firebase. Complementa `docs/seguranca.md` (ameaças e defesas) e `docs/plano-melhorias-dashboard.md`.
> Aqui só há procedimentos que este repositório sustenta. O que depende de hardware ou de acesso a contas fica marcado como **não verificado** ou **manual**.

## 1. Rodar os testes

| O quê | Comando (em `dashboard/`, salvo indicação) | Cobre |
|---|---|---|
| Unitários | `npm test` | validação de amostras, chaves de horário do Firebase, decodificação de espectro, harmônicos (usa dados reais da placa em `tests/fixtures/`) |
| e2e (placa simulada) | `npm run e2e` | layout em notebooks e celular, lógica laminar/turbulento/alarme/flap, auditoria, CSP, abas, acessibilidade (axe) |
| Tudo do dashboard | `npm run check` | os dois acima |
| Regras do Firebase | em `firebase/`: `npm ci` e `npx firebase emulators:exec --only database --project demo-hums --config ../firebase.json "node --test tests/rules.test.mjs"` | escrita só pela placa registrada, validação de campos, `cmd/` e `audit/` |

- Os e2e **nunca falam com o Firebase real**: o servidor de teste (`e2e/servidor.mjs`) troca `vendor/firebase.js` por um SDK falso (`e2e/firebase-falso.js`) e `config.js` por uma configuração sintética. Dá para rodar sem chave e sem rede.
- Se o Chromium do Playwright não estiver instalado: `npx playwright install chromium`, ou aponte um já existente: `PW_CHROMIUM=<caminho do chrome.exe> npm run e2e`.
- **Teste de mutação** (como saber que o teste protege de verdade): o conjunto `layout.spec.mjs` falha em 10 dos 13 casos se o CSS de antes da correção do layout (commit `3a8cc38`) for restaurado. Se um dia mexer em layout, faça o mesmo: quebre de propósito e veja o teste falhar.

## 2. Alguém acionou o alarme ou o flap sem motivo

1. **Quem foi.** No Console Firebase (Realtime Database), veja:
   - `hums/<dispositivo>/cmd/atuadores`: último comando (`origem` = id da aba, `ts`, `fluxo`);
   - `hums/<dispositivo>/audit`: um registro por ação do operador (`acao`, `uid`, `origem`, `ts`). Só se grava; as regras não deixam alterar nem apagar;
   - `hums/<dispositivo>/events`: o que a placa fez (`flap`, `alarme`, `buzzer`).
2. **Conter.** Em *Realtime Database, Regras*, troque temporariamente `.write` de `cmd` por `false` e publique. A placa deixa de receber renovação e, pelo lease descrito no contrato (`docs/firebase-dashboard.md` §4.8), desliga o alarme e recolhe o flap em 20 s. **Não verificado no hardware.**
3. **Entender.** Lembre que hoje o login é **anônimo**: qualquer pessoa com a URL do banco e a chave pode gravar em `cmd/`, e o `uid` identifica a sessão do navegador, não uma pessoa (`docs/seguranca.md`, seção 2). O que fecha isso é login de operador + `admin/operators` + App Check (pendentes).
4. **Restaurar.** Republique as regras do repositório (`firebase/database.rules.json`) na ordem de `docs/seguranca.md` seção 3.

## 3. A chave do Firebase apareceu em algum lugar

A *API key* web do Firebase **não é um segredo** (ela vai no código do navegador). O que protege os dados são as **regras** e a **restrição da chave**. Mesmo assim, para reduzir abuso:

1. **Manual, Google Cloud, APIs e serviços, Credenciais:** restrinja a chave por referenciador HTTP (`http://localhost:8080/*` e o domínio de hospedagem) e por API (só Identity Toolkit e Realtime Database).
2. Se houver uso suspeito: crie uma chave nova, troque em `dashboard/config.js` (arquivo local, ignorado pelo git) e apague a antiga.
3. Confira que as regras publicadas são as do repositório (os testes do emulador garantem que as do repositório não estão abertas).

## 4. Um segredo foi commitado

O `gitleaks` no CI falha o PR (varre o histórico inteiro) e o pre-commit evita antes.

1. **Revogue o segredo primeiro** (considere-o comprometido: o repositório é público). Reescrever o histórico não desfaz um vazamento.
2. Só depois remova do histórico (`git filter-repo`) e force a atualização, se o grupo decidir. Isso exige confirmação humana (reescrita de histórico).
3. A chave do Firebase **não** conta como segredo para esta regra; os segredos de verdade (senhas de Wi-Fi, tokens) ficam em `firmware/include/secrets.h`, ignorado pelo git.

## 5. Atualizar o SDK do Firebase do dashboard

O SDK é **empacotado** em `dashboard/vendor/firebase.js` (sem CDN). Para atualizar:

```
cd dashboard
npm install --save-dev --save-exact firebase@<versão>
npm run vendor          # regenera vendor/firebase.js
npm run check           # unitários e e2e
```

Commite `package.json`, `package-lock.json` e `vendor/firebase.js` juntos. O CI refaz o build e falha se o bundle versionado divergir do fonte (é o que permite revisar 300 KB minificados: você audita só `vendor/src/entry.js`). Versão **maior** do SDK muda o código que roda no navegador: o Dependabot não a propõe (decisão manual). Teste também o caminho de **long-polling** (seção 7).

## 6. Dependências e `npm audit`

- **O que vale para o navegador** é só o `dashboard/vendor/firebase.js`. As vulnerabilidades que o `npm audit` lista para `firebase` são do cliente HTTP de Node (`undici`) e do gRPC do Firestore, que **não entram no bundle**. O CI **verifica isso** (falha se `undici` ou `grpc-js` aparecerem em `vendor/firebase.js`) em vez de depender de ninguém lembrar.
- **Política do CI:** falha em vulnerabilidade **crítica**; altas em ferramentas de desenvolvimento viram **aviso**.
- Situação em 2026-11-28: `firebase-tools` foi atualizado para 15.37.0 por causa de uma crítica no `node-tar` (travessia de caminho ao extrair arquivos), dependência só dos testes das regras; passou a 0 críticas. Restam avisos de nível alto em ferramentas de desenvolvimento (`esbuild` 0.24.2: o problema é do servidor de desenvolvimento, que não usamos).
- Dependabot (semanal) abre PRs de dependências e de GitHub Actions. Em PR do `firebase` ou do `esbuild`, rode `npm run vendor` e commite o bundle, senão o CI falha de propósito.

## 7. O painel ficou "sem dados"

O SDK usa WebSocket e cai para **long-polling** se ele falhar (rede ou proxy que bloqueia, ou falha anterior que o navegador lembra em `firebase:previous_websocket_failure`). O long-polling injeta `<script>` e `<iframe>` do próprio `*.firebaseio.com`; por isso a CSP libera `script-src` e `frame-src` só para esse domínio. Para reproduzir: no console do navegador, `localStorage.setItem("firebase:previous_websocket_failure","true")` e recarregue; o painel deve receber dados e o console não pode listar violações de CSP. Se a CSP voltar a bloquear isso, o painel fica morto **em silêncio**.

## 8. Antes de mergear

- [ ] `npm run check` (dashboard) e o teste das regras passam;
- [ ] CI verde: `segredos`, `testes`, `e2e`, `dependencias`, `codeql`;
- [ ] mudou layout? Os testes de `layout.spec.mjs` continuam falhando se o CSS antigo voltar (teste de mutação);
- [ ] mudou o `index.html` ou a CSP? Zero violações de CSP em `seguranca.spec.mjs`;
- [ ] mudou algo que o operador vê? `acessibilidade.spec.mjs` (axe) sem violações nos dois temas;
- [ ] mudou regras do Firebase? Teste no emulador **e** contra dados reais da placa antes de publicar (`firebase/tests/real-data.test.mjs`).

## 9. Limites conhecidos (não esconder)

- Nada disto foi verificado no **hardware**: lease de 20 s, botão físico, servo e buzzer.
- O login é anônimo: o risco de gravação em `cmd/` por qualquer pessoa com a URL permanece até existir login de operador e App Check.
- CodeQL, Dependabot e o CI novo só passam a valer depois de mergeados; o primeiro resultado real é o do próprio PR.
- Lighthouse não foi configurado (o axe cobre acessibilidade; desempenho fica sem medição automática).
- Os testes e2e usam um SDK falso: eles provam a lógica do painel, não a integração com o Firebase real. Essa parte continua sendo verificada à mão.
