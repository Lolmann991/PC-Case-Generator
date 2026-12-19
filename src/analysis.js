// Analysen über die platzierten Komponenten: Kompatibilität, Kabelwege, Temperatur, Kippsicherheit, Zielmaße.
// Alle Funktionen sind rein (kein DOM) und laufen im Browser wie in Node.
import { Vector3 } from 'three';
import { CABLES, MB_STANDOFF } from './library.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const v2a = (v) => [r2(v.x), r2(v.y), r2(v.z)];

function aabbOf(o) {
  const ext = [0, 1, 2].map((i) => o.axes.reduce((s, a, k) => s + Math.abs(a.getComponent(i)) * o.half[k], 0));
  return { min: [o.c.x - ext[0], o.c.y - ext[1], o.c.z - ext[2]], max: [o.c.x + ext[0], o.c.y + ext[1], o.c.z + ext[2]] };
}
const overlap1 = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

// ------------------------------------------------------------------ Kabel
function cablePlane(resolved, settings) {
  const mb = resolved.find((r) => r.comp.type === 'motherboard');
  if (!mb) return null;
  const n = mb.N([1, 0, 0]);
  const back = mb.P([mb.built.size[0] / 2, 0, 0]);
  const depth = MB_STANDOFF + 3 + settings.cableSpace / 2;
  return { point: back.clone().addScaledVector(n, depth), normal: n, mb };
}

function route(a, b, plane) {
  // Manhattan-Route, wenn möglich hinter dem Tray: a → Kabelebene → (entlang der Ebene) → b
  const pts = [a.clone()];
  if (plane) {
    const pa = a.clone().addScaledVector(plane.normal, plane.normal.dot(new Vector3().subVectors(plane.point, a)));
    const pb = b.clone().addScaledVector(plane.normal, plane.normal.dot(new Vector3().subVectors(plane.point, b)));
    pts.push(pa);
    // in der Ebene erst vertikal (Z), dann horizontal
    pts.push(new Vector3(pa.x, pa.y, pb.z).addScaledVector(plane.normal, plane.normal.dot(new Vector3().subVectors(plane.point, new Vector3(pa.x, pa.y, pb.z)))));
    pts.push(pb);
  } else {
    pts.push(new Vector3(a.x, a.y, b.z), new Vector3(b.x, a.y, b.z));
  }
  pts.push(b.clone());
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += pts[i].distanceTo(pts[i - 1]);
  return { pts, len };
}

export function analyseCables(resolved, settings) {
  const plane = cablePlane(resolved, settings);
  const outs = [];
  for (const r of resolved) for (const p of r.built.ports) if (p.dir === 'out') outs.push({ r, p, pos: r.P(p.p) });
  const cables = [];
  const missing = [];
  for (const r of resolved) {
    for (const p of r.built.ports) {
      if (p.dir !== 'in') continue;
      const spec = CABLES[p.kind];
      if (!spec) continue;
      const target = r.P(p.p);
      let src = null;
      for (const type of spec.source) {
        const cands = outs.filter((o) => o.p.kind === p.kind && o.r.comp.type === type && o.r !== r);
        if (cands.length) { src = cands.sort((x, y) => x.pos.distanceTo(target) - y.pos.distanceTo(target))[0]; break; }
      }
      if (!src) { missing.push({ comp: r.comp.id, label: r.comp.label, kind: p.kind, cable: spec.label }); continue; }
      // Riser verlaufen direkt, nicht hinter dem Tray
      const useTray = plane && p.kind !== 'riser' && p.kind !== 'video';
      const { pts, len } = route(src.pos, target, useTray ? plane : null);
      const std = p.length || spec.std;
      const length = Math.round(len * 1.1); // 10 % Zuschlag für Biegungen
      cables.push({
        kind: p.kind, cable: spec.label, from: src.r.comp.id, to: r.comp.id,
        from_label: src.r.comp.label, to_label: r.comp.label,
        length_mm: length, standard_mm: std, ok: length <= std,
        path: pts.map(v2a),
      });
    }
  }
  return { cables, missing, cable_plane: plane ? { point: v2a(plane.point), normal: v2a(plane.normal) } : null };
}

