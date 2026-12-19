// Fertigungsberechnung: leitet aus Fertigungsart, Material, Gehäusegröße und Last
// empfohlene Wandstärken, Profilquerschnitte, Befestigungsdetails und grobe Kosten ab.
// Das sind konservative Faustformeln für den Entwurf, keine FEM-Rechnung.

export const PRINT_MATERIALS = {
  PLA:       { name: 'PLA',   base: 2.0, hdt: 55,  stiff: 1.0,  density: 1.24, price: 20, note: 'Erweicht ab ca. 55 °C, nur für kühle Builds / Prototypen.' },
  PETG:      { name: 'PETG',  base: 2.4, hdt: 70,  stiff: 0.85, density: 1.27, price: 20, note: 'Guter Allrounder, zäh, ausreichend hitzefest für die meisten PCs.' },
  ABS:       { name: 'ABS',   base: 2.4, hdt: 95,  stiff: 0.8,  density: 1.04, price: 22, note: 'Hitzefest, braucht geschlossenen Drucker (Verzug).' },
  ASA:       { name: 'ASA',   base: 2.4, hdt: 95,  stiff: 0.8,  density: 1.07, price: 25, note: 'Wie ABS, UV-beständig.' },
  'PA-CF':   { name: 'PA-CF (Nylon + Carbon)', base: 2.0, hdt: 150, stiff: 1.6, density: 1.15, price: 60, note: 'Sehr steif und hitzefest, gehärtete Düse nötig, trocken lagern.' },
  'PETG-CF': { name: 'PETG-CF', base: 2.2, hdt: 75, stiff: 1.2, density: 1.30, price: 35, note: 'Steifer als PETG, gehärtete Düse empfohlen.' },
};

export const SHEET_MATERIALS = {
  steel:     { name: 'Stahl DC01 / SECC (verzinkt)', gauges: [0.8, 1.0, 1.2, 1.5, 2.0], E: 210, density: 7.85, rFactor: 1.0, k: 0.42, price: 2.5 },
  alu:       { name: 'Aluminium 5052 / AlMg2.5',     gauges: [1.0, 1.5, 2.0, 2.5, 3.0], E: 70,  density: 2.68, rFactor: 1.5, k: 0.44, price: 7 },
  stainless: { name: 'Edelstahl 1.4301',             gauges: [0.8, 1.0, 1.2, 1.5, 2.0], E: 200, density: 8.0,  rFactor: 1.5, k: 0.45, price: 6 },
};

export const PRINTERS = {
  'Bambu Lab A1 mini': [180, 180, 180],
  'Bambu Lab A1 / P1S / X1C': [256, 256, 256],
  'Bambu Lab H2D': [325, 320, 325],
  'Prusa MK4S': [250, 210, 220],
  'Prusa Core One': [250, 220, 270],
  'Prusa Mini+': [180, 180, 180],
  'Creality Ender-3 V3': [220, 220, 250],
  'Creality K1 Max': [300, 300, 300],
  'Voron 2.4 (350)': [350, 350, 340],
  'Eigener Drucker': null,
};

export const PROFILES = {
  '2020': { size: 20, slot: 6, nut: 'M5 Hammermutter (Nut 6)', screw: 'M5', price_per_m: 8, mass_per_m: 0.5 },
  '1515': { size: 15, slot: 3.4, nut: 'M3 Hammermutter (Nut 3)', screw: 'M3', price_per_m: 7, mass_per_m: 0.3 },
  '3030': { size: 30, slot: 8, nut: 'M6 Hammermutter (Nut 8)', screw: 'M6', price_per_m: 12, mass_per_m: 0.9 },
};

// Teile, die bei Mischbauweise gedruckt werden können
export const MIXED_PARTS = { wall_front: 'Front', wall_top: 'Deckel', wall_left: 'Seitenwand links', wall_right: 'Seitenwand rechts' };

const roundUpTo = (v, step) => Math.ceil(v / step - 1e-9) * step;
const r2 = (v) => Math.round(v * 100) / 100;

