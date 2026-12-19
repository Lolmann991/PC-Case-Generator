// Tests ohne Abhängigkeiten: alle Vorlagen bauen, gegen das JSON-Schema prüfen, Rundreise Editor ↔ Spec.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildSpec, obbOverlap, resolveComponent } from '../src/spec.js';
import { TEMPLATES, migrateSettings, makeComp } from '../src/templates.js';
import { defaultManufacturing } from '../src/manufacturing.js';
import { seatTransform, firstFreeSeat, applySeat, nearestSeat, slotsUsed } from '../src/fit.js';
import { LIBRARY } from '../src/library.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const schema = JSON.parse(readFileSync(join(root, 'schema/pc-case-spec.schema.json'), 'utf8'));
let failures = 0;
const fail = (msg) => { failures++; console.error('  ✗ ' + msg); };
const ok = (msg) => console.log('  ✓ ' + msg);

// Mini-Validator für die genutzte Teilmenge von JSON Schema
function resolveRef(ref) { return ref.replace('#/', '').split('/').reduce((o, k) => o[k], schema); }
function typeOk(t, v) {
  const types = Array.isArray(t) ? t : [t];
  return types.some((x) => (x === 'integer' ? Number.isInteger(v) : x === 'array' ? Array.isArray(v) : x === 'null' ? v === null
    : x === 'object' ? v !== null && typeof v === 'object' && !Array.isArray(v) : typeof v === x));
}
function validate(s, v, path, errs) {
  if (s.$ref) return validate(resolveRef(s.$ref), v, path, errs);
  if (s.allOf) s.allOf.forEach((x) => validate(x, v, path, errs));
  if (s.type && !typeOk(s.type, v)) { errs.push(`${path}: Typ ${JSON.stringify(s.type)} erwartet`); return; }
  if ('const' in s && v !== s.const) errs.push(`${path}: muss ${s.const} sein`);
  if (s.enum && !s.enum.includes(v)) errs.push(`${path}: ${JSON.stringify(v)} nicht in ${s.enum.join(', ')}`);
  if (typeof v === 'number') {
    if (s.minimum !== undefined && v < s.minimum) errs.push(`${path}: < ${s.minimum}`);
    if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) errs.push(`${path}: ≤ ${s.exclusiveMinimum}`);
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) errs.push(`${path}: zu wenige Einträge`);
    if (s.maxItems !== undefined && v.length > s.maxItems) errs.push(`${path}: zu viele Einträge`);
    if (s.items) v.forEach((x, i) => validate(s.items, x, `${path}[${i}]`, errs));
  } else if (v && typeof v === 'object') {
    for (const k of s.required || []) if (!(k in v)) errs.push(`${path}: Feld "${k}" fehlt`);
    for (const [k, sub] of Object.entries(s.properties || {})) if (k in v && v[k] !== undefined) validate(sub, v[k], `${path}.${k}`, errs);
  }
}

console.log('Vorlagen');
for (const [key, t] of Object.entries(TEMPLATES)) {
  const state = t.make();
  state.variants = [{ id: 'v1', name: 'Blech', overrides: { manufacturing: { ...state.settings.manufacturing, method: 'sheet' } } }];
  const spec = buildSpec(state);
  const errs = [];
  validate(schema, JSON.parse(JSON.stringify(spec)), 'spec', errs);
  errs.length ? errs.slice(0, 5).forEach(fail) : ok(`${key}: Schema gültig`);
  const hard = spec.derived.collisions.filter((c) => c.severity === 'error').length + spec.derived.checks.filter((c) => c.severity === 'error').length;
  hard ? fail(`${key}: ${hard} Fehler (Kollision/Regel)`) : ok(`${key}: keine Kollisionen`);
  const again = buildSpec({ ...spec.editor_state, settings: migrateSettings(spec.editor_state.settings) });
  JSON.stringify(again.derived.exterior_size) === JSON.stringify(spec.derived.exterior_size) ? ok(`${key}: Rundreise stabil`) : fail(`${key}: Rundreise ändert Maße`);
  spec.variants.length === 1 && spec.variants[0].manufacturing.computed.method === 'sheet' ? ok(`${key}: Variante berechnet`) : fail(`${key}: Variante fehlt`);
}

