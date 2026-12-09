#!/usr/bin/env python3
"""
War of the Realms icon set, in the Small Realms illuminated-manuscript style.
No dependencies. Run:  python3 tools/make-icons.py
Writes public/kit/icons/*.svg and public/kit/icons/preview.html.

Units and buildings are miniatures on parchment tablets; abilities and spells
are glyphs on wax seals; HUD icons are free-standing. All 64x64, full colour.
"""
import math
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'kit', 'icons')

INK = '#2b1d12'
PARCH = '#efe2c2'
AGED = '#d9c79a'
CRIM = '#8c2b2b'
GOLD = '#c8962c'
GOLD_L = '#ecc568'
STEEL = '#aeb4bb'
STEEL_L = '#dfe4e9'
WOOD = '#7a5a35'
WOOD_D = '#5a4026'
GREEN = '#5f8a4f'
GREEN_D = '#3f6a3a'
BLUE = '#4f86a8'
PURPLE = '#7a4fa0'
ROCK = '#8d8a86'
RED = '#c4452e'

icons = {}


def svg(body, defs='', size=64):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">'
            f'<defs>{defs}</defs>{body}</svg>')


def poly(points, fill, stroke=INK, w=1.6, extra=''):
    pts = ' '.join(f'{x:g},{y:g}' for x, y in points)
    return f'<polygon points="{pts}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" stroke-linejoin="round" {extra}/>'


def path(d, fill='none', stroke=INK, w=1.6, extra=''):
    return f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round" {extra}/>'


def circle(cx, cy, r, fill, stroke=INK, w=1.6):
    return f'<circle cx="{cx:g}" cy="{cy:g}" r="{r:g}" fill="{fill}" stroke="{stroke}" stroke-width="{w}"/>'


def rect(x, y, w_, h, fill, stroke=INK, w=1.6, rx=0):
    return f'<rect x="{x:g}" y="{y:g}" width="{w_:g}" height="{h:g}" rx="{rx:g}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" stroke-linejoin="round"/>'


# ---------------------------------------------------------------------------
# Frames

def tablet(glyph, accent=GOLD):
    """A parchment miniature with an ink border and a gold inner line."""
    defs = (f'<linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{PARCH}"/>'
            f'<stop offset="1" stop-color="{AGED}"/></linearGradient>')
    body = (rect(2, 2, 60, 60, 'url(#t)', INK, 2.4, 7) + rect(5.5, 5.5, 53, 53, 'none', accent, 1.1, 4)
            + glyph)
    return svg(body, defs)


def seal(glyph, dark=CRIM, light='#b8443f'):
    """A scalloped wax seal; the glyph sits on it in parchment."""
    pts = []
    n = 22
    for i in range(n * 2):
        a = math.pi * i / n
        r = 30.2 if i % 2 == 0 else 27.6
        pts.append((32 + math.cos(a) * r, 32 + math.sin(a) * r))
    d = 'M' + ' L'.join(f'{x:.2f},{y:.2f}' for x, y in pts) + ' Z'
    defs = (f'<radialGradient id="s" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="{light}"/>'
            f'<stop offset="1" stop-color="{dark}"/></radialGradient>')
    body = (f'<path d="{d}" fill="url(#s)" stroke="{INK}" stroke-width="2" stroke-linejoin="round"/>'
            f'<circle cx="32" cy="32" r="23.5" fill="none" stroke="{GOLD_L}" stroke-width="1" opacity=".75"/>'
            + glyph)
    return svg(body, defs)


def g(inner, transform=''):
    return f'<g transform="{transform}">{inner}</g>' if transform else f'<g>{inner}</g>'


# On a seal, glyph strokes are parchment-coloured with an ink shadow for contrast.
def glow(d_or_shape):
    return d_or_shape


# ---------------------------------------------------------------------------
# Unit class glyphs (on parchment tablets)

def spear_glyph():
    return (path('M18 52 L44 14', 'none', WOOD_D, 3.4)
            + poly([(44, 8), (50, 20), (44, 18), (40, 20)], STEEL_L)
            + poly([(30, 36), (46, 40), (40, 46), (32, 44)], CRIM, INK, 1.4)
            + path('M18 52 L16 56', 'none', INK, 2))


