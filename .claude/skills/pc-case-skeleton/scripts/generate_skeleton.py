#!/usr/bin/env python3
"""
generate_skeleton.py: baut aus einer pc-case-spec JSON (vom PC-Case-Generator Editor)
ein parametrisches OpenSCAD-Gerüst plus einen Bericht (Markdown + JSON).

Aufruf:
    python3 generate_skeleton.py spec.json -o out/            # .scad + Bericht
    python3 generate_skeleton.py spec.json -o out/ --render   # zusätzlich STL/PNG, falls openscad installiert

Das Ergebnis ist ein *Grundgerüst*: Wände/Rahmen, Mainboard-Tray mit Standoffs,
Befestigungsplatten/Dome an allen Schraublöchern, Wandausschnitte und Füße.
Die KI (siehe SKILL.md) verfeinert es danach anhand der Designregeln.

Nur Standardbibliothek, Python >= 3.8.
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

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

AXES = 'xyz'
WALLS = {(0, -1): 'wall_left', (0, 1): 'wall_right', (1, -1): 'wall_front',
         (1, 1): 'wall_back', (2, -1): 'wall_bottom', (2, 1): 'wall_top'}
WALL_DE = {'wall_left': 'Seitenwand links (-X)', 'wall_right': 'Seitenwand rechts (+X)',
           'wall_front': 'Front (-Y)', 'wall_back': 'Rückwand (+Y)', 'wall_bottom': 'Boden (-Z)',
           'wall_top': 'Deckel (+Z)', 'frame': 'Rahmen', 'tray': 'Mainboard-Tray', 'feet': 'Füße'}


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


# ----------------------------------------------------------------------------- Primitive

class Prim:
    """Ein SCAD-Schnipsel mit bekannter Hüllbox (für Berichte/Bettgrößenprüfung)."""

    def __init__(self, code, lo, hi, note=''):
        self.code, self.lo, self.hi, self.note = code, lo, hi, note


def box(center, size, axes=None, note='', modifier=''):
    """Quader mit Mittelpunkt center, Größe size entlang axes (u, v, w)."""
    if axes is None or all(abs(axes[i][i]) > 0.9999 for i in range(3)):
        code = f'{modifier}translate({vec(center)}) cube({vec(size)}, center=true);'
        lo = [center[i] - size[i] / 2 for i in range(3)]
        hi = [center[i] + size[i] / 2 for i in range(3)]
    else:
        code = f'{modifier}multmatrix({mat(*axes, center)}) cube({vec(size)}, center=true);'
        lo, hi = obb_aabb(center, axes, size)
    return Prim(code, lo, hi, note)


def box_between(a, b, note=''):
    lo = [min(a[i], b[i]) for i in range(3)]
    hi = [max(a[i], b[i]) for i in range(3)]
    return box([(lo[i] + hi[i]) / 2 for i in range(3)], [hi[i] - lo[i] for i in range(3)], note=note)


def cyl(p0, n, length, d, note='', fn=None):
    """Zylinder ab p0 entlang n mit Länge length."""
    u, v, w = basis_from_normal(n)
    fn_s = f', $fn={fn}' if fn else ''
    code = f'multmatrix({mat(u, v, w, p0)}) cylinder(h={f(length)}, d={f(d)}{fn_s});'
    c = add(p0, mul(w, length / 2))
    lo, hi = obb_aabb(c, (u, v, w), [d, d, length])
    return Prim(code, lo, hi, note)


# ----------------------------------------------------------------------------- Generator

class Generator:
    def __init__(self, spec, opts):
        self.spec = spec
        self.opts = opts
        self.case = spec['case']
        self.mfg = spec['manufacturing']['computed']
        self.method = self.mfg['method']
        self.style = self.case.get('style', 'hybrid')
        self.comps = spec['components']
        self.solids = [c for c in self.comps if c['type'] != 'keepout']
        self.parts = defaultdict(list)      # Teilname -> [Prim]
        self.cuts = []                      # globale Ausschnitte (Öffnungen, Löcher)
        self.part_cuts = defaultdict(list)  # nur auf ein Teil wirkende Ausschnitte
        self.warnings = [w for w in spec['derived'].get('warnings', []) if 'Druckbett' not in w]
        self.notes = []
        self.bom = defaultdict(int)
        self.mount_log = []

        m = self.mfg
        if self.method == 'print':
            self.t_wall = m['panel_thickness']
            self.t_side = m['panel_thickness']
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
        self.offset = self.t_wall if self.style == 'panels' else self.strut

    # --------------------------------------------------------------- Innenraum
    def compute_interior(self):
        lo = [math.inf] * 3
        hi = [-math.inf] * 3

        def grow(a, b):
            for i in range(3):
                lo[i] = min(lo[i], a[i])
                hi[i] = max(hi[i], b[i])

        for c in self.comps:
            grow(c['world']['aabb']['min'], c['world']['aabb']['max'])
            for k in c.get('keepouts', []):
                if k['role'] != 'mainboard_components':
                    grow(k['aabb']['min'], k['aabb']['max'])
            for h in c.get('mounting_holes', []):
                grow(h['position'], h['position'])
        for t in self.spec['derived'].get('tray_and_cable_space', []):
            grow(t['aabb']['min'], t['aabb']['max'])
        self.content = (lo[:], hi[:])
        c = self.case.get('clearance_mm', 10)
        self.inner = ([v - c for v in lo], [v + c for v in hi])

        # Wände an angeschraubte Komponenten heranziehen (bündige Montage)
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

    def wall_part(self, a, s):
        return 'frame' if self.style == 'frame' else WALLS[(a, s)]

    # --------------------------------------------------------------- Wände & Rahmen
    def build_walls(self):
        if self.style == 'frame':
            return
        lo, hi = self.inner
        ov = self.strut / 2 if self.style == 'hybrid' else 0.0
        for (a, s), name in WALLS.items():
            t = self.t_side if a == 0 else self.t_wall
            if self.style == 'panels':
                # Seiten voll, Front/Rück zwischen den Seiten, Boden/Deckel innen
                ext_lo, ext_hi = self.outer[0][:], self.outer[1][:]
                if a == 1:
                    ext_lo[0], ext_hi[0] = lo[0], hi[0]
                if a == 2:
                    ext_lo[0], ext_hi[0] = lo[0], hi[0]
                    ext_lo[1], ext_hi[1] = lo[1], hi[1]
                p_lo, p_hi = ext_lo, ext_hi
            else:
                p_lo = [lo[i] - ov for i in range(3)]
                p_hi = [hi[i] + ov for i in range(3)]
            p_lo, p_hi = p_lo[:], p_hi[:]
            if s > 0:
                p_lo[a], p_hi[a] = hi[a], hi[a] + t
            else:
                p_lo[a], p_hi[a] = lo[a] - t, lo[a]
            self.parts[name].append(box_between(p_lo, p_hi, note=f'{WALL_DE[name]} t={t}'))

        # Seitenfenster
        if self.case.get('side_window'):
            side = 1 if str(self.case.get('window_side', '')).startswith('rechts') else -1
            name = WALLS[(0, side)]
            inset = 25
            c_lo = [lo[0] - 50, lo[1] + inset, lo[2] + inset]
            c_hi = [hi[0] + 50, hi[1] - inset, hi[2] - inset]
            if side < 0:
                c_lo[0], c_hi[0] = self.outer[0][0] - 1, lo[0] + 0.01
            else:
                c_lo[0], c_hi[0] = hi[0] - 0.01, self.outer[1][0] + 1
            self.part_cuts[name].append(box_between(c_lo, c_hi, note='Fensterausschnitt (Glas/Acryl separat, 4 mm)'))
            self.notes.append(f'Seitenfenster in {WALL_DE[name]}: Ausschnitt {f(c_hi[1]-c_lo[1])} x {f(c_hi[2]-c_lo[2])} mm, Scheibe ca. +20 mm Überlappung.')

    def build_frame(self):
        if self.style == 'panels':
            return
        lo, hi = self.inner
        s = self.strut
        o_lo, o_hi = self.outer
        for a in range(3):
            b, c = [i for i in range(3) if i != a]
            for sb in (-1, 1):
                for sc in (-1, 1):
                    p_lo, p_hi = [0] * 3, [0] * 3
                    p_lo[a], p_hi[a] = o_lo[a], o_hi[a]
                    for ax, sg in ((b, sb), (c, sc)):
                        if sg > 0:
                            p_lo[ax], p_hi[ax] = hi[ax], hi[ax] + s
                        else:
                            p_lo[ax], p_hi[ax] = lo[ax] - s, lo[ax]
                    self.parts['frame'].append(box_between(p_lo, p_hi, note=f'Profil {s}x{s} entlang {AXES[a].upper()}'))

    def cross_member(self, a, s, point, width):
        """Querstrebe in der Wandebene (a, s), die durch point läuft und an die Kantenprofile anbindet."""
        if self.style == 'panels':
            return
        b, c = [i for i in range(3) if i != a]
        span = lambda i: self.inner[1][i] - self.inner[0][i]
        along, across = (b, c) if span(b) <= span(c) else (c, b)
        p_lo, p_hi = [0] * 3, [0] * 3
        p_lo[along], p_hi[along] = self.inner[0][along] - self.strut / 2, self.inner[1][along] + self.strut / 2
        p_lo[across], p_hi[across] = point[across] - width / 2, point[across] + width / 2
        t = self.strut if self.style == 'frame' else self.strut - self.t_wall
        if s > 0:
            p_lo[a], p_hi[a] = self.inner[1][a], self.inner[1][a] + t
        else:
            p_lo[a], p_hi[a] = self.inner[0][a] - t, self.inner[0][a]
        key = (a, s, across, round(point[across] / max(width, 1)))
        if key in getattr(self, '_cm', set()):
            return
        self._cm = getattr(self, '_cm', set()) | {key}
        self.parts['frame'].append(box_between(p_lo, p_hi, note=f'Querstrebe {WALL_DE[WALLS[(a, s)]]}'))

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

        for h in holes:
            self.parts['tray'].append(cyl(add(h['position'], mul(n, 0.2)), n, sh - 0.2 + 0.5, self.boss_d - 1, note='Standoff'))
            self.cuts.append(cyl(add(h['position'], mul(n, -1)), n, sh + self.t_tray + 2, self.thread_d, note='Standoff-Gewinde'))
        self.bom['Mainboard-Standoff ' + ('Einpressmutter M3' if self.method == 'print' else '(PEM SO 6-32 / M3, 6.35 mm)')] += len(holes)
        self.bom['Schraube M3x5 / 6-32 (Mainboard)'] += len(holes)

        if not dom:
            u, v, w = basis_from_normal(n)
            c = add(center, mul(n, size[0] / 2 + sh + self.t_tray / 2))
            self.parts['tray'].append(Prim(f'multmatrix({mat(u, v, w, c)}) cube([{f(size[1] + 20)}, {f(size[2] + 20)}, {f(self.t_tray)}], center=true);',
                                           *obb_aabb(c, (u, v, w), [size[1] + 20, size[2] + 20, self.t_tray]), 'Tray (schräg)'))
            self.warnings.append(f'{comp["label"]}: Mainboard ist schräg ausgerichtet, Tray nur als Platte erzeugt, Anbindung manuell ergänzen.')
            return

        a, s = dom
        tray_lo = [self.inner[0][i] - self.offset / 2 for i in range(3)]
        tray_hi = [self.inner[1][i] + self.offset / 2 for i in range(3)]
        p0 = hp[a] + s * sh
        tray_lo[a], tray_hi[a] = sorted([p0, p0 + s * self.t_tray])
        self.parts['tray'].append(box_between(tray_lo, tray_hi, note=f'Mainboard-Tray t={self.t_tray}'))
        gap = (self.bound(a, s) - (p0 + s * self.t_tray)) * s
        self.mount_log.append(f'{comp["label"]}: Tray über volle Innenfläche, Kabelraum dahinter {f(gap)} mm.')

        # Kabeldurchführungen & CPU-Ausschnitt (nur durch die Tray-Ebene)
        ly, lz = ax['y'], ax['z']
        D, W = size[1], size[2]
        cut_c = lambda p: [p[i] if i != a else (tray_lo[a] + tray_hi[a]) / 2 for i in range(3)]
        cut_t = self.t_tray + 2
        def tray_cut(p, along_y, along_z, note):
            u = unit(ly)
            w_ = [0, 0, 0]; w_[a] = 1.0
            v = cross(w_, u)
            self.cuts.append(Prim(f'multmatrix({mat(u, v, w_, cut_c(p))}) cube([{f(along_y)}, {f(along_z)}, {f(cut_t)}], center=true);',
                                  *obb_aabb(cut_c(p), (u, v, w_), [along_y, along_z, cut_t]), note))
        for k in (-0.3, 0.0, 0.3):
            tray_cut(add(center, add(mul(ly, -(D / 2 + 18)), mul(lz, k * W))), 22, 60, 'Kabeldurchführung vorne')
        for k in (-0.25, 0.25):
            tray_cut(add(center, add(mul(lz, -(W / 2 + 18)), mul(ly, k * D))), 60, 22, 'Kabeldurchführung unten')
        socket = add(center, add(mul(ly, D / 2 - 95), mul(lz, W / 2 - 75)))
        tray_cut(socket, 110, 110, 'CPU-Backplate-Ausschnitt')
        self.notes.append('Tray: 5 Kabeldurchführungen + CPU-Backplate-Ausschnitt erzeugt (Positionen sind Richtwerte).')

    # --------------------------------------------------------------- generische Befestigung
    def other_aabbs(self, owner_id):
        out = []
        for c in self.solids:
            if c['id'] != owner_id:
                out.append((c['world']['aabb']['min'], c['world']['aabb']['max'], c['label']))
        return out

    def blocked(self, lo, hi, owner_id):
        for a_lo, a_hi, label in self.other_aabbs(owner_id):
            if aabb_overlap((lo, hi), (a_lo, a_hi)):
                return label
        return None

    def build_mount_group(self, comp, holes):
        n = holes[0]['normal']
        dom = dominant(n)
        role = holes[0]['role']
        structure_threaded = role in ('standoff', 'bracket_screw')
        hole_d = self.thread_d if structure_threaded else (holes[0].get('clearance_d') or self.clear_d)
        label = comp['label']
        for h in holes:
            self.bom[f'Schraube {h["thread"]} ({comp["type_label"]})'] += 1
        if structure_threaded:
            self.bom['Einpressmutter M3' if self.method == 'print' else 'Einpressmutter/Nietmutter M3'] += len(holes)

        if not dom:
            self.warnings.append(f'{label}: Befestigung mit schräger Normale {vec(n)}, nicht automatisch angebunden.')
            return
        a, s = dom
        hp = sum(h['position'][a] for h in holes) / len(holes)
        dist = (self.bound(a, s) - hp) * s
        through = self.offset + 2

        def cut_holes(length):
            for h in holes:
                self.cuts.append(cyl(add(h['position'], mul(n, -1.0)), n, length + 1.0, hole_d, note=f'Loch {h["thread"]}'))

        # 1) bündig an der Wand
        if dist <= 0.6:
            cut_holes(dist + through)
            for h in holes:
                self.cross_member(a, s, h['position'], self.boss_d + 4)
            self.mount_log.append(f'{label}: bündig an {WALL_DE[WALLS[(a, s)]]} ({len(holes)} Löcher).')
            return
        # 2) kurze Dome/Abstandshalter zur Wand
        if dist <= 30:
            for h in holes:
                self.parts[self.wall_part(a, s)].append(cyl(add(h['position'], mul(n, 0.3)), n, dist - 0.3 + 0.5, self.boss_d, note='Dom'))
                self.cross_member(a, s, h['position'], self.boss_d + 4)
            cut_holes(dist + through)
            self.mount_log.append(f'{label}: {len(holes)} Dome ({f(dist)} mm) an {WALL_DE[WALLS[(a, s)]]}.')
            return

        # 3) Halteplatte + Anbindung
        b, c = [i for i in range(3) if i != a]
        pad = self.boss_d / 2 + 3
        lo = [0.0] * 3
        hi = [0.0] * 3
        lo[b] = min(h['position'][b] for h in holes) - pad
        hi[b] = max(h['position'][b] for h in holes) + pad
        lo[c] = min(h['position'][c] for h in holes) - pad
        hi[c] = max(h['position'][c] for h in holes) + pad
        p_a0 = hp + s * 0.5
        lo[a], hi[a] = sorted([p_a0, p_a0 + s * self.t_plate])
        plate = (lo, hi)

        options = []
        # A) Streben entlang n bis zur Wand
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
        # B) Platte in der Ebene bis zur nächsten Wand verlängern
        for ax in (b, c):
            for sg in (-1, 1):
                e_lo, e_hi = lo[:], hi[:]
                edge = hi[ax] if sg > 0 else lo[ax]
                gap = (self.bound(ax, sg) - edge) * sg
                if gap <= 0.5:
                    # Platte reicht bereits bis an/in die Wand: auf Wandebene kürzen, keine Verlängerung nötig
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
            part = self.wall_part(a, s)
            self.parts[part].append(box_between(lo, hi, note=f'Halteplatte {label} (NICHT angebunden)'))
            self.warnings.append(f'{label}: Halteplatte konnte nicht kollisionsfrei angebunden werden (blockiert durch {blocker}). Manuell anbinden.')
        else:
            cost, kind, (wa, ws), boxes = min(options, key=lambda o: o[0])
            part = self.wall_part(wa, ws)
            self.parts[part].append(box_between(lo, hi, note=f'Halteplatte {label} t={self.t_plate}'))
            for q_lo, q_hi, endpoint in boxes:
                self.parts[part].append(box_between(q_lo, q_hi, note=f'{"Strebe" if kind == "brace" else "Verlängerung"} {label}'))
                if endpoint is not None:
                    self.cross_member(wa, ws, endpoint, bw + 4)
            if kind == 'extend':
                mid = [(lo[i] + hi[i]) / 2 for i in range(3)]
                self.cross_member(wa, ws, mid, (hi[a] - lo[a]) + 10)
            self.mount_log.append(f'{label}: Halteplatte, {"Streben" if kind == "brace" else "verlängert"} zu {WALL_DE[WALLS[(wa, ws)]]} ({f(cost)} mm).')
        cut_holes(self.t_plate + 2)

    # --------------------------------------------------------------- Öffnungen
    def build_openings(self):
        limit = self.opts.opening_reach
        grille = self.opts.grille
        for comp in self.comps:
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
                if o['shape'] == 'circle':
                    use_grille = grille and o['role'] in ('fan', 'psu_fan')
                    u, v, w = basis_from_normal(o['normal'])
                    if use_grille:
                        code = f'multmatrix({mat(u, v, w, start)}) grille_circle({f(o["diameter"])}, {f(length + 0.5)});'
                    else:
                        code = f'multmatrix({mat(u, v, w, start)}) cylinder(h={f(length + 0.5)}, d={f(o["diameter"])});'
                    c = add(start, mul(w, length / 2))
                    self.cuts.append(Prim(code, *obb_aabb(c, (u, v, w), [o['diameter'], o['diameter'], length]), f'Öffnung {o["role"]}'))
                else:
                    w = o['normal']
                    u = o['u']
                    v = cross(w, u)
                    c = add(start, mul(w, length / 2))
                    code = f'multmatrix({mat(u, v, w, c)}) cube([{f(o["width"])}, {f(o["height"])}, {f(length + 0.5)}], center=true);'
                    self.cuts.append(Prim(code, *obb_aabb(c, (u, v, w), [o['width'], o['height'], length]), f'Öffnung {o["role"]}'))
                    if o['role'] == 'expansion_slots':
                        self.notes.append(f'Slotblende: {o.get("slots", "?")} Slots ausgeschnitten, Slotblech-Schiene/Abdeckungen verfeinern.')

    # --------------------------------------------------------------- Füße
    def build_feet(self):
        h = self.case.get('feet_height_mm', 0) or 0
        if h <= 0:
            return
        lo, hi = self.outer
        part = 'frame' if self.style == 'frame' else 'wall_bottom'
        inset = 20
        for x in (lo[0] + inset, hi[0] - inset):
            for y in (lo[1] + inset, hi[1] - inset):
                self.parts[part].append(cyl([x, y, lo[2] - h], [0, 0, 1], h + 0.5, 24, note='Fuß'))
        self.bom['Gummifuß / Pad Ø20'] += 4

    # --------------------------------------------------------------- Ablauf
    def run(self):
        self.compute_interior()
        self.build_walls()
        self.build_frame()
        for comp in self.solids:
            if comp['type'] == 'motherboard':
                self.build_tray(comp)
            groups = defaultdict(list)
            for h in comp.get('mounting_holes', []):
                if comp['type'] == 'motherboard' and h['role'] == 'standoff':
                    continue
                d = dominant(h['normal'])
                groups[(d, h['role'], tuple(round(x, 2) for x in h['normal']))].append(h)
            for hs in groups.values():
                self.build_mount_group(comp, hs)
        self.build_openings()
        self.build_feet()
        for c in self.spec['derived'].get('collisions', []):
            if c['severity'] == 'error':
                self.warnings.insert(0, f'KOLLISION aus dem Editor: {c["a"]} <-> {c["b"]} ({c["kind"]}, {c["depth_mm"]} mm). Erst im Editor beheben!')
        bed = self.mfg.get('bed_size')
        if self.method == 'print' and bed:
            for name, prims in self.parts.items():
                lo, hi = self.part_bounds(prims)
                dims = sorted([hi[i] - lo[i] for i in range(3)], reverse=True)
                bed_s = sorted(bed, reverse=True)
                if any(dims[i] > bed_s[i] for i in range(3)):
                    self.warnings.append(f'Teil "{name}" ({" x ".join(f(d) for d in dims)} mm) passt nicht aufs Druckbett {bed[0]} mm: teilen (Schwalbenschwanz/Überlappung + Schrauben).')
        return self

    @staticmethod
    def part_bounds(prims):
        lo = [min(p.lo[i] for p in prims) for i in range(3)]
        hi = [max(p.hi[i] for p in prims) for i in range(3)]
        return lo, hi

    # --------------------------------------------------------------- Ausgabe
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
        ext[2] += self.case.get('feet_height_mm', 0) or 0
        L.append(f'// {name}: Gerüst generiert von generate_skeleton.py aus pc-case-spec v{self.spec.get("version")}')
        L.append(f'// Fertigung: {self.mfg["material"]} ({"3D-Druck" if self.method == "print" else "Blech"}), Bauweise: {self.style}')
        L.append(f'// Außenmaße ca. {f(ext[0])} x {f(ext[1])} x {f(ext[2])} mm (B x T x H)')
        L.append('// Koordinaten: X Breite (links->rechts), Y Tiefe (vorne->hinten), Z Höhe. Einheit mm.')
        L.append('//')
        L.append('// Einzelteil exportieren:  openscad -D \'PART="wall_front"\' -o wall_front.stl <datei>.scad')
        L.append('// Teile: ' + ', '.join(['all'] + sorted(self.parts)))
        L.append('')
        L.append('/* [Ansicht] */')
        L.append('PART = "all"; // ' + str(['all'] + sorted(self.parts)).replace("'", '"'))
        L.append('SHOW_COMPONENTS = true;')
        L.append('EXPLODE = 0; // [0:5:150]')
        L.append('')
        L.append('/* [Fertigung, berechnet] */')
        L.append(f'WALL = {f(self.t_wall)};      // Wand/Chassis')
        L.append(f'SIDE_PANEL = {f(self.t_side)}; // Seitenwände')
        L.append(f'TRAY = {f(self.t_tray)};      // Mainboard-Tray')
        L.append(f'STRUT = {f(self.strut)};     // Rahmenprofil')
        L.append(f'BOSS_D = {f(self.boss_d)};    // Schraubdom')
        L.append(f'THREAD_D = {f(self.thread_d)};  // Bohrung für Einpressmutter/-bolzen')
        L.append(f'CLEAR_D = {f(self.clear_d)};   // Durchgangsloch M3')
        L.append('GRILLE_HOLE = 5;   // Lüftungsraster Lochdurchmesser')
        L.append('GRILLE_PITCH = 6.5;')
        L.append('$fn = 40;')
        L.append('')
        L.append('// ---------------------------------------------------------------- Hilfsmodule')
        L.append('// Lüftungsraster: 2D-Muster, einmal extrudiert (schnell in CSG und Render)')
        L.append('module grille_circle(d, h) {')
        L.append('  linear_extrude(height = h) intersection() {')
        L.append('    circle(d = d);')
        L.append('    n = ceil(d / GRILLE_PITCH / 2) + 1;')
        L.append('    for (i = [-n:n], j = [-n:n])')
        L.append('      translate([i * GRILLE_PITCH + (abs(j) % 2) * GRILLE_PITCH / 2, j * GRILLE_PITCH * 0.866])')
        L.append('        circle(d = GRILLE_HOLE, $fn = 6);')
        L.append('  }')
        L.append('}')
        L.append('')
        # Explosionsrichtung pro Teil
        expl = {'wall_left': [-1, 0, 0], 'wall_right': [1, 0, 0], 'wall_front': [0, -1, 0], 'wall_back': [0, 1, 0],
                'wall_bottom': [0, 0, -1], 'wall_top': [0, 0, 1], 'tray': [0.4, 0, 0], 'frame': [0, 0, 0]}
        for pname in sorted(self.parts):
            L.append(f'// {WALL_DE.get(pname, pname)}')
            L.append(f'module {pname}_raw() {{')
            L.append('  union() {')
            for p in self.parts[pname]:
                L.append(f'    {p.code}' + (f'  // {p.note}' if p.note else ''))
            L.append('  }')
            L.append('}')
            # nur Ausschnitte/Volumen, die dieses Teil wirklich berühren (hält den CSG-Baum klein)
            plo, phi = self.part_bounds(self.parts[pname])
            touches = lambda q: aabb_overlap((plo, phi), (q.lo, q.hi), tol=-0.5)
            cuts = [q for q in self.cuts if touches(q)] + self.part_cuts.get(pname, [])
            vols = [q for q in self.volumes if touches(q)]
            L.append(f'module {pname}() {{')
            L.append('  difference() {')
            L.append(f'    {pname}_raw();')
            for q in cuts:
                L.append(f'    {q.code}' + (f'  // {q.note}' if q.note else ''))
            if vols:
                L.append('    // Komponentenvolumen (+0.2 mm)')
            for q in vols:
                L.append(f'    {q.code}  // {q.note}')
            L.append('  }')
            L.append('}')
            L.append('')
        L.append('// Komponenten als Geisterbild (nur Vorschau)')
        L.append('module components() {')
        colors = {'motherboard': 'green', 'gpu': 'dimgray', 'psu': 'black', 'cooler': 'silver', 'fan': 'lightsteelblue',
                  'radiator': 'darkslategray', 'drive35': 'slategray', 'drive25': 'lightslategray', 'frontio': 'saddlebrown',
                  'custom': 'peru', 'keepout': 'orange'}
        for c in self.comps:
            w = c['world']
            axes = (w['axes']['x'], w['axes']['y'], w['axes']['z'])
            L.append(f'  color("{colors.get(c["type"], "gray")}", 0.5) ' + box(w['center'], w['size'], axes).code + f'  // {c["label"]}')
        L.append('}')
        L.append('')
        L.append('module assembly() {')
        for pname in sorted(self.parts):
            L.append(f'  translate(EXPLODE * {vec(expl.get(pname, [0, 0, 0]))}) {pname}();')
        L.append('}')
        L.append('')
        L.append('if (PART == "all") {')
        L.append('  assembly();')
        L.append('  if (SHOW_COMPONENTS) %components();')
        L.append('}')
        for pname in sorted(self.parts):
            L.append(f'if (PART == "{pname}") {pname}();')
        return '\n'.join(L) + '\n'

    def report(self):
        lo, hi = self.outer
        feet = self.case.get('feet_height_mm', 0) or 0
        ext = [hi[i] - lo[i] for i in range(3)]
        ext[2] += feet
        parts = {}
        for name, prims in sorted(self.parts.items()):
            plo, phi = self.part_bounds(prims)
            parts[name] = {'label': WALL_DE.get(name, name), 'bbox_mm': [round(phi[i] - plo[i], 1) for i in range(3)], 'primitives': len(prims)}
        data = {
            'case': self.case.get('name'),
            'style': self.style,
            'method': self.method,
            'material': self.mfg['material'],
            'exterior_size_mm': [round(x, 1) for x in ext],
            'volume_l': round(ext[0] * ext[1] * ext[2] / 1e6, 2),
            'interior_aabb': {'min': [round(x, 2) for x in self.inner[0]], 'max': [round(x, 2) for x in self.inner[1]]},
            'snapped_walls': [{'wall': WALL_DE[w], 'component': c} for w, c in self.snapped],
            'thickness_mm': {'wall': self.t_wall, 'side_panel': self.t_side, 'tray': self.t_tray, 'strut': self.strut, 'plate': self.t_plate},
            'parts': parts,
            'mounts': self.mount_log,
            'bom': dict(sorted(self.bom.items())),
            'notes': self.notes,
            'warnings': self.warnings,
        }
        md = [f'# Gerüst-Bericht: {data["case"]}', '',
              f'- Bauweise: **{self.style}**, Fertigung: **{"3D-Druck" if self.method == "print" else "Blech"}** ({data["material"]})',
              f'- Außenmaße: **{" x ".join(f(x) for x in data["exterior_size_mm"])} mm** (B x T x H), Volumen **{data["volume_l"]} l**',
              f'- Stärken: Wand {self.t_wall} mm, Seitenwand {self.t_side} mm, Tray {self.t_tray} mm, Profil {self.strut} mm, Halteplatten {self.t_plate} mm', '']
        if self.snapped:
            md.append('**Bündig herangezogene Wände:** ' + ', '.join(f'{WALL_DE[w]} → {c}' for w, c in self.snapped))
            md.append('')
        md += ['## Teile', '', '| Teil | Hüllmaße (mm) | Elemente |', '|---|---|---|']
        md += [f'| `{k}` ({v["label"]}) | {" x ".join(f(x) for x in v["bbox_mm"])} | {v["primitives"]} |' for k, v in parts.items()]
        md += ['', '## Befestigungen', ''] + [f'- {m}' for m in self.mount_log]
        md += ['', '## Stückliste (Verbindungselemente)', '', '| Teil | Anzahl |', '|---|---|']
        md += [f'| {k} | {v} |' for k, v in data['bom'].items()]
        if self.notes:
            md += ['', '## Hinweise', ''] + [f'- {n}' for n in self.notes]
        md += ['', '## Warnungen', ''] + ([f'- ⚠ {w}' for w in self.warnings] or ['- keine'])
        return data, '\n'.join(md) + '\n'


# ----------------------------------------------------------------------------- CLI

def main(argv=None):
    ap = argparse.ArgumentParser(description='pc-case-spec JSON -> OpenSCAD-Gerüst')
    ap.add_argument('spec', type=Path)
    ap.add_argument('-o', '--out', type=Path, default=Path('out'))
    ap.add_argument('--no-snap', dest='snap_walls', action='store_false', help='Wände nicht an angeschraubte Komponenten heranziehen')
    ap.add_argument('--no-grille', dest='grille', action='store_false', help='Lüfteröffnungen als volle Kreise statt Lochraster')
    ap.add_argument('--opening-reach', type=float, default=40.0, help='max. Abstand Öffnung->Wand für Ausschnitt (mm)')
    ap.add_argument('--render', action='store_true', help='mit openscad STL je Teil + PNG-Vorschau erzeugen')
    opts = ap.parse_args(argv)

    spec = json.loads(opts.spec.read_text(encoding='utf-8'))
    if spec.get('format') != 'pc-case-spec':
        sys.exit('Fehler: keine pc-case-spec Datei (format != "pc-case-spec")')
    if spec.get('version', 0) > 1:
        print('Warnung: neuere Spec-Version, Generator kennt v1', file=sys.stderr)

    gen = Generator(spec, opts).run()
    opts.out.mkdir(parents=True, exist_ok=True)
    stem = opts.spec.name.replace('.pccase.json', '').replace('.json', '')
    scad_path = opts.out / f'{stem}.scad'
    scad_path.write_text(gen.scad(), encoding='utf-8')
    data, md = gen.report()
    (opts.out / f'{stem}.report.json').write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding='utf-8')
    (opts.out / f'{stem}.report.md').write_text(md, encoding='utf-8')
    print(f'OK: {scad_path}')
    print(f'    Außenmaße {" x ".join(f(x) for x in data["exterior_size_mm"])} mm, {len(data["parts"])} Teile, {len(data["warnings"])} Warnungen')
    for w in data['warnings']:
        print(f'    ⚠ {w}')

    if opts.render:
        exe = shutil.which('openscad')
        if not exe:
            print('openscad nicht gefunden, Rendern übersprungen (https://openscad.org).')
            return
        subprocess.run([exe, '-o', str(opts.out / f'{stem}.png'), '--autocenter', '--viewall', '--imgsize=1600,1200', str(scad_path)], check=False)
        for part in data['parts']:
            subprocess.run([exe, '-D', f'PART="{part}"', '-o', str(opts.out / f'{stem}.{part}.stl'), str(scad_path)], check=False)


if __name__ == '__main__':
    main()
