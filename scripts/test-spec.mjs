// Tests ohne Abhängigkeiten: alle Vorlagen bauen, gegen das JSON-Schema prüfen, Rundreise Editor ↔ Spec.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildSpec, obbOverlap, resolveComponent } from '../src/spec.js';
import { TEMPLATES, migrateSettings, makeComp } from '../src/templates.js';
import { defaultManufacturing } from '../src/manufacturing.js';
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