def sword_glyph():
    return (poly([(32, 8), (36, 14), (36, 42), (28, 42), (28, 14)], STEEL_L)
            + path('M32 10 V40', 'none', STEEL, 1.2)
            + rect(21, 41, 22, 5, GOLD, INK, 1.6, 2)
            + rect(29, 46, 6, 10, WOOD, INK, 1.6, 2)
            + circle(32, 58, 2.6, GOLD))


def bow_glyph():
    return (path('M20 12 Q50 32 20 52', 'none', WOOD_D, 4)
            + path('M20 12 L20 52', 'none', INK, 1.1)
            + path('M12 32 H46', 'none', WOOD, 2.4)
            + poly([(50, 32), (42, 27), (42, 37)], STEEL_L)
            + poly([(12, 32), (8, 28), (16, 29)], CRIM, INK, 1)
            + poly([(12, 32), (8, 36), (16, 35)], CRIM, INK, 1))


def horse_glyph():
    # a rearing horse head and neck
    return (poly([(18, 54), (22, 28), (28, 12), (38, 8), (46, 14), (52, 26), (44, 28), (40, 34), (38, 54)], '#9a6a3c', INK, 1.8)
            + poly([(28, 12), (30, 4), (35, 10)], '#9a6a3c', INK, 1.4)
            + poly([(22, 28), (28, 12), (34, 16), (28, 30), (26, 52), (18, 54)], WOOD_D, INK, 0)
            + path('M22 28 Q26 26 28 12', 'none', INK, 1.4)
            + circle(40, 16, 2, INK, INK, 0)
            + poly([(46, 14), (52, 26), (44, 28)], '#b88556', INK, 1.4)
            + path('M45 22 L49 22', 'none', INK, 1.4))


def hero_glyph():
    # plumed helm over a shield
    return (path('M22 18 Q30 2 46 8 Q38 12 42 20', GOLD_L, INK, 1.6)
            + poly([(20, 30), (22, 20), (32, 16), (42, 20), (44, 30), (44, 46), (32, 56), (20, 46)], STEEL, INK, 2)
            + poly([(24, 28), (40, 28), (40, 34), (24, 34)], '#26303a', INK, 1.2)
            + path('M32 16 V56', 'none', INK, 1.4)
            + poly([(24, 46), (32, 52), (40, 46), (32, 40)], CRIM, INK, 1.2)
            + circle(32, 12, 2.4, GOLD, INK, 1.2))


# Buildings (on tablets)

def castle_glyph():
    return (rect(12, 28, 40, 26, '#a39c8e', INK, 1.8)
            + rect(10, 14, 12, 40, '#b4ad9f', INK, 1.8) + rect(42, 14, 12, 40, '#b4ad9f', INK, 1.8)
            + poly([(10, 14), (16, 6), (22, 14)], CRIM) + poly([(42, 14), (48, 6), (54, 14)], CRIM)
            + rect(26, 38, 12, 16, WOOD_D, INK, 1.6) + path('M26 38 Q32 30 38 38', WOOD_D, INK, 1.6)
            + path('M12 28 V24 H16 V28 M20 28 V24 H24 V28 M40 28 V24 H44 V28 M48 28 V24 H52 V28', 'none', INK, 1.4)
            + path('M16 22 V30 M48 22 V30', 'none', INK, 1.4))


def wheat_glyph():
    stalks = ''
    for dx, tilt in [(-12, -10), (0, 0), (12, 10)]:
        stalks += path(f'M{32 + dx * 0.6:g} 56 L{32 + dx:g} 18', 'none', '#8a6a30', 2.4)
        for k in range(5):
            y = 16 + k * 7
            stalks += (poly([(32 + dx - 5, y + 4), (32 + dx, y - 5), (32 + dx + 1, y + 4)], GOLD_L, INK, 1.1)
                       + poly([(32 + dx + 5, y + 4), (32 + dx, y - 5), (32 + dx - 1, y + 4)], '#e0b64c', INK, 1.1))
    return stalks + path('M20 46 Q32 52 44 46', 'none', CRIM, 3)


