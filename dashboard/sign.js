// Assinatura dos comandos para a placa. Mesmo formato verificado em firmware/actuator_api: HMAC-SHA256 hex de "nonce|ação|valor".
export async function hmacHex(secret, msg) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}
export const signCommand = (secret, nonce, name, on) => hmacHex(secret, `${nonce}|${name}|${+on}`);
