// Rodar: node --test dashboard/tests/dados.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chaveDoHorario, horarioDaChave, pontoDeHistorico, eventoValido, decodificarEspectro, reduzir, harmonicosOdr,
         formatarDuracao, resumoSerie, atualizarPicoMaximo, csvEspectro } from "../dados.js";

const fx = n => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), "utf8"));

test("chave do horário: ida e volta", () => {
  for (const ms of [1795874352494, 1700000000000, 1e12 + 12345]) assert.equal(horarioDaChave(chaveDoHorario(ms)), ms);
});
test("chave do horário bate com chaves REAIS do Firebase (ts do evento ≈ horário da chave)", () => {
  for (const [k, e] of Object.entries(fx("events"))) assert.ok(Math.abs(horarioDaChave(k) - e.ts) < 60000, `${k}: ${horarioDaChave(k) - e.ts} ms`);
});
test("chave inválida vira NaN", () => assert.ok(Number.isNaN(horarioDaChave("@@@@@@@@"))));

test("pontos reais de history são aceitos", () => {
  const hs = Object.values(fx("history")), ok = hs.map(pontoDeHistorico);
  assert.equal(ok.filter(Boolean).length, hs.length);
  assert.ok(ok.every(p => Number.isFinite(p.vib) && p.vib < 0));
});
for (const [nome, h] of [["null", null], ["rms NaN", { ts: 1.7e12, vib: { rms_g: NaN } }], ["rms absurdo", { ts: 1.7e12, vib: { rms_g: 1e9 } }],
  ["delta absurdo", { ts: 1.7e12, vib: { rms_g: 0.01, delta_db: 1e6 } }], ["dbfs absurdo", { ts: 1.7e12, vib: { rms_g: 0.01 }, som: { dbfs: 99 } }], ["ts zero", { ts: 0, vib: { rms_g: 0.01 } }]])
  test(`history rejeita: ${nome}`, () => assert.equal(pontoDeHistorico(h), null));

test("eventos reais são aceitos e textos são limitados", () => {
  const es = Object.values(fx("events")).map(eventoValido);
  assert.ok(es.every(Boolean));
  assert.equal(eventoValido({ ts: 1.7e12, canal: "vib", causa: "x".repeat(500) }).causa.length, 40);
  assert.equal(eventoValido({ ts: 1.7e12, canal: 5 }), null);
});

test("espectro real de vibração: 256 pontos, df correto, dB dentro da escala", () => {
  const e = decodificarEspectro(fx("spectrum-vib"));
  assert.equal(e.freq.length, 256);
  assert.ok(Math.abs(e.freq[1] - fx("spectrum-vib").df) < 1e-4);
  assert.ok([...e.db].every(x => x >= -120 && x <= 7.5));
  assert.ok(e.picos.length > 0 && e.picos.every(([hz, db]) => hz > 0 && Number.isFinite(db)));
});
test("espectro real de som: 512 pontos até ~4 kHz", () => {
  const e = decodificarEspectro(fx("spectrum-som"));
  assert.equal(e.freq.length, 512);
  assert.ok(e.freq.at(-1) > 3900 && e.freq.at(-1) < 4100);
});
test("decodificação: byte 0 = db0, byte 255 = db0 + 255·q", () => {
  const e = decodificarEspectro({ d: "00ff80", df: 2, q: 0.5, db0: -120, ts: 1 });
  assert.deepEqual([...e.db], [-120, 7.5, -56]);
  assert.deepEqual([...e.freq], [0, 2, 4]);
});
for (const [nome, j] of [["hex inválido", { d: "zz", df: 1, q: .5, db0: -120 }], ["tamanho ímpar", { d: "000", df: 1, q: .5, db0: -120 }], ["df zero", { d: "00", df: 0, q: .5, db0: -120 }], ["sem d", { df: 1, q: .5, db0: -120 }], ["null", null]])
  test(`espectro rejeita: ${nome}`, () => assert.equal(decodificarEspectro(j), null));

test("reduzir mantém no máximo N pontos, as pontas e os extremos", () => {
  const pts = Array.from({ length: 5000 }, (_, i) => [i, Math.sin(i / 50)]);
  pts[2500][1] = 9;      // pico isolado
  pts[3300][1] = -9;     // vale isolado
  const r = reduzir(pts, 300);
  assert.ok(r.length <= 300);
  assert.equal(r[0], pts[0]); assert.equal(r.at(-1), pts.at(-1));
  assert.ok(r.some(p => p[1] === 9) && r.some(p => p[1] === -9), "extremos preservados");
  assert.ok(r.every((p, i) => i === 0 || p[0] >= r[i - 1][0]), "ordem no tempo");
  assert.equal(reduzir(pts.slice(0, 10), 300).length, 10);
});

test("harmônicos de interferência: ODR 810,5 Hz dá ~1621, 2432 e 3242 Hz (documentação: 1620, 2430, 3240)", () => {
  const hz = harmonicosOdr(810.5).map(h => Math.round(h.hz));
  for (const alvo of [1621, 2432, 3242]) assert.ok(hz.some(x => Math.abs(x - alvo) <= 2), `falta ~${alvo} em ${hz}`);
  assert.ok(harmonicosOdr(810.5).every(h => h.hz > 0 && h.hz <= 4000));
  assert.deepEqual(harmonicosOdr(NaN), []);
});

test("formatarDuracao", () => {
  assert.equal(formatarDuracao(45), "45 s"); assert.equal(formatarDuracao(8040), "2 h 14 min"); assert.equal(formatarDuracao(90000), "1 d 1 h");
  assert.equal(formatarDuracao(-1), "—");
});
test("resumoSerie ignora valores inválidos", () => {
  assert.deepEqual(resumoSerie([[1, 3], [2, NaN], [3, 7], [4, 5]]), { n: 3, min: 3, max: 7, ultimo: 5 });
  assert.equal(resumoSerie([]), null);
});
test("pico máximo guarda o maior por frequência e reinicia se o tamanho mudar", () => {
  let h = atualizarPicoMaximo(null, Float32Array.from([1, 5, 3]));
  h = atualizarPicoMaximo(h, Float32Array.from([2, 4, 9]));
  assert.deepEqual([...h], [2, 5, 9]);
  assert.deepEqual([...atualizarPicoMaximo(h, Float32Array.from([1, 1]))], [1, 1]);
});
test("CSV do espectro", () => {
  const c = csvEspectro(Float32Array.from([0, 1.5]), Float32Array.from([-50, -40]), Float32Array.from([-45, -40])).split("\n");
  assert.equal(c[0], "frequencia_hz;db_atual;db_pico_maximo"); assert.equal(c[2], "1.500;-40.0;-40.0");
});
