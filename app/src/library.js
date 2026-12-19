// Komponentenbibliothek.
// Alle Maße in mm. Jede Komponente hat ein lokales Koordinatensystem mit Ursprung in der Mitte
// ihrer Hüllbox. Die Standard-Ausrichtung entspricht einem klassischen ATX-Tower:
//   X = Breite  (links → rechts, von vorne gesehen)
//   Y = Tiefe   (vorne → hinten)
//   Z = Höhe    (unten → oben)
// Das Mainboard steht also senkrecht an der rechten Seite (Bauteilseite zeigt nach -X, zum Fenster).
//
// Lochnormalen ("n") zeigen immer von der Komponente WEG, hin zur Struktur, an die sie geschraubt wird.
// Öffnungen ("openings") sind Stellen, an denen die angrenzende Gehäusewand einen Ausschnitt braucht.
// Keepouts sind Freiräume: hard = darf nichts rein, soft = Warnung (z. B. Luftstrom, Kabel).
//
// HINWEIS: Lochbilder sind Richtwerte nach den gängigen Standards (ATX, SFX, SFF-8301 …).
// Vor der Fertigung mit Datenblatt prüfen. Löcher können im Editor pro Komponente überschrieben werden.

export const SLOT_PITCH = 20.32; // Abstand der Erweiterungsslots (0.8")
export const MB_STANDOFF = 6.35; // Standard-Abstandshalterhöhe (0.25")

// Lochpositionen (u = entlang der Rückkante ab der I/O-Oberkante, v = ab der Rückkante Richtung Front)
const MB_FORMS = {
  'ATX': {
    w: 305, d: 244, slots: 7,
    holes: [[6.35, 10.16], [163.83, 33.02], [288.29, 10.16],
            [6.35, 165.10], [163.83, 165.10], [288.29, 165.10],
            [6.35, 237.49], [163.83, 237.49], [288.29, 237.49]],
  },
  'Micro-ATX': {
    w: 244, d: 244, slots: 4,
    holes: [[6.35, 10.16], [163.83, 33.02], [209.55, 10.16],
            [6.35, 165.10], [163.83, 165.10], [209.55, 165.10],
            [6.35, 237.49], [163.83, 237.49], [209.55, 237.49]],
  },
  'Mini-ITX': {
    w: 170, d: 170, slots: 1,
    holes: [[6.35, 10.16], [163.83, 33.02], [6.35, 165.10], [163.83, 165.10]],
  },
  'Mini-DTX': {
    w: 203, d: 170, slots: 2,
    holes: [[6.35, 10.16], [163.83, 33.02], [6.35, 165.10], [163.83, 165.10]],
  },
  'E-ATX': {
    w: 305, d: 330, slots: 7,
    holes: [[6.35, 10.16], [163.83, 33.02], [288.29, 10.16],
            [6.35, 165.10], [163.83, 165.10], [288.29, 165.10],
            [6.35, 237.49], [163.83, 237.49], [288.29, 237.49]],
  },
};

const FAN_HOLE_SPACING = { 40: 32, 60: 50, 80: 71.5, 92: 82.5, 120: 105, 140: 124.5, 200: 154 };

const PSU_FORMS = {
  'ATX':   { w: 150, h: 86, d: 140, holes: [[-69, 37], [69, 37], [69, -27], [-45, -37]] },
  'SFX':   { w: 125, h: 63.5, d: 100, holes: [[-53.5, 25.75], [53.5, 25.75], [53.5, -25.75], [-41.5, -25.75]] },
  'SFX-L': { w: 125, h: 63.5, d: 130, holes: [[-53.5, 25.75], [53.5, 25.75], [53.5, -25.75], [-41.5, -25.75]] },
  'TFX':   { w: 85, h: 64, d: 175, holes: [[-36, 25], [36, 25], [36, -25], [-36, -25]] },
};

