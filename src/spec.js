// Erzeugt die "pc-case-spec" JSON aus dem Editor-Zustand.
// Läuft im Browser und in Node (nutzt nur die Mathe-Klassen von three.js).
import { Matrix4, Euler, Vector3, Quaternion, MathUtils } from 'three';
import { LIBRARY, buildComponent, MB_STANDOFF, CABLES } from './library.js';
import { computeManufacturing, estimateMaterial, PROFILES } from './manufacturing.js';
import { analyseCables, analyseThermal, analyseStability, analyseCompat } from './analysis.js';

export const SPEC_FORMAT = 'pc-case-spec';
export const SPEC_VERSION = 2;
export const SCHEMA_URL = 'schema/pc-case-spec.schema.json';

const r2 = (v) => Math.round(v * 100) / 100;
const v2a = (v) => [r2(v.x), r2(v.y), r2(v.z)];
const unit = (v) => [v.x, v.y, v.z].map((x) => Math.round(x * 1e4) / 1e4).map((x) => (Object.is(x, -0) ? 0 : x));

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

export function obbAabb(o) {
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

/** Wandaufbau (Abstand Innenraum → Außenkante) je Bauweise. */
export function wallOffset(settings, mfg) {
  if (settings.style === 'panels') return mfg.method === 'print' ? mfg.panel_thickness : mfg.chassis_thickness;
  // Alu-Profil: Platten sitzen außen auf dem Profilrahmen
  if (settings.style === 'profile') return (PROFILES[settings.profile?.size] || PROFILES['2020']).size + mfg.panel_thickness;
  return mfg.frame_profile.size;
}

/** Kern: Kollisionen, Hüllmaße und Fertigung für ein Einstellungs-Set. */
function computeCore(settings, resolved) {
  const collisions = [];
  const derivedKeepouts = [];
  for (const r of resolved) {
    if (r.comp.type !== 'motherboard') continue;
    const depth = MB_STANDOFF + 3 + settings.cableSpace;
    const s = r.built.size;
    derivedKeepouts.push({ owner: r.comp.id, role: 'tray_and_cable_space', hard: true, obb: makeObb(r.M, [s[0] / 2 + depth / 2, 0, 0], [depth, s[1], s[2]]) });
  }

  const internal = resolved.filter((r) => !r.def.external);
  const solid = internal.filter((r) => !r.def.isKeepout);
  const keepComps = internal.filter((r) => r.def.isKeepout);
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const pen = obbOverlap(solid[i].obb, solid[j].obb);
      if (pen) collisions.push({ severity: 'error', a: solid[i].comp.id, b: solid[j].comp.id, kind: 'component_overlap', depth_mm: r2(pen) });
    }
    for (const k of keepComps) {
      const pen = obbOverlap(solid[i].obb, k.obb);
      if (pen) collisions.push({ severity: k.comp.params.hard === false ? 'warning' : 'error', a: solid[i].comp.id, b: k.comp.id, kind: k.comp.params.hard === false ? 'soft_keepout:user' : 'keepout_violation', depth_mm: r2(pen) });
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
  // Außenteile untereinander
  const ext = resolved.filter((r) => r.def.external);
  for (let i = 0; i < ext.length; i++) for (let j = i + 1; j < ext.length; j++) {
    const pen = obbOverlap(ext[i].obb, ext[j].obb);
    if (pen) collisions.push({ severity: 'error', a: ext[i].comp.id, b: ext[j].comp.id, kind: 'component_overlap', depth_mm: r2(pen) });
  }

  const boxes = [
    ...internal.map((r) => obbAabb(r.obb)),
    ...internal.flatMap((r) => r.keepouts.filter((k) => k.role !== 'mainboard_components').map((k) => obbAabb(k.obb))),
    ...derivedKeepouts.map((k) => obbAabb(k.obb)),
    // Schraublöcher außerhalb der Box (z. B. Slotblech-Schrauben) brauchen ebenfalls Struktur
    ...internal.flatMap((r) => (r.built.holes || []).map((h) => { const p = r.P(h.p).toArray(); return { min: p, max: p }; })),
  ];
  const compBox = unionAabb(boxes);
  const c = settings.clearance;
  const interior = { min: compBox.min.map((v) => v - c), max: compBox.max.map((v) => v + c) };
  // Wie der Generator: Wände an direkt angeschraubte Komponenten heranziehen (bündige Montage)
  const snapped = [];
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
    const bound = s > 0 ? compBox.max[a] : compBox.min[a];
    const hit = solid.find((r) => r.comp.type !== 'motherboard' && (r.built.holes || []).some((h) => {
      const n = r.N(h.n).toArray();
      return Math.abs(n[a]) >= 0.95 && Math.sign(n[a]) === s && Math.abs(r.P(h.p).toArray()[a] - bound) <= 1;
    }));
    if (hit) {
      if (s > 0) interior.max[a] = bound; else interior.min[a] = bound;
      snapped.push({ axis: 'xyz'[a], sign: s, component: hit.comp.id });
    }
  }
  const innerSize = [0, 1, 2].map((i) => interior.max[i] - interior.min[i]);
  const totalMass = resolved.reduce((s, r) => s + (r.built.mass || 0), 0);
  const hot = resolved.some((r) => ['gpu', 'psu'].includes(r.comp.type));

  let mfg = computeManufacturing(settings.manufacturing, innerSize, totalMass, { hotComponents: hot });
  // Rollen ersetzen die Füße
  const feet = resolved.some((r) => r.def.external && r.comp.type === 'caster') ? 0 : (settings.feetHeight || 0);
  let wall = wallOffset(settings, mfg);
  let extSize = innerSize.map((s) => s + 2 * wall);
  extSize[2] += feet;
  mfg = computeManufacturing(settings.manufacturing, extSize, totalMass, { hotComponents: hot });
  // Wandstärke hängt von den Außenmaßen ab: mit dem endgültigen Ergebnis nachziehen
  wall = wallOffset(settings, mfg);
  extSize = innerSize.map((s) => s + 2 * wall);
  extSize[2] += feet;
  const exterior = {
    min: [interior.min[0] - wall, interior.min[1] - wall, interior.min[2] - wall - feet],
    max: interior.max.map((v) => v + wall),
  };
  const material = estimateMaterial(mfg.method === 'mixed' ? mfg : mfg, extSize, settings.style);
  return { collisions, derivedKeepouts, compBox, interior, innerSize, exterior, extSize, mfg, totalMass, wall, material, snapped };
}

