// Vorlagen für neue Projekte und Standard-Einstellungen.
import { defaultParams, applyPreset } from './library.js';
import { defaultManufacturing } from './manufacturing.js';
import { firstFreeSeat, applySeat } from './fit.js';

export function defaultSettings() {
  return {
    name: 'Mein PC-Gehäuse',
    style: 'hybrid',            // hybrid | frame | panels | profile
    orientation: 'tower',       // tower | desktop | sandwich | bench
    goal: 'ausgewogen',         // ausgewogen | kompakt | wenig Material | leise | druckfreundlich | stabil
    clearance: 10,
    cableSpace: 25,
    sideWindow: true,
    windowSide: 'links (-X)',
    feetHeight: 15,
    dustFilters: true,
    ventilation: 'Mesh-Front, Lochraster oben',
    fixing: 'Schrauben',        // Schrauben | Rändelschrauben | Magnete | Rastnasen
    design: { cornerRadius: 6, chamfer: 1, pattern: 'hex' },
    profile: { size: '2020' },
    target: { enabled: false, maxWidth: 0, maxDepth: 0, maxHeight: 0, maxVolume: 0 },
    notes: '',
    manufacturing: defaultManufacturing(),
  };
}

/** Lädt alte Einstellungen und ergänzt neue Felder. */
export function migrateSettings(s = {}) {
  const d = defaultSettings();
  const m = s.manufacturing || {};
  return {
    ...d, ...s,
    design: { ...d.design, ...s.design },
    profile: { ...d.profile, ...s.profile },
    target: { ...d.target, ...s.target },
    manufacturing: {
      ...d.manufacturing, ...m,
      print: { ...d.manufacturing.print, ...m.print },
      sheet: { ...d.manufacturing.sheet, ...m.sheet },
      mixed: { ...d.manufacturing.mixed, ...m.mixed },
    },
  };
}

