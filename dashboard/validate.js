// Valida uma amostra de /live ou /history ANTES de entrar na janela de aprendizado da faixa padrão.
// Dado fora da faixa física (NaN, texto, absurdo) é descartado: não pode "ensinar" um normal errado
// nem esconder turbulência. Limites espelham firebase/database.rules.json.
const num = (v, min, max) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

export function amostraValida(d) {
  if (!d || typeof d !== "object") return false;
  if (!num(d.ts, 1e12, 4e12)) return false;                          // ms desde 1970 (2001 a 2096)
  if (!num(d.vib?.rms_g, 0, 100)) return false;                      // g
  if (d.som?.dbfs != null && !num(d.som.dbfs, -300, 10)) return false; // dBFS (ausente = buzzer tocando)
  return true;
}
