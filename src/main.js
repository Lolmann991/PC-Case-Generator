// Controller: Zustand, Verlauf, Auswahl, Menüs und Tastatur. Die 3D-Ansicht lebt in viewer.js,
// der Inspektor in ui/inspector.js.
import * as THREE from 'three';
import { Viewer } from './viewer.js';
import { LIBRARY, CATEGORY_ORDER } from './library.js';
import { buildSpec, resolveComponent, obbAabb, obbOverlap, SPEC_FORMAT } from './spec.js';
import { TEMPLATES, defaultSettings, migrateSettings, makeComp, newId } from './templates.js';
import { loadPresets, addPreset, removePreset, exportPresets, importPresets } from './presets.js';
import { makeZip, SKILL_FILES } from './zip.js';
import { applySeat, firstFreeSeat, nearestSeat, seatTransform, slotCount } from './fit.js';
import { icon } from './ui/icons.js';
import { h, esc, toast, popover, sheet, ask, palette, segmented, button } from './ui/kit.js';
import { Inspector } from './ui/inspector.js';

const $ = (s) => document.querySelector(s);
const r2 = (v) => Math.round(v * 100) / 100;
const PROJECT_KEY = 'pcg:project:v2';
const PREFS_KEY = 'pcg:prefs:v1';
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Strg+';

// ---------------------------------------------------------------- Zustand
const prefs = {
  layers: { holes: true, keepouts: true, shell: true, air: false, dims: true, cables: false, ports: false },
  snap: { move: 5, rot: 90 }, mode: 'translate', space: 'world', tab: 'object', hideLeft: false, hideRight: false, theme: 'system',
  ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'),
};
const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

function loadProject() {
  try {
    const s = JSON.parse(localStorage.getItem(PROJECT_KEY));
    if (s && Array.isArray(s.components)) return { settings: migrateSettings(s.settings), components: s.components, variants: s.variants || [] };
  } catch { /* ignorieren */ }
  return null;
}

const saved = loadProject();
export const app = {
  state: saved || { settings: defaultSettings(), components: [], variants: [] },
  selection: [],
  spec: null,
  prefs,
  section: { enabled: false, axis: 0, value: 0, flip: false },
  stls: [],
};
const history = { stack: [], index: -1 };
const dragged = new Set();

// ---------------------------------------------------------------- Viewer
const viewer = new Viewer($('#viewport'), $('#labels'), {
  onPick: (id, e) => pickFromView(id, e),
  onContext: (id, x, y) => contextMenu(id, x, y),
  onTransform: (updates) => {
    for (const u of updates) {
      const c = findComp(u.id);
      if (c) { c.position = u.position; c.rotation = u.rotation; dragged.add(c.id); }
    }
    reseatAll(dragged);
    inspector.syncTransform();
    scheduleDerived(120);
  },
  onTransformEnd: () => { snapDragged(); commit(); },
});
app.viewer = viewer;
const inspector = new Inspector(app, $('#inspector'), $('#tabs'));

// ---------------------------------------------------------------- Hilfen
export const findComp = (id) => app.state.components.find((c) => c.id === id);
app.findComp = findComp;
const selectedComps = () => app.selection.map(findComp).filter(Boolean);
app.selectedComps = selectedComps;
const colorHex = (type) => '#' + LIBRARY[type].color.toString(16).padStart(6, '0');
app.colorHex = colorHex;