console.log('Alle Komponententypen');
for (const type of Object.keys(LIBRARY)) {
  try {
    const r = resolveComponent(makeComp(type, type));
    if (r.built.size.some((x) => !(x > 0))) throw new Error('Größe ungültig');
    ok(`${type}: ${r.built.size.map((x) => Math.round(x)).join('×')} mm, ${r.built.holes.length} Löcher, ${r.built.ports.length} Anschlüsse`);
  } catch (e) { fail(`${type}: ${e.message}`); }
}

console.log('Kollision');
const a = resolveComponent(makeComp('custom', 'a', { width: 100, depth: 100, height: 100 }, [0, 0, 50]));
const b = resolveComponent(makeComp('custom', 'b', { width: 100, depth: 100, height: 100 }, [99, 0, 50], [0, 0, 45]));
const c = resolveComponent(makeComp('custom', 'c', { width: 100, depth: 100, height: 100 }, [100.2, 0, 50]));
obbOverlap(a.obb, b.obb) > 0 ? ok('gedrehte Boxen überlappen') : fail('gedrehte Überlappung nicht erkannt');
obbOverlap(a.obb, c.obb) === 0 ? ok('berührende Boxen gelten nicht als Kollision') : fail('Berührung als Kollision gewertet');

console.log('Steckplätze (GPU)');
{
  const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  // gedrehtes, verschobenes Board: erste Slotblech-Schraube liegt genau auf der Slotmitte
  const mb = makeComp('motherboard', 'MB', { formFactor: 'ATX' }, [40, -20, 300], [10, 25, 90]);
  const g = makeComp('gpu', 'G', { length: 300, height: 125, thickness: 55 });
  const comps = [mb, g];
  for (const k of [0, 3, 6]) {
    g.attach = { to: mb.id, slot: k }; applySeat(g, comps);
    const rm = resolveComponent(mb), rg = resolveComponent(g);
    const zLocal = rm.built.info.slot_centers_local_z[k];
    const bracket = rg.P(rg.built.holes.find((h) => h.role === 'bracket_screw').p);
    const local = rm.obb.axes[2].dot(bracket.clone().sub(rm.obb.c));
    Math.abs(local - zLocal) < 0.05 ? ok(`gedrehtes Board, Slot ${k + 1}: Slotblech auf Slotmitte`) : fail(`Slot ${k + 1}: Abweichung ${(local - zLocal).toFixed(2)} mm`);
  }
  const spec = buildSpec({ settings: TEMPLATES.atx.make().settings, components: comps });
  spec.derived.checks.some((c) => c.rule === 'gpu_slot_alignment') ? fail('Slotraster-Warnung trotz Steckplatz') : ok('keine Slotraster-Warnung');
  spec.components.find((c) => c.type === 'gpu').attached_to?.slot === 7 ? ok('Export: attached_to mit Slotnummer') : fail('attached_to fehlt');
  // zweite Karte bekommt den nächsten freien Slot unterhalb der ersten
  g.attach = { to: mb.id, slot: 0 }; applySeat(g, comps);
  const g2 = makeComp('gpu', 'G2', { length: 200, height: 110, thickness: 40 });
  const seat2 = firstFreeSeat(g2, [...comps, g2]);
  seat2?.slot === slotsUsed(g) ? ok(`zweite Karte → Slot ${seat2.slot + 1} (erste belegt ${slotsUsed(g)})`) : fail(`zweite Karte falsch: ${JSON.stringify(seat2)}`);
  // nach Verschieben rastet sie im nächsten Slot ein
  const moved = { ...g, position: seatTransform(g, mb, 4).position.map((v) => v + 7) };
  nearestSeat(moved, comps).slot === 4 ? ok('Einrasten: nächster Slot gefunden') : fail('Einrasten falsch');
  // Riser: Slotbleche der Karte liegen auf den Schrauben der Halterung (beide Kontaktkanten)
  for (const edge of ['unten', 'oben']) {
    const m = makeComp('gpumount', 'M', { slots: 3, edge }, [30, 100, 150], [0, 0, 30]);
    const c = makeComp('gpu', 'C', { preset: 'RTX 4070 Founders (244×112×40)' });
    c.attach = { to: m.id, slot: 0 }; applySeat(c, [m, c]);
    const rm = resolveComponent(m), rc = resolveComponent(c);
    const mh = rm.built.holes.filter((h) => h.role === 'bracket_screw').map((h) => rm.P(h.p).toArray());
    const ch = rc.built.holes.filter((h) => h.role === 'bracket_screw').map((h) => rc.P(h.p).toArray());
    const worst = Math.max(...ch.map((p) => Math.min(...mh.map((q) => dist(p, q)))));
    worst < 5 ? ok(`Riser (Kontaktkante ${edge}): Slotbleche auf der Halterung (max. ${worst.toFixed(1)} mm)`) : fail(`Riser ${edge}: ${worst.toFixed(1)} mm daneben`);
    obbOverlap(rm.obb, rc.obb) === 0 ? ok(`Riser (${edge}): Karte kollidiert nicht mit der Halterung`) : fail(`Riser ${edge}: Kollision`);
  }
}