def pick_glyph():
    return (path('M14 54 L44 18', 'none', WOOD_D, 4)
            + path('M12 24 Q30 8 52 22 Q42 18 36 26', STEEL, INK, 1.8)
            + poly([(10, 54), (22, 40), (30, 54)], ROCK, INK, 1.6)
            + poly([(30, 54), (38, 44), (48, 54)], '#a6a29c', INK, 1.6)
            + poly([(22, 40), (26, 48), (20, 50)], '#b8b4ae', INK, 1))


def tree_glyph():
    return (rect(28, 38, 8, 18, WOOD, INK, 1.6)
            + poly([(32, 6), (46, 26), (38, 24), (50, 42), (14, 42), (26, 24), (18, 26)], GREEN, INK, 1.8)
            + poly([(32, 6), (38, 24), (26, 24)], '#79a566', INK, 0)
            + path('M24 34 L40 34', 'none', GREEN_D, 2))


def barracks_glyph():
    return (rect(10, 28, 44, 26, '#c8b890', INK, 1.8)
            + poly([(6, 30), (32, 10), (58, 30)], CRIM, INK, 1.8)
            + rect(26, 38, 12, 16, WOOD_D, INK, 1.6)
            + path('M16 40 L24 48 M24 40 L16 48', 'none', INK, 2)
            + path('M40 40 L48 48 M48 40 L40 48', 'none', INK, 2)
            + path('M32 10 V4', 'none', INK, 1.6) + poly([(32, 4), (40, 7), (32, 10)], GOLD))


def target_glyph():
    return (circle(30, 34, 20, PARCH, INK, 2) + circle(30, 34, 14, RED, INK, 1.4) + circle(30, 34, 8, PARCH, INK, 1.4)
            + circle(30, 34, 3.4, RED, INK, 1.2)
            + path('M30 34 L54 10', 'none', WOOD_D, 2.6) + poly([(54, 8), (56, 16), (48, 12)], STEEL_L)
            + poly([(30, 34), (26, 34), (28, 38)], CRIM, INK, 1))


def horseshoe_glyph():
    return (path('M18 52 Q8 34 14 22 Q22 8 32 8 Q42 8 50 22 Q56 34 46 52 L38 52 Q46 36 42 26 Q38 16 32 16 Q26 16 22 26 Q18 36 26 52 Z', '#b9b4aa', INK, 2)
            + ''.join(circle(x, y, 1.8, INK, INK, 0) for x, y in [(15, 34), (18, 22), (28, 12), (36, 12), (46, 22), (49, 34)])
            + poly([(30, 8), (34, 4), (38, 8)], GOLD, INK, 1))


# ---------------------------------------------------------------------------
# Ability and spell glyphs (parchment on seals)

SP = PARCH      # glyph fill
SI = INK        # glyph outline


def s_poly(points, fill=SP):
    return poly(points, fill, SI, 1.3)


def banner_glyph():
    return (path('M24 52 V12', 'none', SI, 3.4) + path('M24 52 V12', 'none', SP, 1.6)
            + s_poly([(26, 14), (46, 18), (40, 26), (46, 34), (26, 32)]) + circle(24, 11, 2.6, GOLD_L, SI, 1.2))


def slash_glyph():
    return (poly([(14, 46), (40, 12), (46, 14), (22, 50)], SP, SI, 1.4)
            + poly([(24, 50), (50, 20), (54, 24), (32, 54)], SP, SI, 1.4)
            + path('M14 24 L30 20 M18 34 L36 30', 'none', GOLD_L, 2.2))


def shield_glyph():
    return (poly([(16, 16), (32, 10), (48, 16), (48, 34), (32, 54), (16, 34)], SP, SI, 1.6)
            + poly([(32, 10), (48, 16), (48, 34), (32, 54)], AGED, SI, 0)
            + path('M32 14 V50 M20 28 H44', 'none', CRIM, 2.4))


def horn_glyph():
    return (path('M14 40 Q10 22 30 20 Q50 18 52 30 Q44 26 34 30 Q24 34 22 46 Z', SP, SI, 1.6)
            + path('M14 40 L22 46', 'none', SI, 1.6) + circle(15, 43, 4, GOLD_L, SI, 1.2)
            + path('M40 16 L46 10 M46 20 L54 18 M34 12 L36 6', 'none', GOLD_L, 2.4))