// ------------------------------------------------------------------ Temperatur
export function analyseThermal(resolved, interiorCenter, settings = {}) {
  const open = settings.style === 'frame' || settings.orientation === 'bench';
  let intake = 0, exhaust = 0, intakeFans = 0, exhaustFans = 0;
  for (const r of resolved) {
    for (const a of r.built.airflow) {
      if (!a.cfm) continue;
      const p = r.P(a.p), d = r.N(a.dir);
      const n = r.comp.type === 'radiator' ? Number(r.comp.params.fans) || 1 : 1;
      if (d.dot(new Vector3().subVectors(interiorCenter, p)) > 0) { intake += a.cfm; intakeFans += n; }
      else { exhaust += a.cfm; exhaustFans += n; }
    }
  }
  // Netzteil führt seine Wärme selbst ab
  const heat = resolved.filter((r) => r.comp.type !== 'psu').reduce((s, r) => s + (r.built.heat || 0), 0);
  const passive = 6; // Konvektion durch Öffnungen
  const cfm = intake && exhaust ? (intake + exhaust) / 2 : Math.max(intake, exhaust) * 0.6 + passive;
  const m3s = cfm * 0.000471947;
  // offene Gestelle: freie Konvektion, praktisch keine Innenraumerwärmung
  const dT = open ? Math.min(3, heat / 200) : heat / (1206 * Math.max(m3s, 0.002));
  const rating = dT <= 5 ? 'sehr gut' : dT <= 10 ? 'gut' : dT <= 15 ? 'mittel' : 'kritisch';
  const pressure = intake > exhaust * 1.1 ? 'Überdruck' : exhaust > intake * 1.1 ? 'Unterdruck' : 'ausgeglichen';
  return {
    intake_fans: intakeFans, exhaust_fans: exhaustFans,
    intake_cfm: Math.round(intake), exhaust_cfm: Math.round(exhaust),
    heat_inside_w: heat, delta_t_k: r1(dT), rating: open ? 'offen' : rating, pressure: open ? 'offen' : pressure,
    note: 'Grobe Abschätzung: ΔT = P / (ρ·cp·V̇), Luftdurchsatz der Lüfter ohne Gitterverluste.',
  };
}

// ------------------------------------------------------------------ Kippsicherheit
export function analyseStability(resolved, exterior, shellMassKg) {
  let m = 0;
  const c = new Vector3();
  for (const r of resolved) {
    if (r.def.isKeepout) continue;
    const mass = r.built.mass || 0;
    c.addScaledVector(r.obb.c, mass);
    m += mass;
  }
  const shellCenter = new Vector3(...[0, 1, 2].map((i) => (exterior.min[i] + exterior.max[i]) / 2));
  c.addScaledVector(shellCenter, shellMassKg);
  m += shellMassKg;
  if (m <= 0) return null;
  c.divideScalar(m);
  const inset = 20;
  const fx0 = exterior.min[0] + inset, fx1 = exterior.max[0] - inset;
  const fy0 = exterior.min[1] + inset, fy1 = exterior.max[1] - inset;
  const h = Math.max(1, c.z - exterior.min[2]);
  const dists = { links: c.x - fx0, rechts: fx1 - c.x, vorne: c.y - fy0, hinten: fy1 - c.y };
  const [worstDir, worst] = Object.entries(dists).sort((a, b) => a[1] - b[1])[0];
  const angle = (Math.atan2(worst, h) * 180) / Math.PI;
  return {
    center_of_mass: v2a(c), total_mass_kg: r2(m), shell_mass_kg: r2(shellMassKg),
    tip_angle_deg: r1(angle), weakest_direction: worstDir,
    ok: angle >= 10,
    note: 'Kippwinkel bis der Schwerpunkt über die Fußkante wandert. Richtwert ≥ 10° (IEC 62368-1 Kipptest).',
  };
}