function computePrint(m, ext, mass, flags, warnings) {
  const mat = PRINT_MATERIALS[m.print.material] || PRINT_MATERIALS.PETG;
  const nozzle = m.print.nozzle;
  const line = nozzle * 1.125;
  const span = Math.max(...ext, 1);
  const panel = roundUpTo((mat.base + (span / 250) * 0.4 + (mass / 10) * 0.4) / Math.sqrt(mat.stiff), nozzle);
  const tray = roundUpTo(panel + 0.8, nozzle);
  const strut = Math.ceil((8 + mass * 0.5 + span / 150) / Math.cbrt(mat.stiff));
  const bed = m.print.bed;
  const oversize = [];
  const faces = { 'Seitenwand (Y×Z)': [ext[1], ext[2]], 'Front/Rückwand (X×Z)': [ext[0], ext[2]], 'Boden/Deckel (X×Y)': [ext[0], ext[1]] };
  for (const [name, [a, b]] of Object.entries(faces)) {
    const fits = (a <= bed[0] && b <= bed[1]) || (a <= bed[1] && b <= bed[0]);
    if (!fits) oversize.push({ part: name, size: [r2(a), r2(b)], pieces: Math.min(Math.ceil(a / bed[0]) * Math.ceil(b / bed[1]), Math.ceil(a / bed[1]) * Math.ceil(b / bed[0])) });
  }
  if (oversize.length) warnings.push(`${oversize.length} Plattentyp(en) größer als das Druckbett (${bed.join('×')} mm): der Generator teilt sie automatisch mit Schwalbenschwanz-Verbindungen.`);
  if (flags.hotComponents && mat.hdt < 70) warnings.push(`${mat.name} erweicht bei ca. ${mat.hdt} °C: in der Nähe von GPU/Netzteil wird PETG, ASA oder PA-CF empfohlen.`);
  return {
    method: 'print',
    material: mat.name,
    material_key: m.print.material,
    material_note: mat.note,
    density_g_cm3: mat.density,
    price_per_kg: m.print.pricePerKg ?? mat.price,
    heat_deflection_c: mat.hdt,
    panel_thickness: r2(panel),
    tray_thickness: r2(tray),
    frame_profile: { shape: 'square', size: strut, wall: r2(roundUpTo(Math.max(1.6, line * 3), nozzle)) },
    rib: { height: r2(panel * 3), thickness: r2(roundUpTo(line * 2, nozzle)) },
    fasteners: {
      type: m.print.insert,
      insert_hole_d: m.print.insert.startsWith('Einpress') ? 4.0 : m.print.insert.startsWith('Sechskant') ? 3.4 : 2.8,
      insert_depth: 5.7,
      boss_outer_d: 8.0,
      clearance_hole_m3: 3.4,
      standoff_height: 6.35,
    },
    print_settings: {
      nozzle, layer_height: r2(nozzle * 0.5), perimeters: Math.max(3, Math.ceil(panel / line / 2)),
      infill: 0.3, infill_text: '25–40 % Gyroid', orientation: 'Platten flach drucken, Lastpfade in XY-Ebene legen',
    },
    printer: m.print.printer,
    bed_size: bed,
    split: { enabled: m.print.split !== false, joint: 'dovetail', clearance: 0.15 },
    oversize_parts: oversize,
    general_rules: [
      'Mindest-Wandstärke 3 Perimeter', 'Überhänge ≤ 45° oder Stützstruktur einplanen',
      'Schraubdome mit Rippen an Wand anbinden', 'Bohrungen +0.2 mm Toleranz',
    ],
  };
}