def flame_glyph():
    return (path('M32 8 Q44 22 42 32 Q50 28 48 40 Q46 54 32 54 Q18 54 16 40 Q16 30 24 26 Q22 34 28 36 Q24 22 32 8 Z', SP, SI, 1.6)
            + path('M32 28 Q40 38 36 46 Q32 50 28 46 Q26 38 32 28 Z', GOLD_L, SI, 1.1))


def leaf_glyph():
    return (path('M14 48 Q10 20 32 10 Q54 16 50 36 Q44 52 14 48 Z', SP, SI, 1.6)
            + path('M14 48 Q30 34 46 20', 'none', GREEN_D, 2.2)
            + path('M26 38 L22 28 M34 30 L32 20 M40 26 L44 28', 'none', GREEN_D, 1.6)
            + path('M10 54 L18 46', 'none', SP, 2.4))


def volley_glyph():
    out = ''
    for dx in (-13, 0, 13):
        out += (path(f'M{32 + dx - 6:g} 12 L{32 + dx + 4:g} 44', 'none', SI, 3.2) + path(f'M{32 + dx - 6:g} 12 L{32 + dx + 4:g} 44', 'none', SP, 1.4)
                + poly([(32 + dx + 4, 50), (32 + dx - 1, 41), (32 + dx + 8, 43)], SP, SI, 1.1)
                + poly([(32 + dx - 6, 12), (32 + dx - 10, 8), (32 + dx - 4, 7)], GOLD_L, SI, 1))
    return out


def sun_glyph():
    rays = ''
    for k in range(10):
        a = math.pi * 2 * k / 10
        rays += poly([(32 + math.cos(a - .11) * 17, 32 + math.sin(a - .11) * 17), (32 + math.cos(a) * 25, 32 + math.sin(a) * 25), (32 + math.cos(a + .11) * 17, 32 + math.sin(a + .11) * 17)], GOLD_L, SI, 1)
    return rays + circle(32, 32, 12, SP, SI, 1.6) + path('M27 30 Q32 26 37 30', 'none', GOLD, 1.6)


def skull_glyph():
    return (path('M16 32 Q14 10 32 10 Q50 10 48 32 Q48 38 44 40 V50 H20 V40 Q16 38 16 32 Z', SP, SI, 1.6)
            + path('M26 24 Q22 26 22 31 Q26 34 30 31 Q30 26 26 24 Z M38 24 Q34 26 34 31 Q38 34 42 31 Q42 26 38 24 Z', SI, SI, 0)
            + poly([(32, 34), (29, 40), (35, 40)], SI, SI, 0)
            + path('M26 44 V50 M32 44 V50 M38 44 V50', 'none', SI, 1.4))


def portal_glyph():
    return (path('M14 54 V30 Q14 8 32 8 Q50 8 50 30 V54 Z', SP, SI, 1.8)
            + path('M21 54 V32 Q21 16 32 16 Q43 16 43 32 V54 Z', '#3c2a52', SI, 1.4)
            + path('M26 40 L38 34 M26 46 L38 40', 'none', GOLD_L, 1.8)
            + path('M10 14 L14 18 M54 14 L50 18 M32 3 V8', 'none', GOLD_L, 2.4))


def hammer_glyph():
    return (path('M20 52 L40 22', 'none', SI, 4.6) + path('M20 52 L40 22', 'none', WOOD, 2.8)
            + poly([(30, 10), (54, 22), (48, 32), (24, 20)], SP, SI, 1.6)
            + path('M12 44 L8 50 M20 56 L14 58 M44 44 L50 50', 'none', GOLD_L, 2.4))


def thorn_glyph():
    return (path('M32 56 V30', 'none', SI, 5) + path('M32 56 V30', 'none', SP, 2.6)
            + ''.join(poly([(32 + dx * 0.4, y), (32 + dx, y - 12), (32 + dx * 0.2 + (4 if dx > 0 else -4), y + 2)], SP, SI, 1.1)
                      for dx, y in [(-14, 46), (14, 40), (-12, 32), (12, 28), (0, 14)]))


