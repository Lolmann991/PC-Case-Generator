// Komponentenbibliothek.
// Alle Maße in mm. Jede Komponente hat ein lokales Koordinatensystem mit Ursprung in der Mitte
// ihrer Hüllbox. Die Standard-Ausrichtung entspricht einem klassischen ATX-Tower:
//   X = Breite  (links → rechts, von vorne gesehen)
//   Y = Tiefe   (vorne → hinten)
//   Z = Höhe    (unten → oben)
// Das Mainboard steht also senkrecht an der rechten Seite (Bauteilseite zeigt nach -X, zum Fenster).
//
// holes:     Lochnormale "n" zeigt von der Komponente WEG zur tragenden Struktur.
// openings:  Stellen, an denen die angrenzende Gehäusewand einen Ausschnitt braucht.
// keepouts:  Freiräume. hard = darf nichts rein, soft = Warnung (Luftstrom, Kabel …).
// ports:     Anschlüsse für die Kabelplanung. dir "in" = braucht Kabel, "out" = bietet Anschluss.
//
// HINWEIS: Lochbilder sind Richtwerte nach den gängigen Standards (ATX, SFX, SFF-8301 …).
// Vor der Fertigung mit Datenblatt prüfen. Löcher können im Editor pro Komponente überschrieben werden.

export const SLOT_PITCH = 20.32; // Abstand der Erweiterungsslots (0.8")
export const MB_STANDOFF = 6.35; // Standard-Abstandshalterhöhe (0.25")

// ------------------------------------------------------------------ Kabeltypen
// source: Komponententypen, die das Kabel liefern (in Prioritätsreihenfolge)
export const CABLES = {
  atx24:       { label: '24-Pin ATX',              source: ['psu'], std: 610 },
  eps8:        { label: 'CPU 8-Pin (EPS)',         source: ['psu'], std: 650 },
  pcie8:       { label: 'PCIe 8-Pin',              source: ['psu'], std: 600 },
  hpwr:        { label: '12V-2x6 (12VHPWR)',       source: ['psu'], std: 600 },
  sata_power:  { label: 'SATA-Strom',              source: ['psu'], std: 500 },
  sata_data:   { label: 'SATA-Daten',              source: ['motherboard'], std: 500 },
  fan4:        { label: 'Lüfter 4-Pin',            source: ['fanhub', 'motherboard'], std: 550 },
  argb:        { label: 'ARGB 3-Pin',              source: ['fanhub', 'motherboard'], std: 500 },
  usb3_front:  { label: 'USB 3.0 Header (19-Pin)', source: ['motherboard'], std: 600 },
  usbc_front:  { label: 'USB-C Header (Key-A)',    source: ['motherboard'], std: 600 },
  audio_front: { label: 'HD-Audio',                source: ['motherboard'], std: 750 },
  panel:       { label: 'Power/Reset/LED',         source: ['motherboard'], std: 650 },
  usb2:        { label: 'USB 2.0 Header',          source: ['motherboard'], std: 450 },
  video:       { label: 'Videokabel (HDMI/DP)',    source: ['gpu', 'motherboard'], std: 500 },
  riser:       { label: 'PCIe-Riser',              source: ['motherboard'], std: 200 },
};

export const MOUNT_METHODS = ['Schrauben', 'Gummi-entkoppelt', 'Schiene', 'Klemme', 'Klett'];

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

export const FAN_HOLE_SPACING = { 40: 32, 60: 50, 80: 71.5, 92: 82.5, 120: 105, 140: 124.5, 200: 154 };
export const FAN_CFM = { 40: 8, 60: 18, 80: 28, 92: 38, 120: 55, 140: 70, 200: 110 };

const PSU_FORMS = {
  'ATX':      { w: 150, h: 86, d: 140, holes: [[-69, 37], [69, 37], [69, -27], [-45, -37]] },
  'SFX':      { w: 125, h: 63.5, d: 100, holes: [[-53.5, 25.75], [53.5, 25.75], [53.5, -25.75], [-41.5, -25.75]] },
  'SFX-L':    { w: 125, h: 63.5, d: 130, holes: [[-53.5, 25.75], [53.5, 25.75], [53.5, -25.75], [-41.5, -25.75]] },
  'TFX':      { w: 85, h: 64, d: 175, holes: [[-36, 25], [36, 25], [36, -25], [-36, -25]] },
  'Flex-ATX': { w: 81.5, h: 40.5, d: 150, holes: [[-34, 14], [34, 14], [34, -14], [-34, -14]] },
  'Server CRPS': { w: 73.5, h: 39, d: 185, holes: [] },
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

const DISPLAY_PRESETS = {
  'Benutzerdefiniert': null,
  '3,5" (85×56)': { width: 85, height: 56, depth: 12 },
  '5" (121×76)': { width: 121, height: 76, depth: 12 },
  '7" (165×100)': { width: 165, height: 100, depth: 15 },
  '8,8" Bar (233×73)': { width: 233, height: 73, depth: 12 },
};

// ---------- kleine Helfer ----------
const r2 = (v) => Math.round(v * 100) / 100;
const hole = (p, n, thread, role, extra = {}) => ({ p: p.map(r2), n, thread, role, ...extra });
const port = (kind, p, dir = 'in', extra = {}) => ({ kind, p: p.map(r2), dir, ...extra });

// Löcher in einem 4er-Muster auf einer Fläche (Fläche "+Z" usw.)
function faceHoles(size, face, inset, thread, role = 'screw', clearance = 3.4) {
  const axis = 'XYZ'.indexOf(face[1]);
  const s = face[0] === '-' ? -1 : 1;
  const others = [0, 1, 2].filter((i) => i !== axis);
  const n = [0, 0, 0]; n[axis] = s;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const q = [0, 0, 0];
    q[axis] = s * size[axis] / 2;
    q[others[0]] = a * (size[others[0]] / 2 - inset);
    q[others[1]] = b * (size[others[1]] / 2 - inset);
    return hole(q, n, thread, role, { clearance_d: clearance });
  });
}

