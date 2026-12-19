// Erzeugt die Beispiel-Spec-Dateien in ../examples (ohne Browser).
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildSpec } from '../src/spec.js';
import { exampleAtx, exampleItx } from '../src/examples.js';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'examples');
mkdirSync(out, { recursive: true });
for (const [name, make] of [['atx-tower', exampleAtx], ['mini-itx-sff', exampleItx]]) {
  const spec = buildSpec(make());
  writeFileSync(join(out, `${name}.json`), JSON.stringify(spec, null, 2));
  const d = spec.derived;
  console.log(`${name}: außen ${d.exterior_size.join(' x ')} mm, ${d.volume_l} l, Kollisionen:`,
    d.collisions.map((c) => `${c.severity} ${c.a}<->${c.b} ${c.kind} ${c.depth_mm}`), 'Warnungen:', d.warnings);
}