def eye_glyph():
    return (path('M6 32 Q32 8 58 32 Q32 56 6 32 Z', SP, SI, 1.6) + circle(32, 32, 10, GREEN, SI, 1.4) + circle(32, 32, 4.4, SI, SI, 0)
            + circle(35, 29, 2, SP, SP, 0) + path('M32 4 V12 M14 10 L18 16 M50 10 L46 16', 'none', GOLD_L, 2.2))


def star_glyph():
    pts = []
    for i in range(10):
        a = -math.pi / 2 + math.pi * i / 5
        r = 22 if i % 2 == 0 else 9
        pts.append((32 + math.cos(a) * r, 32 + math.sin(a) * r))
    return poly(pts, GOLD_L, INK, 1.8)


# ---------------------------------------------------------------------------
# HUD icons (free-standing)

def coin_icon():
    defs = f'<radialGradient id="c" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#f6dc8a"/><stop offset="1" stop-color="{GOLD}"/></radialGradient>'
    body = (circle(32, 36, 22, 'url(#c)', INK, 2.4) + circle(32, 36, 16, 'none', '#8a6218', 1.6)
            + path('M32 24 V48 M26 30 Q32 24 38 30 M26 42 Q32 48 38 42 M26 36 H38', 'none', '#8a6218', 2.2))
    return svg(body, defs)


def power_icon():
    defs = '<radialGradient id="p" cx=".4" cy=".3" r=".9"><stop offset="0" stop-color="#d9b8ff"/><stop offset="1" stop-color="#6b3fa0"/></radialGradient>'
    body = (poly([(32, 4), (52, 32), (32, 60), (12, 32)], 'url(#p)', INK, 2.4)
            + path('M32 4 V60 M12 32 H52', 'none', '#2f1b4a', 1.4)
            + poly([(32, 14), (42, 32), (32, 50), (22, 32)], 'none', '#e8d4ff', 1.6))
    return svg(body, defs)


def heart_icon():
    return svg(path('M32 56 Q6 38 8 22 Q10 8 22 10 Q30 11 32 20 Q34 11 42 10 Q54 8 56 22 Q58 38 32 56 Z', RED, INK, 2.6)
               + path('M16 18 Q20 14 24 16', 'none', '#f4a090', 2.4))


def morale_icon():
    return svg(path('M18 58 V8', 'none', INK, 3.4) + path('M18 58 V8', 'none', WOOD, 1.8)
               + poly([(20, 10), (54, 16), (44, 26), (54, 36), (20, 32)], BLUE, INK, 2.2) + circle(18, 8, 3, GOLD, INK, 1.4))


def swords_icon():
    return svg(g(poly([(30, 6), (34, 6), (36, 40), (28, 40)], STEEL_L) + rect(22, 40, 20, 4, GOLD, INK, 1.4, 1) + rect(29, 44, 6, 12, WOOD, INK, 1.4, 1), 'rotate(35 32 32)')
               + g(poly([(30, 6), (34, 6), (36, 40), (28, 40)], STEEL_L) + rect(22, 40, 20, 4, GOLD, INK, 1.4, 1) + rect(29, 44, 6, 12, WOOD, INK, 1.4, 1), 'rotate(-35 32 32)'))


def clock_icon():
    return svg(circle(32, 32, 24, PARCH, INK, 2.6) + circle(32, 32, 20, 'none', GOLD, 1.2)
               + path('M32 16 V32 L44 38', 'none', INK, 3) + circle(32, 32, 2.4, CRIM, INK, 1))


def menu_icon():
    return svg(rect(8, 12, 48, 8, GOLD_L, INK, 2, 3) + rect(8, 28, 48, 8, GOLD_L, INK, 2, 3) + rect(8, 44, 48, 8, GOLD_L, INK, 2, 3))


def rally_flag_icon():
    return svg(path('M20 58 V6', 'none', INK, 3.4) + path('M20 58 V6', 'none', WOOD, 1.8)
               + poly([(22, 8), (54, 14), (46, 24), (54, 34), (22, 30)], GOLD_L, INK, 2.2) + path('M12 58 H30', 'none', INK, 2.4))