let counter = 0;
export function newId(type) {
  return `${type}-${Date.now().toString(36)}${(++counter).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function makeComp(type, label, params = {}, position = [0, 0, 0], rotation = [0, 0, 0]) {
  const comp = { id: newId(type), type, label, params: { ...defaultParams(type), ...params }, position, rotation };
  applyPreset(comp);
  Object.assign(comp.params, params.preset ? {} : params);
  return comp;
}

const C = makeComp;

export const TEMPLATES = {
  atx: {
    name: 'ATX-Tower', icon: 'tower', desc: 'Klassischer Midi-Tower, Luftkühlung, 3 Lüfter',
    make() {
      const s = defaultSettings(); s.name = 'ATX-Tower';
      return { settings: s, components: [
        C('motherboard', 'Mainboard', { formFactor: 'ATX' }, [0, 0, 258.5]),
        C('psu', 'Netzteil', { formFactor: 'ATX', depth: 160, fanSide: 'unten' }, [-40, 42, 43]),
        C('gpu', 'Grafikkarte', { length: 300, height: 125, thickness: 55 }, [-68.3, -28, 223.08]),
        C('cooler', 'CPU-Kühler', { preset: 'Tower-Kühler 158 mm' }, [-86.8, 25, 336]),
        C('fan', 'Hecklüfter', { size: '120', mountSide: 'hinten (+Y)', airflow: 'nach +Y' }, [-110, 109.5, 336]),
        C('fan', 'Frontlüfter oben', { size: '140', mountSide: 'vorne (-Y)', airflow: 'nach +Y' }, [-60, -210.5, 300]),
        C('fan', 'Frontlüfter unten', { size: '140', mountSide: 'vorne (-Y)', airflow: 'nach +Y' }, [-60, -210.5, 150]),
        C('drive25', 'SSD', {}, [-40, -140, 3.5]),
        C('frontio', 'Front-I/O', {}, [-60, -210.5, 400]),
      ] };
    },
  },
  matx: {
    name: 'Micro-ATX-Tower', icon: 'tower', desc: 'Kompakter Tower, 2 Front-Lüfter',
    make() {
      const s = defaultSettings(); s.name = 'mATX-Tower';
      return { settings: s, components: [
        C('motherboard', 'Mainboard', { formFactor: 'Micro-ATX' }, [0, 0, 228]),
        C('psu', 'Netzteil', { formFactor: 'ATX', depth: 150, fanSide: 'unten' }, [-40, 47, 43]),
        C('gpu', 'Grafikkarte', { length: 300, height: 125, thickness: 55 }, [-68.3, -28, 162.12]),
        C('cooler', 'CPU-Kühler', { preset: 'Tower-Kühler 158 mm' }, [-86.8, 25, 275]),
        C('fan', 'Hecklüfter', { size: '120', mountSide: 'hinten (+Y)', airflow: 'nach +Y' }, [-110, 109.5, 275]),
        C('fan', 'Frontlüfter oben', { size: '120', mountSide: 'vorne (-Y)', airflow: 'nach +Y' }, [-60, -210.5, 270]),
        C('fan', 'Frontlüfter unten', { size: '120', mountSide: 'vorne (-Y)', airflow: 'nach +Y' }, [-60, -210.5, 150]),
        C('frontio', 'Front-I/O', {}, [-60, -210.5, 345]),
      ] };
    },
  },
  itx: {
    name: 'Mini-ITX SFF', icon: 'cube', desc: 'Klein, SFX-Netzteil, 2-Slot-GPU, ~18 l',
    make() {
      const s = defaultSettings(); s.name = 'Mini-ITX SFF';
      Object.assign(s, { style: 'panels', clearance: 6, cableSpace: 15, feetHeight: 8 });
      return { settings: s, components: [
        C('motherboard', 'Mainboard', { formFactor: 'Mini-ITX' }, [0, 0, 140]),
        C('gpu', 'Grafikkarte', { preset: 'RTX 4070 Founders (244×112×40)' }, [-61.8, -37, 57.66]),
        C('cooler', 'CPU-Kühler', { preset: 'Low-Profile 47 mm' }, [-31.3, -10, 150]),
        C('psu', 'Netzteil', { formFactor: 'SFX', depth: 100, fanSide: 'oben' }, [-40, 35, 266.75]),
        C('fan', 'Hecklüfter', { size: '92', mountSide: 'hinten (+Y)', airflow: 'nach +Y' }, [-95, 72.5, 150]),
        C('fan', 'Frontlüfter', { size: '120', mountSide: 'vorne (-Y)', airflow: 'nach +Y' }, [-60, -181.5, 120]),
      ] };
    },
  },
  sandwich: {
    name: 'Sandwich (Riser)', icon: 'layers', desc: 'ITX vorne, GPU hinter dem Tray über Riser',
    make() {
      const s = defaultSettings(); s.name = 'Sandwich ITX';
      Object.assign(s, { style: 'panels', orientation: 'sandwich', clearance: 5, cableSpace: 15, feetHeight: 12, sideWindow: false });
      return { settings: s, components: [
        C('motherboard', 'Mainboard', { formFactor: 'Mini-ITX' }, [0, 0, 120]),
        C('gpu', 'Grafikkarte', { preset: 'RTX 4070 Founders (244×112×40)' }, [47, -37, 91], [0, -90, 0]),
        C('gpumount', 'GPU-Halterung', { slots: 3, riserLength: '300', edge: 'oben' }, [58, 94, 91]),
        C('cooler', 'CPU-Kühler', { preset: 'Low-Profile 47 mm' }, [-31.3, -10, 130]),
        C('psu', 'Netzteil', { formFactor: 'SFX', depth: 100, fanSide: 'unten' }, [-40, -175, 31.75], [0, 0, 180]),
        C('fan', 'Abluft oben', { size: '120', mountSide: 'hinten (+Y)', airflow: 'nach +Y' }, [-61, -10, 217.5], [90, 0, 0]),
        C('frontio', 'Front-I/O', {}, [-40, -215, 110]),
      ] };
    },
  },
  desktop: {
    name: 'Desktop / HTPC', icon: 'desktop', desc: 'Liegend, mATX, Low-Profile-GPU, Display',
    make() {
      const s = defaultSettings(); s.name = 'HTPC liegend';
      Object.assign(s, { style: 'panels', orientation: 'desktop', clearance: 8, cableSpace: 10, feetHeight: 10, sideWindow: false });
      return { settings: s, components: [
        C('motherboard', 'Mainboard', { formFactor: 'Micro-ATX' }, [0, 0, 20.8], [0, 90, 0]),
        C('gpu', 'Grafikkarte', { preset: 'Low-Profile 2-Slot (168×69×38)' }, [-57.38, 38, 61.1], [0, 90, 0]),
        C('cooler', 'CPU-Kühler', { preset: 'Low-Profile 47 mm' }, [47, 27, 52.1], [0, 90, 0]),
        C('psu', 'Netzteil', { formFactor: 'SFX', depth: 100, fanSide: 'oben' }, [194.5, 72, 31.75]),
        C('fan', 'Zuluft links vorne', { size: '92', mountSide: 'hinten (+Y)', airflow: 'nach -Y' }, [-134.5, -60, 72.6], [0, 0, 90]),
        C('fan', 'Zuluft links hinten', { size: '92', mountSide: 'hinten (+Y)', airflow: 'nach -Y' }, [-134.5, 50, 72.6], [0, 0, 90]),
        C('drive25', 'SSD', {}, [194.5, -80, 3.5]),
        C('display', 'Status-Display', { preset: '8,8" Bar (233×73)' }, [0, -138, 45]),
      ] };
    },
  },
  bench: {
    name: 'Test-Bench', icon: 'bench', desc: 'Offenes Gestell, Board liegend, alles zugänglich',
    make() {
      const s = defaultSettings(); s.name = 'Test-Bench';
      Object.assign(s, { style: 'frame', orientation: 'bench', clearance: 15, cableSpace: 15, feetHeight: 20, sideWindow: false, dustFilters: false });
      return { settings: s, components: [
        C('motherboard', 'Mainboard', { formFactor: 'ATX' }, [0, 0, 25.8], [0, 90, 0]),
        C('gpu', 'Grafikkarte', { length: 300, height: 125, thickness: 55 }, [-35.42, -28, 94.1], [0, 90, 0]),
        C('cooler', 'CPU-Kühler', { preset: 'Tower-Kühler 158 mm' }, [77.5, 27, 112.6], [0, 90, 0]),
        C('psu', 'Netzteil', { formFactor: 'ATX', depth: 160, fanSide: 'oben' }, [237.5, 42, 43]),
        C('drive25', 'SSD', {}, [237.5, -140, 3.5]),
      ] };
    },
  },
  empty: {
    name: 'Leer', icon: 'plus', desc: 'Mit leerer Szene starten',
    make() { return { settings: defaultSettings(), components: [] }; },
  },
};

// Grafikkarten in jeder Vorlage fest einstecken (Riser-Halterung, sonst erster freier Mainboard-Slot)
for (const t of Object.values(TEMPLATES)) {
  const make = t.make;
  t.make = () => {
    const st = make();
    for (const g of st.components.filter((c) => c.type === 'gpu')) {
      const seat = firstFreeSeat(g, st.components);
      if (seat) { g.attach = seat; applySeat(g, st.components); }
    }
    return st;
  };
}
