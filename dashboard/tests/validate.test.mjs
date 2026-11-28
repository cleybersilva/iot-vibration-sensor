// Rodar: node --test dashboard/tests/validate.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { amostraValida } from "../validate.js";

const ok = { ts: 1795874242551, vib: { rms_g: 0.00541 }, som: { dbfs: -16.5 } };  // formato real de /live

test("amostra real da placa é aceita", () => assert.equal(amostraValida(ok), true));
test("máquina parada (rms 0) é aceita", () => assert.equal(amostraValida({ ...ok, vib: { rms_g: 0 } }), true));
test("som ausente (buzzer tocando) é aceito", () => assert.equal(amostraValida({ ts: ok.ts, vib: ok.vib, som: { mudo: true } }), true));

for (const [nome, d] of [
  ["null", null], ["string", "x"], ["sem vib", { ts: ok.ts, som: ok.som }],
  ["rms NaN", { ...ok, vib: { rms_g: NaN } }], ["rms Infinity", { ...ok, vib: { rms_g: Infinity } }],
  ["rms texto", { ...ok, vib: { rms_g: "0.5" } }], ["rms negativo", { ...ok, vib: { rms_g: -1 } }],
  ["rms absurdo", { ...ok, vib: { rms_g: 1e9 } }], ["dbfs positivo absurdo", { ...ok, som: { dbfs: 500 } }],
  ["dbfs NaN", { ...ok, som: { dbfs: NaN } }], ["ts zero", { ...ok, ts: 0 }], ["ts texto", { ...ok, ts: "1795874242551" }],
]) test(`rejeita: ${nome}`, () => assert.equal(amostraValida(d), false));
