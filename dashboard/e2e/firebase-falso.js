// SDK do Firebase FALSO para os testes e2e: a mesma API que o dashboard usa, com dados em memória e sem rede.
// É servido no lugar de /vendor/firebase.js pelo servidor de teste (e2e/servidor.mjs). Os testes nunca tocam o banco real.
// Controle pelos testes: `window.__semente` (dados iniciais, definido antes da página carregar) e `window.__fb`.
const arvore = structuredClone(window.__semente ?? {});
arvore[".info"] = { serverTimeOffset: 0 };
const ouvintes = new Set();       // { path, mods, cb }
const escritas = [];              // { path, valor, em } para os testes conferirem o que o painel enviou

const partes = p => p.split("/").filter(Boolean);
const ler = p => partes(p).reduce((o, k) => (o == null ? undefined : o[k]), arvore);
function gravar(p, v) {
  const ks = partes(p), ultimo = ks.pop();
  const pai = ks.reduce((o, k) => (o[k] = o[k] && typeof o[k] === "object" ? o[k] : {}), arvore);
  if (v === null || v === undefined) delete pai[ultimo]; else pai[ultimo] = structuredClone(v);
}
const snap = v => ({ val: () => (v === undefined ? null : structuredClone(v)), exists: () => v != null });

function consultar(q) {
  let obj = ler(q.path);
  if (obj && typeof obj === "object" && q.mods?.length) {
    let ks = Object.keys(obj).sort();
    for (const m of q.mods) {
      if (m.t === "startAt") ks = ks.filter(k => k >= m.v);
      if (m.t === "limitToLast") ks = ks.slice(-m.n);
    }
    obj = Object.fromEntries(ks.map(k => [k, obj[k]]));
  }
  return obj;
}
function notificar(path) {
  for (const o of ouvintes) if (o.path.startsWith(path) || path.startsWith(o.path)) queueMicrotask(() => o.cb(snap(consultar(o))));
}

export const initializeApp = c => ({ opcoes: c });
export const getAuth = () => ({ authStateReady: async () => {}, currentUser: { uid: "uid-e2e" } });
export const signInAnonymously = async () => ({});
export const getDatabase = () => ({});
export const ref = (_db, path) => ({ path: String(path).replace(/^\/+|\/+$/g, ""), mods: [] });
export const query = (r, ...mods) => ({ ...r, mods });
export const orderByKey = () => ({ t: "key" });
export const startAt = v => ({ t: "startAt", v });
export const limitToLast = n => ({ t: "limitToLast", n });
export const serverTimestamp = () => Date.now();

export function onValue(q, cb) {
  const o = { path: q.path, mods: q.mods, cb };
  ouvintes.add(o);
  queueMicrotask(() => { if (ouvintes.has(o)) cb(snap(consultar(o))); });
  return () => ouvintes.delete(o);
}
export const get = async q => snap(consultar(q));
export async function set(r, valor) { gravar(r.path, valor); escritas.push({ path: r.path, valor: structuredClone(valor), em: Date.now() }); notificar(r.path); }
let contador = 0;
export async function push(r, valor) {
  const chave = "-" + Date.now().toString(36).padStart(9, "0") + (contador++).toString(36).padStart(3, "0");
  await set({ path: `${r.path}/${chave}` }, valor);
  return { key: chave };
}

// Interface dos testes: escrever como se fosse a placa (emitir) e ler o que o painel enviou (escritas).
window.__fb = {
  escritas,
  arvore,
  emitir(path, valor) { gravar(path, valor); notificar(path); },
  ultimaEscrita: path => [...escritas].reverse().find(e => e.path === path)?.valor ?? null,
};