console.log('Generator (Skill-Skript)');
const py = spawnSync('python3', ['--version']);
if (py.status !== 0) console.log('  – python3 nicht gefunden, übersprungen');
else {
  const dir = mkdtempSync(join(tmpdir(), 'pcg-'));
  const G = join(root, '.claude/skills/pc-case-skeleton/scripts/generate_skeleton.py');
  const m = (method) => { const x = defaultManufacturing(); x.method = method; return x; };
  for (const [key, t] of Object.entries(TEMPLATES)) {
    if (key === 'empty') continue;
    const st = t.make();
    const d = st.settings.design;
    st.variants = [
      { id: 'a', name: 'Blech', overrides: { style: 'panels', design: d, fixing: 'Schrauben', manufacturing: m('sheet') } },
      { id: 'b', name: 'Mix', overrides: { style: 'hybrid', design: d, fixing: 'Magnete', manufacturing: m('mixed') } },
      { id: 'c', name: 'Profil', overrides: { style: 'profile', profile: { size: '2020' }, design: { ...d, pattern: 'voronoi' }, fixing: 'Schrauben', manufacturing: m('print') } },
      { id: 'd', name: 'Platten', overrides: { style: 'panels', design: { ...d, pattern: 'slots' }, fixing: 'Rändelschrauben', manufacturing: m('print') } },
    ];
    const spec = buildSpec(st);
    const file = join(dir, `${key}.pccase.json`);
    writeFileSync(file, JSON.stringify(spec));
    const r = spawnSync('python3', [G, file, '-o', dir, '--all-variants', '--mc-samples', '300'], { encoding: 'utf8' });
    if (r.status !== 0) { fail(`${key}: Generator-Fehler\n${r.stderr}`); continue; }
    const rep = JSON.parse(readFileSync(join(dir, `${key}.report.json`), 'utf8'));
    const same = rep.exterior_size_mm.every((v, i) => Math.abs(v - spec.derived.exterior_size[i]) < 0.2);
    same ? ok(`${key}: Außenmaße wie im Editor (${rep.exterior_size_mm.map(Math.round).join('×')})`) : fail(`${key}: Generator ${rep.exterior_size_mm} ≠ Editor ${spec.derived.exterior_size}`);
    for (const v of ['', '.blech', '.mix', '.profil', '.platten']) {
      const rv = JSON.parse(readFileSync(join(dir, `${key}${v}.report.json`), 'utf8'));
      const loose = rv.warnings.filter((w) => w.includes('NICHT') || w.includes('nicht automatisch'));
      loose.length ? fail(`${key}${v}: ${loose.join(' | ')}`) : ok(`${key}${v || ' (Basis)'}: ${Object.keys(rv.parts).length} Teile, alles angebunden`);
    }
  }
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} Fehler` : '\nAlle Tests bestanden');
process.exitCode = failures ? 1 : 0;
