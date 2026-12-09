#!/usr/bin/env python3
"""
HUD frames for War of the Realms: brass and walnut rings with a knotwork band,
in the Small Realms manuscript palette. No dependencies.
Run:  python3 tools/make-hud.py     Writes public/kit/hud-*.svg
"""
import math
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'kit')
INK = '#2b1d12'
GOLD = '#c8962c'
GOLD_L = '#ecc568'
GOLD_D = '#8a6218'
WALNUT = '#3a2b1e'
WALNUT_D = '#241a12'


def ring_frame(size, outer, inner, gems=True, knots=24):
    """A round frame: the opening has radius `inner`; the ring reaches `outer`."""
    c = size / 2
    defs = (
        f'<linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3d57d"/><stop offset=".45" stop-color="{GOLD}"/><stop offset="1" stop-color="{GOLD_D}"/></linearGradient>'
        f'<linearGradient id="w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a4330"/><stop offset="1" stop-color="{WALNUT_D}"/></linearGradient>'
        f'<radialGradient id="g" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffb0a0"/><stop offset="1" stop-color="#8c2b2b"/></radialGradient>'
    )
    mid = (outer + inner) / 2
    band = (outer - inner)
    out = []
    # Outer brass rim.
    out.append(f'<circle cx="{c}" cy="{c}" r="{outer - 1}" fill="url(#b)" stroke="{INK}" stroke-width="2.4"/>')
    # Walnut band that carries the knotwork.
    out.append(f'<circle cx="{c}" cy="{c}" r="{mid + band * 0.2:.1f}" fill="url(#w)" stroke="{INK}" stroke-width="1.6"/>')
    # Knotwork: interlaced arcs around the band.
    r_k = mid - band * 0.02
    amp = band * 0.2
    pts_a, pts_b = [], []
    steps = knots * 12
    for i in range(steps + 1):
        t = i / steps * math.pi * 2
        wob = math.sin(t * knots / 2) * amp
        pts_a.append((c + math.cos(t) * (r_k + wob), c + math.sin(t) * (r_k + wob)))
        pts_b.append((c + math.cos(t) * (r_k - wob), c + math.sin(t) * (r_k - wob)))
    for pts, col in ((pts_a, GOLD_L), (pts_b, GOLD)):
        d = 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in pts)
        out.append(f'<path d="{d}" fill="none" stroke="{INK}" stroke-width="4.6" stroke-linejoin="round"/>')
        out.append(f'<path d="{d}" fill="none" stroke="{col}" stroke-width="2.4" stroke-linejoin="round"/>')
    # Inner brass lip.
    out.append(f'<circle cx="{c}" cy="{c}" r="{inner + 3}" fill="none" stroke="{INK}" stroke-width="5"/>')
    out.append(f'<circle cx="{c}" cy="{c}" r="{inner + 3}" fill="none" stroke="url(#b)" stroke-width="2.8"/>')
    out.append(f'<circle cx="{c}" cy="{c}" r="{outer - 5}" fill="none" stroke="#f7e2a6" stroke-width="1" opacity=".6"/>')
    if gems:
        for k in range(4):
            a = k * math.pi / 2 - math.pi / 2
            x, y = c + math.cos(a) * mid, c + math.sin(a) * mid
            out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{band * 0.3:.1f}" fill="url(#g)" stroke="{INK}" stroke-width="1.8"/>')
            out.append(f'<circle cx="{x - band * 0.08:.1f}" cy="{y - band * 0.1:.1f}" r="{band * 0.07:.1f}" fill="#fff" opacity=".8"/>')
    # Punch out the opening so the frame can sit over a canvas.
    body = ''.join(out)
    mask = (f'<mask id="m"><rect width="{size}" height="{size}" fill="#fff"/><circle cx="{c}" cy="{c}" r="{inner - 1}" fill="#000"/></mask>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">'
            f'<defs>{defs}{mask}</defs><g mask="url(#m)">{body}</g></svg>')


def portrait_frame():
    # A slimmer ring with a laurel flourish at the bottom.
    base = ring_frame(160, 80, 64, gems=False, knots=18)
    return base


def minimap_frame():
    return ring_frame(256, 128, 104, gems=True, knots=28)


def level_badge():
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="40" height="40"><defs>'
            '<radialGradient id="g" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#d95a4a"/><stop offset="1" stop-color="#7a1f1f"/></radialGradient></defs>'
            f'<circle cx="20" cy="20" r="18" fill="url(#g)" stroke="{INK}" stroke-width="2.4"/>'
            f'<circle cx="20" cy="20" r="14.5" fill="none" stroke="{GOLD_L}" stroke-width="1.2"/></svg>')


def slot_frame():
    # A square button frame: brass corners on walnut.
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72" width="72" height="72"><defs>'
            f'<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a4330"/><stop offset="1" stop-color="{WALNUT_D}"/></linearGradient>'
            f'<linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3d57d"/><stop offset="1" stop-color="{GOLD_D}"/></linearGradient></defs>'
            f'<rect x="2" y="2" width="68" height="68" rx="9" fill="url(#w)" stroke="{INK}" stroke-width="2.4"/>'
            f'<rect x="5.5" y="5.5" width="61" height="61" rx="6" fill="none" stroke="url(#b)" stroke-width="2"/>'
            + ''.join(f'<circle cx="{x}" cy="{y}" r="2.6" fill="url(#b)" stroke="{INK}" stroke-width="1"/>' for x, y in [(8, 8), (64, 8), (8, 64), (64, 64)])
            + '</svg>')


FILES = {
    'hud-minimap-frame.svg': minimap_frame,
    'hud-portrait-frame.svg': portrait_frame,
    'hud-level-badge.svg': level_badge,
    'hud-slot.svg': slot_frame,
}


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, fn in FILES.items():
        with open(os.path.join(OUT, name), 'w') as f:
            f.write(fn())
    print(f'{len(FILES)} files')


if __name__ == '__main__':
    main()
