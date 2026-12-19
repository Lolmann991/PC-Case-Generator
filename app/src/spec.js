// Erzeugt die "pc-case-spec" JSON aus dem Editor-Zustand.
// Läuft im Browser und in Node (nutzt nur die Mathe-Klassen von three.js).
import { Matrix4, Euler, Vector3, Quaternion, MathUtils } from 'three';
import { LIBRARY, buildComponent, MB_STANDOFF } from './library.js';
import { computeManufacturing } from './manufacturing.js';

export const SPEC_FORMAT = 'pc-case-spec';
export const SPEC_VERSION = 1;

const r2 = (v) => Math.round(v * 100) / 100;
const v2a = (v) => [r2(v.x), r2(v.y), r2(v.z)];
const unit = (v) => [Math.round(v.x * 1e4) / 1e4, Math.round(v.y * 1e4) / 1e4, Math.round(v.z * 1e4) / 1e4].map((x) => (Object.is(x, -0) ? 0 : x));

export function compMatrix(comp) {
  const q = new Quaternion().setFromEuler(new Euler(
    MathUtils.degToRad(comp.rotation[0]), MathUtils.degToRad(comp.rotation[1]), MathUtils.degToRad(comp.rotation[2]), 'XYZ'));
  return new Matrix4().compose(new Vector3(...comp.position), q, new Vector3(1, 1, 1));
}

function makeObb(M, center, size) {
  const c = new Vector3(...center).applyMatrix4(M);
  const rot = new Matrix4().extractRotation(M);
  const axes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)].map((a) => a.applyMatrix4(rot).normalize());
  return { c, axes, half: size.map((s) => s / 2), size };
}

function obbAabb(o) {
  const ext = [0, 1, 2].map((i) => o.axes.reduce((s, a, k) => s + Math.abs(a.getComponent(i)) * o.half[k], 0));
  return { min: [o.c.x - ext[0], o.c.y - ext[1], o.c.z - ext[2]], max: [o.c.x + ext[0], o.c.y + ext[1], o.c.z + ext[2]] };
}

// Separating Axis Test für zwei OBBs. tol > 0 = Berührung zählt nicht als Kollision.
export function obbOverlap(a, b, tol = 0.5) {
  const axes = [...a.axes, ...b.axes];
  for (const x of a.axes) for (const y of b.axes) {
    const c = new Vector3().crossVectors(x, y);
    if (c.lengthSq() > 1e-8) axes.push(c.normalize());
  }
  const d = new Vector3().subVectors(b.c, a.c);
  let minPen = Infinity;
  for (const ax of axes) {
    const ra = a.axes.reduce((s, v, i) => s + Math.abs(v.dot(ax)) * a.half[i], 0);
    const rb = b.axes.reduce((s, v, i) => s + Math.abs(v.dot(ax)) * b.half[i], 0);
    const pen = ra + rb - Math.abs(d.dot(ax));
    if (pen <= tol) return 0;
    minPen = Math.min(minPen, pen);
  }
  return minPen; // Eindringtiefe in mm
}

function unionAabb(boxes) {
  if (!boxes.length) return { min: [0, 0, 0], max: [0, 0, 0] };
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], b.min[i]); max[i] = Math.max(max[i], b.max[i]); }
  return { min, max };
}

const roundBox = (b) => ({ min: b.min.map(r2), max: b.max.map(r2) });

/** Berechnet Weltdaten einer einzelnen Komponente. */
export function resolveComponent(comp) {
  const def = LIBRARY[comp.type];
  const built = buildComponent(comp);
  const M = compMatrix(comp);
  const rot = new Matrix4().extractRotation(M);
  const P = (p) => new Vector3(...p).applyMatrix4(M);
  const N = (n) => new Vector3(...n).applyMatrix4(rot).normalize();
  const obb = makeObb(M, [0, 0, 0], built.size);
  const keepouts = (built.keepouts || []).map((k) => ({ ...k, obb: makeObb(M, k.center, k.size) }));
  return { comp, def, built, M, obb, P, N, keepouts };
}

function obbJson(o) {
  return { center: v2a(o.c), size: o.size.map(r2), axes: { x: unit(o.axes[0]), y: unit(o.axes[1]), z: unit(o.axes[2]) }, aabb: roundBox(obbAabb(o)) };
}

const KEEP_IGNORE = { mainboard_components: ['cooler', 'gpu'] };