function slug(s) { return (s || 'pc-case').normalize('NFKD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'pc-case'; }
function download(name, blob) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------------------------------------------------------------- Steckplätze (GPU auf Mainboard-Slot / Riser)
/** Alle eingesteckten Karten aus ihrem Träger neu berechnen. `skip`: gerade frei gezogene Karten. */
function reseatAll(skip = new Set()) {
  for (const g of app.state.components) {
    if (g.type !== 'gpu' || !g.attach) continue;
    if (skip.has(g.id) && !skip.has(g.attach.to)) continue;
    const before = `${g.position}|${g.rotation}`;
    const ok = applySeat(g, app.state.components);
    if (!ok || `${g.position}|${g.rotation}` !== before) viewer.syncTransform(g);
  }
}
app.reseatAll = reseatAll;

const seatName = (seat) => {
  const host = seat && findComp(seat.to);
  if (!host) return 'frei platziert';
  return host.type === 'gpumount' ? `auf ${host.label} (Riser)` : `in PCIe-Slot ${seat.slot + 1}`;
};

/** Nach dem Ziehen: Karte rastet im nächsten Steckplatz ein, weit weg gezogen wird sie frei. */
function snapDragged() {
  for (const id of dragged) {
    const g = findComp(id);
    if (!g || g.type !== 'gpu' || (g.attach && dragged.has(g.attach.to))) continue;
    const n = nearestSeat(g, app.state.components);
    const old = g.attach && `${g.attach.to}:${g.attach.slot}`;
    if (n && n.dist < 60) {
      g.attach = { to: n.to, slot: n.slot };
      applySeat(g, app.state.components);
      viewer.syncTransform(g);
      if (old !== `${n.to}:${n.slot}`) toast(`${g.label} ${seatName(g.attach)}`, 'gpu');
    } else if (g.attach) {
      delete g.attach;
      toast(`${g.label} frei platziert (zurück: in die Nähe eines Slots ziehen)`, 'gpu');
    }
  }
  const had = dragged.size;
  dragged.clear();
  if (had) inspector.render(); else inspector.syncTransform();
}

/** Steckplatz setzen: value "id:slot" oder "" für frei. */
app.attachGpu = (g, value) => {
  if (!value) { delete g.attach; toast(`${g.label} frei platziert`, 'gpu'); }
  else {
    const [to, slot] = value.split(':');
    g.attach = { to, slot: Number(slot) || 0 };
    applySeat(g, app.state.components);
    toast(`${g.label} ${seatName(g.attach)}`, 'gpu');
  }
  viewer.syncTransform(g);
  commit();
  inspector.render();
};
app.seatName = seatName;

// ---------------------------------------------------------------- Verlauf
function snapshot() { return JSON.stringify(app.state); }
export function commit() {
  reseatAll();
  const snap = snapshot();
  if (history.stack[history.index] !== snap) {
    history.stack = history.stack.slice(0, history.index + 1);
    history.stack.push(snap);
    if (history.stack.length > 150) history.stack.shift();
    history.index = history.stack.length - 1;
  }
  try { localStorage.setItem(PROJECT_KEY, snap); } catch { toast('Speicher voll: Projekt bitte exportieren', 'alert'); }
  updateUndo();
  scheduleDerived();
}
app.commit = commit;
function restore(snap) {
  const s = JSON.parse(snap);
  app.state = { settings: migrateSettings(s.settings), components: s.components, variants: s.variants || [] };
  app.selection = app.selection.filter((id) => findComp(id));
  viewer.setComponents(app.state.components);
  viewer.setSelection(app.selection);
  localStorage.setItem(PROJECT_KEY, snap);
  updateUndo();
  renderAll();
}
function undo() { if (history.index > 0) restore(history.stack[--history.index]); }
function redo() { if (history.index < history.stack.length - 1) restore(history.stack[++history.index]); }
function updateUndo() {
  $('#tb-undo').disabled = history.index <= 0;
  $('#tb-redo').disabled = history.index >= history.stack.length - 1;
}

// ---------------------------------------------------------------- Abgeleitete Daten
let derivedTimer = 0;
function scheduleDerived(delay = 40) {
  clearTimeout(derivedTimer);
  derivedTimer = setTimeout(updateDerived, delay);
}
app.scheduleDerived = scheduleDerived;

function issuesOf(spec) {
  const d = spec.derived;
  return [
    ...d.collisions.map((c) => ({ severity: c.severity, ids: [c.a, c.b], text: collisionText(c) })),
    ...d.checks.map((c) => ({ severity: c.severity, ids: c.ids || [], text: c.text })),
    ...d.warnings.map((w) => ({ severity: 'info', ids: [], text: w })),
  ];
}
app.issuesOf = issuesOf;

const KIND_TEXT = { component_overlap: 'überschneidet sich mit', keepout_violation: 'ragt in den Freiraum', blocks_tray_or_cable_space: 'blockiert Tray/Kabelraum von' };
function collisionText(c) {
  const a = findComp(c.a)?.label || c.a, b = findComp(c.b)?.label || c.b;
  if (KIND_TEXT[c.kind]) return `${a} ${KIND_TEXT[c.kind]} ${b} (${c.depth_mm} mm)`;
  const role = c.kind.replace('soft_keepout:', '').replace(/_/g, ' ');
  return `${a} liegt im Freiraum „${role}“ von ${b} (${c.depth_mm} mm)`;
}

function updateDerived() {
  app.spec = buildSpec(app.state);
  const issues = issuesOf(app.spec);
  const err = new Set(), warn = new Set();
  for (const i of issues) for (const id of i.ids) (i.severity === 'error' ? err : warn).add(id);
  app.errIds = err; app.warnIds = warn;
  viewer.setStatus(err, warn);
  viewer.setDerived(app.spec);
  renderStats(issues);
  renderTree();
  inspector.refresh();
}

function renderStats(issues) {
  const d = app.spec.derived;
  const n = app.state.components.filter((c) => !LIBRARY[c.type].external).length;
  const m = d.material_estimate;
  const mat = m.grams !== undefined ? `${(m.grams / 1000).toFixed(2)} kg Filament · ~${Math.round(m.cost_eur)} €` : `${m.kg} kg Blech · ~${Math.round(m.cost_eur)} €`;
  $('#stats').innerHTML = n
    ? `<span><b>${d.exterior_size.map((v) => Math.round(v)).join(' × ')}</b> mm</span><span><b>${d.volume_l.toFixed(1)}</b> l</span><span class="hide-narrow">${mat}</span>`
    : '<span class="muted">Leere Szene: Komponente links hineinziehen</span>';
  const ne = issues.filter((i) => i.severity === 'error').length;
  const nw = issues.filter((i) => i.severity === 'warning').length;
  $('#issues-btn').innerHTML = ne + nw === 0
    ? `${icon('check', 16, 'style="color:var(--green)"')}<span class="o">Alles in Ordnung</span>`
    : `${icon('alert', 16, `style="color:var(${ne ? '--red' : '--orange'})"`)}${ne ? `<span class="e">${ne} Fehler</span>` : ''}${nw ? `<span class="w">${nw} Hinweise</span>` : ''}`;
}

// ---------------------------------------------------------------- Auswahl
function expandGroups(ids) {
  const out = new Set(ids);
  for (const id of ids) {
    const g = findComp(id)?.groupId;
    if (g) app.state.components.forEach((c) => { if (c.groupId === g) out.add(c.id); });
  }
  return [...out];
}

export function select(ids, opts = {}) {
  let next = opts.raw ? ids : expandGroups(ids);
  if (opts.toggle) {
    const cur = new Set(app.selection);
    const allIn = next.every((id) => cur.has(id));
    next.forEach((id) => (allIn ? cur.delete(id) : cur.add(id)));
    next = [...cur];
  }
  app.selection = next.filter((id) => findComp(id));
  viewer.setSelection(app.selection);
  if (app.selection.length && prefs.tab !== 'object' && !opts.keepTab) setTab('object');
  inspector.render();
  renderTree();
}
app.select = select;

function pickFromView(id, e) {
  if (!id) { if (!e.shiftKey && !e.metaKey && !e.ctrlKey) select([]); return; }
  select([id], { toggle: e.shiftKey || e.metaKey || e.ctrlKey, raw: e.altKey });
}

// ---------------------------------------------------------------- Komponenten
function nextLabel(type) {
  const base = LIBRARY[type].label;
  const n = app.state.components.filter((c) => c.type === type).length;
  return n ? `${base} ${n + 1}` : base;
}

function halfAlong(comp, n) {
  const r = resolveComponent(comp);
  return r.obb.axes.reduce((s, a, k) => s + Math.abs(a.dot(n)) * r.obb.half[k], 0);
}

/**
 * Halterung so an die Rückseite stellen, dass die senkrechte Karte möglichst dort sitzt, wo sie vorher war,
 * ohne mit anderen Teilen zu kollidieren (kleinster Versatz gewinnt).
 */
function placeMountFor(g, mount) {
  const others = app.state.components.filter((c) => c !== g && c !== mount && c.type !== 'keepout' && !LIBRARY[c.type]?.external)
    .map((c) => resolveComponent(c).obb);
  const old = obbAabb(resolveComponent(g).obb);
  const back = app.spec.derived.components_aabb.max[1];
  const D = resolveComponent(mount).built.size[1];
  mount.position = [0, r2(back - D / 2), 0];
  const probe = { ...g, attach: { to: mount.id, slot: 0 } };
  const seatAt = () => { applySeat(probe, [mount, probe]); return probe; };
  seatAt();
  // Versatz Karte ↔ Halterung, dann Kartenmitte auf die alte Kartenmitte legen
  const target = [0, 2].map((i) => (old.min[i] + old.max[i]) / 2);
  const off = [probe.position[0] - mount.position[0], probe.position[2] - mount.position[2]];
  let best = null;
  for (let dx = -120; dx <= 120; dx += 10) for (let dz = -160; dz <= 160; dz += 10) {
    const cost = Math.abs(dx) + Math.abs(dz);
    if (best && cost >= best.cost) continue;
    mount.position[0] = r2(target[0] - off[0] + dx);
    mount.position[2] = r2(target[1] - off[1] + dz);
    const rm = resolveComponent(mount), rc = resolveComponent(seatAt());
    if (obbAabb(rm.obb).min[2] < 0 || obbAabb(rc.obb).min[2] < 0) continue;
    if (others.some((o) => obbOverlap(o, rm.obb) || obbOverlap(o, rc.obb))) continue;
    best = { cost, p: [...mount.position] };
  }
  if (best) mount.position = best.p;
  else { mount.position[0] = r2(target[0] - off[0]); mount.position[2] = r2(target[1] - off[1]); toast('Kein kollisionsfreier Platz gefunden: Halterung bitte verschieben, die Karte folgt.', 'alert'); }
}

export function addComponent(type, opts = {}) {
  const preset = opts.preset;
  const comp = makeComp(type, preset?.name || nextLabel(type), preset ? JSON.parse(JSON.stringify(preset.params)) : {});
  if (preset?.customHoles) comp.customHoles = JSON.parse(JSON.stringify(preset.customHoles));
  const step = prefs.snap.move || 1;
  const snap = (v) => Math.round(v / step) * step;
  if (opts.at) {
    const n = opts.at.normal.clone();
    const dom = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    const a = dom.indexOf(Math.max(...dom));
    const axis = new THREE.Vector3(); axis.setComponent(a, Math.sign(n.getComponent(a)) || 1);
    const p = opts.at.point.clone().addScaledVector(axis, halfAlong(comp, axis));
    for (let i = 0; i < 3; i++) if (i !== a) p.setComponent(i, snap(p.getComponent(i)));
    comp.position = p.toArray().map(r2);
  } else if (LIBRARY[type]?.external && placeExternal(comp)) {
    // an die Hülle angedockt
  } else if (app.spec && app.state.components.length) {
    const box = app.spec.derived.components_aabb;
    comp.position = [r2(snap(box.min[0] - 60 - halfAlong(comp, new THREE.Vector3(1, 0, 0)))), 0, 0];
    dropToFloor(comp);
  } else {
    dropToFloor(comp);
  }
  if (type === 'gpumount') {
    // Halterung an die Rückseite neben die Karte stellen und die Karte daraufsetzen
    const g = app.state.components.find((c) => c.type === 'gpu' && !(c.attach && findComp(c.attach.to)?.type === 'gpumount'));
    app.state.components.push(comp);
    if (g) {
      if (!opts.at && app.spec) placeMountFor(g, comp);
      g.attach = { to: comp.id, slot: 0 }; applySeat(g, app.state.components); viewer.syncTransform(g);
      // kürzestes passendes Riser-Kabel wählen
      const need = buildSpec(app.state).derived.cables?.cables.find((c) => c.kind === 'riser' && c.to === comp.id);
      const lengths = LIBRARY.gpumount.params.riserLength.options.map(Number);
      const fit = need && lengths.find((L) => L >= need.length_mm);
      if (fit) comp.params.riserLength = String(fit);
      toast(`${g.label} auf die Halterung gesetzt${fit ? `, Riser ${fit} mm` : ''} (Strg+Z macht es rückgängig)`, 'gpu');
    }
  } else if (type === 'gpu') {
    app.state.components.push(comp);
    const seat = opts.at ? nearestSeat(comp, app.state.components) : null;
    const pick = seat && seat.dist < 150 ? { to: seat.to, slot: seat.slot } : firstFreeSeat(comp, app.state.components);
    if (pick) { comp.attach = pick; applySeat(comp, app.state.components); toast(`${comp.label} ${seatName(pick)}`, 'gpu'); }
  } else {
    app.state.components.push(comp);
  }
  viewer.upsert(comp);
  if (LIBRARY[type]?.external) {
    // Masse/Füße ändern die Hülle: alle Außenteile nachziehen
    for (const o of app.state.components) if (o !== comp && LIBRARY[o.type]?.external && placeExternal(o, { center: false })) viewer.syncTransform(o);
  }
  commit();
  select([comp.id]);
  return comp;
}
app.addComponent = addComponent;

export function updateComp(comp, opts = {}) {
  if (opts.rebuild) viewer.upsert(comp); else viewer.syncTransform(comp);
  if (comp.type === 'gpu' && comp.attach && !opts.rebuild) {
    // eingesteckte Karte wurde per Zahl verschoben: einrasten oder lösen wie beim Ziehen
    dragged.add(comp.id); clearTimeout(updateComp.t); updateComp.t = setTimeout(() => { snapDragged(); commit(); }, 600);
  } else reseatAll(dragged);
  scheduleDerived(opts.rebuild ? 30 : 60);
}
app.updateComp = updateComp;

function dropToFloor(comp) {
  const r = resolveComponent(comp);
  comp.position[2] = r2(comp.position[2] - obbAabb(r.obb).min[2]);
}
app.dropToFloor = (comps = selectedComps()) => { comps.forEach((c) => { dropToFloor(c); viewer.syncTransform(c); }); inspector.syncTransform(); commit(); };

/**
 * Außenteil (Griff, Rolle) an die Gehäusehülle andocken: entlang der Lochnormalen an die Außenfläche,
 * in der Fläche mittig (Griff) bzw. reihum in die Ecken (Rollen). Die Hülle wird mit dem Teil berechnet,
 * weil Rollen die Füße ersetzen.
 */
function placeExternal(comp, { center = true } = {}) {
  const others = app.state.components.filter((c) => c.id !== comp.id);
  if (!others.some((c) => !LIBRARY[c.type]?.external)) return false;
  const spec = buildSpec({ ...app.state, components: [...others, comp] });
  const r = resolveComponent(comp);
  const hole = r.built.holes[0];
  if (!hole) return false;
  const n = r.N(hole.n);
  const a = [0, 1, 2].reduce((best, i) => (Math.abs(n.getComponent(i)) > Math.abs(n.getComponent(best)) ? i : best), 0);
  const s = Math.sign(n.getComponent(a));
  const ext = spec.derived.exterior_aabb;
  const half = (i) => r.obb.axes.reduce((acc, ax, k) => acc + Math.abs(ax.getComponent(i)) * r.obb.half[k], 0);
  comp.position[a] = r2((s > 0 ? ext.min[a] : ext.max[a]) - s * half(a));
  if (center) {
    const [b, c] = [0, 1, 2].filter((i) => i !== a);
    const mid = (i) => (ext.min[i] + ext.max[i]) / 2;
    if (comp.type === 'caster') {
      const k = others.filter((o) => o.type === 'caster').length % 4;
      const corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k];
      const inset = (i) => half(i) + 10;
      comp.position[b] = r2(corner[0] < 0 ? ext.min[b] + inset(b) : ext.max[b] - inset(b));
      comp.position[c] = r2(corner[1] < 0 ? ext.min[c] + inset(c) : ext.max[c] - inset(c));
    } else {
      comp.position[b] = r2(mid(b));
      comp.position[c] = r2(mid(c));
    }
  }
  return true;
}

app.dockExternal = (comp) => {
  if (!placeExternal(comp, { center: false })) { toast('Keine Befestigungslöcher oder kein Gehäuse zum Andocken', 'info'); return; }
  viewer.syncTransform(comp); inspector.syncTransform(); commit();
  toast(`${comp.label} an die Außenseite angedockt`);
};

app.rotate90 = (axisIdx) => {
  const comps = selectedComps();
  if (!comps.length) return;
  const axis = new THREE.Vector3(); axis.setComponent(axisIdx, 1);
  const q = new THREE.Quaternion().setFromAxisAngle(axis, Math.PI / 2);
  const center = new THREE.Vector3();
  comps.forEach((c) => center.add(new THREE.Vector3(...c.position)));
  center.divideScalar(comps.length);
  for (const c of comps) {
    const cq = new THREE.Quaternion().setFromEuler(new THREE.Euler(...c.rotation.map(THREE.MathUtils.degToRad), 'XYZ'));
    cq.premultiply(q);
    const e = new THREE.Euler().setFromQuaternion(cq, 'XYZ');
    c.rotation = [e.x, e.y, e.z].map((v) => r2(THREE.MathUtils.radToDeg(v)));
    const p = new THREE.Vector3(...c.position).sub(center).applyQuaternion(q).add(center);
    c.position = p.toArray().map(r2);
    viewer.syncTransform(c);
  }
  inspector.syncTransform();
  commit();
};

app.duplicate = () => {
  const comps = selectedComps();
  if (!comps.length) return;
  const gmap = {};
  const copies = comps.map((c) => {
    const k = JSON.parse(JSON.stringify(c));
    k.id = newId(c.type);
    k.label = `${c.label} Kopie`;
    k.position = [r2(c.position[0] - 40), c.position[1], c.position[2]];
    if (c.groupId) k.groupId = gmap[c.groupId] ||= newId('g');
    return k;
  });
  const idMap = Object.fromEntries(comps.map((c, i) => [c.id, copies[i].id]));
  for (const k of copies) {
    if (k.type !== 'gpu' || !k.attach) continue;
    if (idMap[k.attach.to]) k.attach.to = idMap[k.attach.to];
    else { delete k.attach; }
  }
  app.state.components.push(...copies);
  for (const k of copies) if (k.type === 'gpu' && !k.attach) { const s = firstFreeSeat(k, app.state.components); if (s) { k.attach = s; applySeat(k, app.state.components); } }
  copies.forEach((c) => viewer.upsert(c));
  commit();
  select(copies.map((c) => c.id), { raw: true });
  toast(copies.length > 1 ? `${copies.length} Objekte dupliziert` : 'Dupliziert', 'copy');
};

app.remove = (ids = app.selection) => {
  if (!ids.length) return;
  const set = new Set(ids);
  ids.forEach((id) => viewer.remove(id));
  app.state.components = app.state.components.filter((c) => !set.has(c.id));
  app.selection = [];
  viewer.setSelection([]);
  commit();
  inspector.render();
  toast(ids.length > 1 ? `${ids.length} Objekte gelöscht` : 'Gelöscht', 'trash');
};

app.group = () => {
  const comps = selectedComps();
  if (comps.length < 2) { toast('Mindestens zwei Objekte auswählen', 'info'); return; }
  const g = newId('g');
  comps.forEach((c) => { c.groupId = g; });
  commit(); inspector.render(); renderTree();
  toast(`Gruppe mit ${comps.length} Objekten erstellt`, 'group');
};
app.ungroup = () => {
  const comps = selectedComps().filter((c) => c.groupId);
  if (!comps.length) return;
  comps.forEach((c) => { delete c.groupId; });
  commit(); inspector.render(); renderTree();
  toast('Gruppe aufgelöst', 'group');
};

app.savePreset = (comp) => {
  const p = addPreset(comp, comp.label);
  renderLibrary();
  toast(`„${p.name}“ unter Meine Teile gespeichert`, 'star');
};

app.focusSelection = () => viewer.view(null, app.selection.length ? app.selection : undefined);

// ---------------------------------------------------------------- Einstellungen / Varianten
app.setSetting = (path, value, opts = {}) => {
  const keys = path.split('.');
  let o = app.state.settings;
  for (const k of keys.slice(0, -1)) o = o[k];
  o[keys[keys.length - 1]] = value;
  if (path === 'name') $('#project-name').value = value;
  if (opts.commit) commit(); else scheduleDerived();
  if (opts.rerender) inspector.render();
};

app.saveVariant = (name) => {
  const s = app.state.settings;
  app.state.variants.push({ id: newId('v'), name, overrides: JSON.parse(JSON.stringify({ style: s.style, design: s.design, fixing: s.fixing, profile: s.profile, manufacturing: s.manufacturing })) });
  commit(); inspector.render();
  toast(`Variante „${name}“ gespeichert`, 'layers');
};
app.applyVariant = (id) => {
  const v = app.state.variants.find((x) => x.id === id);
  if (!v) return;
  Object.assign(app.state.settings, JSON.parse(JSON.stringify(v.overrides)));
  commit(); inspector.render();
  toast(`Variante „${v.name}“ aktiv`, 'layers');
};
app.deleteVariant = (id) => { app.state.variants = app.state.variants.filter((v) => v.id !== id); commit(); inspector.render(); };

// ---------------------------------------------------------------- Projekt laden / speichern
/** Ältere Projekte: frei platzierte Karten in den nächsten Slot stecken, wenn sie in der Nähe sitzen. */
function seatLoose() {
  let seated = 0;
  for (const g of app.state.components) {
    if (g.type !== 'gpu' || g.attach) continue;
    const n = nearestSeat(g, app.state.components);
    if (n && n.dist < 60) { g.attach = { to: n.to, slot: n.slot }; applySeat(g, app.state.components); seated++; }
  }
  if (seated) setTimeout(() => toast(seated > 1 ? `${seated} Grafikkarten in Slots eingerastet` : `Grafikkarte in den nächsten Slot eingerastet`, 'gpu'), 400);
}

function setProject(state, fit = true) {
  app.state = { settings: migrateSettings(state.settings), components: state.components || [], variants: state.variants || [] };
  app.selection = [];
  seatLoose();
  viewer.setComponents(app.state.components);
  viewer.setSelection([]);
  commit();
  renderAll();
  if (fit) setTimeout(() => viewer.view('iso'), 60);
}
app.setProject = setProject;

function openJsonText(text, name) {
  const data = JSON.parse(text);
  if (data.format === 'pc-case-presets') { const n = importPresets(text); renderLibrary(); toast(`${n} Vorlagen importiert`, 'star'); return; }
  if (data.format === SPEC_FORMAT && data.editor_state) setProject(data.editor_state);
  else if (data.format === SPEC_FORMAT) {
    setProject({ settings: defaultSettings(), components: data.components.map((c) => ({ id: c.id, type: c.type, label: c.label, params: c.params, position: c.transform.position, rotation: c.transform.rotation_deg, ...(c.group ? { groupId: c.group } : {}) })) });
  } else if (Array.isArray(data.components)) setProject(data);
  else throw new Error('Unbekanntes Format');
  toast(`Geöffnet: ${name}`, 'open');
}

app.exportSpec = () => {
  const spec = buildSpec(app.state);
  download(`${slug(app.state.settings.name)}.pccase.json`, new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json' }));
  const errors = spec.derived.collisions.filter((c) => c.severity === 'error').length + spec.derived.checks.filter((c) => c.severity === 'error').length;
  toast(errors ? `Exportiert, aber ${errors} Fehler sind noch offen` : 'Exportiert. Jetzt in Claude: „Bau mir das Gerüst daraus“', errors ? 'alert' : 'export');
};

app.downloadSkill = async () => {
  try {
    const files = await Promise.all(SKILL_FILES.map(async (f) => {
      const res = await fetch(`.claude/skills/pc-case-skeleton/${f}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
      return { name: `pc-case-skeleton/${f}`, data: new Uint8Array(await res.arrayBuffer()) };
    }));
    download('pc-case-skeleton.zip', makeZip(files));
    toast('Skill heruntergeladen: in claude.ai unter Einstellungen → Skills hochladen', 'skill');
  } catch (e) {
    toast(`Skill konnte nicht geladen werden (${e.message})`, 'alert');
  }
};

app.screenshot = () => {
  fetch(viewer.screenshot()).then((r) => r.blob()).then((b) => download(`${slug(app.state.settings.name)}.png`, b));
};

app.loadStlFiles = async (files) => {
  for (const f of files) {
    try {
      const info = viewer.loadStl(f.name, await f.arrayBuffer());
      if (!app.stls.includes(f.name)) app.stls.push(f.name);
      toast(`${f.name}: ${info.triangles.toLocaleString('de')} Dreiecke`, 'layers');
    } catch (e) { toast(`${f.name}: ${e.message}`, 'alert'); }
  }
  renderTree();
};

// ---------------------------------------------------------------- Bibliothek (links)
function libItem({ type, name, sub, color, iconName, preset }) {
  const el = h('div', { class: 'lib-item', draggable: 'true', title: `${name}: klicken oder in die Szene ziehen` },
    h('div', { class: 'tile', style: { background: color }, html: icon(iconName, 18) }),
    h('div', { class: 'txt' }, h('div', { class: 'name', text: name }), h('div', { class: 'sub', text: sub })));
  el.addEventListener('click', () => addComponent(type, { preset }));
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('application/x-pcg', JSON.stringify({ type, presetId: preset?.id }));
    e.dataTransfer.effectAllowed = 'copy';
  });
  if (preset) {
    const x = h('button', { class: 'btn icon x', title: 'Vorlage löschen', html: icon('trash', 15) });
    x.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (await ask('Vorlage löschen?', `„${preset.name}“ wird aus Meine Teile entfernt.`, 'Löschen', true)) { removePreset(preset.id); renderLibrary(); }
    });
    el.append(x);
  }
  return el;
}

function renderLibrary() {
  const q = $('#lib-search').value.trim().toLowerCase();
  const lib = $('#library');
  lib.innerHTML = '';
  const match = (...s) => !q || s.join(' ').toLowerCase().includes(q);
  const presets = loadPresets().filter((p) => LIBRARY[p.type] && match(p.name, LIBRARY[p.type].label));
  const mine = h('div', { class: 'sec' });
  if (presets.length) presets.forEach((p) => mine.append(libItem({ type: p.type, name: p.name, sub: LIBRARY[p.type].label, color: colorHex(p.type), iconName: LIBRARY[p.type].icon, preset: p })));
  else if (!q) mine.append(h('div', { class: 'empty-note', text: 'Wähle eine Komponente und tippe „Als Vorlage speichern“: deine Maße landen hier, gespeichert im Browser.' }));
  const actions = h('span', { style: { display: 'flex', gap: '2px' } },
    h('button', { class: 'btn', title: 'Vorlagen exportieren', html: icon('export', 13), onclick: (e) => { e.preventDefault(); download('meine-teile.json', new Blob([exportPresets()], { type: 'application/json' })); } }),
    h('button', { class: 'btn', title: 'Vorlagen importieren', html: icon('download', 13), onclick: (e) => { e.preventDefault(); $('#file-presets').click(); } }));
  if (presets.length || !q) lib.append(sectionTitle('Meine Teile', mine, actions));

  for (const cat of CATEGORY_ORDER) {
    const items = Object.entries(LIBRARY).filter(([, d]) => d.category === cat && match(d.label, d.summary, cat));
    if (!items.length) continue;
    const box = h('div', { class: 'sec' });
    items.forEach(([type, d]) => box.append(libItem({ type, name: d.label, sub: d.summary, color: colorHex(type), iconName: d.icon })));
    lib.append(sectionTitle(cat, box));
  }
  if (!lib.children.length) lib.append(h('div', { class: 'sec' }, h('div', { class: 'empty-note', text: `Keine Komponente passt zu „${q}“.` })));
}

function sectionTitle(title, content, action) {
  const key = `lib:${title}`;
  const d = h('details', { class: 'disc' },
    h('summary', { class: 'sec-title', style: { padding: '10px 14px 4px' } }, h('span', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, h('span', { class: 'chev', html: icon('chevron', 12) }), title), action || null),
    content);
  d.open = localStorage.getItem(`pcg:sec:${key}`) !== '0';
  d.addEventListener('toggle', () => localStorage.setItem(`pcg:sec:${key}`, d.open ? '1' : '0'));
  return d;
}

// ---------------------------------------------------------------- Szene (Outliner)
function renderTree() {
  const box = $('#scene-tree');
  box.innerHTML = '';
  const comps = app.state.components;
  const list = h('ul', { class: 'tree' });
  const sel = new Set(app.selection);
  const item = (c, child) => {
    const li = h('li', { class: `${sel.has(c.id) ? 'sel' : ''}${child ? ' child' : ''}`, title: LIBRARY[c.type].label },
      h('span', { class: 'dot', style: { background: colorHex(c.type) } }),
      h('span', { class: 'lbl', text: c.label }),
      app.errIds?.has(c.id) ? h('span', { class: 'badge', text: '!' }) : app.warnIds?.has(c.id) ? h('span', { class: 'badge warn', text: '!' }) : null);
    li.addEventListener('click', (e) => select([c.id], { toggle: e.shiftKey || e.metaKey || e.ctrlKey, raw: true }));
    li.addEventListener('dblclick', () => viewer.view(null, [c.id]));
    li.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!sel.has(c.id)) select([c.id], { raw: true }); contextMenu(c.id, e.clientX, e.clientY); });
    return li;
  };
  const groups = {};
  comps.forEach((c) => { if (c.groupId) (groups[c.groupId] ||= []).push(c); });
  const done = new Set();
  let gi = 0;
  for (const c of comps) {
    if (c.groupId && !done.has(c.groupId)) {
      done.add(c.groupId);
      const members = groups[c.groupId];
      const head = h('li', { class: `group-head${members.every((m) => sel.has(m.id)) ? ' sel' : ''}`, html: `${icon('group', 14)}<span class="lbl">Gruppe ${++gi}</span><span class="muted">${members.length}</span>` });
      head.addEventListener('click', (e) => select(members.map((m) => m.id), { toggle: e.shiftKey || e.metaKey, raw: true }));
      list.append(head);
      members.forEach((m) => list.append(item(m, true)));
    } else if (!c.groupId) list.append(item(c));
  }
  const sec = h('div', { class: 'sec' }, comps.length ? list : h('div', { class: 'empty-note', text: 'Noch leer. Ziehe eine Komponente in die 3D-Ansicht oder lade eine Vorlage (Datei → Neu).' }));
  box.append(sectionTitle(`Szene · ${comps.length}`, sec, h('button', { class: 'btn', title: 'Alles auswählen', html: icon('focus', 13), onclick: (e) => { e.preventDefault(); select(comps.map((c) => c.id), { raw: true }); } })));

  if (app.stls.length) {
    const ul = h('ul', { class: 'tree' });
    for (const name of app.stls) {
      const li = h('li', {}, h('span', { html: icon('layers', 14) }), h('span', { class: 'lbl', text: name }));
      const x = h('button', { class: 'btn icon', title: 'Entfernen', html: icon('close', 13), style: { width: '22px', height: '22px' } });
      x.addEventListener('click', () => { viewer.removeStl(name); app.stls = app.stls.filter((n) => n !== name); renderTree(); });
      li.append(x);
      ul.append(li);
    }
    const opacity = h('input', { type: 'range', min: '0.15', max: '1', step: '0.05', value: '0.92', style: { width: '100%', accentColor: 'var(--accent)' } });
    opacity.addEventListener('input', () => viewer.setStlOpacity(Number(opacity.value)));
    box.append(sectionTitle('Gerüst-Vorschau (STL)', h('div', { class: 'sec' }, ul, h('div', { class: 'muted', text: 'Deckkraft', style: { margin: '8px 0 2px' } }), opacity)));
  }
}

// ---------------------------------------------------------------- Kontextmenü
function contextMenu(id, x, y) {
  if (id && !app.selection.includes(id)) select([id]);
  const comps = selectedComps();
  if (!comps.length) {
    popover({ x, y }, [
      { head: 'Hinzufügen' },
      ...['motherboard', 'gpu', 'psu', 'fan'].map((t) => ({ label: LIBRARY[t].label, icon: LIBRARY[t].icon, onClick: () => addComponent(t) })),
      { sep: true },
      { label: 'Alles zeigen', icon: 'focus', kbd: '0', onClick: () => viewer.view('iso') },
    ]);
    return;
  }
  const grouped = comps.some((c) => c.groupId);
  popover({ x, y }, [
    { head: comps.length > 1 ? `${comps.length} Objekte` : comps[0].label },
    { label: 'Duplizieren', icon: 'copy', kbd: `${MOD}D`, onClick: app.duplicate },
    comps.length > 1 ? { label: 'Gruppieren', icon: 'group', kbd: `${MOD}G`, onClick: app.group } : null,
    grouped ? { label: 'Gruppe auflösen', icon: 'group', kbd: `⇧${MOD}G`, onClick: app.ungroup } : null,
    comps.length === 1 ? { label: 'Als Vorlage speichern', icon: 'star', onClick: () => app.savePreset(comps[0]) } : null,
    { sep: true },
    { label: 'Um X drehen (90°)', icon: 'rotate', onClick: () => app.rotate90(0) },
    { label: 'Um Y drehen (90°)', icon: 'rotate', onClick: () => app.rotate90(1) },
    { label: 'Um Z drehen (90°)', icon: 'rotate', onClick: () => app.rotate90(2) },
    { label: 'Auf den Boden', icon: 'floor', onClick: () => app.dropToFloor() },
    { label: 'Fokussieren', icon: 'focus', kbd: 'F', onClick: app.focusSelection },
    { sep: true },
    { label: 'Löschen', icon: 'trash', kbd: '⌫', onClick: () => app.remove() },
  ].filter(Boolean));
}

// ---------------------------------------------------------------- Toolbar & Leisten
function setTab(tab) { prefs.tab = tab; savePrefs(); inspector.render(); }
app.setTab = setTab;

function applyTheme() {
  const t = prefs.theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : prefs.theme;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#111113' : '#eceef2';
  viewer.setTheme(t === 'dark');
  viewer.setComponents(app.state.components);
  viewer.setSelection(app.selection);
  $('#tb-theme').innerHTML = icon(t === 'dark' ? 'moon' : 'sun', 18);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (prefs.theme === 'system') applyTheme(); });

function applyPanels() {
  document.body.classList.toggle('hide-left', prefs.hideLeft);
  document.body.classList.toggle('hide-right', prefs.hideRight);
  $('#tb-left').classList.toggle('on', !prefs.hideLeft);
  $('#tb-right').classList.toggle('on', !prefs.hideRight);
  const css = getComputedStyle(document.documentElement);
  const l = prefs.hideLeft ? 0 : parseFloat(css.getPropertyValue('--panel-w-l')) + 12;
  const r = prefs.hideRight ? 0 : parseFloat(css.getPropertyValue('--panel-w-r')) + 12;
  viewer.setPanelInsets(l, r);
}

function setMode(mode) { prefs.mode = mode; viewer.setMode(mode); savePrefs(); renderToolbarState(); }
function setSpace(space) { prefs.space = space; viewer.setSpace(space); savePrefs(); renderToolbarState(); }

function renderToolbarState() {
  $('#tb-mode').replaceChildren(segmented([
    { value: 'translate', icon: 'move', label: 'Bewegen', title: 'Verschieben (W)' },
    { value: 'rotate', icon: 'rotate', label: 'Drehen', title: 'Drehen (E)' },
  ], prefs.mode, setMode));
  $('#tb-space').replaceChildren(segmented([
    { value: 'world', icon: 'globe', title: 'Weltachsen (Q)' },
    { value: 'local', icon: 'axes', title: 'Lokale Achsen (Q)' },
  ], prefs.space, setSpace));
  const snapText = `${prefs.snap.move ? (prefs.snap.move === 20.32 ? 'Slot' : `${prefs.snap.move} mm`) : 'frei'} · ${prefs.snap.rot ? `${prefs.snap.rot}°` : 'frei'}`;
  $('#tb-snap').innerHTML = `${icon('magnet', 16)}<span class="hide-narrow">${snapText}</span>`;
}

function setupToolbar() {
  $('.logo').innerHTML = icon('tower', 17);
  $('#tb-left').innerHTML = icon('sidebarL', 18);
  $('#tb-right').innerHTML = icon('sidebarR', 18);
  $('#tb-undo').innerHTML = icon('undo', 18);
  $('#tb-redo').innerHTML = icon('redo', 18);
  $('#tb-file').innerHTML = `${icon('open', 16)}<span>Datei</span>`;
  $('#tb-layers').innerHTML = `${icon('layers', 16)}<span class="hide-narrow">Ebenen</span>`;
  $('#tb-palette').innerHTML = icon('command', 18);
  $('#tb-help').innerHTML = icon('keyboard', 18);
  $('#tb-export').innerHTML = `${icon('export', 16)}<span>Exportieren</span>`;
  $('#lib-search-wrap').insertAdjacentHTML('afterbegin', icon('search', 15));

  const name = $('#project-name');
  name.value = app.state.settings.name;
  name.addEventListener('input', () => app.setSetting('name', name.value));
  name.addEventListener('change', () => commit());
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });

  $('#tb-left').onclick = () => { prefs.hideLeft = !prefs.hideLeft; savePrefs(); applyPanels(); };
  $('#tb-right').onclick = () => { prefs.hideRight = !prefs.hideRight; savePrefs(); applyPanels(); };
  $('#tb-undo').onclick = undo;
  $('#tb-redo').onclick = redo;
  $('#tb-export').onclick = app.exportSpec;
  $('#tb-palette').onclick = openPalette;
  $('#tb-help').onclick = openShortcuts;
  $('#tb-file').onclick = (e) => popover(e.currentTarget, [
    { label: 'Neu aus Vorlage…', icon: 'plus', kbd: `${MOD}N`, onClick: openTemplates },
    { label: 'Öffnen…', icon: 'open', kbd: `${MOD}O`, onClick: () => $('#file-json').click() },
    { label: 'Speichern / Exportieren', icon: 'export', kbd: `${MOD}S`, onClick: app.exportSpec },
    { sep: true },
    { label: 'KI-Gerüst (STL) zur Vorschau laden…', icon: 'layers', onClick: () => $('#file-stl').click() },
    { label: 'Bildschirmfoto (PNG)', icon: 'image', onClick: app.screenshot },
    { sep: true },
    { label: 'Skill für claude.ai herunterladen (ZIP)', icon: 'skill', onClick: app.downloadSkill },
    { label: 'Meine Teile exportieren', icon: 'star', onClick: () => download('meine-teile.json', new Blob([exportPresets()], { type: 'application/json' })) },
    { label: 'Meine Teile importieren…', icon: 'star', onClick: () => $('#file-presets').click() },
  ]);
  $('#tb-snap').onclick = (e) => {
    const moves = [[0, 'Frei'], [1, '1 mm'], [5, '5 mm'], [10, '10 mm'], [20.32, 'PCIe-Slot (20,32 mm)']];
    const rots = [[0, 'Frei'], [15, '15°'], [45, '45°'], [90, '90°']];
    popover(e.currentTarget, [
      { head: 'Verschieben' },
      ...moves.map(([v, l]) => ({ label: l, checked: prefs.snap.move === v, onClick: () => { prefs.snap.move = v; applySnap(); } })),
      { head: 'Drehen' },
      ...rots.map(([v, l]) => ({ label: l, checked: prefs.snap.rot === v, onClick: () => { prefs.snap.rot = v; applySnap(); } })),
    ]);
  };
  $('#tb-layers').onclick = (e) => layersMenu(e.currentTarget);
  $('#tb-theme').onclick = (e) => popover(e.currentTarget, [
    ...[['system', 'Wie System', 'globe'], ['light', 'Hell', 'sun'], ['dark', 'Dunkel', 'moon']].map(([v, l, i]) => ({ label: l, icon: i, checked: prefs.theme === v, onClick: () => { prefs.theme = v; savePrefs(); applyTheme(); } })),
  ], { alignRight: true });
  $('#issues-btn').onclick = () => { if (prefs.hideRight) { prefs.hideRight = false; savePrefs(); applyPanels(); } setTab('analysis'); };
}

const LAYER_LABELS = { holes: ['Schraublöcher & Öffnungen', 'board'], keepouts: ['Freiräume', 'keepout'], shell: ['Gehäusehülle', 'cube'], dims: ['Maße', 'ruler'], cables: ['Kabelwege', 'cable'], ports: ['Anschlüsse', 'usb'], air: ['Luftstrom', 'wind'] };
function layersMenu(anchor) {
  popover(anchor, [
    { head: 'Anzeigen' },
    ...Object.entries(LAYER_LABELS).map(([k, [l, i]]) => ({ label: l, icon: i, checked: prefs.layers[k], keepOpen: false, onClick: () => toggleLayer(k) })),
  ], { alignRight: true });
}
function toggleLayer(k, v = !prefs.layers[k]) {
  prefs.layers[k] = v; savePrefs();
  viewer.setLayers(prefs.layers);
  renderViewbar();
}
function applySnap() { viewer.setSnap(prefs.snap.move, prefs.snap.rot); savePrefs(); renderToolbarState(); }

function renderViewbar() {
  const bar = $('#viewbar');
  bar.innerHTML = '';
  const views = [['iso', 'Iso', '1'], ['front', 'Vorne', '2'], ['side', 'Seite', '3'], ['top', 'Oben', '4']];
  for (const [v, l, k] of views) bar.append(h('button', { class: 'btn', title: `${l} (${k})`, text: l, onclick: () => viewer.view(v) }));
  bar.append(h('button', { class: 'btn icon', title: 'Alles zeigen (0)', html: icon('focus', 17), onclick: () => viewer.view(null) }));
  bar.append(h('div', { class: 'tb-sep' }));
  const t = (key, ic, title, on, fn) => h('button', { class: `btn icon${on ? ' on' : ''}`, title, html: icon(ic, 17), onclick: fn });
  bar.append(t('section', 'section', 'Schnittansicht (X)', app.section.enabled, () => toggleSection()));
  bar.append(t('dims', 'ruler', 'Maße (M)', prefs.layers.dims, () => toggleLayer('dims')));
  bar.append(t('cables', 'cable', 'Kabelwege (K)', prefs.layers.cables, () => toggleLayer('cables')));
  bar.append(t('air', 'wind', 'Luftstrom', prefs.layers.air, () => toggleLayer('air')));
  renderSectionbar();
}

function toggleSection(v = !app.section.enabled) {
  app.section.enabled = v;
  if (v && app.spec) {
    const e = app.spec.derived.exterior_aabb;
    app.section.value = r2((e.min[app.section.axis] + e.max[app.section.axis]) / 2);
  }
  viewer.setSection(app.section);
  renderViewbar();
}

function renderSectionbar() {
  $('#sectionbar')?.remove();
  if (!app.section.enabled) return;
  const e = app.spec?.derived.exterior_aabb || { min: [-300, -300, 0], max: [300, 300, 500] };
  const s = app.section;
  const range = h('input', { type: 'range', min: e.min[s.axis] - 5, max: e.max[s.axis] + 5, step: 1, value: s.value });
  const val = h('span', { class: 'muted', text: `${Math.round(s.value)} mm`, style: { width: '60px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' } });
  range.addEventListener('input', () => { s.value = Number(range.value); val.textContent = `${Math.round(s.value)} mm`; viewer.setSection(s); });
  const bar = h('div', { id: 'sectionbar', class: 'glass' },
    h('span', { html: icon('section', 16) }),
    segmented([{ value: 0, label: 'X' }, { value: 1, label: 'Y' }, { value: 2, label: 'Z' }], s.axis, (a) => { s.axis = a; s.value = r2((e.min[a] + e.max[a]) / 2); viewer.setSection(s); renderSectionbar(); }, { small: true }),
    range, val,
    h('button', { class: `btn icon${s.flip ? ' on' : ''}`, title: 'Seite umkehren', html: icon('rotate', 15), onclick: () => { s.flip = !s.flip; viewer.setSection(s); renderSectionbar(); } }),
    h('button', { class: 'btn icon', title: 'Schnitt beenden', html: icon('close', 15), onclick: () => toggleSection(false) }));
  document.body.append(bar);
}

// ---------------------------------------------------------------- Dialoge
function openTemplates(first = false) {
  const grid = h('div', { class: 'tpl-grid' });
  let close;
  for (const [key, t] of Object.entries(TEMPLATES)) {
    const card = h('button', { class: 'tpl', type: 'button' }, h('div', { class: 'tile', html: icon(t.icon, 22) }), h('div', { class: 'n', text: t.name }), h('div', { class: 'd', text: t.desc }));
    card.addEventListener('click', async () => {
      if (!first && app.state.components.length && !(await ask('Aktuelles Projekt ersetzen?', 'Nicht exportierte Änderungen gehen verloren. Rückgängig ist danach noch möglich.', 'Ersetzen'))) return;
      close();
      setProject(t.make());
      if (key !== 'empty') toast(`Vorlage „${t.name}“ geladen. Ziehen, drehen, anpassen!`, 'wand');
    });
    grid.append(card);
  }
  const content = h('div', {},
    h('h1', { text: first ? 'Willkommen beim PC-Case-Generator' : 'Neues Gehäuse' }),
    h('p', { class: 'lead', text: 'Wähle eine Ausgangsform. Danach platzierst du die Teile, das Tool setzt Schraublöcher, prüft Kollisionen und erzeugt die JSON für die KI.' }),
    grid,
    h('div', { class: 'foot' },
      h('span', { html: `Tipp: <kbd>${MOD}K</kbd> öffnet alle Befehle, <kbd>?</kbd> zeigt die Tastenkürzel.` }),
      h('span', { style: { display: 'flex', gap: '8px' } },
        button('Projekt öffnen…', 'open', () => { close(); $('#file-json').click(); }, 'tinted'),
        first ? null : button('Abbrechen', null, () => close(), ''))));
  close = sheet(content);
}
app.openTemplates = openTemplates;

function openShortcuts() {
  const k = [
    ['Verschieben / Drehen', 'W / E'], ['Welt ↔ lokale Achsen', 'Q'], ['Mehrfachauswahl', '⇧ + Klick'], ['Einzelteil in Gruppe', '⌥ + Klick'],
    ['Duplizieren', `${MOD}D`], ['Gruppieren / auflösen', `${MOD}G / ⇧${MOD}G`], ['Löschen', '⌫'], ['Alles auswählen', `${MOD}A`],
    ['Fein verschieben', '← → ↑ ↓ (⇧ ×10)'], ['Höhe ändern', 'Bild↑ / Bild↓'], ['Fokus auf Auswahl', 'F'], ['Ansichten', '1 2 3 4 · 0'],
    ['Schnittansicht', 'X'], ['Maße / Kabel', 'M / K'], ['Rückgängig / Wiederholen', `${MOD}Z / ⇧${MOD}Z`], ['Befehle', `${MOD}K`],
    ['Exportieren', `${MOD}E / ${MOD}S`], ['Öffnen / Neu', `${MOD}O / ${MOD}N`], ['Panels ein/aus', '⌥1 / ⌥2'], ['Auswahl aufheben', 'Esc'],
  ];
  sheet(h('div', {}, h('h1', { text: 'Tastenkürzel' }), h('p', { class: 'lead', text: 'Rechtsklick auf ein Teil öffnet ein Kontextmenü, Doppelklick in der Szene-Liste fokussiert.' }),
    h('div', { class: 'shortcuts' }, ...k.map(([a, b]) => h('div', {}, h('span', { text: a }), h('kbd', { text: b }))))));
}

function openPalette() {
  const cmds = [
    ...Object.entries(LIBRARY).map(([t, d]) => ({ label: `${d.label} hinzufügen`, hint: d.summary, icon: d.icon, run: () => addComponent(t) })),
    ...loadPresets().filter((p) => LIBRARY[p.type]).map((p) => ({ label: `${p.name} hinzufügen`, hint: 'Meine Teile', icon: 'star', run: () => addComponent(p.type, { preset: p }) })),
    ...Object.values(TEMPLATES).map((t) => ({ label: `Vorlage: ${t.name}`, hint: t.desc, icon: t.icon, run: async () => { if (!app.state.components.length || await ask('Projekt ersetzen?', 'Rückgängig bleibt möglich.', 'Ersetzen')) setProject(t.make()); } })),
    { label: 'JSON exportieren', icon: 'export', kbd: `${MOD}E`, run: app.exportSpec },
    { label: 'Projekt öffnen', icon: 'open', kbd: `${MOD}O`, run: () => $('#file-json').click() },
    { label: 'Skill für claude.ai herunterladen', icon: 'skill', run: app.downloadSkill },
    { label: 'KI-Gerüst (STL) laden', icon: 'layers', run: () => $('#file-stl').click() },
    { label: 'Bildschirmfoto', icon: 'image', run: app.screenshot },
    { label: 'Schnittansicht umschalten', icon: 'section', kbd: 'X', run: () => toggleSection() },
    ...Object.entries(LAYER_LABELS).map(([k, [l, i]]) => ({ label: `${l} ${prefs.layers[k] ? 'ausblenden' : 'einblenden'}`, icon: i, run: () => toggleLayer(k) })),
    { label: 'Ansicht: Iso', icon: 'cube', kbd: '1', run: () => viewer.view('iso') },
    { label: 'Ansicht: Vorne', icon: 'cube', kbd: '2', run: () => viewer.view('front') },
    { label: 'Ansicht: Seite', icon: 'cube', kbd: '3', run: () => viewer.view('side') },
    { label: 'Ansicht: Oben', icon: 'cube', kbd: '4', run: () => viewer.view('top') },
    { label: 'Tab: Gehäuse', icon: 'tower', run: () => setTab('case') },
    { label: 'Tab: Fertigung', icon: 'printer', run: () => setTab('mfg') },
    { label: 'Tab: Analyse', icon: 'thermo', run: () => setTab('analysis') },
    { label: 'Darstellung: Dunkel', icon: 'moon', run: () => { prefs.theme = 'dark'; savePrefs(); applyTheme(); } },
    { label: 'Darstellung: Hell', icon: 'sun', run: () => { prefs.theme = 'light'; savePrefs(); applyTheme(); } },
    { label: 'Tastenkürzel anzeigen', icon: 'keyboard', kbd: '?', run: openShortcuts },
  ];
  if (app.selection.length) cmds.unshift(
    { label: 'Auswahl duplizieren', icon: 'copy', kbd: `${MOD}D`, run: app.duplicate },
    { label: 'Auswahl löschen', icon: 'trash', kbd: '⌫', run: () => app.remove() },
    { label: 'Auswahl gruppieren', icon: 'group', kbd: `${MOD}G`, run: app.group },
    { label: 'Auswahl auf den Boden', icon: 'floor', run: () => app.dropToFloor() },
  );
  palette(cmds);
}

// ---------------------------------------------------------------- Tastatur
function nudge(axis, amount) {
  const comps = selectedComps();
  if (!comps.length) return;
  const sel = new Set(app.selection);
  for (const g of comps.filter((c) => c.type === 'gpu' && c.attach && !sel.has(c.attach.to))) {
    const host = findComp(g.attach.to);
    const cur = seatTransform(g, host, g.attach.slot).position;
    const cand = [g.attach.slot - 1, g.attach.slot + 1].filter((k) => host.type === 'motherboard' && k >= 0 && k < slotCount(host))
      .map((k) => ({ k, d: seatTransform(g, host, k).position[axis] - cur[axis] }))
      .filter((o) => Math.sign(o.d) === Math.sign(amount) && Math.abs(o.d) > 1);
    // Taste quer zur Slotreihe: ↑/→/Bild↑ = Slot näher zur CPU, ↓/←/Bild↓ = weiter weg
    if (!cand.length && host.type === 'motherboard') {
      const k = g.attach.slot + (amount > 0 ? -1 : 1);
      if (k >= 0 && k < slotCount(host)) {
        const along = Math.abs(seatTransform(g, host, k).position[axis] - cur[axis]) > 1;
        if (!along) cand.push({ k });
      }
    }
    if (cand.length) { g.attach.slot = cand[0].k; applySeat(g, app.state.components); viewer.syncTransform(g); toast(`${g.label} ${seatName(g.attach)}`, 'gpu'); }
  }
  const free = comps.filter((c) => !(c.type === 'gpu' && c.attach && !sel.has(c.attach.to)));
  if (!free.length) { inspector.syncTransform(); clearTimeout(nudge.t); nudge.t = setTimeout(commit, 400); scheduleDerived(80); return; }
  comps.splice(0, comps.length, ...free);
  comps.forEach((c) => { c.position[axis] = r2(c.position[axis] + amount); viewer.syncTransform(c); });
  reseatAll(new Set(comps.map((c) => c.id)));
  inspector.syncTransform();
  clearTimeout(nudge.t); nudge.t = setTimeout(commit, 400);
  scheduleDerived(80);
}

window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(tag);
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();
  if (mod && k === 'k') { e.preventDefault(); openPalette(); return; }
  if (mod && (k === 'e' || k === 's')) { e.preventDefault(); app.exportSpec(); return; }
  if (mod && k === 'o') { e.preventDefault(); $('#file-json').click(); return; }
  if (mod && k === 'n') { e.preventDefault(); openTemplates(); return; }
  if (typing || document.querySelector('.backdrop')) return;
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (mod && k === 'y') { e.preventDefault(); redo(); }
  else if (mod && k === 'd') { e.preventDefault(); app.duplicate(); }
  else if (mod && k === 'g') { e.preventDefault(); e.shiftKey ? app.ungroup() : app.group(); }
  else if (mod && k === 'a') { e.preventDefault(); select(app.state.components.map((c) => c.id), { raw: true }); }
  else if (e.altKey && (e.code === 'Digit1' || e.code === 'Digit2')) { e.preventDefault(); const key = e.code === 'Digit1' ? 'hideLeft' : 'hideRight'; prefs[key] = !prefs[key]; savePrefs(); applyPanels(); }
  else if (mod) return;
  else if (k === 'w') setMode('translate');
  else if (k === 'e') setMode('rotate');
  else if (k === 'q') setSpace(prefs.space === 'world' ? 'local' : 'world');
  else if (k === 'f') app.focusSelection();
  else if (k === 'x') toggleSection();
  else if (k === 'm') toggleLayer('dims');
  else if (k === 'k') toggleLayer('cables');
  else if (k === '?' || (e.shiftKey && k === 'ß')) openShortcuts();
  else if (['1', '2', '3', '4'].includes(k)) viewer.view(['iso', 'front', 'side', 'top'][Number(k) - 1]);
  else if (k === '0') viewer.view(null);
  else if (k === 'delete' || k === 'backspace') { e.preventDefault(); app.remove(); }
  else if (k === 'escape') select([]);
  else if (k.startsWith('arrow') && app.selection.length) {
    e.preventDefault();
    const step = (prefs.snap.move || 1) * (e.shiftKey ? 10 : 1);
    if (k === 'arrowleft') nudge(0, -step); else if (k === 'arrowright') nudge(0, step);
    else if (k === 'arrowup') nudge(1, step); else if (k === 'arrowdown') nudge(1, -step);
  } else if ((k === 'pageup' || k === 'pagedown') && app.selection.length) {
    e.preventDefault();
    nudge(2, (k === 'pageup' ? 1 : -1) * (prefs.snap.move || 1) * (e.shiftKey ? 10 : 1));
  }
});

// ---------------------------------------------------------------- Dateien & Drag-and-Drop
$('#file-json').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (f) { try { openJsonText(await f.text(), f.name); } catch (err) { toast(`Konnte ${f.name} nicht öffnen: ${err.message}`, 'alert'); } }
  e.target.value = '';
});
$('#file-stl').addEventListener('change', (e) => { app.loadStlFiles([...e.target.files]); e.target.value = ''; });
$('#file-presets').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (f) { try { const n = importPresets(await f.text()); renderLibrary(); toast(`${n} Vorlagen importiert`, 'star'); } catch (err) { toast(err.message, 'alert'); } }
  e.target.value = '';
});

const dropHint = $('#drop-hint');
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { dragDepth++; dropHint.classList.add('show'); dropHint.textContent = 'Projekt (.json) oder Gerüst (.stl) ablegen'; } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dropHint.classList.remove('show'); } });
window.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0; dropHint.classList.remove('show');
  const comp = e.dataTransfer.getData('application/x-pcg');
  if (comp) {
    const { type, presetId } = JSON.parse(comp);
    const preset = presetId ? loadPresets().find((p) => p.id === presetId) : undefined;
    addComponent(type, { preset, at: viewer.dropPoint(e.clientX, e.clientY) });
    return;
  }
  const files = [...e.dataTransfer.files];
  const stl = files.filter((f) => /\.stl$/i.test(f.name));
  if (stl.length) app.loadStlFiles(stl);
  const json = files.find((f) => /\.json$/i.test(f.name));
  if (json) { try { openJsonText(await json.text(), json.name); } catch (err) { toast(`Konnte ${json.name} nicht öffnen: ${err.message}`, 'alert'); } }
});

// ---------------------------------------------------------------- Start
function renderAll() {
  $('#project-name').value = app.state.settings.name;
  renderLibrary();
  renderTree();
  inspector.render();
  scheduleDerived(0);
}

$('#lib-search').addEventListener('input', renderLibrary);
setupToolbar();
renderToolbarState();
viewer.setMode(prefs.mode);
viewer.setSpace(prefs.space);
viewer.setSnap(prefs.snap.move, prefs.snap.rot);
viewer.setLayers(prefs.layers);
applyTheme();
applyPanels();
renderViewbar();
seatLoose();
viewer.setComponents(app.state.components);
commit();
renderAll();
setTimeout(() => viewer.view(app.state.components.length ? 'iso' : null, undefined, false), 30);
if (!saved) setTimeout(() => openTemplates(true), 250);
window.pcg = app; // für Tests und Neugierige
