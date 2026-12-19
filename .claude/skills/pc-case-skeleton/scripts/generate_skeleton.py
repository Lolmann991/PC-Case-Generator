#!/usr/bin/env python3
"""
generate_skeleton.py: baut aus einer pc-case-spec JSON (vom PC-Case-Generator Editor, v1 und v2)
ein parametrisches OpenSCAD-Gerüst plus Bericht (Markdown + JSON), bei Blech zusätzlich
DXF-Abwicklungen mit Biegetabelle.

Aufruf:
    python3 generate_skeleton.py spec.pccase.json -o out/
    python3 generate_skeleton.py spec.pccase.json -o out/ --variant "Blech"   # eine Variante aus der Datei
    python3 generate_skeleton.py spec.pccase.json -o out/ --all-variants      # Basis + alle Varianten
    python3 generate_skeleton.py spec.pccase.json -o out/ --render            # STL je Teil (openscad nötig)
    python3 generate_skeleton.py spec.pccase.json -o out/ --render-pieces     # STL je Druck-Segment

Erzeugt: Wände/Rahmen bzw. Alu-Profilrahmen, Mainboard-Tray mit Standoffs und Laschen,
Befestigungen an allen Schraublöchern (bündig, Dome, Halteplatten, Schienen, Gummi, Klett),
außen angedockte Teile (Griffe, Rollen), Lüftungsmuster, Seitenteil-Befestigung, Füße,
Design (Radius/Fase), Aufteilung auf das Druckbett mit Schwalbenschwänzen, Filament-/Kosten-
schätzung, Blech-Kanten mit Abwicklung, Profil-Zuschnittliste.

Nur Standardbibliothek, Python >= 3.8.
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import random
import re
import shutil
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

SUPPORTED_VERSION = 2

# ----------------------------------------------------------------------------- Vektor-Helfer

def add(a, b): return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
def sub(a, b): return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
def mul(a, s): return [a[0] * s, a[1] * s, a[2] * s]
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
def norm(a): return math.sqrt(dot(a, a))
def unit(a):
    n = norm(a)
    return [a[0] / n, a[1] / n, a[2] / n] if n > 1e-12 else [0.0, 0.0, 1.0]
def e(a, s=1.0):
    v = [0.0, 0.0, 0.0]
    v[a] = float(s)
    return v

AXES = 'xyz'
WALLS = {(0, -1): 'wall_left', (0, 1): 'wall_right', (1, -1): 'wall_front',
         (1, 1): 'wall_back', (2, -1): 'wall_bottom', (2, 1): 'wall_top'}
WALL_KEY = {v: k for k, v in WALLS.items()}
PART_DE = {'wall_left': 'Seitenwand links (-X)', 'wall_right': 'Seitenwand rechts (+X)',
           'wall_front': 'Front (-Y)', 'wall_back': 'Rückwand (+Y)', 'wall_bottom': 'Boden (-Z)',
           'wall_top': 'Deckel (+Z)', 'frame': 'Rahmen', 'tray': 'Mainboard-Tray', 'feet': 'Füße',
           'profiles': 'Alu-Profile (Zukauf, nur Vorschau)', 'corners': 'Eckverbinder (Druck)',
           'brackets': 'Halter & Dome (Druck)'}
VIRTUAL_PARTS = {'profiles'}   # nicht gefertigt (Zukauf), nur Vorschau
GOALS = ['ausgewogen', 'kompakt', 'wenig Material', 'leise', 'druckfreundlich', 'stabil']


def dominant(n, tol=0.95):
    a = max(range(3), key=lambda i: abs(n[i]))
    if abs(n[a]) < tol:
        return None
    return a, (1 if n[a] > 0 else -1)


def basis_from_normal(n):
    n = unit(n)
    helper = [0, 0, 1] if abs(n[2]) < 0.9 else [1, 0, 0]
    u = unit(cross(helper, n))
    v = cross(n, u)
    return u, v, n


def f(x):
    s = f'{x:.3f}'.rstrip('0').rstrip('.')
    return '0' if s in ('-0', '') else s


def vec(v): return '[' + ', '.join(f(x) for x in v) + ']'


def mat(u, v, w, c):
    return ('[[{},{},{},{}],[{},{},{},{}],[{},{},{},{}],[0,0,0,1]]'
            .format(f(u[0]), f(v[0]), f(w[0]), f(c[0]),
                    f(u[1]), f(v[1]), f(w[1]), f(c[1]),
                    f(u[2]), f(v[2]), f(w[2]), f(c[2])))


def obb_aabb(center, axes, size):
    ext = [sum(abs(axes[k][i]) * size[k] / 2 for k in range(3)) for i in range(3)]
    return [center[i] - ext[i] for i in range(3)], [center[i] + ext[i] for i in range(3)]


def aabb_overlap(a, b, tol=0.5):
    return all(a[0][i] < b[1][i] - tol and b[0][i] < a[1][i] - tol for i in range(3))


def slug(s):
    s = re.sub(r'[^a-zA-Z0-9äöüÄÖÜß_-]+', '-', str(s)).strip('-').lower()
    return s.replace('ä', 'ae').replace('ö', 'oe').replace('ü', 'ue').replace('ß', 'ss') or 'variante'


# ----------------------------------------------------------------------------- Primitive

class Prim:
    """SCAD-Schnipsel mit Hüllbox und (optional) Geometrie für Volumen/DXF.

    shape: ('box', center, (u, v, w), size) | ('cyl', p0, w, length, d) | ('grille', p0, (u, v, w), d, length, pattern)
    """

    def __init__(self, code, lo, hi, note='', shape=None):
        self.code, self.lo, self.hi, self.note, self.shape = code, lo, hi, note, shape


def box(center, size, axes=None, note='', modifier=''):
    if axes is None or all(abs(axes[i][i]) > 0.9999 for i in range(3)):
        code = f'{modifier}translate({vec(center)}) cube({vec(size)}, center=true);'
        lo = [center[i] - size[i] / 2 for i in range(3)]
        hi = [center[i] + size[i] / 2 for i in range(3)]
        ax = ([1, 0, 0], [0, 1, 0], [0, 0, 1])
    else:
        code = f'{modifier}multmatrix({mat(*axes, center)}) cube({vec(size)}, center=true);'
        lo, hi = obb_aabb(center, axes, size)
        ax = axes
    return Prim(code, lo, hi, note, ('box', center, ax, size))


def box_between(a, b, note=''):
    lo = [min(a[i], b[i]) for i in range(3)]
    hi = [max(a[i], b[i]) for i in range(3)]
    return box([(lo[i] + hi[i]) / 2 for i in range(3)], [hi[i] - lo[i] for i in range(3)], note=note)


def cyl(p0, n, length, d, note='', fn=None):
    u, v, w = basis_from_normal(n)
    fn_s = f', $fn={fn}' if fn else ''
    code = f'multmatrix({mat(u, v, w, p0)}) cylinder(h={f(length)}, d={f(d)}{fn_s});'
    c = add(p0, mul(w, length / 2))
    lo, hi = obb_aabb(c, (u, v, w), [d, d, length])
    return Prim(code, lo, hi, note, ('cyl', p0, w, length, d))


def inside_shape(p, shape):
    kind = shape[0]
    if kind == 'box':
        _, c, ax, size = shape
        d = sub(p, c)
        return all(abs(dot(d, ax[k])) <= size[k] / 2 for k in range(3))
    if kind in ('cyl', 'grille'):
        if kind == 'cyl':
            _, p0, w, length, dia = shape
        else:
            _, p0, (_, _, w), dia, length, _ = shape
        d = sub(p, p0)
        t = dot(d, w)
        if t < 0 or t > length:
            return False
        r2 = dot(d, d) - t * t
        return r2 <= (dia / 2) ** 2
    return False


# ----------------------------------------------------------------------------- Muster

GRILLE_OPEN = {'hex': 0.44, 'round': 0.42, 'slots': 0.45, 'voronoi': 0.55, 'none': 1.0}


def clip_halfplane(poly, n, c):
    """Polygon auf {x : n·x <= c} beschneiden (Sutherland-Hodgman)."""
    out = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        da = n[0] * a[0] + n[1] * a[1] - c
        db = n[0] * b[0] + n[1] * b[1] - c
        if da <= 0:
            out.append(a)
        if (da < 0 < db) or (db < 0 < da):
            t = da / (da - db)
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
    return out


def voronoi_cells(radius, pitch=12.0, seed=7):
    """Voronoi-Zellen eines gejitterten Hex-Gitters innerhalb radius (2D, deterministisch)."""
    rnd = random.Random(seed)
    pts = []
    n = int(radius / pitch) + 3
    for j in range(-n, n + 1):
        for i in range(-n, n + 1):
            x = (i + (j % 2) * 0.5) * pitch + rnd.uniform(-0.3, 0.3) * pitch
            y = j * pitch * 0.866 + rnd.uniform(-0.3, 0.3) * pitch
            if x * x + y * y <= (radius + 2 * pitch) ** 2:
                pts.append((x, y))
    cells = []
    for p in pts:
        if p[0] ** 2 + p[1] ** 2 > (radius + pitch) ** 2:
            continue
        h = 2 * pitch
        poly = [(p[0] - h, p[1] - h), (p[0] + h, p[1] - h), (p[0] + h, p[1] + h), (p[0] - h, p[1] + h)]
        for q in pts:
            if q is p:
                continue
            dx, dy = q[0] - p[0], q[1] - p[1]
            if dx * dx + dy * dy > (3 * pitch) ** 2:
                continue
            m = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
            poly = clip_halfplane(poly, (dx, dy), dx * m[0] + dy * m[1])
            if len(poly) < 3:
                break
        if len(poly) >= 3:
            cells.append(poly)
    return cells


def pattern_points(d, pattern, hole=5.0, pitch=6.5):
    """Lochmittelpunkte (2D) für DXF (Blech: rund/hex-versetzt)."""
    pts = []
    n = int(d / pitch / 2) + 2
    for j in range(-n, n + 1):
        for i in range(-n, n + 1):
            x = i * pitch + (abs(j) % 2) * pitch / 2
            y = j * pitch * 0.866
            if math.hypot(x, y) <= d / 2 - hole / 2 - 0.5:
                pts.append((x, y))
    return pts


# ----------------------------------------------------------------------------- Varianten

DESIGN_MAP = {'cornerRadius': 'corner_radius', 'chamfer': 'chamfer', 'pattern': 'pattern'}


def apply_variant(spec, key):
    """Gibt eine Kopie der Spec zurück, in der die Variante (Name, ID oder Index) aktiv ist."""
    variants = spec.get('variants') or []
    v = None
    for i, cand in enumerate(variants):
        if key in (cand.get('id'), cand.get('name'), str(i), str(i + 1)) or slug(cand.get('name', '')) == slug(key):
            v = cand
            break
    if v is None:
        names = ', '.join(f'"{c.get("name")}"' for c in variants) or 'keine'
        sys.exit(f'Fehler: Variante "{key}" nicht gefunden (vorhanden: {names})')
    out = copy.deepcopy(spec)
    ov = v.get('case_overrides') or {}
    case = out['case']
    if ov.get('style'):
        case['style'] = ov['style']
    if ov.get('fixing'):
        case['fixing'] = ov['fixing']
    if ov.get('design'):
        d = ov['design']
        case['design'] = {DESIGN_MAP.get(k, k): val for k, val in d.items()}
    if ov.get('profile') and case['style'] == 'profile':
        prof = ov['profile']
        case['profile'] = prof if 'nut' in prof else {**prof, **PROFILE_FALLBACK.get(str(prof.get('size')), PROFILE_FALLBACK['2020'])}
    if v.get('manufacturing'):
        out['manufacturing'] = v['manufacturing']
    if out['manufacturing']['computed']['method'] == 'sheet':
        case['design'] = {'corner_radius': 0, 'chamfer': 0, 'pattern': 'round', 'note': 'Blech: funktional'}
    case['name'] = f'{case.get("name", "PC-Gehäuse")} – {v.get("name")}'
    out['_variant'] = v.get('name')
    return out


PROFILE_FALLBACK = {
    '2020': {'size': 20, 'slot': 6, 'nut': 'M5 Hammermutter (Nut 6)', 'screw': 'M5', 'price_per_m': 8, 'mass_per_m': 0.5},
    '1515': {'size': 15, 'slot': 3.4, 'nut': 'M3 Hammermutter (Nut 3)', 'screw': 'M3', 'price_per_m': 7, 'mass_per_m': 0.3},
    '3030': {'size': 30, 'slot': 8, 'nut': 'M6 Hammermutter (Nut 8)', 'screw': 'M6', 'price_per_m': 12, 'mass_per_m': 0.9},
}


# ----------------------------------------------------------------------------- Generator

class Generator:
    def __init__(self, spec, opts):
        self.spec = spec
        self.opts = opts
        self.case = spec['case']
        self.mfg = spec['manufacturing']['computed']
        self.method = self.mfg['method']
        self.style = self.case.get('style', 'hybrid')
        self.goal = self.case.get('goal') or 'ausgewogen'
        self.fixing = self.case.get('fixing') or 'Schrauben'
        self.comps = spec['components']
        self.internal = [c for c in self.comps if not c.get('external')]
        self.external = [c for c in self.comps if c.get('external')]
        self.solids = [c for c in self.internal if c['type'] != 'keepout']
        self.parts = defaultdict(list)      # Teilname -> [Prim]
        self.post = defaultdict(list)       # nach Design-Hülle angefügt (Füße)
        self.cuts = []                      # globale Ausschnitte (Öffnungen, Löcher)
        self.part_cuts = defaultdict(list)  # nur auf ein Teil wirkende Ausschnitte
        self.warnings = [w for w in spec['derived'].get('warnings', []) if 'Druckbett' not in w]
        self.notes = []
        self.goal_log = []
        self.bom = defaultdict(int)
        self.mount_log = []
        self.cutlist = []                   # (Bezeichnung, Profil, Länge, Anzahl)
        self._cm = set()

        m = self.mfg
        self.printed_parts = set(m.get('printed_parts') or []) if self.method == 'mixed' else set()
        self.pm = m.get('printed') if self.method == 'mixed' else (m if self.method == 'print' else None)
        if self.method == 'print':
            self.t_wall = self.t_side = m['panel_thickness']
            self.t_tray = m['tray_thickness']
            self.boss_d = m['fasteners']['boss_outer_d']
            self.thread_d = m['fasteners']['insert_hole_d']
            self.clear_d = m['fasteners']['clearance_hole_m3']
            self.t_plate = round(max(m['panel_thickness'], 3.0), 2)
        else:
            self.t_wall = m['chassis_thickness']
            self.t_side = m['panel_thickness']
            self.t_tray = m['tray_thickness']
            self.boss_d = 7.0
            self.thread_d = m['fasteners']['press_in_hole_m3']
            self.clear_d = m['fasteners']['clearance_hole_m3']
            self.t_plate = m['chassis_thickness']
        self.strut = m['frame_profile']['size']

        # Alu-Nutprofil
        self.profile = None
        if self.style == 'profile':
            prof = self.case.get('profile') or {}
            key = str(prof.get('size', '2020'))
            if key in PROFILE_FALLBACK and 'nut' not in prof:
                prof = {**PROFILE_FALLBACK[key]}
            elif 'nut' not in prof:
                prof = {**PROFILE_FALLBACK['2020']}
            self.profile = prof
            self.strut = float(prof['size'])

        # Design (nur 3D-Druck; Blech bleibt funktional)
        d = self.case.get('design') or {}
        self.design = {'r': float(d.get('corner_radius', 0) or 0), 'ch': float(d.get('chamfer', 0) or 0),
                       'pattern': d.get('pattern', 'hex') or 'hex'}
        if self.method == 'sheet':
            self.design = {'r': 0.0, 'ch': 0.0, 'pattern': 'round'}

        self.apply_goal()
        self.offset = self.wall_offset()
        has_casters = any(c['type'] == 'caster' for c in self.external)
        self.feet = 0 if has_casters else (self.case.get('feet_height_mm', 0) or 0)

    # --------------------------------------------------------------- Ziel
    def apply_goal(self):
        g = self.goal
        if g == 'stabil':
            self.t_plate = round(self.t_plate * 1.3, 2)
            self.boss_d += 2
            self.goal_log.append('stabil: Halteplatten +30 %, Schraubdome +2 mm, zusätzliche Querstreben an jeder Halteplatte.')
        elif g == 'wenig Material':
            self.t_plate = round(max(self.t_plate * 0.85, 2.4 if self.method == 'print' else self.t_plate), 2)
            self.goal_log.append('wenig Material: Halteplatten -15 %, große Platten bekommen Gewichtsaussparungen (siehe Hinweise).')
        elif g == 'leise':
            n = 0
            for c in self.comps:
                if c['type'] in ('fan', 'drive35', 'radiator') and c.get('mount_method', 'Schrauben') == 'Schrauben':
                    c['mount_method'] = 'Gummi-entkoppelt'
                    n += 1
            self.goal_log.append(f'leise: {n} Lüfter/HDD/Radiatoren auf Gummi-Entkopplung umgestellt; Lüftungsmuster mit kleineren Stegen.')
        elif g == 'druckfreundlich':
            if self.design['r'] > 0 and self.design['ch'] < 0.6:
                self.design['ch'] = 0.6
            self.goal_log.append('druckfreundlich: Unterkanten gefast (kein Elefantenfuß), Teile flach und segmentiert auf das Bett gelegt.')
        elif g == 'kompakt':
            self.goal_log.append('kompakt: Gerüst folgt eng den Komponenten; Platzreserven siehe Bericht „Freiräume“.')

    def wall_offset(self):
        if self.style == 'panels':
            return self.t_wall
        if self.style == 'profile':
            return self.strut + self.t_side
        return self.strut

    # --------------------------------------------------------------- Teil-Eigenschaften
    def method_of(self, part):
        if self.method == 'mixed':
            return 'print' if part in self.printed_parts else 'sheet'
        if self.style == 'profile' and part in ('corners', 'brackets'):
            return 'print'
        return self.method

    def t_of(self, part):
        if self.method == 'mixed' and part in self.printed_parts:
            return self.pm['panel_thickness']
        a = WALL_KEY.get(part, (None,))[0]
        return self.t_side if a == 0 else self.t_wall

    def mount_part(self, a, s):
        if self.style in ('hybrid', 'frame'):
            return 'frame'
        if self.style == 'profile':
            return 'brackets'
        return WALLS[(a, s)]

    # --------------------------------------------------------------- Innenraum
    def compute_interior(self):
        lo = [math.inf] * 3
        hi = [-math.inf] * 3

        def grow(a, b):
            for i in range(3):
                lo[i] = min(lo[i], a[i])
                hi[i] = max(hi[i], b[i])

        for c in self.internal:
            grow(c['world']['aabb']['min'], c['world']['aabb']['max'])
            for k in c.get('keepouts', []):
                if k['role'] != 'mainboard_components':
                    grow(k['aabb']['min'], k['aabb']['max'])
            for h in c.get('mounting_holes', []):
                grow(h['position'], h['position'])
        for t in self.spec['derived'].get('tray_and_cable_space', []):
            grow(t['aabb']['min'], t['aabb']['max'])
        if lo[0] == math.inf:
            sys.exit('Fehler: keine inneren Komponenten in der Spec')
        self.content = (lo[:], hi[:])
        c = self.case.get('clearance_mm', 10)
        self.inner = ([v - c for v in lo], [v + c for v in hi])

        self.snapped = []
        if self.opts.snap_walls:
            for (a, s), name in WALLS.items():
                bound = hi[a] if s > 0 else lo[a]
                for comp in self.solids:
                    if comp['type'] == 'motherboard':
                        continue
                    hs = [h for h in comp.get('mounting_holes', []) if dominant(h['normal']) == (a, s)]
                    if hs and any(abs(h['position'][a] - bound) <= 1.0 for h in hs):
                        if s > 0:
                            self.inner[1][a] = bound
                        else:
                            self.inner[0][a] = bound
                        self.snapped.append((name, comp['label']))
                        break
        self.outer = ([v - self.offset for v in self.inner[0]], [v + self.offset for v in self.inner[1]])

    def bound(self, a, s):
        return self.inner[1][a] if s > 0 else self.inner[0][a]

    def obound(self, a, s):
        return self.outer[1][a] if s > 0 else self.outer[0][a]

    # --------------------------------------------------------------- Wände
    def wall_slab(self, a, s):
        """(lo, hi) der Wandplatte (a, s) je Bauweise; None, wenn es keine gibt."""
        lo, hi = self.inner
        name = WALLS[(a, s)]
        t = self.t_of(name)
        S = self.strut
        if self.style == 'frame':
            return None
        if self.style == 'hybrid':
            ov = max(S - t - 0.2, S / 2)
            p_lo = [lo[i] - ov for i in range(3)]
            p_hi = [hi[i] + ov for i in range(3)]
            if s > 0:
                p_lo[a], p_hi[a] = hi[a] + S - t, hi[a] + S
            else:
                p_lo[a], p_hi[a] = lo[a] - S, lo[a] - S + t
            return p_lo, p_hi
        # panels und profile: Seiten voll, Front/Rück zwischen den Seiten, Boden/Deckel innen
        base = self.strut if self.style == 'profile' else 0.0
        o_lo = [lo[i] - base - (self.t_side if i == 0 else self.t_wall) for i in range(3)]
        o_hi = [hi[i] + base + (self.t_side if i == 0 else self.t_wall) for i in range(3)]
        i_lo = [lo[i] - base for i in range(3)]
        i_hi = [hi[i] + base for i in range(3)]
        p_lo, p_hi = o_lo[:], o_hi[:]
        if a >= 1:
            p_lo[0], p_hi[0] = i_lo[0], i_hi[0]
        if a == 2:
            p_lo[1], p_hi[1] = i_lo[1], i_hi[1]
        if s > 0:
            p_lo[a], p_hi[a] = i_hi[a], i_hi[a] + t
        else:
            p_lo[a], p_hi[a] = i_lo[a] - t, i_lo[a]
        return p_lo, p_hi

    def build_walls(self):
        self.slabs = {}
        if self.style == 'frame':
            return
        for (a, s), name in WALLS.items():
            slab = self.wall_slab(a, s)
            p_lo, p_hi = slab
            t = p_hi[a] - p_lo[a]
            self.slabs[name] = slab
            self.parts[name].append(box_between(p_lo, p_hi, note=f'{PART_DE[name]} t={f(t)} ({"Druck" if self.method_of(name) == "print" else "Blech"})'))
            if self.style == 'hybrid':
                # Falz im Rahmen, in dem die Platte sitzt
                self.part_cuts['frame'].append(box_between([v - 0.2 for v in p_lo], [v + 0.2 for v in p_hi], note=f'Falz für {PART_DE[name]}'))
            if self.method_of(name) == 'sheet' and self.style == 'panels':
                self.add_flanges(name, a, s, p_lo, p_hi)
            if self.goal == 'wenig Material' and self.method_of(name) == 'print' and a != 0:
                self.notes.append(f'{PART_DE[name]}: Gewichtsaussparungen (Dreiecksraster) in Flächen ohne Befestigung möglich, ca. -30 % Material.')

        if self.case.get('side_window'):
            side = 1 if str(self.case.get('window_side', '')).startswith('rechts') else -1
            name = WALLS[(0, side)]
            lo, hi = self.inner
            inset = 25
            c_lo = [lo[0] - 50, lo[1] + inset, lo[2] + inset]
            c_hi = [hi[0] + 50, hi[1] - inset, hi[2] - inset]
            if side < 0:
                c_lo[0], c_hi[0] = self.outer[0][0] - 1, lo[0] + 0.01
            else:
                c_lo[0], c_hi[0] = hi[0] - 0.01, self.outer[1][0] + 1
            self.part_cuts[name].append(box_between(c_lo, c_hi, note='Fensterausschnitt (Glas/Acryl separat, 4 mm)'))
            self.notes.append(f'Seitenfenster in {PART_DE[name]}: Ausschnitt {f(c_hi[1]-c_lo[1])} x {f(c_hi[2]-c_lo[2])} mm, Scheibe ca. +20 mm Überlappung.')

    def add_flanges(self, name, a, s, p_lo, p_hi):
        """Blech, tragende Platten: nach innen gekantete Laschen an Kanten zu Wänden mit kleinerer Achse."""
        bend = self.mfg.get('bend', {})
        L = bend.get('flange_length', 12)
        t = p_hi[a] - p_lo[a]
        self.flanges = getattr(self, 'flanges', defaultdict(list))
        for b in range(a):
            c = 3 - a - b
            for sb in (-1, 1):
                q_lo, q_hi = p_lo[:], p_hi[:]
                inner_face = p_hi[a] if s < 0 else p_lo[a]
                q_lo[a], q_hi[a] = sorted([inner_face, inner_face - s * L])
                edge = p_hi[b] if sb > 0 else p_lo[b]
                q_lo[b], q_hi[b] = sorted([edge, edge - sb * t])
                relief = L + 1
                q_lo[c] += relief
                q_hi[c] -= relief
                if q_hi[c] - q_lo[c] < 20:
                    continue
                self.parts[name].append(box_between(q_lo, q_hi, note=f'Kantung {L} mm nach innen ({AXES[b].upper()}{"+" if sb > 0 else "-"})'))
                self.flanges[name].append({'axis': b, 'sign': sb, 'length': L, 'span': (q_lo[c], q_hi[c]), 'along': c})

    # --------------------------------------------------------------- Rahmen
    def build_frame(self):
        if self.style == 'panels':
            return
        lo, hi = self.inner
        S = self.strut
        if self.style == 'profile':
            self.build_profile_frame()
            return
        o_lo = [lo[i] - S for i in range(3)]
        o_hi = [hi[i] + S for i in range(3)]
        for a in range(3):
            b, c = [i for i in range(3) if i != a]
            for sb in (-1, 1):
                for sc in (-1, 1):
                    p_lo, p_hi = [0] * 3, [0] * 3
                    p_lo[a], p_hi[a] = o_lo[a], o_hi[a]
                    for ax, sg in ((b, sb), (c, sc)):
                        if sg > 0:
                            p_lo[ax], p_hi[ax] = hi[ax], hi[ax] + S
                        else:
                            p_lo[ax], p_hi[ax] = lo[ax] - S, lo[ax]
                    self.parts['frame'].append(box_between(p_lo, p_hi, note=f'Profil {f(S)}x{f(S)} entlang {AXES[a].upper()}'))
        if self.method_of('frame') == 'sheet':
            self.notes.append(f'Rahmen aus abgekanteten U-Profilen {f(S)} mm (Zuschnitt siehe Profil-Liste).')
            for a in range(3):
                length = hi[a] - lo[a] + 2 * S
                self.cutlist.append((f'Kantenprofil {AXES[a].upper()}', f'U {f(S)}x{f(S)} t={self.t_wall}', round(length, 1), 4))

    def build_profile_frame(self):
        lo, hi = self.inner
        S = self.strut
        prof = self.profile
        name = f'{int(S)}{int(S)}'
        for a in range(3):
            b, c = [i for i in range(3) if i != a]
            for sb in (-1, 1):
                for sc in (-1, 1):
                    p_lo, p_hi = [0] * 3, [0] * 3
                    p_lo[a], p_hi[a] = lo[a], hi[a]
                    for ax, sg in ((b, sb), (c, sc)):
                        if sg > 0:
                            p_lo[ax], p_hi[ax] = hi[ax], hi[ax] + S
                        else:
                            p_lo[ax], p_hi[ax] = lo[ax] - S, lo[ax]
                    self.parts['profiles'].append(box_between(p_lo, p_hi, note=f'Nutprofil {name} entlang {AXES[a].upper()}'))
            self.cutlist.append((f'Kantenprofil {AXES[a].upper()}', f'Nutprofil {name}', round(hi[a] - lo[a], 1), 4))
        # 8 gedruckte Eckwürfel mit drei Schraublöchern (Profil-Kernloch mit Gewinde)
        screw = prof['screw']
        sd = {'M3': 3.4, 'M5': 5.5, 'M6': 6.6}.get(screw, 5.5)
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    sg = (sx, sy, sz)
                    c_lo = [hi[i] if sg[i] > 0 else lo[i] - S for i in range(3)]
                    c_hi = [hi[i] + S if sg[i] > 0 else lo[i] for i in range(3)]
                    self.parts['corners'].append(box_between(c_lo, c_hi, note='Eckwürfel'))
                    ctr = [(c_lo[i] + c_hi[i]) / 2 for i in range(3)]
                    for a in range(3):
                        p0 = ctr[:]
                        p0[a] = c_hi[a] + 0.5 if sg[a] > 0 else c_lo[a] - 0.5
                        self.part_cuts['corners'].append(cyl(p0, e(a, -sg[a]), S + 1, sd, note=f'{screw} in Profilkern'))
        self.bom[f'Schraube {screw}x{int(S + 10)} (Eckwürfel → Profilkern, Kern vorher Gewinde schneiden)'] += 24
        self.notes.append(f'Alu-Profilrahmen {name}: 12 Profile (Zuschnitt siehe Liste), 8 gedruckte Eckwürfel, Profil-Enden mit {screw} Gewinde.')

    def cm_box(self, a, s, point, width):
        """Hüllbox einer Querstrebe (ohne sie anzulegen), für Kollisionsprüfungen mit Öffnungen."""
        b, c = [i for i in range(3) if i != a]
        span = lambda i: self.inner[1][i] - self.inner[0][i]
        along, across = (b, c) if span(b) <= span(c) else (c, b)
        if self.style == 'profile':
            width = self.strut
        lo, hi = self.inner[0][:], self.inner[1][:]
        lo[across], hi[across] = point[across] - width / 2, point[across] + width / 2
        lo[a], hi[a] = sorted([self.bound(a, s), self.bound(a, s) + s * self.strut])
        return lo, hi

    def blocks_opening(self, a, s, point, width):
        lo, hi = self.cm_box(a, s, point, width)
        return any(aabb_overlap((lo, hi), (q.lo, q.hi), tol=0.0) for q in getattr(self, 'opening_cuts', []))

    def cross_member(self, a, s, point, width):
        """Querstrebe in der Wandebene (a, s), die durch point läuft und an die Kanten anbindet."""
        if self.style == 'panels':
            return
        b, c = [i for i in range(3) if i != a]
        span = lambda i: self.inner[1][i] - self.inner[0][i]
        along, across = (b, c) if span(b) <= span(c) else (c, b)
        S = self.strut
        p_lo, p_hi = [0] * 3, [0] * 3
        if self.style == 'profile':
            width = S
            p_lo[along], p_hi[along] = self.inner[0][along], self.inner[1][along]
        else:
            p_lo[along], p_hi[along] = self.inner[0][along] - S / 2, self.inner[1][along] + S / 2
        p_lo[across], p_hi[across] = point[across] - width / 2, point[across] + width / 2
        if self.style == 'hybrid':
            t = S - self.t_of(WALLS[(a, s)])
        else:
            t = S
        if s > 0:
            p_lo[a], p_hi[a] = self.inner[1][a], self.inner[1][a] + t
        else:
            p_lo[a], p_hi[a] = self.inner[0][a] - t, self.inner[0][a]
        key = (a, s, across, round(point[across] / max(width, 1)))
        if key in self._cm:
            return
        self._cm.add(key)
        if self.style == 'profile':
            self.parts['profiles'].append(box_between(p_lo, p_hi, note=f'Querprofil {PART_DE[WALLS[(a, s)]]}'))
            self.cutlist.append((f'Querprofil {PART_DE[WALLS[(a, s)]]}', f'Nutprofil {int(S)}{int(S)}', round(p_hi[along] - p_lo[along], 1), 1))
            self.bom['Winkelverbinder / Nutenstein-Satz für Querprofil'] += 2
        else:
            self.parts['frame'].append(box_between(p_lo, p_hi, note=f'Querstrebe {PART_DE[WALLS[(a, s)]]}'))

    # --------------------------------------------------------------- Seitenteil-Befestigung
    def build_fixing(self):
        if self.style == 'frame':
            return
        fix = self.fixing
        S = self.strut
        lo, hi = self.inner
        count = 0
        for s in (-1, 1):
            name = WALLS[(0, s)]
            p_lo, p_hi = self.slabs[name]
            t = p_hi[0] - p_lo[0]
            if self.style == 'hybrid':
                ys = [lo[1] - (S - t) / 2, hi[1] + (S - t) / 2]
                zs = [lo[2] - (S - t) / 2, hi[2] + (S - t) / 2]
            elif self.style == 'profile':
                ys = [lo[1] - S / 2, hi[1] + S / 2]
                zs = [lo[2] - S / 2, hi[2] + S / 2]
            else:
                ys = [lo[1] + 6, hi[1] - 6]
                zs = [lo[2] + 6, hi[2] - 6]
            if zs[1] - zs[0] > 320:
                zs.insert(1, (zs[0] + zs[1]) / 2)
            outer_x = p_hi[0] if s > 0 else p_lo[0]
            for y in ys:
                for z in zs:
                    count += 1
                    p = [outer_x, y, z]
                    n_in = e(0, -s)
                    if fix in ('Schrauben', 'Rändelschrauben'):
                        self.part_cuts[name].append(cyl(add(p, mul(n_in, -1)), n_in, t + 2, self.clear_d, note=f'Befestigung Seitenteil ({fix})'))
                        if self.style == 'panels':
                            # Eckblock 12x12 innen an Front/Rückwand, Gewinde von der Seite
                            wall = 'wall_front' if y < (lo[1] + hi[1]) / 2 else 'wall_back'
                            bx = lo[0] if s < 0 else hi[0]
                            b_lo = [min(bx, bx - s * 12), y - 6, z - 6]
                            b_hi = [max(bx, bx - s * 12), y + 6, z + 6]
                            if self.blocked(b_lo, b_hi, None):
                                self.part_cuts[name].pop()
                                count -= 1
                                continue
                            self.parts[wall].append(box_between(b_lo, b_hi, note='Eckblock Seitenteil-Schraube'))
                            self.part_cuts[wall].append(cyl([bx + s * 0.5, y, z], n_in, 10, self.thread_d, note='Gewinde Seitenteil'))
                        elif self.style == 'hybrid':
                            inner_face = p_lo[0] if s > 0 else p_hi[0]
                            self.part_cuts['frame'].append(cyl([inner_face + s * 0.5, y, z], n_in, 9, self.thread_d, note='Gewinde Seitenteil'))
                    elif fix == 'Magnete':
                        inner_face = p_lo[0] if s > 0 else p_hi[0]
                        self.part_cuts[name].append(cyl([inner_face - s * 0.01, y, z], e(0, s), 3.2, 6.2, note='Magnettasche 6x3'))
                        tgt = 'frame' if self.style == 'hybrid' else None
                        if tgt:
                            self.part_cuts[tgt].append(cyl([inner_face + s * 0.01, y, z], e(0, -s), 3.2, 6.2, note='Magnettasche 6x3'))
        if fix in ('Schrauben', 'Rändelschrauben'):
            kind = 'Rändelschraube M3x8' if fix == 'Rändelschrauben' else 'Schraube M3x8 (Seitenteil)'
            self.bom[kind] += count
            if self.method_of('frame') == 'print' or self.style == 'panels' and self.method == 'print':
                self.bom['Einpressmutter M3'] += count
            if self.style == 'profile':
                self.bom[self.profile['nut']] += count
        elif fix == 'Magnete':
            self.bom['Neodym-Magnet 6x3 mm (Seitenteile)'] += count * 2
            if self.style != 'hybrid':
                self.notes.append('Magnete: Gegenmagnete/Stahlscheiben auf Profil bzw. Wandkante kleben.')
        elif fix == 'Rastnasen':
            self.notes.append('Seitenteile mit Rastnasen: Zungen (1.6 mm, 8 mm lang, 0.6 mm Hinterschnitt) an den Plattenkanten ergänzen; '
                              'Gegenstück als Schlitz im Rahmen. Bei PETG 3–4 Rastungen je Kante.')
        self.notes.append(f'Seitenteile: {fix} an {count} Punkten.')

    # --------------------------------------------------------------- Mainboard-Tray
    def build_tray(self, comp):
        holes = [h for h in comp['mounting_holes'] if h['role'] == 'standoff']
        if not holes:
            return
        n = holes[0]['normal']
        dom = dominant(n)
        sh = holes[0].get('standoff_height', 6.35)
        hp = holes[0]['position']
        ax = comp['world']['axes']
        size = comp['world']['size']
        center = comp['world']['center']
        sheet = self.method_of('tray') == 'sheet'

        for h in holes:
            if not sheet:
                self.parts['tray'].append(cyl(add(h['position'], mul(n, 0.2)), n, sh - 0.2 + 0.5, self.boss_d - 1, note='Standoff'))
            self.cuts.append(cyl(add(h['position'], mul(n, -1)), n, sh + self.t_tray + 2, self.thread_d, note='Standoff-Gewinde'))
        self.bom['Mainboard-Standoff ' + ('Einpressmutter M3' if not sheet else '(PEM SO 6-32 / M3, 6.35 mm)')] += len(holes)
        self.bom['Schraube M3x5 / 6-32 (Mainboard)'] += len(holes)

        if not dom:
            u, v, w = basis_from_normal(n)
            c = add(center, mul(n, size[0] / 2 + sh + self.t_tray / 2))
            self.parts['tray'].append(Prim(f'multmatrix({mat(u, v, w, c)}) cube([{f(size[1] + 20)}, {f(size[2] + 20)}, {f(self.t_tray)}], center=true);',
                                           *obb_aabb(c, (u, v, w), [size[1] + 20, size[2] + 20, self.t_tray]), 'Tray (schräg)',
                                           ('box', c, (u, v, w), [size[1] + 20, size[2] + 20, self.t_tray])))
            self.warnings.append(f'{comp["label"]}: Mainboard ist schräg ausgerichtet, Tray nur als Platte erzeugt, Anbindung manuell ergänzen.')
            return

        a, s = dom
        tray_lo = self.inner[0][:]
        tray_hi = self.inner[1][:]
        p0 = hp[a] + s * sh
        tray_lo[a], tray_hi[a] = sorted([p0, p0 + s * self.t_tray])
        self.parts['tray'].append(box_between(tray_lo, tray_hi, note=f'Mainboard-Tray t={self.t_tray}'))
        self.tray_info = {'axis': a, 'sign': s, 'lo': tray_lo, 'hi': tray_hi}
        gap = (self.bound(a, s) - (p0 + s * self.t_tray)) * s
        self.mount_log.append(f'{comp["label"]}: Tray über volle Innenfläche, Kabelraum dahinter {f(gap)} mm.')

        # Laschen zu den umliegenden Wänden (hinter dem Tray, im Kabelraum)
        tab_h = min(15.0, max(gap - 1, 0))
        tabs = 0
        if tab_h >= 6:
            back = tray_hi[a] if s > 0 else tray_lo[a]
            for axn in [i for i in range(3) if i != a]:
                other = 3 - a - axn
                span_lo, span_hi = self.inner[0][other], self.inner[1][other]
                for sg in (-1, 1):
                    bnd = self.bound(axn, sg)
                    for k0 in (0.25, 0.75):
                        pc = None
                        for dk in (0, 0.05, -0.05, 0.1, -0.1, 0.15, -0.15, 0.2, -0.2):
                            cand = span_lo + (k0 + dk) * (span_hi - span_lo)
                            probe = [0.0] * 3
                            probe[other] = cand
                            if self.style == 'panels' or not self.blocks_opening(axn, sg, probe, 16):
                                pc = cand
                                break
                        if pc is None:
                            continue
                        q_lo, q_hi = [0.0] * 3, [0.0] * 3
                        q_lo[axn], q_hi[axn] = sorted([bnd, bnd - sg * self.t_plate])
                        q_lo[a], q_hi[a] = sorted([back - s * 0.5, back + s * tab_h])
                        q_lo[other], q_hi[other] = pc - 15, pc + 15
                        if self.blocked(q_lo, q_hi, comp['id']):
                            continue
                        self.parts['tray'].append(box_between(q_lo, q_hi, note='Tray-Lasche'))
                        hole_p = [0.0] * 3
                        hole_p[axn] = bnd - sg * (self.t_plate + 1)
                        hole_p[a] = back + s * tab_h / 2
                        hole_p[other] = pc
                        self.cuts.append(cyl(hole_p, e(axn, sg), self.t_plate + 3, self.clear_d, note='Tray-Lasche Schraube'))
                        # tragende Platten: Durchgangsloch + Mutter; Rahmen: Gewinde in der Querstrebe
                        thread = self.clear_d if self.style == 'panels' else self.thread_d
                        self.cuts.append(cyl([hole_p[i] if i != axn else bnd for i in range(3)], e(axn, sg), 8, thread, note='Tray-Lasche Gewinde'))
                        self.cross_member(axn, sg, hole_p, 16)
                        tabs += 1
        if tabs:
            self.bom['Schraube M3x8 (Tray-Laschen)'] += tabs
            if self.style == 'panels':
                self.bom['Mutter M3 + Scheibe (Tray-Laschen)'] += tabs
            elif self.style == 'profile':
                self.bom[self.profile['nut']] += tabs
            else:
                self.bom['Einpressmutter M3' if self.method == 'print' else 'Einpressmutter/Nietmutter M3'] += tabs
            self.mount_log.append(f'{comp["label"]}: Tray mit {tabs} Laschen an Wänden/Rahmen verschraubt.')
        else:
            self.warnings.append(f'{comp["label"]}: keine Tray-Laschen möglich (Kabelraum {f(gap)} mm), Tray manuell anbinden.')

        ly, lz = ax['y'], ax['z']
        D, W = size[1], size[2]
        cut_c = lambda p: [p[i] if i != a else (tray_lo[a] + tray_hi[a]) / 2 for i in range(3)]
        cut_t = self.t_tray + 2

        def tray_cut(p, along_y, along_z, note):
            u = unit(ly)
            w_ = e(a)
            v = cross(w_, u)
            c = cut_c(p)
            self.cuts.append(Prim(f'multmatrix({mat(u, v, w_, c)}) cube([{f(along_y)}, {f(along_z)}, {f(cut_t)}], center=true);',
                                  *obb_aabb(c, (u, v, w_), [along_y, along_z, cut_t]), note, ('box', c, (u, v, w_), [along_y, along_z, cut_t])))
        for k in (-0.3, 0.0, 0.3):
            tray_cut(add(center, add(mul(ly, -(D / 2 + 18)), mul(lz, k * W))), 22, 60, 'Kabeldurchführung vorne')
        for k in (-0.25, 0.25):
            tray_cut(add(center, add(mul(lz, -(W / 2 + 18)), mul(ly, k * D))), 60, 22, 'Kabeldurchführung unten')
        socket = add(center, add(mul(ly, D / 2 - 95), mul(lz, W / 2 - 75)))
        tray_cut(socket, 110, 110, 'CPU-Backplate-Ausschnitt')
        self.notes.append('Tray: 5 Kabeldurchführungen + CPU-Backplate-Ausschnitt erzeugt (Positionen sind Richtwerte).')
        if sheet:
            self.notes.append('Tray (Blech): Standoffs als PEM-Einpressbolzen SO-M3/6-32 (6.35 mm), nicht modelliert.')

    # --------------------------------------------------------------- Befestigung
    def blocked(self, lo, hi, owner_id):
        for c in self.solids:
            if c['id'] != owner_id and aabb_overlap((lo, hi), (c['world']['aabb']['min'], c['world']['aabb']['max'])):
                return c['label']
        return None

    def mount_style(self, comp):
        return comp.get('mount_method') or 'Schrauben'

    def hole_cuts(self, comp, holes, length, hole_d):
        mm = self.mount_style(comp)
        n = holes[0]['normal']
        if mm == 'Gummi-entkoppelt':
            hole_d = max(hole_d, 7.0)
        if mm in ('Schiene', 'Klemme'):
            return
        if mm == 'Klett':
            dom = dominant(n)
            if not dom:
                return
            a, _ = dom
            b, c = [i for i in range(3) if i != a]
            ps = [h['position'] for h in holes]
            # zwei Schlitze 26x3 quer zur längeren Ausdehnung
            span_b = max(p[b] for p in ps) - min(p[b] for p in ps)
            span_c = max(p[c] for p in ps) - min(p[c] for p in ps)
            along = b if span_b >= span_c else c
            across = c if along == b else b
            mid = [sum(p[i] for p in ps) / len(ps) for i in range(3)]
            for k in (-0.3, 0.3):
                p = mid[:]
                p[along] += k * max(span_b, span_c, 40)
                sz = [0.0] * 3
                sz[a] = length + 2
                sz[along] = 3.5
                sz[across] = 27
                ctr = p[:]
                ctr[a] += n[a] * (length / 2)
                self.cuts.append(box(ctr, sz, note='Klettband-Schlitz 25 mm'))
            return
        for h in holes:
            self.cuts.append(cyl(add(h['position'], mul(n, -1.0)), n, length + 1.0, hole_d, note=f'Loch {h["thread"]}' + (' (Gummitülle)' if mm == 'Gummi-entkoppelt' else '')))

    def mount_bom(self, comp, holes, structure_threaded):
        mm = self.mount_style(comp)
        if mm == 'Schrauben':
            for h in holes:
                self.bom[f'Schraube {h["thread"]} ({comp["type_label"]})'] += 1
            if structure_threaded:
                self.bom['Einpressmutter M3' if self.method == 'print' else 'Einpressmutter/Nietmutter M3'] += len(holes)
        elif mm == 'Gummi-entkoppelt':
            self.bom['Gummitülle/Entkoppler Ø7 (z. B. Lüfter-Gummistift / HDD-Grommet)'] += len(holes)
            self.bom[f'Schulterschraube {holes[0]["thread"]} für Gummitülle'] += len(holes) if comp['type'] != 'fan' else 0
        elif mm == 'Klett':
            self.bom['Klettband 25 mm, ca. 30 cm'] += 1
        elif mm == 'Klemme':
            self.bom['Klemmbügel gedruckt (Feder) / Kabelbinder-Halter'] += 2
        elif mm == 'Schiene':
            self.bom['Schiene (Paar) gedruckt oder Blech'] += 1

    def add_rails(self, comp, a, s, plate_face):
        """Schienen (zwei Leisten) entlang der längeren Kante der Komponente auf der tragenden Fläche."""
        lo, hi = comp['world']['aabb']['min'], comp['world']['aabb']['max']
        b, c = [i for i in range(3) if i != a]
        along = b if (hi[b] - lo[b]) >= (hi[c] - lo[c]) else c
        across = c if along == b else b
        part = self.mount_part(a, s)
        for side in (lo[across] - 3, hi[across] + 3):
            q_lo, q_hi = [0.0] * 3, [0.0] * 3
            q_lo[along], q_hi[along] = lo[along], hi[along]
            q_lo[across], q_hi[across] = side - 3, side + 3
            q_lo[a], q_hi[a] = sorted([plate_face, plate_face - s * 10])
            if self.blocked(q_lo, q_hi, comp['id']):
                continue
            self.parts[part].append(box_between(q_lo, q_hi, note=f'Schiene {comp["label"]}'))
        self.mount_log.append(f'{comp["label"]}: auf Schienen geführt (Einschub entlang {AXES[along].upper()}), Endanschlag manuell.')

    def build_mount_group(self, comp, holes):
        n = holes[0]['normal']
        dom = dominant(n)
        role = holes[0]['role']
        structure_threaded = role in ('standoff', 'bracket_screw')
        hole_d = self.thread_d if structure_threaded else (holes[0].get('clearance_d') or self.clear_d)
        label = comp['label']
        mm = self.mount_style(comp)
        self.mount_bom(comp, holes, structure_threaded)

        if not dom:
            self.warnings.append(f'{label}: Befestigung mit schräger Normale {vec(n)}, nicht automatisch angebunden.')
            return
        a, s = dom
        hp = sum(h['position'][a] for h in holes) / len(holes)
        dist = (self.bound(a, s) - hp) * s
        through = self.offset + 2
        mpart = self.mount_part(a, s)
        suffix = '' if mm == 'Schrauben' else f', {mm}'

        has_opening = any(dominant(o['normal']) == (a, s) for o in comp.get('openings', []))
        if self.style == 'profile' and has_opening and dist <= 30:
            # Lüfter/Radiator: gedruckter Distanzrahmen bis durch die Profilebene statt Querprofil durch die Öffnung
            self.hole_cuts(comp, holes, dist + through, hole_d)
            b, c = [i for i in range(3) if i != a]
            pad = self.boss_d / 2 + 3
            f_lo, f_hi = [0.0] * 3, [0.0] * 3
            for i in (b, c):
                f_lo[i] = min(h['position'][i] for h in holes) - pad
                f_hi[i] = max(h['position'][i] for h in holes) + pad
            f_lo[a], f_hi[a] = sorted([hp + s * 0.3, self.bound(a, s) + s * self.strut])
            depth = abs(f_hi[a] - f_lo[a])
            self.parts['brackets'].append(box_between(f_lo, f_hi, note=f'Distanzrahmen {label} ({f(depth)} mm)'))
            thread = holes[0]['thread'].split(' ')[0]
            self.bom[f'Schraube {thread} x {int(depth + self.t_side + 8)} ({comp["type_label"]} durch Distanzrahmen + Platte)'] += len(holes)
            self.mount_log.append(f'{label}: gedruckter Distanzrahmen {f(depth)} mm durch die Profilebene, mit der Platte verschraubt{suffix}.')
            return
        if dist <= 0.6:
            self.hole_cuts(comp, holes, dist + through, hole_d)
            for h in holes:
                self.cross_member(a, s, h['position'], self.boss_d + 4)
            if mm == 'Schiene':
                self.add_rails(comp, a, s, self.bound(a, s))
            if self.style == 'profile' and mm in ('Schrauben', 'Gummi-entkoppelt'):
                self.bom[self.profile['nut']] += len(holes)
            self.mount_log.append(f'{label}: bündig an {PART_DE[WALLS[(a, s)]]} ({len(holes)} Löcher{suffix}).')
            return
        if dist <= 30 and mm not in ('Schiene',):
            for h in holes:
                self.parts[mpart].append(cyl(add(h['position'], mul(n, 0.3)), n, dist - 0.3 + 0.5, self.boss_d, note='Dom'))
                self.cross_member(a, s, h['position'], self.boss_d + 4)
                if self.style == 'profile':
                    foot = add(h['position'], mul(n, dist - 3))
                    self.parts[mpart].append(cyl(foot, n, 3, self.boss_d + 8, note='Domfuß (Nutenstein)'))
            self.hole_cuts(comp, holes, dist + through, hole_d)
            if self.style == 'profile':
                self.bom[self.profile['nut']] += len(holes)
            self.mount_log.append(f'{label}: {len(holes)} Dome ({f(dist)} mm) an {PART_DE[WALLS[(a, s)]]}{suffix}.')
            return

        # Halteplatte + Anbindung
        b, c = [i for i in range(3) if i != a]
        pad = self.boss_d / 2 + 3
        lo = [0.0] * 3
        hi = [0.0] * 3
        lo[b] = min(h['position'][b] for h in holes) - pad
        hi[b] = max(h['position'][b] for h in holes) + pad
        lo[c] = min(h['position'][c] for h in holes) - pad
        hi[c] = max(h['position'][c] for h in holes) + pad
        if mm == 'Schiene':
            clo, chi = comp['world']['aabb']['min'], comp['world']['aabb']['max']
            for i in (b, c):
                lo[i] = min(lo[i], clo[i] - 6)
                hi[i] = max(hi[i], chi[i] + 6)
        p_a0 = hp + s * 0.5
        lo[a], hi[a] = sorted([p_a0, p_a0 + s * self.t_plate])

        options = []
        b_len = dist - 0.5 - self.t_plate
        bw = max(8.0, self.strut * 0.6)
        brace_boxes = []
        for pb in (lo[b] + bw / 2, hi[b] - bw / 2):
            for pc in (lo[c] + bw / 2, hi[c] - bw / 2):
                q_lo, q_hi = [0.0] * 3, [0.0] * 3
                q_lo[b], q_hi[b] = pb - bw / 2, pb + bw / 2
                q_lo[c], q_hi[c] = pc - bw / 2, pc + bw / 2
                start = p_a0 + s * self.t_plate
                q_lo[a], q_hi[a] = sorted([start, self.bound(a, s) + s * 0.5])
                brace_boxes.append((q_lo, q_hi, [pb if i == b else pc if i == c else self.bound(a, s) for i in range(3)]))
        blocker = next((self.blocked(q[0], q[1], comp['id']) for q in brace_boxes if self.blocked(q[0], q[1], comp['id'])), None)
        if not blocker:
            options.append((b_len, 'brace', (a, s), brace_boxes))
        for ax in (b, c):
            for sg in (-1, 1):
                e_lo, e_hi = lo[:], hi[:]
                edge = hi[ax] if sg > 0 else lo[ax]
                gap = (self.bound(ax, sg) - edge) * sg
                if gap <= 0.5:
                    if sg > 0:
                        hi[ax] = min(hi[ax], self.bound(ax, sg) + 0.5)
                    else:
                        lo[ax] = max(lo[ax], self.bound(ax, sg) - 0.5)
                    options.append((0.0, 'extend', (ax, sg), []))
                    continue
                if sg > 0:
                    e_lo[ax], e_hi[ax] = hi[ax], self.bound(ax, sg) + 0.5
                else:
                    e_lo[ax], e_hi[ax] = self.bound(ax, sg) - 0.5, lo[ax]
                if not self.blocked(e_lo, e_hi, comp['id']):
                    options.append((gap * 1.1, 'extend', (ax, sg), [(e_lo, e_hi, None)]))

        if not options:
            part = self.mount_part(a, s)
            self.parts[part].append(box_between(lo, hi, note=f'Halteplatte {label} (NICHT angebunden)'))
            self.warnings.append(f'{label}: Halteplatte konnte nicht kollisionsfrei angebunden werden (blockiert durch {blocker}). Manuell anbinden.')
        else:
            cost, kind, (wa, ws), boxes = min(options, key=lambda o: o[0])
            part = self.mount_part(wa, ws)
            self.parts[part].append(box_between(lo, hi, note=f'Halteplatte {label} t={f(self.t_plate)}'))
            for q_lo, q_hi, endpoint in boxes:
                self.parts[part].append(box_between(q_lo, q_hi, note=f'{"Strebe" if kind == "brace" else "Verlängerung"} {label}'))
                if endpoint is not None:
                    self.cross_member(wa, ws, endpoint, bw + 4)
            if kind == 'extend':
                mid = [(lo[i] + hi[i]) / 2 for i in range(3)]
                self.cross_member(wa, ws, mid, (hi[a] - lo[a]) + 10)
                if self.goal == 'stabil':
                    self.cross_member(wa, ws, [lo[i] + 0.25 * (hi[i] - lo[i]) for i in range(3)], 12)
            if mm == 'Schiene':
                self.add_rails(comp, a, s, lo[a] if s < 0 else hi[a] - self.t_plate)
            self.mount_log.append(f'{label}: Halteplatte, {"Streben" if kind == "brace" else "verlängert"} zu {PART_DE[WALLS[(wa, ws)]]} ({f(cost)} mm){suffix}.')
        self.hole_cuts(comp, holes, self.t_plate + 2, hole_d)

    # --------------------------------------------------------------- außen angedockt
    def build_external(self, comp):
        holes = comp.get('mounting_holes', [])
        if not holes:
            return
        n = holes[0]['normal']
        dom = dominant(n)
        label = comp['label']
        if not dom:
            self.warnings.append(f'{label}: außen, aber schräg, nicht angebunden.')
            return
        a, s_n = dom
        s = -s_n  # Wand liegt auf der Gegenseite der Lochnormalen (die zeigt ins Gehäuse)
        name = WALLS[(a, s)]
        outer = self.obound(a, s)
        hp = sum(h['position'][a] for h in holes) / len(holes)
        gap = (hp - outer) * s
        if abs(gap) > 1.5:
            self.warnings.append(f'{label}: sitzt {f(gap)} mm von der Außenfläche {PART_DE[name]} entfernt; im Editor andocken (Taste „Außen andocken“).')
        hole_d = holes[0].get('clearance_d') or self.clear_d
        depth = self.offset + 4
        for h in holes:
            p = h['position'][:]
            p[a] = outer + s * 1.0
            self.cuts.append(cyl(p, n, depth, hole_d, note=f'Loch {label}'))
            self.bom[f'Schraube {h["thread"]} + Mutter/Unterlegscheibe ({comp["type_label"]})'] += 1
        # Verstärkung innen (Gegenplatte), damit die Last in die Struktur geht
        b, c = [i for i in range(3) if i != a]
        pad = 10
        lo, hi = [0.0] * 3, [0.0] * 3
        lo[b] = min(h['position'][b] for h in holes) - pad
        hi[b] = max(h['position'][b] for h in holes) + pad
        lo[c] = min(h['position'][c] for h in holes) - pad
        hi[c] = max(h['position'][c] for h in holes) + pad
        bnd = self.bound(a, s)
        lo[a], hi[a] = sorted([bnd, bnd - s * self.t_plate])
        part = self.mount_part(a, s)
        if self.blocked(lo, hi, comp['id']):
            self.warnings.append(f'{label}: innere Gegenplatte kollidiert mit {self.blocked(lo, hi, comp["id"])}, nur Löcher erzeugt.')
        else:
            self.parts[part].append(box_between(lo, hi, note=f'Gegenplatte {label}'))
            for h in holes:
                self.cross_member(a, s, h['position'], 16)
        load = 'Tragegriff' if comp['type'] == 'handle' else 'Rolle' if comp['type'] == 'caster' else comp['type_label']
        self.mount_log.append(f'{label} ({load}, außen): {len(holes)} Durchgangslöcher in {PART_DE[name]} + Gegenplatte innen.')

    # --------------------------------------------------------------- Öffnungen
    def build_openings(self):
        limit = self.opts.opening_reach
        grille = self.opts.grille
        for comp in self.internal:
            for o in comp.get('openings', []):
                dom = dominant(o['normal'])
                if not dom:
                    self.warnings.append(f'{comp["label"]}: Öffnung {o["role"]} schräg, nicht ausgeschnitten.')
                    continue
                a, s = dom
                gap = (self.bound(a, s) - o['center'][a]) * s
                if gap > limit:
                    if o['role'] not in ('psu_fan',):
                        self.notes.append(f'{comp["label"]}: Öffnung "{o["role"]}" liegt {f(gap)} mm von der Wand entfernt, kein Wandausschnitt (ggf. Luftkanal/Shroud ergänzen).')
                    continue
                length = gap + self.offset + 2
                start = add(o['center'], mul(o['normal'], -0.5))
                wall = WALLS[(a, s)]
                pattern = self.design['pattern'] if self.method_of(wall) == 'print' else 'round'
                if o['shape'] == 'circle':
                    use_grille = grille and o['role'] in ('fan', 'psu_fan') and pattern != 'none'
                    u, v, w = basis_from_normal(o['normal'])
                    if use_grille:
                        code = f'multmatrix({mat(u, v, w, start)}) grille_circle({f(o["diameter"])}, {f(length + 0.5)}, "{pattern}");'
                        shape = ('grille', start, (u, v, w), o['diameter'], length + 0.5, pattern)
                    else:
                        code = f'multmatrix({mat(u, v, w, start)}) cylinder(h={f(length + 0.5)}, d={f(o["diameter"])});'
                        shape = ('cyl', start, w, length + 0.5, o['diameter'])
                    c = add(start, mul(w, length / 2))
                    self.cuts.append(Prim(code, *obb_aabb(c, (u, v, w), [o['diameter'], o['diameter'], length]), f'Öffnung {o["role"]}', shape))
                    self.max_grille = max(getattr(self, 'max_grille', 0), o['diameter'])
                else:
                    w = o['normal']
                    u = o['u']
                    v = cross(w, u)
                    c = add(start, mul(w, length / 2))
                    size = [o['width'], o['height'], length + 0.5]
                    code = f'multmatrix({mat(u, v, w, c)}) cube({vec(size)}, center=true);'
                    self.cuts.append(Prim(code, *obb_aabb(c, (u, v, w), size), f'Öffnung {o["role"]}', ('box', c, (u, v, w), size)))
                    if o['role'] == 'expansion_slots':
                        self.notes.append(f'Slotblende: {o.get("slots", "?")} Slots ausgeschnitten, Slotblech-Schiene/Abdeckungen verfeinern.')

    # --------------------------------------------------------------- Füße
    def build_feet(self):
        if any(c['type'] == 'caster' for c in self.external):
            self.notes.append('Rollen vorhanden: Füße weggelassen.')
            return
        h = self.feet
        if h <= 0:
            return
        lo, hi = self.outer
        part = 'frame' if self.style == 'frame' else 'wall_bottom'
        inset = 20
        for x in (lo[0] + inset, hi[0] - inset):
            for y in (lo[1] + inset, hi[1] - inset):
                self.post[part].append(cyl([x, y, lo[2] - h], [0, 0, 1], h + 0.5, 24, note='Fuß'))
        self.bom['Gummifuß / Pad Ø20'] += 4

    # --------------------------------------------------------------- Ablauf
    def run(self):
        self.compute_interior()
        self.build_walls()
        self.build_frame()
        self.build_fixing()
        n0 = len(self.cuts)
        self.build_openings()
        self.opening_cuts = self.cuts[n0:]
        for comp in self.solids:
            if comp['type'] == 'motherboard':
                self.build_tray(comp)
            groups = defaultdict(list)
            on_riser = (comp.get('attached_to') or {}).get('type') == 'gpumount'
            for h in comp.get('mounting_holes', []):
                if comp['type'] == 'motherboard' and h['role'] == 'standoff':
                    continue
                if on_riser and h['role'] == 'bracket_screw':
                    continue  # Slotbleche sitzen auf der Riser-Halterung, die selbst befestigt wird
                d = dominant(h['normal'])
                groups[(d, h['role'], tuple(round(x, 2) for x in h['normal']))].append(h)
            for hs in groups.values():
                self.build_mount_group(comp, hs)
        for comp in self.external:
            self.build_external(comp)
        self.build_feet()
        for c in self.spec['derived'].get('collisions', []):
            if c['severity'] == 'error':
                self.warnings.insert(0, f'KOLLISION aus dem Editor: {c["a"]} <-> {c["b"]} ({c["kind"]}, {c["depth_mm"]} mm). Erst im Editor beheben!')
        self.plan_split()
        self.estimate_print()
        if self.method in ('sheet', 'mixed'):
            self.plan_sheet()
        return self

    @staticmethod
    def part_bounds(prims):
        lo = [min(p.lo[i] for p in prims) for i in range(3)]
        hi = [max(p.hi[i] for p in prims) for i in range(3)]
        return lo, hi

    def all_prims(self, name):
        return self.parts.get(name, []) + self.post.get(name, [])

    def cuts_for(self, name):
        plo, phi = self.part_bounds(self.all_prims(name))
        touches = lambda q: aabb_overlap((plo, phi), (q.lo, q.hi), tol=-0.5)
        return [q for q in self.cuts if touches(q)] + self.part_cuts.get(name, [])

    # --------------------------------------------------------------- Druckbett-Aufteilung
    def plan_split(self):
        self.split = {}
        bed = self.pm.get('bed_size') if self.pm else None
        split_on = (self.pm or {}).get('split', {}).get('enabled', True) and self.opts.split
        if not bed:
            return
        clearance = (self.pm or {}).get('split', {}).get('clearance', 0.15)
        bed = sorted([float(x) for x in bed], reverse=True)
        for name in sorted(self.parts):
            if name in VIRTUAL_PARTS or self.method_of(name) != 'print':
                continue
            lo, hi = self.part_bounds(self.all_prims(name))
            dims = [hi[i] - lo[i] for i in range(3)]
            if all(sorted(dims, reverse=True)[i] <= bed[i] for i in range(3)):
                continue
            clusters = self.clusters(self.all_prims(name))
            if len(clusters) > 1 and all(sorted([c[1][i] - c[0][i] for i in range(3)], reverse=True)[i] <= bed[i] for c in clusters for i in range(3)):
                self.notes.append(f'{PART_DE.get(name, name)}: {len(clusters)} Einzelteile, jedes passt aufs Bett (auf mehrere Druckplatten verteilen).')
                continue
            if not split_on:
                self.warnings.append(f'Teil "{name}" ({" x ".join(f(d) for d in dims)} mm) passt nicht aufs Druckbett: Aufteilung ist deaktiviert.')
                continue
            thin = min(range(3), key=lambda i: dims[i])
            plate = dims[thin] <= min(bed) and dims[thin] < 0.25 * max(dims)
            margin = 12.0  # Schwalbenschwanz (8) + Reserve
            if plate:
                u, v = [i for i in range(3) if i != thin]
                best = None
                for bu, bv in ((bed[0], bed[1]), (bed[1], bed[0])):
                    nu = max(1, math.ceil(dims[u] / (bu - margin)))
                    nv = max(1, math.ceil(dims[v] / (bv - margin)))
                    if best is None or nu * nv < best[0] * best[1]:
                        best = (nu, nv)
                nu, nv = best
                self.split[name] = {'kind': 'plate', 'thin': thin, 'u': u, 'v': v, 'n': (nu, nv), 'lo': lo, 'hi': hi,
                                    'clearance': clearance, 'joint': 'Schwalbenschwanz'}
            else:
                import itertools
                best = None
                for perm in itertools.permutations(range(3)):
                    n = [max(1, math.ceil(dims[i] / (bed[perm[i]] - 2))) for i in range(3)]
                    if best is None or n[0] * n[1] * n[2] < best[0] * best[1] * best[2]:
                        best = n
                cells = []
                for i in range(best[0]):
                    for j in range(best[1]):
                        for k in range(best[2]):
                            c_lo = [lo[0] + dims[0] * i / best[0], lo[1] + dims[1] * j / best[1], lo[2] + dims[2] * k / best[2]]
                            c_hi = [lo[0] + dims[0] * (i + 1) / best[0], lo[1] + dims[1] * (j + 1) / best[1], lo[2] + dims[2] * (k + 1) / best[2]]
                            if any(aabb_overlap((c_lo, c_hi), (p.lo, p.hi), tol=0.0) for p in self.all_prims(name)):
                                cells.append(((i, j, k), c_lo, c_hi))
                self.split[name] = {'kind': 'cells', 'n': best, 'cells': cells, 'lo': lo, 'hi': hi, 'joint': 'Stoß + Verbinderlasche'}
                self.notes.append(f'{PART_DE.get(name, name)}: in {len(cells)} Segmente zerlegt (gerade Schnitte). '
                                  'Stöße mit gedruckten Laschen + M3 verschrauben oder kleben (Lasche über beide Seiten, ≥ 20 mm).')
        for name, sp in self.split.items():
            if sp['kind'] == 'plate':
                nu, nv = sp['n']
                edges = (nu - 1) * nv + (nv - 1) * nu
                u, v = sp['u'], sp['v']
                lo, hi = sp['lo'], sp['hi']
                du, dv = (hi[u] - lo[u]) / nu, (hi[v] - lo[v]) / nv
                keep = []
                for i in range(nu):
                    for j in range(nv):
                        c_lo, c_hi = lo[:], hi[:]
                        c_lo[u], c_hi[u] = lo[u] + i * du, lo[u] + (i + 1) * du
                        c_lo[v], c_hi[v] = lo[v] + j * dv, lo[v] + (j + 1) * dv
                        if self.material_fraction(name, c_lo, c_hi) > 0.002:
                            keep.append((i, j))
                        else:
                            self.notes.append(f'{name}: Segment {i + 1}-{j + 1} entfällt (liegt komplett in einem Ausschnitt).')
                sp['cells2d'] = keep
                sp['pieces'] = len(keep)
                sp['edges'] = edges
            else:
                sp['pieces'] = len(sp['cells'])

    def material_fraction(self, name, lo, hi, samples=1500):
        """Anteil der Box (lo, hi), der nach Ausschnitten noch Material des Teils enthält (Monte-Carlo)."""
        rnd = random.Random(1)
        prims = [p for p in self.all_prims(name) if p.shape and aabb_overlap((lo, hi), (p.lo, p.hi), tol=-0.01)]
        if not prims:
            return 0.0
        cuts = [q for q in self.cuts_for(name) if q.shape and q.shape[0] != 'grille' and aabb_overlap((lo, hi), (q.lo, q.hi), tol=-0.01)]
        inb = lambda p, q: all(q.lo[k] <= p[k] <= q.hi[k] for k in range(3))
        hit = 0
        for _ in range(samples):
            p = [rnd.uniform(lo[k], hi[k]) for k in range(3)]
            if any(inb(p, q) and inside_shape(p, q.shape) for q in prims) and not any(inb(p, q) and inside_shape(p, q.shape) for q in cuts):
                hit += 1
        return hit / samples

    @staticmethod
    def clusters(prims):
        """Zusammenhängende Gruppen (Hüllboxen berühren sich) -> Liste von (lo, hi)."""
        parent = list(range(len(prims)))

        def find(i):
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i
        for i in range(len(prims)):
            for j in range(i + 1, len(prims)):
                if aabb_overlap((prims[i].lo, prims[i].hi), (prims[j].lo, prims[j].hi), tol=-0.05):
                    parent[find(i)] = find(j)
        groups = defaultdict(list)
        for i, p in enumerate(prims):
            groups[find(i)].append(p)
        return [Generator.part_bounds(g) for g in groups.values()]

    def piece_names(self, name):
        sp = self.split.get(name)
        if not sp:
            return []
        if sp['kind'] == 'plate':
            nu, nv = sp['n']
            return [(f'{name}.{i + 1}-{j + 1}', (i, j)) for i, j in sp.get('cells2d', [(i, j) for i in range(nu) for j in range(nv)])]
        return [(f'{name}.{"-".join(str(x + 1) for x in idx)}', idx) for idx, _, _ in sp['cells']]

    def dovetail_scad(self, name):
        """SCAD-Module für Segmente eines Plattenteils mit Schwalbenschwanz-Kanten."""
        sp = self.split[name]
        u, v, thin = sp['u'], sp['v'], sp['thin']
        lo, hi = sp['lo'], sp['hi']
        nu, nv = sp['n']
        du = (hi[u] - lo[u]) / nu
        dv = (hi[v] - lo[v]) / nv
        cl = sp['clearance']
        L = []
        # Matrix: lokale x->u, y->v, z->thin
        ex, ey, ez = e(u), e(v), e(thin)
        if dot(cross(ex, ey), ez) < 0:
            ez = e(thin, -1)
        origin = [0.0, 0.0, 0.0]
        origin[u], origin[v] = lo[u], lo[v]
        origin[thin] = lo[thin] - 1 if ez[thin] > 0 else hi[thin] + 1
        h = hi[thin] - lo[thin] + 2
        L.append(f'// Segmente {name}: {nu} x {nv}, Schwalbenschwanz (Spiel {cl} mm)')
        L.append(f'module {name}_cell(i, j) {{')
        L.append(f'  du = {f(du)}; dv = {f(dv)}; nu = {nu}; nv = {nv}; cl = {f(cl)};')
        L.append(f'  multmatrix({mat(ex, ey, ez, origin)}) linear_extrude(height = {f(h)})')
        L.append('    difference() {')
        L.append('      union() {')
        L.append('        translate([i * du, j * dv]) square([du, dv]);')
        L.append('        if (i < nu - 1) for (c = dovetail_pos(dv)) translate([(i + 1) * du, j * dv + c]) dovetail();')
        L.append('        if (j < nv - 1) for (c = dovetail_pos(du)) translate([i * du + c, (j + 1) * dv]) rotate(90) mirror([0, 1, 0]) dovetail();')
        L.append('      }')
        L.append('      if (i > 0) for (c = dovetail_pos(dv)) translate([i * du, j * dv + c]) offset(delta = cl) dovetail();')
        L.append('      if (j > 0) for (c = dovetail_pos(du)) translate([i * du + c, j * dv]) rotate(90) mirror([0, 1, 0]) offset(delta = cl) dovetail();')
        L.append('    }')
        L.append('}')
        L.append(f'module {name}_piece(i, j) intersection() {{ {name}(); {name}_cell(i, j); }}')
        return L

    # --------------------------------------------------------------- Filament
    def estimate_print(self):
        self.print_est = {}
        if not self.pm:
            return
        rnd = random.Random(42)
        dens = self.pm.get('density_g_cm3', 1.27)
        price = self.pm.get('price_per_kg', 20)
        ps = self.pm.get('print_settings', {})
        lw = ps.get('nozzle', 0.4) * 1.125
        per = ps.get('perimeters', 4)
        infill = ps.get('infill', 0.3)
        total_g = 0.0
        samples = self.opts.mc_samples
        for name in sorted(self.parts):
            if name in VIRTUAL_PARTS or self.method_of(name) != 'print':
                continue
            prims = [p for p in self.all_prims(name) if p.shape]
            if not prims:
                continue
            lo, hi = self.part_bounds(prims)
            vol_box = (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2])
            cuts = [q for q in self.cuts_for(name) if q.shape]
            hit = 0.0
            for _ in range(samples):
                p = [rnd.uniform(lo[i], hi[i]) for i in range(3)]
                if not any(q.lo[0] <= p[0] <= q.hi[0] and q.lo[1] <= p[1] <= q.hi[1] and q.lo[2] <= p[2] <= q.hi[2] and inside_shape(p, q.shape) for q in prims):
                    continue
                removed = 0.0
                for q in cuts:
                    if q.lo[0] <= p[0] <= q.hi[0] and q.lo[1] <= p[1] <= q.hi[1] and q.lo[2] <= p[2] <= q.hi[2] and inside_shape(p, q.shape):
                        removed = GRILLE_OPEN.get(q.shape[5], 0.5) if q.shape[0] == 'grille' else 1.0
                        if removed >= 1.0:
                            break
                hit += 1.0 - removed
            vol = vol_box * hit / samples  # mm³
            # typische Wandstärke je Teil -> Anteil massiver Perimeter
            t = self.t_of(name) if name in WALL_KEY else max(self.t_plate, self.strut / 2)
            solid = min(1.0, 2 * per * lw / max(t, 0.1))
            fill = solid + (1 - solid) * infill
            grams = vol / 1000 * dens * fill
            total_g += grams
            self.print_est[name] = {'volume_cm3': round(vol / 1000, 1), 'grams': round(grams), 'fill_factor': round(fill, 2)}
        self.print_total = {'grams': round(total_g), 'cost_eur': round(total_g / 1000 * price, 2),
                            'filament_m': round(total_g / (dens * math.pi * 0.0875 ** 2 * 100)),
                            'note': f'Monte-Carlo ({samples} Punkte/Teil), Perimeter {per} x {f(lw)} mm, Infill {int(infill * 100)} %'}

    # --------------------------------------------------------------- Blech: Abwicklung
    def plan_sheet(self):
        self.sheet_parts = {}
        bend = self.mfg.get('bend', {})
        r = bend.get('inner_radius', 1.2)
        k = bend.get('k_factor', 0.42)
        for name in sorted(self.parts):
            if self.method_of(name) != 'sheet' or name in VIRTUAL_PARTS:
                continue
            if name in WALL_KEY:
                a, s = WALL_KEY[name]
                slab = self.slabs.get(name)
                if not slab:
                    continue
                lo, hi = slab
            elif name == 'tray' and getattr(self, 'tray_info', None):
                a = self.tray_info['axis']
                lo, hi = self.tray_info['lo'], self.tray_info['hi']
            else:
                continue
            t = round(hi[a] - lo[a], 3)
            bu, bv = [i for i in range(3) if i != a]
            BA = math.pi / 2 * (r + k * t)
            setback = r + t
            flanges = getattr(self, 'flanges', {}).get(name, [])
            W, H = hi[bu] - lo[bu], hi[bv] - lo[bv]
            # Kantendefinition: (Kante, flansch?) in flachen Koordinaten x->bu, y->bv
            edge_fl = {}
            for fl in flanges:
                side = ('x' if fl['axis'] == bu else 'y', fl['sign'])
                s_lo, s_hi = fl['span']
                o = lo[bv] if fl['axis'] == bu else lo[bu]
                edge_fl[side] = {'span': (s_lo - o, s_hi - o), 'ext': BA + (fl['length'] + t - setback), 'L': fl['length']}
            x0 = setback if ('x', -1) in edge_fl else 0.0
            x1 = W - setback if ('x', 1) in edge_fl else W
            y0 = setback if ('y', -1) in edge_fl else 0.0
            y1 = H - setback if ('y', 1) in edge_fl else H
            pts = [(x0, y0)]
            # unten (y-) von links nach rechts
            if ('y', -1) in edge_fl:
                a0, a1 = edge_fl[('y', -1)]['span']; ext = edge_fl[('y', -1)]['ext']
                pts += [(a0, y0), (a0, y0 - ext), (a1, y0 - ext), (a1, y0)]
            pts.append((x1, y0))
            if ('x', 1) in edge_fl:
                a0, a1 = edge_fl[('x', 1)]['span']; ext = edge_fl[('x', 1)]['ext']
                pts += [(x1, a0), (x1 + ext, a0), (x1 + ext, a1), (x1, a1)]
            pts.append((x1, y1))
            if ('y', 1) in edge_fl:
                a0, a1 = edge_fl[('y', 1)]['span']; ext = edge_fl[('y', 1)]['ext']
                pts += [(a1, y1), (a1, y1 + ext), (a0, y1 + ext), (a0, y1)]
            pts.append((x0, y1))
            if ('x', -1) in edge_fl:
                a0, a1 = edge_fl[('x', -1)]['span']; ext = edge_fl[('x', -1)]['ext']
                pts += [(x0, a1), (x0 - ext, a1), (x0 - ext, a0), (x0, a0)]
            bends = []
            for (axn, sg), d in edge_fl.items():
                a0, a1 = d['span']
                if axn == 'x':
                    xb = (x0 - BA / 2) if sg < 0 else (x1 + BA / 2)
                    bends.append({'line': [(xb, a0), (xb, a1)], 'edge': f'{AXES[bu].upper()}{"+" if sg > 0 else "-"}', 'flange_mm': d['L'] + t})
                else:
                    yb = (y0 - BA / 2) if sg < 0 else (y1 + BA / 2)
                    bends.append({'line': [(a0, yb), (a1, yb)], 'edge': f'{AXES[bv].upper()}{"+" if sg > 0 else "-"}', 'flange_mm': d['L'] + t})
            holes, rects = [], []
            for q in self.cuts_for(name):
                if not q.shape:
                    continue
                sh = q.shape
                if sh[0] == 'cyl':
                    _, p0, w, length, dia = sh
                    if abs(abs(w[a]) - 1) > 1e-3:
                        continue
                    a_lo, a_hi = sorted([p0[a], p0[a] + w[a] * length])
                    if a_hi < lo[a] or a_lo > hi[a]:
                        continue
                    holes.append((p0[bu] - lo[bu], p0[bv] - lo[bv], dia / 2))
                elif sh[0] == 'grille':
                    _, p0, (gu, gv, gw), dia, length, pat = sh
                    if abs(abs(gw[a]) - 1) > 1e-3:
                        continue
                    for (px, py) in pattern_points(dia, pat):
                        wp = add(p0, add(mul(gu, px), mul(gv, py)))
                        holes.append((wp[bu] - lo[bu], wp[bv] - lo[bv], 2.5))
                elif sh[0] == 'box':
                    _, c, ax3, size = sh
                    normal_k = [kk for kk in range(3) if abs(abs(ax3[kk][a]) - 1) < 1e-3]
                    if not normal_k:
                        continue
                    kn = normal_k[0]
                    others = [kk for kk in range(3) if kk != kn]
                    a_lo = c[a] - size[kn] / 2
                    a_hi = c[a] + size[kn] / 2
                    if a_hi < lo[a] or a_lo > hi[a]:
                        continue
                    corners = []
                    for s1, s2 in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                        wp = add(c, add(mul(ax3[others[0]], s1 * size[others[0]] / 2), mul(ax3[others[1]], s2 * size[others[1]] / 2)))
                        corners.append((wp[bu] - lo[bu], wp[bv] - lo[bv]))
                    # auf die Platte beschneiden
                    xs = [p[0] for p in corners]; ys = [p[1] for p in corners]
                    if max(xs) < 0 or min(xs) > W or max(ys) < 0 or min(ys) > H:
                        continue
                    # achsparallel: auf die Platte beschneiden (ragt sie über den Rand, wird sie zur Ausklinkung)
                    if all(abs(corners[i][0] - corners[(i + 1) % 4][0]) < 1e-6 or abs(corners[i][1] - corners[(i + 1) % 4][1]) < 1e-6 for i in range(4)):
                        x_a, x_b = max(min(xs), 0.0), min(max(xs), W)
                        y_a, y_b = max(min(ys), 0.0), min(max(ys), H)
                        if x_b - x_a < 0.5 or y_b - y_a < 0.5:
                            continue
                        corners = [(x_a, y_a), (x_b, y_a), (x_b, y_b), (x_a, y_b)]
                    rects.append(corners)
            per_len = sum(math.dist(pts[i], pts[(i + 1) % len(pts)]) for i in range(len(pts)))
            hole_len = sum(2 * math.pi * h[2] for h in holes) + sum(sum(math.dist(rc[i], rc[(i + 1) % 4]) for i in range(4)) for rc in rects)
            area = abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 2
            self.sheet_parts[name] = {'outline': pts, 'holes': holes, 'rects': rects, 'bends': bends, 't': t,
                                      'axes': (AXES[bu].upper(), AXES[bv].upper()), 'BA': BA, 'r': r, 'k': k,
                                      'cut_m': (per_len + hole_len) / 1000, 'pierces': len(holes) + len(rects) + 1,
                                      'area_m2': area / 1e6, 'flat_size': (max(p[0] for p in pts) - min(p[0] for p in pts),
                                                                           max(p[1] for p in pts) - min(p[1] for p in pts))}
        dens = self.mfg.get('density_g_cm3', 7.85)
        mat_price = {'steel': 2.5, 'stainless': 6.0, 'aluminium': 7.0, 'alu': 7.0}.get(self.mfg.get('material_key', 'steel'), 3.0)
        mass = sum(p['area_m2'] * p['t'] * dens for p in self.sheet_parts.values())  # m²*mm*g/cm³ = kg
        cut_m = sum(p['cut_m'] for p in self.sheet_parts.values())
        pierces = sum(p['pierces'] for p in self.sheet_parts.values())
        bends = sum(len(p['bends']) for p in self.sheet_parts.values())
        cost = {'material': round(mass * mat_price, 2), 'laser': round(cut_m * 1.2 + pierces * 0.05, 2),
                'bending': round(bends * 1.5, 2), 'setup': 30.0}
        cost['total'] = round(sum(cost.values()), 2)
        self.sheet_total = {'mass_kg': round(mass, 2), 'cut_m': round(cut_m, 1), 'pierces': pierces, 'bends': bends,
                            'cost_eur': cost, 'editor_estimate_eur': self.mfg.get('cost_estimate_eur'),
                            'note': 'Richtwerte: Laser 1.20 €/m + 0.05 €/Einstich, Kanten 1.50 €/Biegung, Rüsten 30 €'}

    def dxf(self, name):
        p = self.sheet_parts[name]
        out = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
               '0', 'SECTION', '2', 'ENTITIES']

        def line(a, b, layer):
            out.extend(['0', 'LINE', '8', layer, '10', f(a[0]), '20', f(a[1]), '30', '0', '11', f(b[0]), '21', f(b[1]), '31', '0'])
        pts = p['outline']
        for i in range(len(pts)):
            if math.dist(pts[i], pts[(i + 1) % len(pts)]) > 1e-6:
                line(pts[i], pts[(i + 1) % len(pts)], 'CUT')
        for x, y, rr in p['holes']:
            out.extend(['0', 'CIRCLE', '8', 'CUT', '10', f(x), '20', f(y), '30', '0', '40', f(rr)])
        for rc in p['rects']:
            for i in range(4):
                line(rc[i], rc[(i + 1) % 4], 'CUT')
        for b in p['bends']:
            line(b['line'][0], b['line'][1], 'BEND')
        out.extend(['0', 'ENDSEC', '0', 'EOF'])
        return '\n'.join(out) + '\n'

    # --------------------------------------------------------------- Ausgabe SCAD
    def scad(self):
        self.volumes = []
        for c in self.comps:
            if c['type'] == 'keepout' and not c.get('keepout', {}).get('hard', True):
                continue
            w = c['world']
            axes = (w['axes']['x'], w['axes']['y'], w['axes']['z'])
            self.volumes.append(box(w['center'], [s + 0.4 for s in w['size']], axes, note=c['label']))
        L = []
        name = self.case.get('name', 'PC-Gehäuse')
        lo, hi = self.outer
        ext = [hi[i] - lo[i] for i in range(3)]
        feet = self.feet
        ext[2] += feet
        method_de = {'print': '3D-Druck', 'sheet': 'Blech', 'mixed': 'Mischbau (Blech + Druck)'}[self.method]
        L.append(f'// {name}: Gerüst generiert von generate_skeleton.py aus pc-case-spec v{self.spec.get("version")}')
        L.append(f'// Fertigung: {self.mfg["material"]} ({method_de}), Bauweise: {self.style}, Ziel: {self.goal}')
        L.append(f'// Außenmaße ca. {f(ext[0])} x {f(ext[1])} x {f(ext[2])} mm (B x T x H)')
        L.append('// Koordinaten: X Breite (links->rechts), Y Tiefe (vorne->hinten), Z Höhe. Einheit mm.')
        L.append('//')
        L.append('// Einzelteil exportieren:  openscad -D \'PART="wall_front"\' -o wall_front.stl <datei>.scad')
        L.append('// Druck-Segment:           openscad -D \'PART="wall_left.1-2"\' -o wall_left.1-2.stl <datei>.scad')
        part_names = sorted(self.parts)
        piece_list = [pn for n in part_names for pn, _ in self.piece_names(n)]
        L.append('// Teile: ' + ', '.join(['all'] + part_names))
        if piece_list:
            L.append('// Segmente: ' + ', '.join(piece_list))
        L.append('')
        L.append('/* [Ansicht] */')
        L.append('PART = "all"; // ' + str(['all'] + part_names + piece_list).replace("'", '"'))
        L.append('SHOW_COMPONENTS = true;')
        L.append('EXPLODE = 0; // [0:5:150]')
        L.append('')
        L.append('/* [Fertigung, berechnet] */')
        L.append(f'WALL = {f(self.t_wall)};      // Wand/Chassis')
        L.append(f'SIDE_PANEL = {f(self.t_side)}; // Seitenwände')
        L.append(f'TRAY = {f(self.t_tray)};      // Mainboard-Tray')
        L.append(f'STRUT = {f(self.strut)};     // Rahmen-/Profilmaß')
        L.append(f'BOSS_D = {f(self.boss_d)};    // Schraubdom')
        L.append(f'THREAD_D = {f(self.thread_d)};  // Bohrung für Einpressmutter/-bolzen')
        L.append(f'CLEAR_D = {f(self.clear_d)};   // Durchgangsloch M3')
        L.append('')
        L.append('/* [Design] */')
        L.append(f'CORNER_R = {f(self.design["r"])};  // Radius senkrechte Außenkanten (nur Druck)')
        L.append(f'CHAMFER = {f(self.design["ch"])};   // Fase Ober-/Unterkanten (nur Druck)')
        L.append(f'GRILLE_HOLE = {5 if self.goal != "leise" else 4};   // Lochmaß Lüftungsmuster')
        L.append(f'GRILLE_PITCH = {6.5 if self.goal != "leise" else 5.5};')
        L.append('RIB = 1.6;         // Stegbreite Voronoi')
        L.append('$fn = 40;')
        L.append('')
        L.append('// ---------------------------------------------------------------- Hilfsmodule')
        L.append('// Lüftungsmuster (2D, einmal extrudiert): hex | round | slots | voronoi | none')
        L.append('module grille_circle(d, h, pattern = "hex") { linear_extrude(height = h) grille2d(d, pattern); }')
        L.append('module grille2d(d, pattern) {')
        L.append('  n = ceil(d / GRILLE_PITCH / 2) + 1;')
        L.append('  if (pattern == "none") circle(d = d);')
        L.append('  else if (pattern == "slots") offset(r = 1.2) offset(delta = -1.2) intersection() {')
        L.append('    circle(d = d - 2);')
        L.append('    for (j = [-n:n]) translate([-d / 2, j * GRILLE_PITCH - GRILLE_HOLE * 0.35]) square([d, GRILLE_HOLE * 0.7]);')
        L.append('  }')
        L.append('  else if (pattern == "voronoi") intersection() { circle(d = d); voronoi_field(); }')
        L.append('  else intersection() {')
        L.append('    circle(d = d);')
        L.append('    for (i = [-n:n], j = [-n:n])')
        L.append('      translate([i * GRILLE_PITCH + (abs(j) % 2) * GRILLE_PITCH / 2, j * GRILLE_PITCH * 0.866])')
        L.append('        circle(d = GRILLE_HOLE, $fn = pattern == "hex" ? 6 : 20);')
        L.append('  }')
        L.append('}')
        cells = voronoi_cells(getattr(self, 'max_grille', 140) / 2 + 4) if self.design['pattern'] == 'voronoi' else []
        L.append('module voronoi_field() {')
        for poly in cells:
            L.append('  offset(delta = -RIB / 2) polygon(' + '[' + ','.join(f'[{f(x)},{f(y)}]' for x, y in poly) + ']);')
        L.append('}')
        L.append('// Schwalbenschwanz: Hals 10, Kopf 16, Tiefe 8 (Lasche zeigt nach +x)')
        L.append('module dovetail() polygon([[-0.01, -5], [8, -8], [8, 8], [-0.01, 5]]);')
        L.append('function dovetail_pos(len) = let(n = max(1, floor((len - 30) / 55))) [for (k = [0:n - 1]) (k + 0.5) * len / n];')
        # Design-Hülle
        r, ch = self.design['r'], self.design['ch']
        L.append('// Außenhülle mit Radius (senkrechte Kanten) und Fase (waagerechte Kanten)')
        L.append('module case_envelope() {')
        L.append(f'  lo = {vec(lo)}; hi = {vec(hi)};')
        L.append('  r = max(CORNER_R, 0.01); c = CHAMFER;')
        L.append('  module rr(o) offset(r = r) offset(delta = -r - o) translate([lo[0], lo[1]]) square([hi[0] - lo[0], hi[1] - lo[1]]);')
        L.append('  hull() {')
        L.append('    translate([0, 0, lo[2] + c]) linear_extrude(hi[2] - lo[2] - 2 * c) rr(0);')
        L.append('    translate([0, 0, lo[2]]) linear_extrude(hi[2] - lo[2]) rr(c);')
        L.append('  }')
        L.append('}')
        L.append('')
        expl = {'wall_left': [-1, 0, 0], 'wall_right': [1, 0, 0], 'wall_front': [0, -1, 0], 'wall_back': [0, 1, 0],
                'wall_bottom': [0, 0, -1], 'wall_top': [0, 0, 1], 'tray': [0.4, 0, 0], 'frame': [0, 0, 0],
                'corners': [0, 0, 0], 'profiles': [0, 0, 0], 'brackets': [0.2, 0, 0]}
        use_env = self.method in ('print', 'mixed') and (r > 0 or ch > 0)
        for pname in part_names:
            L.append(f'// {PART_DE.get(pname, pname)}' + (' — Zukauf, wird nicht gedruckt' if pname in VIRTUAL_PARTS else ''))
            L.append(f'module {pname}_raw() {{')
            L.append('  union() {')
            for p in self.parts[pname]:
                L.append(f'    {p.code}' + (f'  // {p.note}' if p.note else ''))
            L.append('  }')
            L.append('}')
            cuts = [] if pname in VIRTUAL_PARTS else self.cuts_for(pname)
            plo, phi = self.part_bounds(self.all_prims(pname))
            touches = lambda q: aabb_overlap((plo, phi), (q.lo, q.hi), tol=-0.5)
            vols = [] if pname in VIRTUAL_PARTS else [q for q in self.volumes if touches(q)]
            env = use_env and self.method_of(pname) == 'print' and pname not in VIRTUAL_PARTS
            L.append(f'module {pname}() {{')
            if self.post.get(pname):
                L.append('  union() {')
            L.append('  ' + ('intersection() { case_envelope(); ' if env else '') + 'difference() {')
            L.append(f'    {pname}_raw();')
            for q in cuts:
                L.append(f'    {q.code}' + (f'  // {q.note}' if q.note else ''))
            if vols:
                L.append('    // Komponentenvolumen (+0.2 mm)')
            for q in vols:
                L.append(f'    {q.code}  // {q.note}')
            L.append('  }' + (' }' if env else ''))
            for p in self.post.get(pname, []):
                L.append(f'    {p.code}  // {p.note}')
            if self.post.get(pname):
                L.append('  }')
            L.append('}')
            sp = self.split.get(pname)
            if sp and sp['kind'] == 'plate':
                L += self.dovetail_scad(pname)
            elif sp:
                L.append(f'module {pname}_piece(lo, hi) intersection() {{ {pname}(); translate(lo) cube(hi - lo); }}')
            L.append('')
        L.append('// Komponenten als Geisterbild (nur Vorschau)')
        L.append('module components() {')
        colors = {'motherboard': 'green', 'gpu': 'dimgray', 'psu': 'black', 'cooler': 'silver', 'fan': 'lightsteelblue',
                  'radiator': 'darkslategray', 'drive35': 'slategray', 'drive25': 'lightslategray', 'frontio': 'saddlebrown',
                  'custom': 'peru', 'keepout': 'orange', 'handle': 'sienna', 'caster': 'black', 'display': 'navy'}
        for c in self.comps:
            w = c['world']
            axes = (w['axes']['x'], w['axes']['y'], w['axes']['z'])
            L.append(f'  color("{colors.get(c["type"], "gray")}", 0.5) ' + box(w['center'], w['size'], axes).code + f'  // {c["label"]}')
        L.append('}')
        L.append('')
        L.append('module assembly() {')
        for pname in part_names:
            col = 'color("silver") ' if pname in VIRTUAL_PARTS else ''
            L.append(f'  translate(EXPLODE * {vec(expl.get(pname, [0, 0, 0]))}) {col}{pname}();')
        L.append('}')
        L.append('')
        L.append('if (PART == "all") {')
        L.append('  assembly();')
        L.append('  if (SHOW_COMPONENTS) %components();')
        L.append('}')
        for pname in part_names:
            L.append(f'if (PART == "{pname}") {pname}();')
            sp = self.split.get(pname)
            for piece, idx in self.piece_names(pname):
                if sp['kind'] == 'plate':
                    L.append(f'if (PART == "{piece}") {pname}_piece({idx[0]}, {idx[1]});')
                else:
                    cell = next(c for c in sp['cells'] if c[0] == idx)
                    L.append(f'if (PART == "{piece}") {pname}_piece({vec(cell[1])}, {vec(cell[2])});')
        return '\n'.join(L) + '\n'

    # --------------------------------------------------------------- Bericht
    def report(self):
        lo, hi = self.outer
        feet = self.feet
        ext = [hi[i] - lo[i] for i in range(3)]
        ext[2] += feet
        parts = {}
        for name in sorted(self.parts):
            plo, phi = self.part_bounds(self.all_prims(name))
            parts[name] = {'label': PART_DE.get(name, name), 'bbox_mm': [round(phi[i] - plo[i], 1) for i in range(3)],
                           'primitives': len(self.all_prims(name)),
                           'method': 'Zukauf' if name in VIRTUAL_PARTS else self.method_of(name)}
            if name in self.split:
                parts[name]['pieces'] = self.split[name]['pieces']
                parts[name]['joint'] = self.split[name]['joint']
                parts[name]['piece_names'] = [p for p, _ in self.piece_names(name)]
            if name in self.print_est:
                parts[name]['filament_g'] = self.print_est[name]['grams']
        cut = defaultdict(int)
        for label, prof, length, n in self.cutlist:
            cut[(label, prof, length)] += n
        cutlist = [{'part': k[0], 'profile': k[1], 'length_mm': k[2], 'count': v} for k, v in cut.items()]
        prof_m = sum(c['length_mm'] * c['count'] for c in cutlist) / 1000
        data = {
            'case': self.case.get('name'),
            'variant': self.spec.get('_variant'),
            'style': self.style,
            'method': self.method,
            'goal': self.goal,
            'material': self.mfg['material'],
            'exterior_size_mm': [round(x, 1) for x in ext],
            'volume_l': round(ext[0] * ext[1] * ext[2] / 1e6, 2),
            'interior_aabb': {'min': [round(x, 2) for x in self.inner[0]], 'max': [round(x, 2) for x in self.inner[1]]},
            'snapped_walls': [{'wall': PART_DE[w], 'component': c} for w, c in self.snapped],
            'thickness_mm': {'wall': self.t_wall, 'side_panel': self.t_side, 'tray': self.t_tray, 'strut': self.strut, 'plate': self.t_plate},
            'design': self.design,
            'fixing': self.fixing,
            'parts': parts,
            'mounts': self.mount_log,
            'bom': dict(sorted((k, v) for k, v in self.bom.items() if v)),
            'cutlist': cutlist,
            'goal_actions': self.goal_log,
            'notes': self.notes,
            'warnings': self.warnings,
        }
        if self.profile:
            data['profile'] = {**self.profile, 'total_m': round(prof_m, 2), 'cost_eur': round(prof_m * self.profile.get('price_per_m', 8), 2)}
        if self.pm and getattr(self, 'print_total', None):
            data['filament'] = {**self.print_total, 'per_part': self.print_est}
        if getattr(self, 'sheet_parts', None):
            data['sheet'] = {**self.sheet_total,
                             'parts': {k: {'flat_size_mm': [round(x, 1) for x in v['flat_size']], 't': v['t'], 'holes': len(v['holes']),
                                           'cutouts': len(v['rects']), 'cut_m': round(v['cut_m'], 2),
                                           'bends': [{'edge': b['edge'], 'angle': 90, 'direction': 'nach innen', 'inner_radius': v['r'],
                                                      'k_factor': v['k'], 'bend_allowance': round(v['BA'], 2), 'flange_mm': round(b['flange_mm'], 1),
                                                      'line': [[round(x, 2) for x in pt] for pt in b['line']]} for b in v['bends']]}
                                       for k, v in self.sheet_parts.items()}}

        method_de = {'print': '3D-Druck', 'sheet': 'Blech', 'mixed': 'Mischbau'}[self.method]
        md = [f'# Gerüst-Bericht: {data["case"]}', '',
              f'- Bauweise: **{self.style}**, Fertigung: **{method_de}** ({data["material"]}), Ziel: **{self.goal}**',
              f'- Außenmaße: **{" x ".join(f(x) for x in data["exterior_size_mm"])} mm** (B x T x H), Volumen **{data["volume_l"]} l**',
              f'- Stärken: Wand {self.t_wall} mm, Seitenwand {self.t_side} mm, Tray {self.t_tray} mm, Profil {self.strut} mm, Halteplatten {self.t_plate} mm',
              f'- Seitenteile: {self.fixing}; Design: Radius {f(self.design["r"])} mm, Fase {f(self.design["ch"])} mm, Muster {self.design["pattern"]}', '']
        if self.goal_log:
            md += ['**Optimierungsziel:** ' + ' '.join(self.goal_log), '']
        if self.snapped:
            md.append('**Bündig herangezogene Wände:** ' + ', '.join(f'{PART_DE[w]} → {c}' for w, c in self.snapped))
            md.append('')
        md += ['## Teile', '', '| Teil | Fertigung | Hüllmaße (mm) | Segmente | Filament |', '|---|---|---|---|---|']
        for k, v in parts.items():
            seg = f'{v["pieces"]} ({v["joint"]})' if 'pieces' in v else '1'
            fil = f'{v["filament_g"]} g' if 'filament_g' in v else '–'
            md.append(f'| `{k}` ({v["label"]}) | {v["method"]} | {" x ".join(f(x) for x in v["bbox_mm"])} | {seg} | {fil} |')
        if 'filament' in data:
            fl = data['filament']
            md += ['', f'**Filament gesamt:** ca. **{fl["grams"]} g** ({fl["filament_m"]} m, ~{fl["cost_eur"]} €), {fl["note"]}.']
        if self.split:
            md += ['', '## Druck-Segmente', '']
            for k, sp in self.split.items():
                names = ', '.join(f'`{p}`' for p, _ in self.piece_names(k))
                md.append(f'- **{k}**: {sp["pieces"]} Segmente ({sp["joint"]}): {names}')
        if cutlist:
            md += ['', '## Zuschnittliste Profile', '', '| Teil | Profil | Länge (mm) | Anzahl |', '|---|---|---|---|']
            md += [f'| {c["part"]} | {c["profile"]} | {f(c["length_mm"])} | {c["count"]} |' for c in cutlist]
            if self.profile:
                md.append(f'\nGesamt {f(prof_m)} m, ca. {data["profile"]["cost_eur"]} € ({self.profile.get("price_per_m")} €/m).')
        if 'sheet' in data:
            sh = data['sheet']
            md += ['', '## Blech: Abwicklungen & Biegetabelle', '',
                   f'Masse ca. **{sh["mass_kg"]} kg**, Schnittlänge {sh["cut_m"]} m, {sh["pierces"]} Einstiche, {sh["bends"]} Biegungen.',
                   f'Kosten (Richtwert): Material {sh["cost_eur"]["material"]} €, Laser {sh["cost_eur"]["laser"]} €, Kanten {sh["cost_eur"]["bending"]} €, '
                   f'Rüsten {sh["cost_eur"]["setup"]} € → **{sh["cost_eur"]["total"]} €** ({sh["note"]}).', '',
                   '| Teil | Zuschnitt (mm) | t | Löcher | Ausschnitte | Biegungen |', '|---|---|---|---|---|---|']
            for k, v in sh['parts'].items():
                md.append(f'| `{k}` | {" x ".join(f(x) for x in v["flat_size_mm"])} | {v["t"]} | {v["holes"]} | {v["cutouts"]} | {len(v["bends"])} |')
            rows = [(k, b) for k, v in sh['parts'].items() for b in v['bends']]
            if rows:
                md += ['', '| Teil | Kante | Winkel | Richtung | Ri | K | BA | Schenkel |', '|---|---|---|---|---|---|---|---|']
                md += [f'| `{k}` | {b["edge"]} | 90° | {b["direction"]} | {b["inner_radius"]} | {b["k_factor"]} | {b["bend_allowance"]} | {b["flange_mm"]} |' for k, b in rows]
        md += ['', '## Befestigungen', ''] + [f'- {m}' for m in self.mount_log]
        md += ['', '## Stückliste (Verbindungselemente)', '', '| Teil | Anzahl |', '|---|---|']
        md += [f'| {k} | {v} |' for k, v in data['bom'].items()]
        if self.notes:
            md += ['', '## Hinweise', ''] + [f'- {n}' for n in self.notes]
        md += ['', '## Warnungen', ''] + ([f'- ⚠ {w}' for w in self.warnings] or ['- keine'])
        return data, '\n'.join(md) + '\n'


# ----------------------------------------------------------------------------- CLI

def generate(spec, opts, out_dir, stem):
    gen = Generator(spec, opts).run()
    out_dir.mkdir(parents=True, exist_ok=True)
    scad_path = out_dir / f'{stem}.scad'
    scad_path.write_text(gen.scad(), encoding='utf-8')
    data, md = gen.report()
    (out_dir / f'{stem}.report.json').write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding='utf-8')
    (out_dir / f'{stem}.report.md').write_text(md, encoding='utf-8')
    dxfs = []
    if getattr(gen, 'sheet_parts', None):
        ddir = out_dir / f'{stem}.dxf'
        ddir.mkdir(exist_ok=True)
        for name in gen.sheet_parts:
            pth = ddir / f'{name}.dxf'
            pth.write_text(gen.dxf(name), encoding='ascii', errors='replace')
            dxfs.append(pth)
    print(f'OK: {scad_path}')
    extra = ''
    if 'filament' in data:
        extra += f', Filament ~{data["filament"]["grams"]} g'
    if 'sheet' in data:
        extra += f', Blech ~{data["sheet"]["mass_kg"]} kg / {data["sheet"]["cost_eur"]["total"]} €, {len(dxfs)} DXF'
    pieces = sum(v.get('pieces', 1) for k, v in data['parts'].items() if v['method'] != 'Zukauf')
    print(f'    Außenmaße {" x ".join(f(x) for x in data["exterior_size_mm"])} mm, {len(data["parts"])} Teile ({pieces} Druck-/Fertigungsteile){extra}, {len(data["warnings"])} Warnungen')
    for w in data['warnings']:
        print(f'    ⚠ {w}')

    if opts.render or opts.render_pieces:
        exe = shutil.which('openscad') or opts.openscad
        if not exe:
            print('openscad nicht gefunden, Rendern übersprungen (https://openscad.org).')
            return data
        subprocess.run([exe, '-o', str(out_dir / f'{stem}.png'), '--autocenter', '--viewall', '--imgsize=1600,1200', str(scad_path)], check=False)
        for part, info in data['parts'].items():
            if info['method'] == 'Zukauf':
                continue
            targets = info.get('piece_names') if opts.render_pieces and info.get('piece_names') else [part]
            for t in targets:
                subprocess.run([exe, '-D', f'PART="{t}"', '-o', str(out_dir / f'{stem}.{t}.stl'), str(scad_path)], check=False)
    return data


def main(argv=None):
    ap = argparse.ArgumentParser(description='pc-case-spec JSON -> OpenSCAD-Gerüst (+ Bericht, DXF)')
    ap.add_argument('spec', type=Path)
    ap.add_argument('-o', '--out', type=Path, default=Path('out'))
    ap.add_argument('--variant', help='Variante aus der Datei (Name, ID oder Nummer ab 1)')
    ap.add_argument('--all-variants', action='store_true', help='Basis und alle Varianten erzeugen')
    ap.add_argument('--list-variants', action='store_true', help='Varianten auflisten und beenden')
    ap.add_argument('--no-snap', dest='snap_walls', action='store_false', help='Wände nicht an angeschraubte Komponenten heranziehen')
    ap.add_argument('--no-grille', dest='grille', action='store_false', help='Lüfteröffnungen als volle Kreise statt Muster')
    ap.add_argument('--no-split', dest='split', action='store_false', help='Teile nicht auf das Druckbett aufteilen')
    ap.add_argument('--opening-reach', type=float, default=40.0, help='max. Abstand Öffnung->Wand für Ausschnitt (mm)')
    ap.add_argument('--mc-samples', type=int, default=6000, help='Stichproben je Teil für die Filamentschätzung')
    ap.add_argument('--render', action='store_true', help='mit openscad STL je Teil + PNG-Vorschau erzeugen')
    ap.add_argument('--render-pieces', action='store_true', help='STL je Druck-Segment statt je Teil')
    ap.add_argument('--openscad', help='Pfad zur openscad-Programmdatei, falls nicht im PATH')
    opts = ap.parse_args(argv)

    spec = json.loads(opts.spec.read_text(encoding='utf-8'))
    if spec.get('format') != 'pc-case-spec':
        sys.exit('Fehler: keine pc-case-spec Datei (format != "pc-case-spec")')
    if spec.get('version', 0) > SUPPORTED_VERSION:
        print(f'Warnung: Spec-Version {spec.get("version")} ist neuer als der Generator (v{SUPPORTED_VERSION})', file=sys.stderr)

    variants = spec.get('variants') or []
    if opts.list_variants:
        print('Basis: ' + spec['case'].get('name', ''))
        for i, v in enumerate(variants, 1):
            s = v.get('summary', {})
            print(f'  {i}. {v.get("name")} (id {v.get("id")}): {v.get("manufacturing", {}).get("computed", {}).get("method")}, '
                  f'{v.get("case_overrides", {}).get("style")}, {s.get("exterior_size")} mm')
        return
    stem = opts.spec.name.replace('.pccase.json', '').replace('.json', '')
    if opts.variant:
        generate(apply_variant(spec, opts.variant), opts, opts.out, f'{stem}.{slug(opts.variant)}')
        return
    generate(spec, opts, opts.out, stem)
    if opts.all_variants:
        for i, v in enumerate(variants, 1):
            print(f'--- Variante {i}: {v.get("name")}')
            generate(apply_variant(spec, str(i)), opts, opts.out, f'{stem}.{slug(v.get("name") or i)}')


if __name__ == '__main__':
    main()