const GPU_PRESETS = {
  'Benutzerdefiniert': null,
  'RTX 4090 Founders (304×137×61)': { length: 304, height: 137, thickness: 61, mass: 2.2, tdp: 450 },
  'RTX 4070 Founders (244×112×40)': { length: 244, height: 112, thickness: 40, mass: 1.0, tdp: 200 },
  'RX 7900 XTX Referenz (287×123×51)': { length: 287, height: 123, thickness: 51, mass: 1.6, tdp: 355 },
  'Low-Profile 2-Slot (168×69×38)': { length: 168, height: 69, thickness: 38, mass: 0.4, tdp: 75 },
  'Typische 3-Slot Custom (330×140×65)': { length: 330, height: 140, thickness: 65, mass: 2.0, tdp: 350 },
};

const COOLER_PRESETS = {
  'Benutzerdefiniert': null,
  'Tower-Kühler 158 mm': { height: 158, width: 125, depth: 140 },
  'Tower-Kühler 165 mm (Dual)': { height: 165, width: 150, depth: 160 },
  'Top-Flow 70 mm': { height: 70, width: 120, depth: 120 },
  'Low-Profile 47 mm': { height: 47, width: 95, depth: 95 },
  'AIO-Pumpe': { height: 50, width: 72, depth: 72 },
};

// ---------- kleine Helfer ----------
const r2 = (v) => Math.round(v * 100) / 100;
const hole = (p, n, thread, role, extra = {}) => ({ p: p.map(r2), n, thread, role, ...extra });