// ---------- Definitionen ----------
// category: Gruppierung in der Bibliothek, icon: Name in ui/icons.js, external: sitzt außen am Gehäuse
export const LIBRARY = {
  motherboard: {
    label: 'Mainboard', category: 'Kern', icon: 'board', color: 0x2e7d32,
    summary: 'ATX · mATX · ITX · DTX · E-ATX',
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
      const L = (u, v, x = -t / 2) => [x, D / 2 - v, W / 2 - u];
      const holes = f.holes.map(([u, v]) => hole(L(u, v, t / 2), [1, 0, 0], '6-32 UNC / M3', 'standoff',
        { standoff_height: MB_STANDOFF, clearance_d: 3.5 }));
      const ioCenterZ = W / 2 - (8 + 158.75 / 2);
      const slotCenters = [];
      for (let k = 0; k < f.slots; k++) slotCenters.push(W - 12.5 - (f.slots - 1 - k) * SLOT_PITCH); // u, oben → unten
      const slotTopU = slotCenters[0] - SLOT_PITCH / 2;
      const slotsH = f.slots * SLOT_PITCH;
      return {
        size: [t, D, W],
        mass: p.mass, heat: 60,
        holes,
        openings: [
          { shape: 'rect', role: 'io_shield', center: [-t / 2 - 20, D / 2, ioCenterZ], n: [0, 1, 0], u: [1, 0, 0], width: 44.45, height: 158.75 },
          { shape: 'rect', role: 'expansion_slots', center: [-t / 2 - 67.5, D / 2, W / 2 - slotTopU - slotsH / 2], n: [0, 1, 0], u: [1, 0, 0], width: 115, height: slotsH,
            slots: f.slots, slot_pitch: SLOT_PITCH },
        ],
        keepouts: [
          { role: 'mainboard_components', hard: false, center: [-t / 2 - p.componentHeight / 2, 0, 0], size: [p.componentHeight, D, W] },
        ],
        ports: [
          port('atx24', L(0.45 * W, D - 8)),
          port('eps8', L(8, 40)),
          port('sata_data', L(W - 45, D - 8), 'out'),
          port('fan4', L(15, 110), 'out'),
          port('argb', L(W - 8, 0.6 * D), 'out'),
          port('usb3_front', L(0.75 * W, D - 8), 'out'),
          port('usbc_front', L(0.65 * W, D - 8), 'out'),
          port('audio_front', L(W - 6, 25), 'out'),
          port('panel', L(W - 6, D - 25), 'out'),
          port('usb2', L(W - 6, 0.45 * D), 'out'),
          port('video', L(30, 3), 'out'),
          port('riser', L(slotCenters[0], 90), 'out'),
        ],
        details: [
          { kind: 'box', center: [-t / 2 - 3.5, D / 2 - 95, W / 2 - 75], size: [7, 45, 45], color: 0xb0b0b0 }, // Sockel
          { kind: 'box', center: [-t / 2 - 13, D / 2 - 12, ioCenterZ], size: [24, 22, 150], color: 0x555555 }, // I/O-Block
          { kind: 'box', center: [-t / 2 - 15, D / 2 - 150, W / 2 - 75], size: [30, 30, 135], color: 0x263238 }, // RAM
          ...slotCenters.slice(0, Math.min(f.slots, 4)).map((u) => ({ kind: 'box', center: [-t / 2 - 6, D / 2 - 90, W / 2 - u], size: [12, 90, 7], color: 0x37474f })),
        ],
        info: { slots: f.slots, board_w: W, board_d: D, slot_centers_local_z: slotCenters.map((u) => r2(W / 2 - u)) },
      };
    },
  },

  gpu: {
    label: 'Grafikkarte', category: 'Kern', icon: 'gpu', color: 0x37474f,
    summary: 'Länge, Höhe, Dicke frei',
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
      const ports = [port('video', [0, L / 2, 0], 'out')];
      const powerAt = [-H / 2, 0.1 * L, 0];
      if (p.tdp > 300) ports.push(port('hpwr', powerAt));
      else if (p.tdp > 75) for (let i = 0; i < (p.tdp > 225 ? 2 : 1); i++) ports.push(port('pcie8', [powerAt[0], powerAt[1] + i * 20, 0]));
      return {
        size: [H, L, T], mass: p.mass, heat: p.tdp,
        holes,
        openings: [],
        keepouts: [
          { role: 'gpu_intake_air', hard: false, center: [0, 0, -T / 2 - 10], size: [H, L, 20] },
          { role: 'gpu_power_connector', hard: false, center: [-H / 2 - 17.5, 0, 0], size: [35, 70, T] },
        ],
        airflow: [{ p: [0, 0, -T / 2], dir: [0, 0, 1], kind: 'intake' }],
        ports,
        details,
        info: { slots_used: slots },
      };
    },
  },

  psu: {
    label: 'Netzteil', category: 'Kern', icon: 'psu', color: 0x212121,
    summary: 'ATX · SFX · SFX-L · TFX · Flex · CRPS',
    params: {
      formFactor: { label: 'Formfaktor', type: 'select', options: Object.keys(PSU_FORMS), default: 'ATX' },
      depth: { label: 'Tiefe', type: 'number', unit: 'mm', min: 90, max: 220, step: 1, default: 160 },
      fanSide: { label: 'Lüfter', type: 'select', options: ['unten', 'oben', 'keiner'], default: 'unten' },
      mass: { label: 'Masse', type: 'number', unit: 'kg', min: 0.3, max: 4, step: 0.1, default: 2.0 },
    },
    onParamChange(key, p) {
      if (key === 'formFactor') { p.depth = PSU_FORMS[p.formFactor].d; if (p.formFactor === 'Server CRPS') p.mount = 'Schiene'; }
    },
    build(p) {
      const f = PSU_FORMS[p.formFactor] || PSU_FORMS.ATX;
      const W = f.w, H = f.h, D = p.depth;
      const holes = f.holes.map(([a, b]) => hole([a, D / 2, b], [0, 1, 0], '6-32 UNC', 'screw', { clearance_d: 3.8 }));
      const openings = [{ shape: 'rect', role: 'psu_rear', center: [0, D / 2, 0], n: [0, 1, 0], u: [1, 0, 0], width: W - 18, height: H - 12 }];
      const airflow = [];
      const details = [];
      const small = W < 100;
      if (p.fanSide !== 'keiner' && !small) {
        const s = p.fanSide === 'unten' ? -1 : 1;
        const d = Math.min(W - 10, D - 10, 135);
        openings.push({ shape: 'circle', role: 'psu_fan', center: [0, 0, s * H / 2], n: [0, 0, s], diameter: d });
        airflow.push({ p: [0, 0, s * H / 2], dir: [0, 0, -s], kind: 'intake' });
        details.push({ kind: 'cyl', center: [0, 0, s * (H / 2 + 0.5)], axis: [0, 0, 1], d, h: 1, color: 0x616161 });
      }
      const o = [0, -D / 2, 0];
      return {
        size: [W, D, H], mass: p.mass, heat: 60, holes, openings, keepouts: [
          { role: 'psu_cables', hard: false, center: [0, -D / 2 - 20, 0], size: [W, 40, H] },
        ], airflow, details,
        ports: ['atx24', 'eps8', 'pcie8', 'hpwr', 'sata_power'].map((k) => port(k, o, 'out')),
      };
    },
  },

  cooler: {
    label: 'CPU-Kühler', category: 'Kern', icon: 'cooler', color: 0x78909c,
    summary: 'Tower · Top-Flow · Low-Profile · AIO',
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
        ports: [port('fan4', [0, 0, p.width / 2])],
      };
    },
  },

  fan: {
    label: 'Lüfter', category: 'Kühlung', icon: 'fan', color: 0x455a64,
    summary: '40–200 mm',
    params: {
      size: { label: 'Größe', type: 'select', options: ['40', '60', '80', '92', '120', '140', '200'], default: '120' },
      thickness: { label: 'Dicke', type: 'number', unit: 'mm', min: 10, max: 38, step: 1, default: 25 },
      mountSide: { label: 'Montageseite', type: 'select', options: ['vorne (-Y)', 'hinten (+Y)'], default: 'vorne (-Y)' },
      airflow: { label: 'Luftrichtung', type: 'select', options: ['nach +Y', 'nach -Y'], default: 'nach +Y' },
      cfm: { label: 'Luftdurchsatz (0 = Standard)', type: 'number', unit: 'CFM', min: 0, max: 200, step: 1, default: 0 },
      argb: { label: 'ARGB-Beleuchtung', type: 'boolean', default: false },
    },
    build(p) {
      const S = Number(p.size), t = p.thickness, h = FAN_HOLE_SPACING[S] / 2;
      const s = p.mountSide.startsWith('vorne') ? -1 : 1;
      const holes = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([a, b]) =>
        hole([a, s * t / 2, b], [0, s, 0], S >= 120 ? 'Lüfterschraube / M4' : 'Lüfterschraube / M3', 'screw', { clearance_d: S >= 120 ? 4.4 : 3.4 }));
      const dir = p.airflow === 'nach +Y' ? 1 : -1;
      const ports = [port('fan4', [S / 2 - 5, 0, S / 2 - 5])];
      if (p.argb) ports.push(port('argb', [S / 2 - 5, 0, S / 2 - 12]));
      return {
        size: [S, t, S], mass: S >= 140 ? 0.18 : 0.13, heat: 2, holes,
        openings: [{ shape: 'circle', role: 'fan', center: [0, s * t / 2, 0], n: [0, s, 0], diameter: S - 4 }],
        keepouts: [], airflow: [{ p: [0, -dir * t / 2, 0], dir: [0, dir, 0], kind: 'fan', cfm: p.cfm || FAN_CFM[S] }],
        ports,
        details: [{ kind: 'cyl', center: [0, 0, 0], axis: [0, 1, 0], d: S - 6, h: t + 0.4, color: 0x90a4ae, opacity: 0.55 }],
      };
    },
  },

  radiator: {
    label: 'Radiator', category: 'Kühlung', icon: 'radiator', color: 0x263238,
    summary: '120/140 × 1–4',
    params: {
      fanSize: { label: 'Lüftergröße', type: 'select', options: ['120', '140'], default: '120' },
      fans: { label: 'Anzahl Lüfter', type: 'number', min: 1, max: 4, step: 1, default: 3 },
      thickness: { label: 'Dicke Radiator', type: 'number', unit: 'mm', min: 20, max: 65, step: 1, default: 27 },
      withFans: { label: 'inkl. Lüfter (25 mm)', type: 'boolean', default: true },
      mountSide: { label: 'Montageseite', type: 'select', options: ['vorne (-Y)', 'hinten (+Y)'], default: 'vorne (-Y)' },
      airflow: { label: 'Luftrichtung', type: 'select', options: ['nach +Y', 'nach -Y'], default: 'nach +Y' },
    },
    build(p) {
      const S = Number(p.fanSize), n = Math.round(p.fans), h = FAN_HOLE_SPACING[S] / 2;
      const t = p.thickness + (p.withFans ? 25 : 0);
      const W = S + 5, L = n * S + 37;
      const s = p.mountSide.startsWith('vorne') ? -1 : 1;
      const dir = p.airflow === 'nach -Y' ? -1 : 1;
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
        airflow: [{ p: [0, -dir * t / 2, 0], dir: [0, dir, 0], kind: 'through', cfm: p.withFans ? n * FAN_CFM[S] * 0.7 : 0 }],
        ports: p.withFans ? [port('fan4', [W / 2 - 5, 0, L / 2 - 5])] : [],
        details: [],
      };
    },
  },

  drive35: {
    label: 'HDD 3,5"', category: 'Laufwerke', icon: 'drive', color: 0x607d8b,
    summary: '101,6 × 147 × 26,1',
    params: {
      holes: { label: 'Befestigungslöcher', type: 'select', options: ['unten', 'seitlich', 'beide'], default: 'unten' },
      mass: { label: 'Masse', type: 'number', unit: 'kg', min: 0.3, max: 1.2, step: 0.05, default: 0.7 },
    },
    build(p) {
      const W = 101.6, L = 147, H = 26.1;
      const holes = [];
      if (p.holes !== 'seitlich') for (const y of [41.28, 117.48]) for (const x of [-47.625, 47.625]) {
        holes.push(hole([x, -L / 2 + y, -H / 2], [0, 0, -1], '6-32 UNC', 'screw', { clearance_d: 3.8 }));
      }
      if (p.holes !== 'unten') for (const y of [28.5, 130.1]) for (const s of [-1, 1]) {
        holes.push(hole([s * W / 2, -L / 2 + y, -H / 2 + 6.35], [s, 0, 0], '6-32 UNC', 'screw', { clearance_d: 3.8 }));
      }
      return { size: [W, L, H], mass: p.mass, heat: 8, holes, openings: [], keepouts: [
        { role: 'drive_connectors', hard: false, center: [0, L / 2 + 15, 0], size: [W, 30, H] },
      ], ports: [port('sata_power', [-20, L / 2, 0]), port('sata_data', [20, L / 2, 0])], details: [] };
    },
  },

  drive25: {
    label: 'SSD 2,5"', category: 'Laufwerke', icon: 'drive', color: 0x90a4ae,
    summary: '69,85 × 100 × 7/9,5/15',
    params: {
      height: { label: 'Höhe', type: 'select', options: ['7', '9.5', '15'], default: '7' },
      holes: { label: 'Befestigungslöcher', type: 'select', options: ['unten', 'seitlich', 'beide'], default: 'unten' },
    },
    build(p) {
      const W = 69.85, L = 100, H = Number(p.height);
      const holes = [];
      if (p.holes !== 'seitlich') for (const y of [14, 90.6]) for (const x of [-30.86, 30.86]) {
        holes.push(hole([x, -L / 2 + y, -H / 2], [0, 0, -1], 'M3', 'screw', { clearance_d: 3.4 }));
      }
      if (p.holes !== 'unten') for (const y of [14, 90.6]) for (const s of [-1, 1]) {
        holes.push(hole([s * W / 2, -L / 2 + y, -H / 2 + 3], [s, 0, 0], 'M3', 'screw', { clearance_d: 3.4 }));
      }
      return { size: [W, L, H], mass: 0.08, heat: 3, holes, openings: [], keepouts: [
        { role: 'drive_connectors', hard: false, center: [0, L / 2 + 12, 0], size: [W, 24, H] },
      ], ports: [port('sata_power', [-12, L / 2, 0]), port('sata_data', [12, L / 2, 0])], details: [] };
    },
  },

  bay525: {
    label: '5,25"-Schacht', category: 'Laufwerke', icon: 'bay', color: 0x546e7a,
    summary: 'ODD, Lüftersteuerung, Einschub',
    params: {
      depth: { label: 'Tiefe', type: 'number', unit: 'mm', min: 80, max: 220, step: 1, default: 170 },
      frontOpening: { label: 'Frontausschnitt', type: 'boolean', default: true },
    },
    build(p) {
      const W = 146, H = 42.3, D = p.depth;
      const holes = [];
      for (const y of [47.4, 79.25]) for (const s of [-1, 1]) {
        holes.push(hole([s * W / 2, -D / 2 + y, -H / 2 + 10], [s, 0, 0], 'M3', 'screw', { clearance_d: 3.4 }));
      }
      return {
        size: [W, D, H], mass: 0.6, heat: 5, holes,
        openings: p.frontOpening ? [{ shape: 'rect', role: 'bay_front', center: [0, -D / 2, 0], n: [0, -1, 0], u: [1, 0, 0], width: 148, height: 43 }] : [],
        keepouts: [{ role: 'drive_connectors', hard: false, center: [0, D / 2 + 15, 0], size: [W, 30, H] }],
        ports: [port('sata_power', [-30, D / 2, 0]), port('sata_data', [30, D / 2, 0])], details: [],
      };
    },
  },

  hotswap: {
    label: 'Hot-Swap-Käfig', category: 'Laufwerke', icon: 'cage', color: 0x455a64,
    summary: 'n × 3,5" mit Backplane',
    params: {
      bays: { label: 'Schächte', type: 'number', min: 1, max: 8, step: 1, default: 4 },
      fan: { label: 'Lüfter hinten (80 mm)', type: 'boolean', default: true },
    },
    build(p) {
      const n = Math.round(p.bays);
      const W = 112, H = n * 28 + 12, D = 190;
      const holes = faceHoles([W, D, H], '-Z', 8, 'M3', 'screw');
      const ports = [port('sata_power', [0, D / 2, 0])];
      for (let i = 0; i < n; i++) ports.push(port('sata_data', [30, D / 2, -H / 2 + 20 + i * 28]));
      return {
        size: [W, D, H], mass: 0.5 + 0.7 * n, heat: 8 * n, holes,
        openings: [{ shape: 'rect', role: 'hotswap_front', center: [0, -D / 2, 0], n: [0, -1, 0], u: [1, 0, 0], width: W - 6, height: H - 6 }],
        keepouts: [{ role: 'drive_connectors', hard: false, center: [0, D / 2 + 20, 0], size: [W, 40, H] }],
        airflow: p.fan ? [{ p: [0, -D / 2, 0], dir: [0, 1, 0], kind: 'through', cfm: 20 }] : [],
        ports, details: [],
      };
    },
  },

  gpumount: {
    label: 'Vertikale GPU-Halterung', category: 'Kühlung & Halter', icon: 'riser', color: 0x6d4c41,
    summary: 'mit PCIe-Riser, Slotblende',
    params: {
      slots: { label: 'Slotbreite', type: 'number', min: 2, max: 4, step: 1, default: 3 },
      riserLength: { label: 'Riser-Kabellänge', type: 'select', options: ['150', '200', '250', '300', '400'], default: '200' },
      pcieGen: { label: 'PCIe-Generation', type: 'select', options: ['4.0', '5.0'], default: '4.0' },
      edge: { label: 'Kontaktkante der GPU', type: 'select', options: ['unten', 'oben'], default: 'unten',
        hint: 'unten: Lüfter zeigen nach −X · oben (Riser von oben, typisch Sandwich): Lüfter zeigen nach +X' },
    },
    build(p) {
      const S = Math.round(p.slots);
      const W = S * SLOT_PITCH + 20, H = 140, D = 18;
      const up = p.edge === 'oben' ? 1 : -1; // Seite des Riser-Steckers
      // Halterung: steht hinten, Slotbleche der GPU werden hier verschraubt (Rückwand +Y).
      // Die Slotblech-Laschen liegen gegenüber der Kontaktkante.
      const holes = faceHoles([W, D, H], '+Y', 8, 'M3', 'screw');
      for (let i = 0; i < S; i++) holes.push(hole([-W / 2 + 10 + SLOT_PITCH / 2 + i * SLOT_PITCH, -D / 2, -up * (H / 2 - 6)], [0, 1, 0], 'M3 / 6-32', 'bracket_screw', { clearance_d: 3.5 }));
      return {
        size: [W, D, H], mass: 0.4, heat: 0, holes,
        openings: [{ shape: 'rect', role: 'vertical_slots', center: [0, D / 2, up * 6], n: [0, 1, 0], u: [1, 0, 0], width: S * SLOT_PITCH, height: 112 }],
        keepouts: [], ports: [port('riser', [0, -D / 2, up * (H / 2 - 10)], 'in', { length: Number(p.riserLength) })],
        details: [],
        info: { riser_length: Number(p.riserLength), pcie_gen: p.pcieGen },
      };
    },
  },

  display: {
    label: 'Display / Touch', category: 'Gehäuse & Zubehör', icon: 'display', color: 0x1a237e,
    summary: '3,5" – 8,8" Status-Display',
    presets: DISPLAY_PRESETS,
    params: {
      preset: { label: 'Vorlage', type: 'select', options: Object.keys(DISPLAY_PRESETS), default: '5" (121×76)' },
      width: { label: 'Breite', type: 'number', unit: 'mm', min: 30, max: 400, step: 1, default: 121 },
      height: { label: 'Höhe', type: 'number', unit: 'mm', min: 20, max: 300, step: 1, default: 76 },
      depth: { label: 'Tiefe', type: 'number', unit: 'mm', min: 3, max: 40, step: 1, default: 12 },
      bezel: { label: 'Rand (nicht sichtbar)', type: 'number', unit: 'mm', min: 0, max: 20, step: 0.5, default: 4 },
      touch: { label: 'Touch (USB)', type: 'boolean', default: true },
    },
    build(p) {
      const size = [p.width, p.depth, p.height];
      return {
        size, mass: 0.15, heat: 4,
        holes: faceHoles(size, '+Y', 4, 'M2.5', 'screw', 2.9),
        openings: [{ shape: 'rect', role: 'display_view', center: [0, -p.depth / 2, 0], n: [0, -1, 0], u: [1, 0, 0], width: p.width - 2 * p.bezel, height: p.height - 2 * p.bezel }],
        keepouts: [{ role: 'display_cables', hard: false, center: [0, p.depth / 2 + 12, 0], size: [p.width * 0.6, 24, p.height * 0.6] }],
        ports: [port('video', [0, p.depth / 2, 0]), ...(p.touch ? [port('usb2', [10, p.depth / 2, 0])] : [])],
        details: [{ kind: 'box', center: [0, -p.depth / 2 - 0.3, 0], size: [p.width - 2 * p.bezel, 0.6, p.height - 2 * p.bezel], color: 0x0d47a1 }],
      };
    },
  },

  ledstrip: {
    label: 'LED-Streifen', category: 'Gehäuse & Zubehör', icon: 'led', color: 0xab47bc,
    summary: 'ARGB, Klett/Klebeband',
    params: {
      length: { label: 'Länge', type: 'number', unit: 'mm', min: 50, max: 1000, step: 10, default: 300 },
      width: { label: 'Breite', type: 'number', unit: 'mm', min: 5, max: 20, step: 1, default: 10 },
      channel: { label: 'Diffusor-Kanal im Gehäuse', type: 'boolean', default: true },
    },
    defaultMount: 'Klett',
    build(p) {
      const size = [p.width, p.length, 3];
      return {
        size, mass: 0.03, heat: 5, holes: [], openings: [], keepouts: [],
        ports: [port('argb', [0, -p.length / 2, 0])],
        details: [{ kind: 'box', center: [0, 0, 1.6], size: [p.width - 2, p.length - 4, 0.4], color: 0xe1bee7 }],
        info: { diffuser_channel: p.channel },
      };
    },
  },

  fanhub: {
    label: 'Lüftersteuerung / Hub', category: 'Gehäuse & Zubehör', icon: 'hub', color: 0x00796b,
    summary: 'PWM + ARGB, SATA-Strom',
    params: {
      width: { label: 'Breite', type: 'number', unit: 'mm', min: 30, max: 150, step: 1, default: 80 },
      depth: { label: 'Tiefe', type: 'number', unit: 'mm', min: 20, max: 120, step: 1, default: 50 },
      height: { label: 'Höhe', type: 'number', unit: 'mm', min: 5, max: 40, step: 1, default: 15 },
    },
    defaultMount: 'Klett',
    build(p) {
      const size = [p.width, p.depth, p.height];
      return {
        size, mass: 0.06, heat: 1, holes: faceHoles(size, '-Z', 4, 'M3', 'screw'), openings: [], keepouts: [],
        ports: [port('sata_power', [-p.width / 2, 0, 0]), port('usb2', [p.width / 2, 0, 0]),
          port('fan4', [0, 0, p.height / 2], 'out'), port('argb', [0, 0, p.height / 2], 'out')],
        details: [],
      };
    },
  },

  frontio: {
    label: 'Front-I/O', category: 'Gehäuse & Zubehör', icon: 'usb', color: 0x5d4037,
    summary: 'USB-C, USB-A, Audio, Power',
    params: {
      width: { label: 'Breite', type: 'number', unit: 'mm', min: 20, max: 200, step: 1, default: 90 },
      height: { label: 'Höhe', type: 'number', unit: 'mm', min: 10, max: 80, step: 1, default: 25 },
      depth: { label: 'Tiefe', type: 'number', unit: 'mm', min: 10, max: 80, step: 1, default: 30 },
      usbc: { label: 'USB-C', type: 'boolean', default: true },
      usba: { label: 'USB-A (USB 3)', type: 'boolean', default: true },
      audio: { label: 'Audio', type: 'boolean', default: true },
    },
    build(p) {
      const ports = [port('panel', [0, p.depth / 2, 0])];
      if (p.usbc) ports.push(port('usbc_front', [-15, p.depth / 2, 0]));
      if (p.usba) ports.push(port('usb3_front', [0, p.depth / 2, 5]));
      if (p.audio) ports.push(port('audio_front', [15, p.depth / 2, 0]));
      return {
        size: [p.width, p.depth, p.height], mass: 0.1, heat: 0,
        holes: [-1, 1].map((a) => hole([a * (p.width / 2 + 5), -p.depth / 2, 0], [0, -1, 0], 'M3', 'screw', { clearance_d: 3.4 })),
        openings: [{ shape: 'rect', role: 'front_io', center: [0, -p.depth / 2, 0], n: [0, -1, 0], u: [1, 0, 0], width: p.width - 4, height: p.height - 4 }],
        keepouts: [{ role: 'front_io_cables', hard: false, center: [0, p.depth / 2 + 20, 0], size: [p.width, 40, p.height] }],
        ports, details: [],
      };
    },
  },

  handle: {
    label: 'Tragegriff', category: 'Gehäuse & Zubehör', icon: 'handle', color: 0x8d6e63, external: true,
    summary: 'außen, oben oder seitlich',
    params: {
      length: { label: 'Länge', type: 'number', unit: 'mm', min: 60, max: 400, step: 5, default: 140 },
      height: { label: 'Höhe', type: 'number', unit: 'mm', min: 15, max: 80, step: 1, default: 35 },
      width: { label: 'Breite', type: 'number', unit: 'mm', min: 10, max: 50, step: 1, default: 22 },
      thread: { label: 'Gewinde', type: 'select', options: ['M4', 'M5', 'M6'], default: 'M5' },
    },
    build(p) {
      const size = [p.width, p.length, p.height];
      const d = { M4: 4.5, M5: 5.5, M6: 6.6 }[p.thread];
      return {
        size, mass: 0.12, heat: 0,
        holes: [-1, 1].map((s) => hole([0, s * (p.length / 2 - 10), -p.height / 2], [0, 0, -1], p.thread, 'screw', { clearance_d: d })),
        openings: [], keepouts: [{ role: 'hand_clearance', hard: false, center: [0, 0, 0], size: [p.width + 20, p.length - 40, p.height - 8] }],
        ports: [], details: [],
      };
    },
  },

  caster: {
    label: 'Rolle', category: 'Gehäuse & Zubehör', icon: 'wheel', color: 0x424242, external: true,
    summary: 'Lenkrolle mit Platte, außen unten',
    params: {
      wheel: { label: 'Raddurchmesser', type: 'number', unit: 'mm', min: 25, max: 100, step: 5, default: 50 },
      plate: { label: 'Anschraubplatte', type: 'number', unit: 'mm', min: 25, max: 80, step: 1, default: 45 },
      height: { label: 'Bauhöhe', type: 'number', unit: 'mm', min: 30, max: 140, step: 1, default: 68 },
    },
    build(p) {
      const size = [p.plate, p.plate, p.height];
      const holes = faceHoles(size, '+Z', 5, 'M5', 'screw', 5.5);
      return {
        size, mass: 0.15, heat: 0, holes, openings: [], keepouts: [],
        ports: [],
        details: [{ kind: 'cyl', center: [0, 0, -p.height / 2 + p.wheel / 2], axis: [1, 0, 0], d: p.wheel, h: Math.min(20, p.plate * 0.4), color: 0x212121 }],
      };
    },
  },

  custom: {
    label: 'Eigene Box', category: 'Sonstiges', icon: 'box', color: 0x8d6e63,
    summary: 'beliebiges Bauteil',
    params: {
      name: { label: 'Bezeichnung', type: 'text', default: 'Bauteil' },
      width: { label: 'Breite (X)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      depth: { label: 'Tiefe (Y)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      height: { label: 'Höhe (Z)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 50 },
      mass: { label: 'Masse', type: 'number', unit: 'kg', min: 0, max: 10, step: 0.05, default: 0.3 },
      heat: { label: 'Wärme', type: 'number', unit: 'W', min: 0, max: 500, step: 1, default: 0 },
      openingFace: { label: 'Wandausschnitt', type: 'select', options: ['keiner', '-X', '+X', '-Y', '+Y', '-Z', '+Z'], default: 'keiner' },
      mountFace: { label: 'Befestigung (4 Löcher)', type: 'select', options: ['keine', '-X', '+X', '-Y', '+Y', '-Z', '+Z'], default: 'keine' },
    },
    build(p) {
      const size = [p.width, p.depth, p.height];
      const openings = [];
      if (p.openingFace !== 'keiner') {
        const axis = 'XYZ'.indexOf(p.openingFace[1]); const s = p.openingFace[0] === '-' ? -1 : 1;
        const others = [0, 1, 2].filter((i) => i !== axis);
        const n = [0, 0, 0]; n[axis] = s;
        const c = [0, 0, 0]; c[axis] = s * size[axis] / 2;
        const u = [0, 0, 0]; u[others[0]] = 1;
        openings.push({ shape: 'rect', role: 'custom', center: c, n, u, width: size[others[0]] - 4, height: size[others[1]] - 4 });
      }
      const holes = p.mountFace !== 'keine' ? faceHoles(size, p.mountFace, 6, 'M3') : [];
      return { size, mass: p.mass, heat: p.heat, holes, openings, keepouts: [], ports: [], details: [] };
    },
  },

  keepout: {
    label: 'Freiraum (Keepout)', category: 'Sonstiges', icon: 'keepout', color: 0xff9800, isKeepout: true,
    summary: 'Platz für Kabel, Luft, Wartung',
    params: {
      purpose: { label: 'Zweck', type: 'select', options: ['Kabelmanagement', 'Luftstrom', 'Wartungszugang', 'Sonstiges'], default: 'Kabelmanagement' },
      width: { label: 'Breite (X)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      depth: { label: 'Tiefe (Y)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      height: { label: 'Höhe (Z)', type: 'number', unit: 'mm', min: 1, max: 600, step: 1, default: 100 },
      hard: { label: 'Harter Freiraum (Fehler bei Überlappung)', type: 'boolean', default: true },
    },
    build(p) {
      return { size: [p.width, p.depth, p.height], mass: 0, heat: 0, holes: [], openings: [], keepouts: [], ports: [], details: [] };
    },
  },
};

export const CATEGORY_ORDER = ['Kern', 'Kühlung', 'Laufwerke', 'Kühlung & Halter', 'Gehäuse & Zubehör', 'Sonstiges'];

const COMMON_PARAMS = {
  mount: { label: 'Befestigung', type: 'select', options: MOUNT_METHODS, default: 'Schrauben' },
};

/** Alle Parameter einer Komponente inkl. gemeinsamer Felder. */
export function paramSchema(type) {
  const def = LIBRARY[type];
  if (def.isKeepout) return def.params;
  return { ...def.params, mount: { ...COMMON_PARAMS.mount, default: def.defaultMount || 'Schrauben' } };
}

export function defaultParams(type) {
  const out = {};
  for (const [k, s] of Object.entries(paramSchema(type))) out[k] = s.default;
  return out;
}

export function buildComponent(comp) {
  const def = LIBRARY[comp.type];
  const params = { ...defaultParams(comp.type), ...comp.params };
  const built = def.build(params);
  built.ports ||= [];
  built.keepouts ||= [];
  built.airflow ||= [];
  built.details ||= [];
  // Benutzerdefinierte Löcher überschreiben die Standardlöcher
  if (Array.isArray(comp.customHoles)) built.holes = comp.customHoles;
  built.mount = params.mount || 'Schrauben';
  return built;
}

export function applyPreset(comp) {
  const def = LIBRARY[comp.type];
  if (!def.presets) return;
  const preset = def.presets[comp.params.preset];
  if (preset) Object.assign(comp.params, preset);
}