export function buildSpec(state) {
  const { settings, components } = state;
  const resolved = components.map(resolveComponent);
  const core = computeCore(settings, resolved);
  const { collisions, derivedKeepouts, compBox, interior, innerSize, exterior, extSize, mfg, totalMass, material } = core;
  const warnings = [];
  const totalHeat = resolved.reduce((s, r) => s + (r.built.heat || 0), 0);

  const centerV = new Vector3(...[0, 1, 2].map((i) => (interior.min[i] + interior.max[i]) / 2));
  const thermal = analyseThermal(resolved, centerV, settings);
  const cables = analyseCables(resolved, settings);
  const shellMass = mfg.method === 'print' ? (material.grams || 0) / 1000 : (mfg.estimated_sheet_mass_kg || 0);
  const stability = analyseStability(resolved, exterior, shellMass);

  const types = new Set(components.map((x) => x.type));
  if (!types.has('motherboard')) warnings.push('Kein Mainboard platziert.');
  if (!types.has('psu')) warnings.push('Kein Netzteil platziert.');
  if (types.has('gpu') && thermal.intake_fans + thermal.exhaust_fans === 0) warnings.push('Grafikkarte ohne Gehäuselüfter: Luftstrom prüfen.');
  if (thermal.intake_fans + thermal.exhaust_fans > 0 && thermal.intake_fans === 0) warnings.push('Nur Abluft-Lüfter: Unterdruck, Staub kommt durch alle Spalten.');
  warnings.push(...mfg.warnings);

  const derived = {
    components_aabb: roundBox(compBox),
    interior_aabb: roundBox(interior),
    snapped_walls: core.snapped,
    interior_size: innerSize.map(r2),
    exterior_aabb: roundBox(exterior),
    exterior_size: extSize.map(r2),
    volume_l: r2((extSize[0] * extSize[1] * extSize[2]) / 1e6),
    total_component_mass_kg: r2(totalMass),
    total_heat_w: totalHeat,
    airflow: { intake_fans: thermal.intake_fans, exhaust_fans: thermal.exhaust_fans },
    thermal,
    cables,
    stability,
    material_estimate: material,
    tray_and_cable_space: derivedKeepouts.map((k) => ({ owner: k.owner, ...obbJson(k.obb) })),
    collisions,
    warnings,
  };
  derived.checks = analyseCompat(resolved, settings, derived);
  if (settings.target?.enabled) {
    const t = settings.target;
    derived.target = {
      max_size: [t.maxWidth, t.maxDepth, t.maxHeight], max_volume_l: t.maxVolume,
      ok: !derived.checks.some((c) => c.rule.startsWith('target_')),
    };
  }

  const compJson = resolved.map((r) => {
    const out = {
      id: r.comp.id,
      type: r.comp.type,
      type_label: r.def.label,
      label: r.comp.label,
      params: r.comp.params,
      ...(r.comp.groupId ? { group: r.comp.groupId } : {}),
      ...(r.comp.attach ? { attached_to: { id: r.comp.attach.to, type: resolved.find((x) => x.comp.id === r.comp.attach.to)?.comp.type, slot: (r.comp.attach.slot || 0) + 1 } } : {}),
      external: !!r.def.external,
      mount_method: r.built.mount,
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
      airflow: r.built.airflow.map((a) => ({ position: v2a(r.P(a.p)), direction: unit(r.N(a.dir)), kind: a.kind, ...(a.cfm ? { cfm: a.cfm } : {}) })),
      ports: r.built.ports.map((p) => ({ kind: p.kind, label: CABLES[p.kind]?.label || p.kind, dir: p.dir, position: v2a(r.P(p.p)) })),
    };
    if (r.def.isKeepout) out.keepout = { hard: r.comp.params.hard !== false, purpose: r.comp.params.purpose };
    if (r.built.info) out.info = r.built.info;
    if (r.comp.customHoles) out.custom_holes = true;
    return out;
  });

  // Varianten (gleiche Komponenten, andere Fertigung/Bauweise)
  const variants = (state.variants || []).map((v) => {
    const s = { ...settings, ...v.overrides, manufacturing: v.overrides.manufacturing || settings.manufacturing };
    const vc = computeCore(s, resolved);
    return {
      id: v.id, name: v.name,
      case_overrides: { style: s.style, design: s.design, fixing: s.fixing, profile: s.profile },
      manufacturing: { input: s.manufacturing, computed: vc.mfg },
      summary: { exterior_size: vc.extSize.map(r2), volume_l: r2(vc.extSize.reduce((a, b) => a * b, 1) / 1e6), material_estimate: vc.material },
    };
  });

  return {
    $schema: SCHEMA_URL,
    format: SPEC_FORMAT,
    version: SPEC_VERSION,
    generator: 'PC-Case-Generator Editor 0.2',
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
      external: 'external=true: Teil sitzt außen am Gehäuse (Griff, Rollen) und wird an die Außenfläche angedockt',
      hole_patterns: 'Richtwerte nach Standard, vor Fertigung prüfen',
    },
    case: {
      name: settings.name,
      style: settings.style,
      orientation: settings.orientation,
      goal: settings.goal,
      clearance_mm: settings.clearance,
      cable_space_mm: settings.cableSpace,
      side_window: settings.sideWindow,
      window_side: settings.windowSide,
      feet_height_mm: settings.feetHeight,
      dust_filters: settings.dustFilters,
      ventilation: settings.ventilation,
      fixing: settings.fixing,
      design: settings.manufacturing.method === 'sheet' ? { corner_radius: 0, chamfer: 0, pattern: 'round', note: 'Blech: funktional' } : {
        corner_radius: settings.design.cornerRadius, chamfer: settings.design.chamfer, pattern: settings.design.pattern,
      },
      profile: settings.style === 'profile' ? { size: settings.profile.size, ...PROFILES[settings.profile.size] } : undefined,
      target: settings.target?.enabled ? settings.target : undefined,
      notes: settings.notes,
    },
    manufacturing: { input: settings.manufacturing, computed: mfg },
    variants,
    components: compJson,
    derived,
    editor_state: { settings, components, variants: state.variants || [] },
  };
}
