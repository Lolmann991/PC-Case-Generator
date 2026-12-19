// "Meine Teile": eigene Komponenten-Vorlagen im Browser (localStorage), Export/Import als JSON.
const KEY = 'pcg:presets:v1';

export function loadPresets() {
  try { const a = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(a) ? a : []; } catch { return []; }
}
function save(list) { localStorage.setItem(KEY, JSON.stringify(list)); }

export function addPreset(comp, name) {
  const list = loadPresets();
  const p = {
    id: `p-${Date.now().toString(36)}`, name: name || comp.label, type: comp.type,
    params: JSON.parse(JSON.stringify(comp.params)),
    ...(comp.customHoles ? { customHoles: JSON.parse(JSON.stringify(comp.customHoles)) } : {}),
    created: new Date().toISOString(),
  };
  list.push(p);
  save(list);
  return p;
}
export function removePreset(id) { save(loadPresets().filter((p) => p.id !== id)); }
export function renamePreset(id, name) { save(loadPresets().map((p) => (p.id === id ? { ...p, name } : p))); }
export function exportPresets() { return JSON.stringify({ format: 'pc-case-presets', version: 1, presets: loadPresets() }, null, 2); }
export function importPresets(text) {
  const data = JSON.parse(text);
  const incoming = Array.isArray(data) ? data : data.presets;
  if (!Array.isArray(incoming)) throw new Error('Keine Vorlagen gefunden');
  const list = loadPresets();
  const ids = new Set(list.map((p) => p.id));
  let n = 0;
  for (const p of incoming) if (p.type && p.params && !ids.has(p.id)) { list.push(p); n++; }
  save(list);
  return n;
}
