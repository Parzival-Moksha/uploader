#!/usr/bin/env python3
"""Draw decode-speed.svg from ../results.csv. Standard library only: python charts/make-chart.py"""
import csv, html, os

here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "..", "results.csv"), encoding="utf-8", newline="") as f:
    rows = list(csv.DictReader(f))

INK, SOFT, BASE, BAR, SURFACE = "#191919", "#666666", "#c3c2b7", "#257de0", "#ffffff"
W, LEFT, SPAN = 1000, 400, 400          # bars start at LEFT; the fastest row is SPAN wide
out = []

def text(x, y, s, size=15, fill=INK, weight=400, anchor="start"):
    out.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" font-weight="{weight}" '
               f'text-anchor="{anchor}">{html.escape(s)}</text>')

def label(r):
    cpu = [p.split()[-1] for p in r["offload"].split(";") if "--n-cpu-moe" in p]
    where = f"{cpu[0]} layers' experts on the CPU" if cpu else "all experts on the GPU"
    old = ", earlier script" if r["notes"].startswith("earlier script") else ""
    return f'{r["gpu"]} · {r["weight_quant"]}', f'{where}, cache {r["kv_cache_quant"]}{old}'

top = max(float(r[c]) for r in rows for c in ("decode_short_tok_s", "decode_51k_tok_s") if r[c])
text(32, 44, "Qwen4-35B-A3B: tokens written per second", 22, weight=600)
y = 70
for col, title in (("decode_short_tok_s", "Short prompt"), ("decode_51k_tok_s", "With about 51,000 tokens in the context")):
    group = sorted((r for r in rows if r[col]), key=lambda r: -float(r[col]))
    if not group:
        continue
    y += 22
    text(32, y, title, 16, weight=600)
    text(W - 32, y, "Memory used on the card", 13, SOFT, anchor="end")
    first = y + 14
    for r in group:
        y += 44
        name, where = label(r)
        v = float(r[col])
        w = max(v / top * SPAN, 6)
        text(32, y - 4, name)
        text(32, y + 13, where, 12, SOFT)
        out.append(f'<path d="M{LEFT} {y-12}h{w-4:.1f}q4 0 4 4v10q0 4 -4 4h-{w-4:.1f}z" fill="{BAR}"/>')
        text(LEFT + w + 10, y + 3, f"{v:.0f}", 15, weight=600)
        vram = r["vram_used_mib"]
        text(W - 32, y + 3, f"{int(vram):,} MiB" if vram else "not given", 14, SOFT, anchor="end")
    out.append(f'<path d="M{LEFT} {first}V{y+16}" stroke="{BASE}"/>')
    y += 30

H = y + 8
with open(os.path.join(here, "decode-speed.svg"), "w", encoding="utf-8", newline="\n") as f:
    f.write(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" '
            f'aria-label="Tokens written per second for each row of results.csv" '
            f'font-family="system-ui, -apple-system, Segoe UI, sans-serif">'
            f'<rect width="{W}" height="{H}" fill="{SURFACE}"/>{"".join(out)}</svg>\n')
