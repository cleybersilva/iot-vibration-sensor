#!/usr/bin/env python3
"""Plot ao vivo da FFT da placa: espectro e espectrograma da vibração e do som.

Uso (feche o 'pio device monitor' antes: a porta só aceita um leitor):
    tools/.venv/bin/python tools/fft_plot.py                     ao vivo
    tools/.venv/bin/python tools/fft_plot.py --log ensaio.jsonl  ao vivo e grava os dados brutos
    tools/.venv/bin/python tools/fft_plot.py --replay ensaio.jsonl   reanalisa uma gravação
    tools/.venv/bin/python tools/fft_plot.py --png 20 figura.png     salva a figura após 20 janelas

Teclas na janela:
    espaço  pausa / continua        h  zera o "pico máximo" (peak hold)
    s       salva PNG + CSV         o  liga/desliga as linhas de interferência (harmônicos do ODR)
    q       sai
Passe o mouse sobre o gráfico: a barra inferior mostra frequência e dB exatos.

Formato que o firmware envia (uma linha JSON por espectro, depois da telemetria):
    {"df":<Hz por bin>, "rms":..., "db0":-120, "q":0.5, "pk":[[f,amp],...], "d":"<hex>", "spec":"vib"|"som"}
    cada byte de "d" = (dB + 120) * 2  →  dB = byte/2 - 120
    vib: dB relativo a 1 g;  som: dBFS (relativo ao fundo de escala do ADC)
"""
import argparse
import csv
import json
import time

import matplotlib