// ------------------------------------------------------------------ Kompatibilität / Regeln
export function analyseCompat(resolved, settings, derived) {
  const issues = [];
  const add = (severity, rule, text, ids = []) => issues.push({ severity, rule, text, ids });
  const byType = (t) => resolved.filter((r) => r.comp.type === t);
  const mb = byType('motherboard')[0];

  // GPU-Länge vs. Front-Lüfter/Radiator
  for (const g of byType('gpu')) {
    const ga = aabbOf(g.obb);
    for (const f of [...byType('fan'), ...byType('radiator')]) {
      const fa = aabbOf(f.obb);
      const ox = overlap1(ga.min[0], ga.max[0], fa.min[0], fa.max[0]);
      const oz = overlap1(ga.min[2], ga.max[2], fa.min[2], fa.max[2]);
      if (ox <= 0 || oz <= 0) continue;
      const gap = Math.max(ga.min[1] - fa.max[1], fa.min[1] - ga.max[1]);
      if (gap >= 0 && gap < 10) add('warning', 'gpu_vs_front_cooling', `${g.comp.label} endet nur ${r1(gap)} mm vor ${f.comp.label}: Luftstrom/Schläuche prüfen (≥ 10 mm empfohlen).`, [g.comp.id, f.comp.id]);
    }
    const mount = byType('gpumount')[0];
    if ((g.built.mass > 1.5 || Number(g.comp.params.length) > 300) && !mount) {
      add('info', 'gpu_sag', `${g.comp.label} ist lang/schwer (${g.comp.params.length} mm, ${g.built.mass} kg): GPU-Stütze einplanen.`, [g.comp.id]);
    }
    // Slotraster
    if (mb && !mount && !g.comp.attach && mb.built.info?.slot_centers_local_z) {
      const bracket = g.built.holes.find((h) => h.role === 'bracket_screw');
      if (bracket) {
        const w = g.P(bracket.p);
        const local = mb.obb.axes[2].dot(new Vector3().subVectors(w, mb.obb.c));
        const target = mb.built.info.slot_centers_local_z.map((z) => z - 0);
        const best = Math.min(...target.map((z) => Math.abs(local - z)));
        if (best > 3) add('warning', 'gpu_slot_alignment', `${g.comp.label} sitzt nicht auf dem Slotraster des Mainboards (Abweichung ${r1(best)} mm). Im Inspektor unter „Steckplatz“ einen PCIe-Slot wählen, dann sitzt sie automatisch richtig.`, [g.comp.id]);
      }
    }
  }

  // Kühler sitzt auf dem Board?
  if (mb) for (const k of byType('cooler')) {
    const d = Math.abs(mb.obb.axes[0].dot(new Vector3().subVectors(k.obb.c, mb.obb.c))) - k.obb.half[0] - mb.obb.half[0];
    if (d > 15) add('info', 'cooler_offset', `${k.comp.label} schwebt ${r1(d)} mm vor dem Mainboard: auf den Sockel setzen.`, [k.comp.id]);
  }

  // Netzteil-Lüfter Richtung Boden braucht Füße
  for (const p of byType('psu')) {
    if (p.comp.params.fanSide === 'unten' && settings.feetHeight < 10 && settings.orientation !== 'bench') {
      add('warning', 'psu_intake', `${p.comp.label} saugt nach unten an, Füße sind nur ${settings.feetHeight} mm hoch (≥ 10 mm empfohlen).`, [p.comp.id]);
    }
  }

  // Riser-Länge
  for (const m of byType('gpumount')) {
    const need = derived.cables?.cables.find((c) => c.kind === 'riser' && c.to === m.comp.id);
    if (need && !need.ok) add('error', 'riser_length', `Riser-Kabel zu kurz: benötigt ca. ${need.length_mm} mm, gewählt ${need.standard_mm} mm.`, [m.comp.id]);
    if (m.built.info?.pcie_gen === '5.0' && need && need.length_mm > 250) add('warning', 'riser_gen5', 'PCIe 5.0 über Riser > 250 mm ist oft instabil: auf 4.0 stellen oder kürzer planen.', [m.comp.id]);
  }

  // Radiator-Schläuche vs. Kühler-Mischung
  if (byType('radiator').length && byType('cooler').some((c) => c.comp.params.preset !== 'AIO-Pumpe' && c.comp.params.height > 60)) {
    add('info', 'aio_and_air', 'Radiator und großer Luftkühler zugleich platziert: ist das gewollt (z. B. Custom-Loop für die GPU)?');
  }

  // Zielmaße
  const t = settings.target;
  if (t?.enabled) {
    const ext = derived.exterior_size;
    const names = ['Breite', 'Tiefe', 'Höhe'];
    const lim = [t.maxWidth, t.maxDepth, t.maxHeight];
    lim.forEach((L, i) => {
      if (L > 0 && ext[i] > L) {
        // größter Verursacher auf dieser Achse
        const contrib = resolved.filter((r) => !r.def.external).map((r) => ({ r, a: aabbOf(r.obb) }))
          .sort((x, y) => (y.a.max[i] - y.a.min[i]) - (x.a.max[i] - x.a.min[i]))[0];
        add('error', 'target_size', `${names[i]} ${r1(ext[i])} mm überschreitet das Ziel ${L} mm um ${r1(ext[i] - L)} mm${contrib ? ` (größtes Teil auf dieser Achse: ${contrib.r.comp.label})` : ''}.`);
      }
    });
    if (t.maxVolume > 0 && derived.volume_l > t.maxVolume) add('error', 'target_volume', `Volumen ${r1(derived.volume_l)} l überschreitet das Ziel ${t.maxVolume} l.`);
  }

  // Kabel
  for (const c of derived.cables?.cables || []) {
    if (!c.ok && c.kind !== 'riser') add('warning', 'cable_length', `${c.cable} ${c.from_label} → ${c.to_label}: ca. ${c.length_mm} mm, Standard ${c.standard_mm} mm, Verlängerung nötig.`, [c.from, c.to]);
  }
  for (const m of derived.cables?.missing || []) {
    if (['atx24', 'eps8', 'pcie8', 'hpwr', 'sata_power'].includes(m.kind)) add('info', 'cable_source', `${m.label}: keine Quelle für ${m.cable} (Netzteil fehlt?).`, [m.comp]);
  }

  // Temperatur & Kipp
  const th = derived.thermal;
  if (th && th.heat_inside_w > 50 && th.rating === 'kritisch') add('warning', 'thermal', `Innenraum erwärmt sich um ca. ${th.delta_t_k} K: mehr Lüfter oder größere Öffnungen einplanen.`);
  const st = derived.stability;
  if (st && !st.ok && settings.orientation !== 'bench') add('warning', 'stability', `Kippwinkel nur ${st.tip_angle_deg}° (Richtung ${st.weakest_direction}): Füße breiter setzen oder schwere Teile tiefer platzieren.`);
  return issues;
}