export function buildSpec(state) {
  const { settings, components } = state;
  const resolved = components.map(resolveComponent);
  const collisions = [];
  const warnings = [];

  // Kabelraum hinter dem Mainboard-Tray als harter Freiraum
  const derivedKeepouts = [];
  for (const r of resolved) {
    if (r.comp.type !== 'motherboard') continue;
    const depth = MB_STANDOFF + 3 + settings.cableSpace;
    const s = r.built.size;
    derivedKeepouts.push({
      owner: r.comp.id, role: 'tray_and_cable_space', hard: true,
      obb: makeObb(r.M, [s[0] / 2 + depth / 2, 0, 0], [depth, s[1], s[2]]),
    });
  }

  // Kollisionen
  const solid = resolved.filter((r) => !r.def.isKeepout);
  const keepComps = resolved.filter((r) => r.def.isKeepout);
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const pen = obbOverlap(solid[i].obb, solid[j].obb);
      if (pen) collisions.push({ severity: 'error', a: solid[i].comp.id, b: solid[j].comp.id, kind: 'component_overlap', depth_mm: r2(pen) });
    }
    for (const k of keepComps) {
      if (!k.comp.params.hard && k.comp.params.hard !== undefined) continue;
      const pen = obbOverlap(solid[i].obb, k.obb);
      if (pen) collisions.push({ severity: 'error', a: solid[i].comp.id, b: k.comp.id, kind: 'keepout_violation', depth_mm: r2(pen) });
    }
    for (const dk of derivedKeepouts) {
      if (dk.owner === solid[i].comp.id) continue;
      const pen = obbOverlap(solid[i].obb, dk.obb);
      if (pen) collisions.push({ severity: 'error', a: solid[i].comp.id, b: dk.owner, kind: 'blocks_tray_or_cable_space', depth_mm: r2(pen) });
    }
    for (const other of solid) {
      if (other === solid[i]) continue;
      for (const k of other.keepouts) {
        if ((KEEP_IGNORE[k.role] || []).includes(solid[i].comp.type)) continue;
        const pen = obbOverlap(solid[i].obb, k.obb);
        if (pen) collisions.push({ severity: 'warning', a: solid[i].comp.id, b: other.comp.id, kind: `soft_keepout:${k.role}`, depth_mm: r2(pen) });
      }
    }
  }
  for (const k of keepComps) {
    if (k.comp.params.hard === false) {
      for (const s of solid) {
        const pen = obbOverlap(s.obb, k.obb);
        if (pen) collisions.push({ severity: 'warning', a: s.comp.id, b: k.comp.id, kind: 'soft_keepout:user', depth_mm: r2(pen) });
      }
    }
  }

  // Innenraum / Außenmaße
  const boxes = [
    ...resolved.map((r) => obbAabb(r.obb)),
    ...resolved.flatMap((r) => r.keepouts.filter((k) => k.role !== 'mainboard_components').map((k) => obbAabb(k.obb))),
    ...derivedKeepouts.map((k) => obbAabb(k.obb)),
  ];
  const compBox = unionAabb(boxes);
  const c = settings.clearance;
  const interior = { min: compBox.min.map((v) => v - c), max: compBox.max.map((v) => v + c) };
  const innerSize = [0, 1, 2].map((i) => interior.max[i] - interior.min[i]);
  const totalMass = resolved.reduce((s, r) => s + (r.built.mass || 0), 0);
  const totalHeat = resolved.reduce((s, r) => s + (r.built.heat || 0), 0);
  const hot = resolved.some((r) => ['gpu', 'psu'].includes(r.comp.type));

  // Fertigung zuerst mit Innenmaßen, dann Außenmaße mit der berechneten Wandstärke
  let mfg = computeManufacturing(settings.manufacturing, innerSize, totalMass, { hotComponents: hot });
  // Wandaufbau wie im Generator: Platten-Bauweise = Wandstärke, Rahmen/Hybrid = Profilstärke
  const wall = settings.style === 'panels'
    ? (mfg.method === 'print' ? mfg.panel_thickness : mfg.chassis_thickness)
    : mfg.frame_profile.size;
  const extSize = innerSize.map((s) => s + 2 * wall);
  extSize[2] += settings.feetHeight;
  mfg = computeManufacturing(settings.manufacturing, extSize, totalMass, { hotComponents: hot });
  const exterior = {
    min: [interior.min[0] - wall, interior.min[1] - wall, interior.min[2] - wall - settings.feetHeight],
    max: interior.max.map((v) => v + wall),
  };

  // Luftstrom-Heuristik
  const centerV = new Vector3(...[0, 1, 2].map((i) => (interior.min[i] + interior.max[i]) / 2));
  let intake = 0, exhaust = 0;
  for (const r of resolved) {
    if (!['fan', 'radiator'].includes(r.comp.type)) continue;
    for (const a of r.built.airflow || []) {
      const p = r.P(a.p), d = r.N(a.dir);
      const n = r.comp.type === 'radiator' ? Number(r.comp.params.fans) || 1 : 1;
      if (d.dot(new Vector3().subVectors(centerV, p)) > 0) intake += n; else exhaust += n;
    }
  }

  const types = new Set(components.map((x) => x.type));
  if (!types.has('motherboard')) warnings.push('Kein Mainboard platziert.');
  if (!types.has('psu')) warnings.push('Kein Netzteil platziert.');
  if (types.has('gpu') && intake + exhaust === 0) warnings.push('Grafikkarte ohne Gehäuselüfter: Luftstrom prüfen.');
  if (intake + exhaust > 0 && intake === 0) warnings.push('Nur Abluft-Lüfter: Unterdruck, Staub kommt durch alle Spalten.');
  warnings.push(...mfg.warnings);

  const compJson = resolved.map((r) => {
    const out = {
      id: r.comp.id,
      type: r.comp.type,
      type_label: r.def.label,
      label: r.comp.label,
      params: r.comp.params,
      transform: { position: r.comp.position.map(r2), rotation_deg: r.comp.rotation.map(r2), euler_order: 'XYZ' },
      world: obbJson(r.obb),
      mass_kg: r2(r.built.mass || 0),
      heat_w: r.built.heat || 0,
      mounting_holes: (r.built.holes || []).map((h) => ({
        position: v2a(r.P(h.p)), normal: unit(r.N(h.n)), thread: h.thread, role: h.role,
        clearance_d: h.clearance_d ?? 3.4, ...(h.standoff_height ? { standoff_height: h.standoff_height } : {}),
      })),
      openings: (r.built.openings || []).map((o) => ({
        shape: o.shape, role: o.role, center: v2a(r.P(o.center)), normal: unit(r.N(o.n)),
        ...(o.shape === 'rect' ? { u: unit(r.N(o.u)), width: r2(o.width), height: r2(o.height) } : { diameter: r2(o.diameter) }),
        ...(o.slots ? { slots: o.slots, slot_pitch: o.slot_pitch } : {}),
      })),
      keepouts: r.keepouts.map((k) => ({ role: k.role, hard: !!k.hard, ...obbJson(k.obb) })),
      airflow: (r.built.airflow || []).map((a) => ({ position: v2a(r.P(a.p)), direction: unit(r.N(a.dir)), kind: a.kind })),
    };
    if (r.def.isKeepout) out.keepout = { hard: r.comp.params.hard !== false, purpose: r.comp.params.purpose };
    if (r.built.info) out.info = r.built.info;
    if (r.comp.customHoles) out.custom_holes = true;
    return out;
  });

  return {
    format: SPEC_FORMAT,
    version: SPEC_VERSION,
    generator: 'PC-Case-Generator Editor 0.1',
    created: new Date().toISOString(),
    units: 'mm',
    coordinate_system: {
      x: 'Breite: links -> rechts (von vorne gesehen)',
      y: 'Tiefe: vorne -> hinten (Front = kleines y)',
      z: 'Höhe: unten -> oben',
      handedness: 'rechtshändig, Z oben',
    },
    conventions: {
      mounting_hole_normal: 'zeigt von der Komponente weg zur tragenden Struktur (dort sitzt Wand/Halter/Abstandsbolzen)',
      opening_normal: 'zeigt aus der Komponente heraus zur Wand, die an dieser Stelle einen Ausschnitt braucht',
      rect_opening: 'width entlang u, height entlang normal x u',
      world_axes: 'lokale Achsen der Komponente in Weltkoordinaten (Spalten der Rotationsmatrix)',
      hole_patterns: 'Richtwerte nach Standard, vor Fertigung prüfen',
    },
    case: {
      name: settings.name,
      style: settings.style,
      clearance_mm: settings.clearance,
      cable_space_mm: settings.cableSpace,
      side_window: settings.sideWindow,
      window_side: settings.windowSide,
      feet_height_mm: settings.feetHeight,
      dust_filters: settings.dustFilters,
      ventilation: settings.ventilation,
      notes: settings.notes,
    },
    manufacturing: {
      input: settings.manufacturing,
      computed: mfg,
    },
    components: compJson,
    derived: {
      components_aabb: roundBox(compBox),
      interior_aabb: roundBox(interior),
      interior_size: innerSize.map(r2),
      exterior_aabb: roundBox(exterior),
      exterior_size: extSize.map(r2),
      volume_l: r2((extSize[0] * extSize[1] * extSize[2]) / 1e6),
      total_component_mass_kg: r2(totalMass),
      total_heat_w: totalHeat,
      airflow: { intake_fans: intake, exhaust_fans: exhaust },
      tray_and_cable_space: derivedKeepouts.map((k) => ({ owner: k.owner, ...obbJson(k.obb) })),
      collisions,
      warnings,
    },
    editor_state: { settings, components },
  };
}