function computeSheet(m, ext, mass) {
  const mat = SHEET_MATERIALS[m.sheet.material] || SHEET_MATERIALS.steel;
  const span = Math.max(...ext, 1);
  const stiffScale = Math.cbrt(210 / mat.E); // gleiche Biegesteifigkeit wie Stahl
  const pick = (req) => mat.gauges.find((g) => g >= req * stiffScale - 1e-9) ?? mat.gauges[mat.gauges.length - 1];
  const panel = pick(0.6 + (span / 1000) * 0.5);
  const chassis = pick(0.7 + (span / 1000) * 0.4 + (mass / 20) * 0.5);
  const tray = pick(0.9 + (span / 1000) * 0.4 + (mass / 20) * 0.5);
  const r = (t) => r2(t * mat.rFactor);
  const area = 2 * (ext[0] * ext[1] + ext[0] * ext[2] + ext[1] * ext[2]) / 1e6; // m²
  const sheetMass = area * (chassis / 1000) * mat.density * 1000; // kg
  // grobe Kosten: Material + Laserschnitt (Umfang+Ausschnitte ~ 3× Kantenlänge) + Biegungen + Rüsten
  const cutLen = (4 * (ext[0] + ext[1] + ext[2])) * 3 / 1000; // m
  const bends = 16;
  const cost = { material: r2(sheetMass * mat.price), cutting: r2(cutLen * 1.5), bending: bends * 1.0, setup: 30 };
  cost.total = r2(cost.material + cost.cutting + cost.bending + cost.setup);
  return {
    method: 'sheet',
    material: mat.name,
    material_key: m.sheet.material,
    finish: m.sheet.finish,
    density_g_cm3: mat.density,
    panel_thickness: panel,
    chassis_thickness: chassis,
    tray_thickness: tray,
    frame_profile: { shape: 'bent_channel', size: Math.max(12, Math.round(chassis * 12)), wall: chassis },
    bend: {
      inner_radius: r(chassis), k_factor: mat.k,
      min_flange: r2(4 * chassis + r(chassis)),
      flange_length: r2(Math.max(12, 4 * chassis + r(chassis))),
      min_hole_to_bend: r2(2 * chassis + r(chassis)),
      min_hole_d: Math.max(chassis, 1.0),
    },
    fasteners: {
      standoffs: 'Einpress-Abstandsbolzen (z. B. PEM SO/BSO) 6-32 bzw. M3, Höhe 6.35 mm',
      nuts: 'Einpressmuttern (z. B. PEM S/CLS) M3 oder Blindnietmuttern M3/M4',
      clearance_hole_m3: 3.4,
      press_in_hole_m3: 4.22,
      standoff_height: 6.35,
    },
    estimated_sheet_mass_kg: r2(sheetMass),
    cost_estimate_eur: cost,
    general_rules: [
      'Laser/Stanzen + Abkanten', 'Ausklinkungen an Biegeecken (Freistich ≥ t)',
      'Lüftungslöcher als Raster (z. B. Ø5 mm, 60° versetzt)', 'Kanten entgraten, Sicken für große Flächen',
    ],
  };
}

/**
 * @param {object} m          settings.manufacturing
 * @param {number[]} ext      Außenmaße [x, y, z] in mm
 * @param {number} mass       Gesamtmasse der Komponenten in kg
 * @param {object} flags      { hotComponents: bool }
 */
export function computeManufacturing(m, ext, mass, flags = {}) {
  const warnings = [];
  let out;
  if (m.method === 'print') out = computePrint(m, ext, mass, flags, warnings);
  else if (m.method === 'sheet') out = computeSheet(m, ext, mass);
  else {
    // Mischbauweise: Blech-Chassis, ausgewählte Teile gedruckt
    out = computeSheet(m, ext, mass);
    out.method = 'mixed';
    out.printed = computePrint(m, ext, 0, flags, []);
    out.printed_parts = m.mixed?.printedParts?.length ? m.mixed.printedParts : ['wall_front'];
    out.material = `${out.material} + ${out.printed.material}`;
    out.joint_note = 'Gedruckte Teile auf Blechlaschen mit M3-Einpressmuttern/Nietmuttern schrauben.';
  }
  out.warnings = warnings;
  return out;
}

/** Schnelle Material- und Kostenschätzung für die Anzeige im Editor (der Generator rechnet genauer). */
export function estimateMaterial(mfg, ext, style) {
  const area = 2 * (ext[0] * ext[1] + ext[0] * ext[2] + ext[1] * ext[2]); // mm²
  const edges = 4 * (ext[0] + ext[1] + ext[2]); // mm
  if (mfg.method === 'print') {
    const t = mfg.panel_thickness;
    const panelVol = style === 'frame' ? 0 : area * t * 0.85;
    const s = mfg.frame_profile.size;
    const frameVol = style === 'panels' ? 0 : edges * s * s * (0.25 + mfg.print_settings.infill * 0.75) * (style === 'profile' ? 0.15 : 1);
    const trayVol = ext[1] * ext[2] * mfg.tray_thickness * 0.8;
    const grams = (panelVol + frameVol + trayVol) / 1000 * mfg.density_g_cm3;
    return { grams: Math.round(grams), cost_eur: r2(grams / 1000 * mfg.price_per_kg), filament_m: Math.round(grams / (mfg.density_g_cm3 * Math.PI * 0.0875 ** 2 * 100)) };
  }
  return { kg: mfg.estimated_sheet_mass_kg, cost_eur: mfg.cost_estimate_eur.total };
}

export function defaultManufacturing() {
  return {
    method: 'print',
    print: { material: 'PETG', nozzle: 0.4, printer: 'Bambu Lab A1 mini', bed: [180, 180, 180], insert: 'Einpressmutter M3 (Heat-Set)', pricePerKg: 20, split: true },
    sheet: { material: 'steel', finish: 'Pulverbeschichtet' },
    mixed: { printedParts: ['wall_front'] },
  };
}