matplotlib.use("QtAgg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.animation import FuncAnimation  # noqa: E402

WINDOW_S = 0.69  # intervalo entre janelas no firmware (medido)


def decode(j):
    db = np.frombuffer(bytes.fromhex(j["d"]), np.uint8).astype(float) / 2 - 120
    return np.arange(len(db)) * j["df"], db


# ------------------------------------------------------------------ fontes de dados

class SerialSource:
    def __init__(self, port, log):
        import serial

        self.s = serial.Serial(port, 115200, timeout=0)
        self.buf = b""
        self.log = open(log, "w") if log else None

    def poll(self):
        self.buf += self.s.read(65536)
        *lines, self.buf = self.buf.split(b"\n")
        out = [ln.decode(errors="replace").strip() for ln in lines]
        if self.log:
            for ln in out:
                if ln.startswith("{"):
                    self.log.write(ln + "\n")
            self.log.flush()
        return out


class ReplaySource:
    """Reproduz uma gravação no ritmo original (um grupo telemetria+espectros por janela)."""

    def __init__(self, path, speed):
        self.lines = [ln.strip() for ln in open(path) if ln.startswith("{")]
        self.i = 0
        self.next = 0.0
        self.period = WINDOW_S / speed

    def poll(self):
        if time.time() < self.next or self.i >= len(self.lines):
            return []
        self.next = time.time() + self.period
        out = []
        while self.i < len(self.lines):
            ln = self.lines[self.i]
            self.i += 1
            out.append(ln)
            if '"spec":"som"' in ln:
                break
        return out


# ------------------------------------------------------------------ um canal (espectro + espectrograma)

class Channel:
    def __init__(self, ax, axg, title, ylabel, ylim, hist):
        self.ax, self.axg, self.title, self.ylim, self.hist = ax, axg, title, ylim, hist
        self.f = None
        self.hold_db = None
        (self.line,) = ax.plot([], [], lw=1.0, color="C0", label="atual")
        (self.hold,) = ax.plot([], [], lw=0.8, color="C1", ls="--", alpha=0.8, label="pico máximo")
        (self.marks,) = ax.plot([], [], "v", color="C3", ms=6, label="picos do firmware")
        self.texts = []
        ax.set_ylim(*ylim)
        ax.set_ylabel(ylabel)
        ax.set_xlabel("frequência (Hz)")
        ax.grid(True, alpha=0.3)
        ax.legend(loc="upper right", fontsize=8)
        ax.set_title(title, fontsize=10)
        self.img = None
        self.lines_odr = []

    def reset_hold(self):
        self.hold_db = None

    def update(self, j, info):
        f, db = decode(j)
        if self.f is None or len(f) != len(self.f) or abs(f[1] - self.f[1]) > 1e-3 * f[1]:
            self._init(f)
        self.hold_db = db.copy() if self.hold_db is None else np.maximum(self.hold_db, db)
        self.line.set_data(f, db)
        self.hold.set_data(f, self.hold_db)

        # picos do firmware (frequência interpolada, mais precisa que o bin)
        for t in self.texts:
            t.remove()
        self.texts = []
        pf, pdb = [], []
        for fp, amp in j["pk"][:4]:
            d = 20 * np.log10(max(amp, 1e-7))
            pf.append(fp)
            pdb.append(d)
            self.texts.append(self.ax.annotate(f"{fp:.1f} Hz", (fp, d), xytext=(0, 9), textcoords="offset points",
                                               ha="center", fontsize=8, color="C3"))
        self.marks.set_data(pf, pdb)

        # espectrograma: rola uma coluna por janela
        self.spec = np.roll(self.spec, -1, axis=1)
        self.spec[:, -1] = db
        self.img.set_data(self.spec)
        self.ax.set_title(f"{self.title}   {info}", fontsize=10)

    def _init(self, f):
        self.f = f
        self.hold_db = None
        self.ax.set_xlim(0, f[-1])
        self.spec = np.full((len(f), self.hist), self.ylim[0])
        if self.img is not None:
            self.img.remove()
        self.img = self.axg.imshow(self.spec, origin="lower", aspect="auto", cmap="magma",
                                   vmin=self.ylim[0], vmax=self.ylim[1],
                                   extent=[-self.hist * WINDOW_S, 0, 0, f[-1]])
        self.axg.set_xlabel("tempo (s)")
        self.axg.set_ylabel("frequência (Hz)")

    def show_odr_harmonics(self, odr, fs, on):
        """Harmônicos da taxa do acelerômetro, rebatidos (aliasing) para a faixa do som."""
        for ln in self.lines_odr:
            ln.remove()
        self.lines_odr = []
        if not on or odr <= 0 or fs <= 0:
            return
        for n in range(1, 11):
            fa = (n * odr) % fs
            if fa > fs / 2:
                fa = fs - fa
            ln = self.ax.axvline(fa, color="gray", ls=":", lw=0.8)
            tx = self.ax.text(fa, self.ylim[0] + 2, f"ODR×{n}", rotation=90, fontsize=7, color="gray",
                              ha="right", va="bottom")
            self.lines_odr += [ln, tx]


# ------------------------------------------------------------------ app

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--porta", default="/dev/ttyUSB0")
    ap.add_argument("--log", help="grava as linhas JSON recebidas (para --replay depois)")
    ap.add_argument("--replay", help="reproduz um arquivo gravado com --log")
    ap.add_argument("--velocidade", type=float, default=1.0, help="velocidade do replay")
    ap.add_argument("--historico", type=int, default=90, help="janelas no espectrograma (~0,69 s cada)")
    ap.add_argument("--vib-ylim", type=float, nargs=2, default=[-100, -10])
    ap.add_argument("--som-ylim", type=float, nargs=2, default=[-90, 0])
    ap.add_argument("--png", nargs=2, metavar=("N", "ARQUIVO"),
                    help="salva a figura depois de N janelas e sai (útil para relatório)")
    a = ap.parse_args()

    src = ReplaySource(a.replay, a.velocidade) if a.replay else SerialSource(a.porta, a.log)

    fig, axs = plt.subplots(2, 2, figsize=(14, 8), gridspec_kw={"height_ratios": [3, 2]})
    fig.canvas.manager.set_window_title("HUMS: FFT ao vivo" + (f" (replay {a.replay})" if a.replay else ""))
    vib = Channel(axs[0, 0], axs[1, 0], "VIBRAÇÃO (MMA8452Q, 3 eixos)", "dB re 1 g", a.vib_ylim, a.historico)
    som = Channel(axs[0, 1], axs[1, 1], "SOM (microfone)", "dBFS", a.som_ylim, a.historico)
    status = fig.text(0.5, 0.005, "aguardando dados da placa...", ha="center", fontsize=9)
    fig.tight_layout(rect=[0, 0.02, 1, 1])

    st = {"pause": False, "odr": True, "tele": None, "odr_drawn": None, "n": 0}

    def info_vib(t):
        v = t["vib"]
        d = f"{v['db']:+.1f} dB" if v["lvl"] != "SEM_REF" else "sem ref."
        return f"{v['lvl']}  {d}  rms {v['rms']:.4f} g  ODR {v['fs']:.1f} Hz"

    def info_som(t):
        s = t["som"]
        d = f"{s['db']:+.1f} dB" if s["lvl"] != "SEM_REF" else "sem ref."
        return f"{s['lvl']}  {d}  {20 * np.log10(max(s['rms'], 1e-6)):.1f} dBFS  fs {s['fs']:.0f} Hz"

    def tick(_):
        for ln in src.poll():
            if not ln.startswith("{"):
                continue
            try:
                j = json.loads(ln)
            except json.JSONDecodeError:
                continue
            if st["pause"]:
                continue
            if "t" in j:
                st["tele"] = j
                st["n"] += 1
                c = j["cor"]
                if a.png and st["n"] > int(a.png[0]):
                    fig.savefig(a.png[1], dpi=120)
                    print("salvo:", a.png[1], flush=True)
                    # fechar só depois que este callback terminar, senão a animação quebra
                    st["anim"].pause()
                    tm = fig.canvas.new_timer(interval=50)
                    tm.single_shot = True
                    tm.add_callback(plt.close, fig)
                    tm.start()
                    st["png_done"] = tm
                    a.png = None
                    return []
                status.set_text(f"geral: {j['nivel']}  |  {j['diag']}  |  corrente {c['A']:.2f} A ({c['pct']:.0f}%)"
                                f"  |  janela {st['n']}  |  t = {j['t'] / 1000:.1f} s")
            elif j.get("spec") == "vib" and st["tele"]:
                vib.update(j, info_vib(st["tele"]))
            elif j.get("spec") == "som" and st["tele"]:
                som.update(j, info_som(st["tele"]))
                t = st["tele"]
                key = (round(t["vib"]["fs"], 0), round(t["som"]["fs"], 0), st["odr"])
                if key != st["odr_drawn"]:
                    som.show_odr_harmonics(t["vib"]["fs"], t["som"]["fs"], st["odr"])
                    st["odr_drawn"] = key
        return []

    def on_key(ev):
        if ev.key == " ":
            st["pause"] = not st["pause"]
            fig.canvas.manager.set_window_title("HUMS: FFT" + ("  [PAUSADO]" if st["pause"] else ""))
        elif ev.key == "h":
            vib.reset_hold()
            som.reset_hold()
        elif ev.key == "o":
            st["odr"] = not st["odr"]
            st["odr_drawn"] = None
        elif ev.key == "s":
            stamp = time.strftime("%Y%m%d_%H%M%S")
            fig.savefig(f"fft_{stamp}.png", dpi=150)
            for ch, name in ((vib, "vib"), (som, "som")):
                if ch.f is None:
                    continue
                with open(f"fft_{stamp}_{name}.csv", "w", newline="") as fh:
                    w = csv.writer(fh)
                    w.writerow(["freq_hz", "db_atual", "db_pico_max"])
                    for fr, d, h in zip(ch.f, ch.line.get_ydata(), ch.hold_db):
                        w.writerow([f"{fr:.3f}", f"{d:.1f}", f"{h:.1f}"])
            print(f"salvo: fft_{stamp}.png, fft_{stamp}_vib.csv, fft_{stamp}_som.csv")

    fig.canvas.mpl_connect("key_press_event", on_key)
    st["anim"] = FuncAnimation(fig, tick, interval=100, cache_frame_data=False)  # precisa manter a referência
    plt.show()


if __name__ == "__main__":
    main()
