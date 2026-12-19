// Erzeugt Beispiel-Spec-Dateien in ../examples (ohne Browser) und prüft alle Vorlagen.
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildSpec } from '../src/spec.js';
import { TEMPLATES } from '../src/templates.js';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples');
mkdirSync(out, { recursive: true });
let bad = 0;
for (const [key, t] of Object.entries(TEMPLATES)) {
  if (key === 'empty') continue;
  const spec = buildSpec(t.make());
  writeFileSync(join(out, `${key}.pccase.json`), JSON.stringify(spec, null, 2));
  const d = spec.derived;
  const errs = [...d.collisions.filter((c) => c.severity === 'error'), ...d.checks.filter((c) => c.severity === 'error')];
  bad += errs.length;
  console.log(`${key.padEnd(9)} ${d.exterior_size.map((v) => v.toFixed(0)).join('×')} mm ${d.volume_l} l | ΔT ${d.thermal.delta_t_k} K | Kipp ${d.stability?.tip_angle_deg}° | Kabel ${d.cables.cables.length} | Fehler ${errs.length}`);
  for (const c of d.collisions) console.log('   kollision', c.severity, c.a, c.b, c.kind, c.depth_mm);
  for (const c of d.checks) console.log('   check', c.severity, c.text);
}
process.exitCode = bad ? 1 : 0;
