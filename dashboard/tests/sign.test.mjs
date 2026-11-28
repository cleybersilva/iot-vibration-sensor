// Rodar: node --test tests/sign.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { hmacHex, signCommand } from "../sign.js";

test("RFC 4231 caso 2 (vetor oficial do HMAC-SHA256)", async () => {
  assert.equal(await hmacHex("Jefe", "what do ya want for nothing?"),
    "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
});

test("assinatura do comando bate com o node:crypto (mesma mensagem que a placa verifica)", async () => {
  const secret = "a".repeat(64), nonce = "0123456789abcdef0123456789abcdef";
  for (const [name, on] of [["alarm", true], ["flap", false]]) {
    const want = createHmac("sha256", secret).update(`${nonce}|${name}|${+on}`).digest("hex");
    assert.equal(await signCommand(secret, nonce, name, on), want);
  }
});

test("ação, valor ou nonce diferentes mudam a assinatura (não dá para reaproveitar)", async () => {
  const s = "k".repeat(40), n = "f".repeat(32);
  const base = await signCommand(s, n, "flap", true);
  assert.notEqual(base, await signCommand(s, n, "flap", false));
  assert.notEqual(base, await signCommand(s, n, "alarm", true));
  assert.notEqual(base, await signCommand(s, "e".repeat(32), "flap", true));
});
