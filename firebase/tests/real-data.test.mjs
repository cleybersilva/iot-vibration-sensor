// Dados reais da placa (baixados do Firebase) devem passar nas regras. Uso: REAL_DIR=<pasta> npm test
import test, { before, after } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertSucceeds } from "@firebase/rules-unit-testing";
import { ref, set } from "firebase/database";
const dir = process.env.REAL_DIR;
const EMU = (process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000").split(":");  // definido pelo emulators:exec
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: "demo-hums", database: { rules: readFileSync("../firebase/database.rules.json", "utf8"), host: EMU[0], port: Number(EMU[1]) } });
  await env.withSecurityRulesDisabled(async c => { await set(ref(c.database(), "admin/boards/placa"), true); });
});
after(() => env.cleanup());
for (const n of ["live", "status", "config", "baseline", "spectrum", "cmd"]) {
  test(`dado real: ${n}`, () => assertSucceeds(set(ref(env.authenticatedContext("placa").database(), `hums/real/${n}`), JSON.parse(readFileSync(`${dir}/${n}.json`, "utf8")))));
}
for (const n of ["history", "events"]) {
  test(`dado real: ${n} (cada item)`, async () => {
    const items = Object.entries(JSON.parse(readFileSync(`${dir}/${n}.json`, "utf8")) ?? {});
    for (const [k, v] of items) await assertSucceeds(set(ref(env.authenticatedContext("placa").database(), `hums/real/${n}/${k}`), v));
  });
}
