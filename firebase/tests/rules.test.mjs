// Roda no emulador: npm test (dentro de firebase/). Garante que as regras não foram abertas por engano.
import test, { before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { ref, get, set } from "firebase/database";

const BOARD = "uid-placa", PERSON = "uid-pessoa", DEV = "hums/esp32-teste";
const EMU = (process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000").split(":");  // definido pelo emulators:exec
let env;
const validLive = () => ({ ts: 1, nivel: "NORMAL", diag: "OK", vib: { delta_db: 0.5, f_hz: 12, rms_g: 0.01 }, som: { delta_db: 1, f_hz: 200, dbfs: -20 }, cor: { pct: 10, a: 0.1 } });

before(async () => {
  env = await initializeTestEnvironment({ projectId: "demo-hums", database: { rules: readFileSync("../firebase/database.rules.json", "utf8"), host: EMU[0], port: Number(EMU[1]) } });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async c => { await set(ref(c.database(), `admin/boards/${BOARD}`), true); });
});
const db = uid => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).database();

test("sem login não lê nada", () => assertFails(get(ref(db(), DEV + "/live"))));
test("sessão autenticada lê a telemetria", () => assertSucceeds(get(ref(db(PERSON), DEV + "/live"))));
test("pessoa comum não escreve (nem dado falso)", () => assertFails(set(ref(db(PERSON), DEV + "/live"), validLive())));
test("sem login não escreve", () => assertFails(set(ref(db(), DEV + "/live"), validLive())));
test("placa registrada escreve live válido", () => assertSucceeds(set(ref(db(BOARD), DEV + "/live"), validLive())));
test("placa não escreve valor fora da faixa", () => assertFails(set(ref(db(BOARD), DEV + "/live"), { ...validLive(), vib: { delta_db: 9999, f_hz: 1 } })));
test("placa não escreve texto gigante (injeção/abuso)", () => assertFails(set(ref(db(BOARD), DEV + "/live"), { ...validLive(), nivel: "x".repeat(500) })));
test("placa não cria nó desconhecido", () => assertFails(set(ref(db(BOARD), DEV + "/qualquer"), { a: 1 })));
test("espectro com não-hex é rejeitado", () => assertFails(set(ref(db(BOARD), DEV + "/spectrum/vib"), { ts: 1, df: 1.5, d: "<script>" })));
test("espectro hex válido passa", () => assertSucceeds(set(ref(db(BOARD), DEV + "/spectrum/vib"), { ts: 1, df: 1.5, d: "5a5c61" })));
test("ninguém altera a lista de placas", async () => {
  await assertFails(set(ref(db(PERSON), `admin/boards/${PERSON}`), true));
  await assertFails(set(ref(db(BOARD), `admin/boards/${BOARD}x`), true));
});

// ---- comandos do dashboard para a placa (cmd/), canal do PR #3
const atu = (o = {}) => ({ alarme: true, flap: false, ts: 1, origem: "dash-ab12", fluxo: "TURBULENTO", ...o });
test("cmd: sem login não comanda atuadores", () => assertFails(set(ref(db(), DEV + "/cmd/atuadores"), atu())));
test("cmd: dashboard autenticado comanda atuadores", () => assertSucceeds(set(ref(db(PERSON), DEV + "/cmd/atuadores"), atu())));
test("cmd: alarme que não é booleano é rejeitado", () => assertFails(set(ref(db(PERSON), DEV + "/cmd/atuadores"), atu({ alarme: "sim" }))));
test("cmd: origem gigante é rejeitada", () => assertFails(set(ref(db(PERSON), DEV + "/cmd/atuadores"), atu({ origem: "x".repeat(200) }))));
test("cmd: buzzer com ação inválida é rejeitado", () => assertFails(set(ref(db(PERSON), DEV + "/cmd/buzzer"), { acao: "explodir", id: "1" })));
test("cmd: buzzer válido passa", () => assertSucceeds(set(ref(db(PERSON), DEV + "/cmd/buzzer"), { acao: "tocar", duracao_s: 10, id: "abc", origem: "dash-ab12" })));
test("cmd: a placa registra o resultado do buzzer", () => assertSucceeds(set(ref(db(BOARD), DEV + "/cmd/buzzer/resultado"), "ok")));
test("cmd: pessoa comum ainda não escreve telemetria", () => assertFails(set(ref(db(PERSON), DEV + "/live"), validLive())));

// ---- auditoria (só cria; uid não pode ser falsificado)
const reg = (o = {}) => ({ ts: 1, acao: "flap_on", origem: "dash-ab12", uid: PERSON, ...o });
test("audit: operador autenticado cria registro com o próprio uid", () => assertSucceeds(set(ref(db(PERSON), DEV + "/audit/r1"), reg())));
test("audit: uid falsificado é rejeitado", () => assertFails(set(ref(db(PERSON), DEV + "/audit/r1"), reg({ uid: "outro" }))));
test("audit: sem login não cria", () => assertFails(set(ref(db(), DEV + "/audit/r1"), reg())));
test("audit: ação fora da lista é rejeitada", () => assertFails(set(ref(db(PERSON), DEV + "/audit/r1"), reg({ acao: "apagar_tudo" }))));
test("audit: registro existente não pode ser alterado nem apagado", async () => {
  await env.withSecurityRulesDisabled(async c => { await set(ref(c.database(), DEV + "/audit/r1"), reg()); });
  await assertFails(set(ref(db(PERSON), DEV + "/audit/r1"), reg({ acao: "flap_off" })));
  await assertFails(set(ref(db(PERSON), DEV + "/audit/r1"), null));
});
