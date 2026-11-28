#!/usr/bin/env python3
"""Validação do canal de som: mostra ao vivo e grava CSV.

Uso (feche o 'pio device monitor' antes, a porta só aceita um leitor):
    ~/.platformio/penv/bin/python tools/som.py [arquivo.csv] [--porta /dev/ttyUSB0]

Cada linha = uma janela de vibração (~0,7 s), com a última medida do som.
Ctrl+C encerra. A primeira coluna do CSV é uma marca que você digita (ver abaixo).

Marcas: digite um texto + Enter enquanto roda (ex.: "1000hz", "palma", "silencio")
e ele entra no CSV a partir daí. Isso facilita a análise depois.
"""
import csv
import json
import math
import select
import sys
import time

import serial

args = [a for a in sys.argv[1:] if not a.startswith("--")]
port = sys.argv[sys.argv.index("--porta") + 1] if "--porta" in sys.argv else "/dev/ttyUSB0"
if "--porta" in sys.argv:
    args.remove(port)
path = args[0] if args else time.strftime("som_%Y%m%d_%H%M%S.csv")

s = serial.Serial(port, 115200, timeout=0.2)
mark = "-"
stdin_ok = True
t0 = time.time()
print(f"gravando em {path}  (digite uma marca + Enter a qualquer momento; Ctrl+C sai)\n")
print(f"{'t':>6} {'marca':<10} {'nivel':<9} {'dBFS':>6} {'delta':>7} {'f_dom':>6}  barra (-60..0 dBFS)")

with open(path, "w", newline="") as fh:
    w = csv.writer(fh)
    w.writerow(["marca", "t_s", "nivel_som", "rms_fs", "dbfs", "delta_db", "f_dom_hz", "fs_hz", "nivel_geral", "diag"])
    buf = b""
    try:
        while True:
            if stdin_ok and select.select([sys.stdin], [], [], 0)[0]:
                txt = sys.stdin.readline()
                if not txt:  # stdin fechado
                    stdin_ok = False
                elif txt.strip():
                    mark = txt.strip()
                    print(f"--- marca: {mark}")
            buf += s.read(4096)
            *lines, buf = buf.split(b"\n")
            for raw in lines:
                line = raw.decode(errors="replace").strip()
                if line.startswith('{"calib"'):
                    print(">>> calibração:", line)
                    continue
                if not line.startswith('{"t"'):
                    continue
                try:
                    j = json.loads(line)
                except json.JSONDecodeError:
                    continue
                so = j["som"]
                dbfs = 20 * math.log10(max(so["rms"], 1e-6))
                t = time.time() - t0
                n = int(max(0, min(60, dbfs + 60)) / 2)
                print(f"{t:6.1f} {mark:<10} {so['lvl']:<9} {dbfs:6.1f} {so['db']:+7.1f} {so['f']:6.0f}  {'#' * n}")
                w.writerow([mark, f"{t:.2f}", so["lvl"], so["rms"], f"{dbfs:.2f}", so["db"], so["f"], so["fs"],
                            j["nivel"], j["diag"]])
                fh.flush()
    except KeyboardInterrupt:
        print(f"\nsalvo: {path}")