// ---------- Definitionen ----------
export const LIBRARY = {
  motherboard: {
    label: 'Mainboard', category: 'Kern', color: 0x2e7d32,
    params: {
      formFactor: { label: 'Formfaktor', type: 'select', options: Object.keys(MB_FORMS), default: 'ATX' },
      componentHeight: { label: 'Bauteilhöhe (VRM/RAM)', type: 'number', unit: 'mm', min: 10, max: 60, step: 1, default: 35 },
      mass: { label: 'Masse', type: 'number', unit: 'kg', min: 0.1, max: 3, step: 0.1, default: 0.8 },
    },
    build(p) {
      const f = MB_FORMS[p.formFactor] || MB_FORMS.ATX;
      const t = 1.6;
      const { w: W, d: D } = f;
      // lokale Box: X = Dicke (PCB), Y = Tiefe, Z = Höhe
      const holes = f.holes.map(([u, v]) => hole([t / 2, D / 2 - v, W / 2 - u], [1, 0, 0], '6-32 UNC / M3', 'standoff',
        { standoff_height: MB_STANDOFF, clearance_d: 3.5 }));
      const ioCenterZ = W / 2 - (8 + 158.75 / 2);
      const slotTop = W - 12.5 - (f.slots - 1) * SLOT_PITCH + SLOT_PITCH / 2; // in u
      const slotsH = f.slots * SLOT_PITCH;
      return {
        size: [t, D, W],
        mass: p.mass, heat: 60,
        holes,
        openings: [
          { shape: 'rect', role: 'io_shield', center: [-t / 2 - 20, D / 2, ioCenterZ], n: [0, 1, 0], u: [1, 0, 0], width: 44.45, height: 158.75 },
          { shape: 'rect', role: 'expansion_slots', center: [-t / 2 - 67.5, D / 2, W / 2 - slotTop - slotsH / 2], n: [0, 1, 0], u: [1, 0, 0], width: 115, height: slotsH,
            slots: f.slots, slot_pitch: SLOT_PITCH },
        ],
        keepouts: [
          { role: 'mainboard_components', hard: false, center: [-t / 2 - p.componentHeight / 2, 0, 0], size: [p.componentHeight, D, W] },
        ],
        details: [
          { kind: 'box', center: [-t / 2 - 3.5, D / 2 - 95, W / 2 - 75], size: [7, 45, 45], color: 0xb0b0b0 }, // Sockel
          { kind: 'box', center: [-t / 2 - 13, D / 2 - 12, ioCenterZ], size: [24, 22, 150], color: 0x555555 }, // I/O-Block
          { kind: 'box', center: [-t / 2 - 15, D / 2 - 150, W / 2 - 75], size: [30, 30, 135], color: 0x263238 }, // RAM
        ],
        info: { slots: f.slots, board_w: W, board_d: D },
      };
    },
  },

  gpu: {
    label: 'Grafikkarte', category: 'Kern', color: 0x37474f,
    presets: GPU_PRESETS,
    params: {
      preset: { label: 'Vorlage', type: 'select', options: Object.keys(GPU_PRESETS), default: 'Benutzerdefiniert' },
      length: { label: 'Länge', type: 'number', unit: 'mm', min: 100, max: 400, step: 1, default: 300 },
      height: { label: 'Höhe (ab Slot)', type: 'number', unit: 'mm', min: 60, max: 180, step: 1, default: 125 },
      thickness: { label: 'Dicke', type: 'number', unit: 'mm', min: 15, max: 90, step: 1, default: 55 },
      mass: { label: 'Masse', type: 'number', unit: 'kg', min: 0.1, max: 4, step: 0.1, default: 1.5 },
      tdp: { label: 'TDP', type: 'number', unit: 'W', min: 0, max: 700, step: 5, default: 300 },
    },
    build(p) {
      const H = p.height, L = p.length, T = p.thickness;
      const slots = Math.max(1, Math.ceil(T / SLOT_PITCH));
      const holes = [];
      for (let i = 0; i < slots; i++) {
        // Slotblech-Lasche: liegt innen an der Slot-Schiene der Rückwand, Schraube läuft in +X
        holes.push(hole([H / 2 - 114, L / 2 - 4, T / 2 - SLOT_PITCH / 2 - i * SLOT_PITCH], [1, 0, 0], 'M3 / 6-32', 'bracket_screw', { clearance_d: 3.5 }));
      }
      const fans = L > 250 ? 3 : 2;
      const details = [{ kind: 'box', center: [-2, L / 2 + 0.8, 0], size: [H - 6, 1.6, slots * SLOT_PITCH], color: 0xb0bec5 }];
      for (let i = 0; i < fans; i++) {
        const y = -L / 2 + (L / fans) * (i + 0.5);
        details.push({ kind: 'cyl', center: [0, y, -T / 2 - 0.5], axis: [0, 0, 1], d: Math.min(H - 10, L / fans - 8), h: 1, color: 0x90a4ae });
      }
      return {
        size: [H, L, T], mass: p.mass, heat: p.tdp,
        holes,
        openings: [],
        keepouts: [
          { role: 'gpu_intake_air', hard: false, center: [0, 0, -T / 2 - 10], size: [H, L, 20] },
          { role: 'gpu_power_connector', hard: false, center: [-H / 2 - 17.5, 0, 0], size: [35, 70, T] },
        ],
        airflow: [{ p: [0, 0, -T / 2], dir: [0, 0, 1], kind: 'intake' }],
        details,
        info: { slots_used: slots },
      };
    },
  },

  psu: {
    label: 'Netzteil', category: 'Kern', color: 0x212121,
    params: {
      formFactor: { label: 'Formfaktor', type: 'select', options: Object.keys(PSU_FORMS), default: 'ATX' },
      depth: { label: 'Tiefe', type: 'number', unit: 'mm', min: 90, max: 220, step: 1, default: 160 },
      fanSide: { label: 'Lüfter', type: 'select', options: ['unten', 'oben', 'keiner'], default: 'unten' },
      mass: { label: 'Masse', type: 'number', unit: 'kg', min: 0.3, max: 4, step: 0.1, default: 2.0 },
    },
    build(p) {
      const f = PSU_FORMS[p.formFactor] || PSU_FORMS.ATX;
      const W = f.w, H = f.h, D = p.depth;
      const holes = f.holes.map(([a, b]) => hole([a, D / 2, b], [0, 1, 0], '6-32 UNC', 'screw', { clearance_d: 3.8 }));
      const openings = [{ shape: 'rect', role: 'psu_rear', center: [0, D / 2, 0], n: [0, 1, 0], u: [1, 0, 0], width: W - 18, height: H - 12 }];
      const airflow = [];
      const details = [];
      if (p.fanSide !== 'keiner') {
        const s = p.fanSide === 'unten' ? -1 : 1;
        const d = Math.min(W - 10, D - 10, 135);
        openings.push({ shape: 'circle', role: 'psu_fan', center: [0, 0, s * H / 2], n: [0, 0, s], diameter: d });
        airflow.push({ p: [0, 0, s * H / 2], dir: [0, 0, -s], kind: 'intake' });
        details.push({ kind: 'cyl', center: [0, 0, s * (H / 2 + 0.5)], axis: [0, 0, 1], d, h: 1, color: 0x616161 });
      }
      return { size: [W, D, H], mass: p.mass, heat: 60, holes, openings, keepouts: [
        { role: 'psu_cables', hard: false, center: [0, -D / 2 - 20, 0], size: [W, 40, H] },
      ], airflow, details };
    },
  },

  cooler: {
    label: 'CPU-Kühler', category: 'Kern', color: 0x78909c,
    presets: COOLER_PRESETS,
    params: {
      preset: { label: 'Vorlage', type: 'select', options: Object.keys(COOLER_PRESETS), default: 'Benutzerdefiniert' },
      height: { label: 'Höhe (ab Board)', type: 'number', unit: 'mm', min: 20, max: 200, step: 1, default: 158 },
      width: { label: 'Breite', type: 'number', unit: 'mm', min: 40, max: 200, step: 1, default: 125 },
      depth: { label: 'Tiefe', type: 'number', unit: 'mm', min: 40, max: 200, step: 1, default: 140 },
      mass: { label: 'Masse', type: 'number', unit: 'kg', min: 0.1, max: 2.5, step: 0.1, default: 1.0 },
    },
    build(p) {
      return {
        size: [p.height, p.depth, p.width], mass: p.mass, heat: 0, holes: [], openings: [],
        keepouts: [], airflow: [{ p: [0, -p.depth / 2, 0], dir: [0, 1, 0], kind: 'through' }], details: [],
      };
    },
  },

  fan: {
    label: 'Lüfter', category: 'Kühlung', color: 0x455a64,
    params: {
      size: { label: 'Größe', type: 'select', options: ['40', '60', '80', '92', '120', '140', '200'], default: '120' },
      thickness: { label: 'Dicke', type: 'number', unit: 'mm', min: 10, max: 38, step: 1, default: 25 },
      mountSide: { label: 'Montageseite', type: 'select', options: ['vorne (-Y)', 'hinten (+Y)'], default: 'vorne (-Y)' },
      airflow: { label: 'Luftrichtung', type: 'select', options: ['nach +Y', 'nach -Y'], default: 'nach +Y' },
    },
    build(p) {
      const S = Number(p.size), t = p.thickness, h = FAN_HOLE_SPACING[S] / 2;
      const s = p.mountSide.startsWith('vorne') ? -1 : 1;
      const holes = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([a, b]) =>
        hole([a, s * t / 2, b], [0, s, 0], S >= 120 ? 'Lüfterschraube / M4' : 'Lüfterschraube / M3', 'screw', { clearance_d: S >= 120 ? 4.4 : 3.4 }));
      const dir = p.airflow === 'nach +Y' ? 1 : -1;
      return {
        size: [S, t, S], mass: S >= 140 ? 0.18 : 0.13, heat: 2, holes,
        openings: [{ shape: 'circle', role: 'fan', center: [0, s * t / 2, 0], n: [0, s, 0], diameter: S - 4 }],
        keepouts: [], airflow: [{ p: [0, -dir * t / 2, 0], dir: [0, dir, 0], kind: 'fan' }],
        details: [{ kind: 'cyl', center: [0, 0, 0], axis: [0, 1, 0], d: S - 6, h: t + 0.4, color: 0x90a4ae, opacity: 0.55 }],
      };
    },
  },

  radiator: {
    label: 'Radiator', category: 'Kühlung', color: 0x263238,
    params: {
      fanSize: { label: 'Lüftergröße', type: 'select', options: ['120', '140'], default: '120' },
      fans: { label: 'Anzahl Lüfter', type: 'number', min: 1, max: 4, step: 1, default: 3 },
      thickness: { label: 'Dicke Radiator', type: 'number', unit: 'mm', min: 20, max: 65, step: 1, default: 27 },
      withFans: { label: 'inkl. Lüfter (25 mm)', type: 'boolean', default: true },
      mountSide: { label: 'Montageseite', type: 'select', options: ['vorne (-Y)', 'hinten (+Y)'], default: 'vorne (-Y)' },
    },
    build(p) {
      const S = Number(p.fanSize), n = Math.round(p.fans), h = FAN_HOLE_SPACING[S] / 2;
      const t = p.thickness + (p.withFans ? 25 : 0);
      const W = S + 5, L = n * S + 37;
      const s = p.mountSide.startsWith('vorne') ? -1 : 1;
      const holes = [], openings = [];
      for (let i = 0; i < n; i++) {
        const z = (i - (n - 1) / 2) * S;
        for (const [a, b] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
          holes.push(hole([a, s * t / 2, z + b], [0, s, 0], 'UNC 6-32 / M3', 'screw', { clearance_d: 3.8 }));
        }
        openings.push({ shape: 'circle', role: 'fan', center: [0, s * t / 2, z], n: [0, s, 0], diameter: S - 4 });
      }
      return {
        size: [W, t, L], mass: 0.35 * n + 0.15, heat: 0, holes, openings,
        keepouts: [{ role: 'radiator_hoses', hard: false, center: [0, 0, L / 2 + 25], size: [W, t, 50] }],
        airflow: [{ p: [0, -t / 2, 0], dir: [0, 1, 0], kind: 'through' }], details: [],
      };
    },
  },

  drive35: {
    label: 'HDD 3,5"', category: 'Laufwerke', color: 0x607d8b,
    params: { mass: { label: 'Masse', type: 'number', unit: 'kg', min: 0.3, max: 1.2, step: 0.05, default: 0.7 } },
    build(p) {
      const W = 101.6, L = 147, H = 26.1;
      const holes = [];
      for (const y of [41.28, 117.48]) for (const x of [-47.625, 47.625]) {
        holes.push(hole([x, -L / 2 + y, -H / 2], [0, 0, -1], '6-32 UNC', 'screw', { clearance_d: 3.8 }));
      }
      return { size: [W, L, H], mass: p.mass, heat: 8, holes, openings: [], keepouts: [
        { role: 'drive_connectors', hard: false, center: [0, L / 2 + 15, 0], size: [W, 30, H] },
      ], details: [] };
    },
  },

  drive25: {
    label: 'SSD 2,5"', category: 'Laufwerke', color: 0x90a4ae,
    params: { height: { label: 'Höhe', type: 'select', options: ['7', '9.5', '15'], default: '7' } },
    build(p) {
      const W = 69.85, L = 100, H = Number(p.height);
      const holes = [];
      for (const y of [14, 90.6]) for (const x of [-30.86, 30.86]) {
        holes.push(hole([x, -L / 2 + y, -H / 2], [0, 0, -1], 'M3', 'screw', { clearance_d: 3.4 }));
      }
      return { size: [W, L, H], mass: 0.08, heat: 3, holes, openings: [], keepouts: [
        { role: 'drive_connectors', hard: false, center: [0, L / 2 + 12, 0], size: [W, 24, H] },
      ], details: [] };
    },
  },

  frontio: {
    label: 'Front-I/O', category: 'Sonstiges', color: 0x5d4037,
    params: {
      width: { label: 'Breite', type: 'number', unit: 'mm', min: 20, max: 200, step: 1, default: 90 },
      height: { label: 'Höhe', type: 'number', unit: 'mm', min: 10, max: 80, step: 1, default: 25 },
      depth: { label: 'Tiefe', type: 'number', unit: 'mm', min: 10, max: 80, step: 1, default: 30 },
      ports: { label: 'Anschlüsse', type: 'text', default: '1×USB-C, 2×USB-A, Audio, Power' },
    },
    build(p) {
      return {
        size: [p.width, p.depth, p.height], mass: 0.1, heat: 0,
        holes: [[-1, -1], [1, -1]].map(([a]) => hole([a * (p.width / 2 + 5), -p.depth / 2, 0], [0, -1, 0], 'M3', 'screw', { clearance_d: 3.4 })),
        openings: [{ shape: 'rect', role: 'front_io', center: [0, -p.depth / 2, 0], n: [0, -1, 0], u: [1, 0, 0], width: p.width - 4, height: p.height - 4 }],
        keepouts: [{ role: 'front_io_cables', hard: false, center: [0, p.depth / 2 + 20, 0], size: [p.width, 40, p.height] }],
        details: [],
      };
    },
  },

  custom: {
    label: 'Eigene Box', category: 'Sonstiges', color: 0x8d6e63,
    params: {
      name: { label: 'Bezeichnung', type: 'text', default: 'Bauteil' },
      width: { label: 'Breite (X)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      depth: { label: 'Tiefe (Y)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      height: { label: 'Höhe (Z)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 50 },
      mass: { label: 'Masse', type: 'number', unit: 'kg', min: 0, max: 10, step: 0.05, default: 0.3 },
      openingFace: { label: 'Wandausschnitt', type: 'select', options: ['keiner', '-X', '+X', '-Y', '+Y', '-Z', '+Z'], default: 'keiner' },
      mountFace: { label: 'Befestigung (4 Löcher)', type: 'select', options: ['keine', '-X', '+X', '-Y', '+Y', '-Z', '+Z'], default: 'keine' },
    },
    build(p) {
      const size = [p.width, p.depth, p.height];
      const faceInfo = (f) => {
        const axis = 'XYZ'.indexOf(f[1]); const s = f[0] === '-' ? -1 : 1;
        const n = [0, 0, 0]; n[axis] = s;
        const c = [0, 0, 0]; c[axis] = s * size[axis] / 2;
        const others = [0, 1, 2].filter((i) => i !== axis);
        return { axis, s, n, c, others };
      };
      const openings = [], holes = [];
      if (p.openingFace !== 'keiner') {
        const f = faceInfo(p.openingFace);
        const u = [0, 0, 0]; u[f.others[0]] = 1;
        openings.push({ shape: 'rect', role: 'custom', center: f.c, n: f.n, u, width: size[f.others[0]] - 4, height: size[f.others[1]] - 4 });
      }
      if (p.mountFace !== 'keine') {
        const f = faceInfo(p.mountFace);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const q = [...f.c];
          q[f.others[0]] = a * (size[f.others[0]] / 2 - 6);
          q[f.others[1]] = b * (size[f.others[1]] / 2 - 6);
          holes.push(hole(q, f.n, 'M3', 'screw', { clearance_d: 3.4 }));
        }
      }
      return { size, mass: p.mass, heat: 0, holes, openings, keepouts: [], details: [] };
    },
  },

  keepout: {
    label: 'Freiraum (Keepout)', category: 'Sonstiges', color: 0xff9800, isKeepout: true,
    params: {
      purpose: { label: 'Zweck', type: 'select', options: ['Kabelmanagement', 'Luftstrom', 'Wartungszugang', 'Sonstiges'], default: 'Kabelmanagement' },
      width: { label: 'Breite (X)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      depth: { label: 'Tiefe (Y)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      height: { label: 'Höhe (Z)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      hard: { label: 'harter Freiraum (Fehler bei Überlappung)', type: 'boolean', default: true },
    },
    build(p) {
      return { size: [p.width, p.depth, p.height], mass: 0, heat: 0, holes: [], openings: [], keepouts: [], details: [] };
    },
  },
};

export function defaultParams(type) {
  const def = LIBRARY[type];
  const out = {};
  for (const [k, s] of Object.entries(def.params)) out[k] = s.default;
  return out;
}

export function buildComponent(comp) {
  const def = LIBRARY[comp.type];
  const params = { ...defaultParams(comp.type), ...comp.params };
  const built = def.build(params);
  // Benutzerdefinierte Löcher überschreiben die Standardlöcher
  if (Array.isArray(comp.customHoles)) built.holes = comp.customHoles;
  return built;
}

export function applyPreset(comp) {
  const def = LIBRARY[comp.type];
  if (!def.presets) return;
  const preset = def.presets[comp.params.preset];
  if (preset) Object.assign(comp.params, preset);
}