def lock_icon():
    return svg(rect(14, 28, 36, 28, GOLD, INK, 2.4, 4) + path('M20 28 V20 Q20 8 32 8 Q44 8 44 20 V28', 'none', INK, 3.6)
               + circle(32, 42, 4, INK, INK, 0) + path('M32 44 V50', 'none', INK, 3))


# ---------------------------------------------------------------------------
# Assemble

def add(name, content):
    icons[name] = content


# Unit classes (generic); each unit uses its class icon.
add('class-pike', tablet(spear_glyph()))
add('class-infantry', tablet(sword_glyph()))
add('class-archer', tablet(bow_glyph()))
add('class-cavalry', tablet(horse_glyph()))
add('class-hero', tablet(hero_glyph(), GOLD_L))

# Buildings
add('b-fortress', tablet(castle_glyph()))
add('b-farm', tablet(wheat_glyph()))
add('b-mine', tablet(pick_glyph()))
add('b-grove', tablet(tree_glyph()))
add('b-barracks', tablet(barracks_glyph()))
add('b-range', tablet(target_glyph()))
add('b-stables', tablet(horseshoe_glyph()))

# Abilities and spells (seals); colours hint at the school
add('a-rally', seal(banner_glyph(), '#8a6a1c', '#c99a30'))
add('a-cleave', seal(slash_glyph()))
add('a-guard', seal(shield_glyph(), '#2c5e86', '#4f86a8'))
add('a-warcry', seal(horn_glyph()))
add('a-frenzy', seal(flame_glyph(), '#a0401c', '#d9702e'))
add('a-hammer', seal(hammer_glyph(), '#5b5750', '#8d8a86'))
add('a-thorn', seal(thorn_glyph(), '#2f6a3a', '#5f8a4f'))
add('a-eye', seal(eye_glyph(), '#2f6a3a', '#5f8a4f'))
add('s-heal', seal(leaf_glyph(), '#2f6a3a', '#5f9a58'))
add('s-volley', seal(volley_glyph(), '#7a5a1c', '#b8892e'))
add('s-inspire', seal(sun_glyph(), '#8a6a1c', '#c99a30'))
add('s-terror', seal(skull_glyph(), '#4a2a6a', '#7a4fa0'))
add('s-summon', seal(portal_glyph(), '#2c4e86', '#4f6fa8'))

# HUD
add('h-coin', coin_icon())
add('h-power', power_icon())
add('h-heart', heart_icon())
add('h-morale', morale_icon())
add('h-swords', swords_icon())
add('h-clock', clock_icon())
add('h-menu', menu_icon())
add('h-rally', rally_flag_icon())
add('h-lock', lock_icon())
add('h-star', svg(star_glyph()))


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, content in icons.items():
        with open(os.path.join(OUT, f'{name}.svg'), 'w') as f:
            f.write(content)
    # Preview sheet
    cells = ''.join(f'<figure><img src="{n}.svg" width="64" height="64"><figcaption>{n}</figcaption></figure>' for n in icons)
    big = ''.join(f'<img src="{n}.svg" width="28" height="28" title="{n}">' for n in icons)
    html = (f'<!doctype html><meta charset="utf-8"><title>War of the Realms icons</title>'
            f'<style>body{{background:#efe2c2;font:14px Georgia;color:#2b1d12;margin:24px}}'
            f'main{{display:grid;grid-template-columns:repeat(auto-fill,96px);gap:14px}}figure{{margin:0;text-align:center}}'
            f'figcaption{{font-size:11px;margin-top:4px}}.dark{{background:#2a1f17;padding:12px;margin-top:20px}}</style>'
            f'<h1>War of the Realms icons ({len(icons)})</h1><main>{cells}</main><h3>Small sizes</h3><div>{big}</div><div class="dark">{big}</div>')
    with open(os.path.join(OUT, 'preview.html'), 'w') as f:
        f.write(html)
    total = sum(len(c) for c in icons.values())
    print(f'{len(icons)} icons, {total / 1024:.1f} KB total')


if __name__ == '__main__':
    main()
