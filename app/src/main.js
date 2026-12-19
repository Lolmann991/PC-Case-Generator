import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { LIBRARY, buildComponent, applyPreset } from './library.js';
import { PRINT_MATERIALS, SHEET_MATERIALS } from './manufacturing.js';
import { buildSpec, resolveComponent, SPEC_FORMAT } from './spec.js';
import { defaultSettings, makeComp, exampleAtx, exampleItx } from './examples.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const $ = (s) => document.querySelector(s);
const r2 = (v) => Math.round(v * 100) / 100;
const STORAGE_KEY = 'pc-case-generator:project';

// ---------------------------------------------------------------- Zustand
let state = loadAutosave() || { settings: defaultSettings(), components: [] };
let selectedId = null;
let lastSpec = null;
const objects = new Map(); // id -> { group, mesh, overlays }
const history = { stack: [], index: -1 };

// ---------------------------------------------------------------- Three.js Grundgerüst
const viewport = $('#viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x15181c);
const camera = new THREE.PerspectiveCamera(40, 1, 1, 20000);
camera.up.set(0, 0, 1);
camera.position.set(-700, -900, 650);

scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x30343a, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-400, -600, 900);
scene.add(sun);

const grid = new THREE.GridHelper(1200, 120, 0x3a424c, 0x262c33);
grid.rotation.x = Math.PI / 2;
scene.add(grid);
const axes = new THREE.AxesHelper(120);
scene.add(axes);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(0, 0, 200);
orbit.enableDamping = true;

const tc = new TransformControls(camera, renderer.domElement);
tc.setSize(0.9);
scene.add(tc.getHelper ? tc.getHelper() : tc);

const shellGroup = new THREE.Group();
scene.add(shellGroup);

function resize() {
  const w = viewport.clientWidth, h = viewport.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewport);
resize();

renderer.setAnimationLoop(() => {
  orbit.update();
  renderer.render(scene, camera);
});

// ---------------------------------------------------------------- Komponenten-Darstellung
const holeMat = new THREE.MeshStandardMaterial({ color: 0xffc107, emissive: 0x553d00 });
const standoffMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.6, roughness: 0.4 });
const openingMat = new THREE.LineBasicMaterial({ color: 0x00e5ff });
const softKeepMat = new THREE.LineBasicMaterial({ color: 0xff9800, transparent: true, opacity: 0.55 });
const hardKeepMat = new THREE.LineBasicMaterial({ color: 0xff5252 });

function alignTo(obj, n) {
  obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...n).normalize());
}

function makeRect(center, n, u, w, h) {
  const N = new THREE.Vector3(...n), U = new THREE.Vector3(...u), V = new THREE.Vector3().crossVectors(N, U);
  const C = new THREE.Vector3(...center).addScaledVector(N, 0.5);
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]) =>
    C.clone().addScaledVector(U, a * w / 2).addScaledVector(V, b * h / 2));
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), openingMat);
}

function makeCircle(center, n, d) {
  const N = new THREE.Vector3(...n);
  const U = Math.abs(N.z) < 0.9 ? new THREE.Vector3(0, 0, 1).cross(N).normalize() : new THREE.Vector3(1, 0, 0);
  const V = new THREE.Vector3().crossVectors(N, U);
  const C = new THREE.Vector3(...center).addScaledVector(N, 0.5);
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    pts.push(C.clone().addScaledVector(U, Math.cos(a) * d / 2).addScaledVector(V, Math.sin(a) * d / 2));
  }
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), openingMat);
}

function boxEdges(center, size, mat) {
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...size)), mat);
  e.position.set(...center);
  return e;
}

function buildObject(comp) {
  const def = LIBRARY[comp.type];
  const built = buildComponent(comp);
  const group = new THREE.Group();
  group.userData.compId = comp.id;

  const isKeep = !!def.isKeepout;
  const mat = new THREE.MeshStandardMaterial({
    color: def.color, roughness: 0.75, metalness: 0.1,
    transparent: isKeep || comp.type === 'fan', opacity: isKeep ? 0.18 : comp.type === 'fan' ? 0.85 : 1,
    depthWrite: !isKeep,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...built.size), mat);
  mesh.userData.compId = comp.id;
  group.add(mesh);
  group.add(boxEdges([0, 0, 0], built.size, new THREE.LineBasicMaterial({ color: isKeep ? 0xff9800 : 0x0b0d10 })));

  for (const d of built.details || []) {
    const m = new THREE.MeshStandardMaterial({ color: d.color, roughness: 0.6, transparent: d.opacity !== undefined, opacity: d.opacity ?? 1 });
    let o;
    if (d.kind === 'box') o = new THREE.Mesh(new THREE.BoxGeometry(...d.size), m);
    else { o = new THREE.Mesh(new THREE.CylinderGeometry(d.d / 2, d.d / 2, d.h, 40), m); alignTo(o, d.axis); }
    o.position.set(...d.center);
    o.userData.compId = comp.id;
    group.add(o);
  }

  const overlays = { holes: new THREE.Group(), keepouts: new THREE.Group(), air: new THREE.Group() };
  for (const h of built.holes || []) {
    const len = h.standoff_height || 6;
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry((h.clearance_d || 3.4) / 2 + (h.standoff_height ? 1.2 : 0.3), (h.clearance_d || 3.4) / 2 + (h.standoff_height ? 1.2 : 0.3), len, 16), h.standoff_height ? standoffMat : holeMat);
    alignTo(cyl, h.n);
    const n = new THREE.Vector3(...h.n);
    cyl.position.copy(new THREE.Vector3(...h.p).addScaledVector(n, len / 2));
    overlays.holes.add(cyl);
  }
  for (const o of built.openings || []) {
    overlays.holes.add(o.shape === 'rect' ? makeRect(o.center, o.n, o.u, o.width, o.height) : makeCircle(o.center, o.n, o.diameter));
  }
  for (const k of built.keepouts || []) overlays.keepouts.add(boxEdges(k.center, k.size, k.hard ? hardKeepMat : softKeepMat));
  for (const a of built.airflow || []) {
    overlays.air.add(new THREE.ArrowHelper(new THREE.Vector3(...a.dir), new THREE.Vector3(...a.p), 70, 0x4fc3ff, 18, 10));
  }
  Object.values(overlays).forEach((g) => group.add(g));

  group.position.set(...comp.position);
  group.rotation.set(...comp.rotation.map(THREE.MathUtils.degToRad), 'XYZ');
  return { group, mesh, overlays, built };
}

function rebuildObject(comp) {
  const old = objects.get(comp.id);
  if (old) {
    if (tc.object === old.group) tc.detach();
    scene.remove(old.group);
    disposeTree(old.group);
  }
  const obj = buildObject(comp);
  objects.set(comp.id, obj);
  scene.add(obj.group);
  applyOverlayVisibility(obj);
  if (comp.id === selectedId) tc.attach(obj.group);
}

function disposeTree(o) {
  o.traverse((c) => { c.geometry?.dispose(); if (c.material && ![holeMat, standoffMat, openingMat, softKeepMat, hardKeepMat].includes(c.material)) c.material.dispose?.(); });
}

function rebuildAll() {
  for (const [id, o] of objects) { scene.remove(o.group); disposeTree(o.group); }
  objects.clear();
  tc.detach();
  state.components.forEach(rebuildObject);
  if (selectedId && !findComp(selectedId)) selectedId = null;
  select(selectedId);
  renderOutliner();
  renderSettings();
  scheduleDerived();
}

function applyOverlayVisibility(obj) {
  obj.overlays.holes.visible = $('#show-holes').checked;
  obj.overlays.keepouts.visible = $('#show-keepouts').checked;
  obj.overlays.air.visible = $('#show-air').checked;
}

// ---------------------------------------------------------------- Abgeleitete Daten (Hülle, Kollisionen, Status)
let derivedTimer = null;
function scheduleDerived() {
  clearTimeout(derivedTimer);
  derivedTimer = setTimeout(updateDerived, 60);
}

function updateDerived() {
  lastSpec = buildSpec(state);
  const d = lastSpec.derived;
  const comps = state.components.length;

  // Hülle
  shellGroup.clear();
  if (comps && $('#show-shell').checked) {
    const ext = d.exterior_aabb, int = d.interior_aabb;
    const size = [0, 1, 2].map((i) => ext.max[i] - ext.min[i]);
    const center = [0, 1, 2].map((i) => (ext.max[i] + ext.min[i]) / 2);
    const box = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color: 0x4fa3ff, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.BackSide }));
    box.position.set(...center);
    shellGroup.add(box);
    shellGroup.add(boxEdges(center, size, new THREE.LineBasicMaterial({ color: 0x4fa3ff })));
    const isize = [0, 1, 2].map((i) => int.max[i] - int.min[i]);
    const icenter = [0, 1, 2].map((i) => (int.max[i] + int.min[i]) / 2);
    shellGroup.add(boxEdges(icenter, isize, new THREE.LineBasicMaterial({ color: 0x4fa3ff, transparent: true, opacity: 0.3 })));
    for (const t of d.tray_and_cable_space) {
      const e = boxEdges([0, 0, 0], t.size, new THREE.LineBasicMaterial({ color: 0xb388ff, transparent: true, opacity: 0.6 }));
      e.position.set(...t.center);
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...t.axes.x), new THREE.Vector3(...t.axes.y), new THREE.Vector3(...t.axes.z));
      e.quaternion.setFromRotationMatrix(m);
      if ($('#show-keepouts').checked) shellGroup.add(e);
    }
  }

  // Kollisionen einfärben
  const errIds = new Set(), warnIds = new Set();
  for (const c of d.collisions) {
    const set = c.severity === 'error' ? errIds : warnIds;
    set.add(c.a); set.add(c.b);
  }
  for (const [id, o] of objects) {
    const m = o.mesh.material;
    m.emissive.setHex(id === selectedId ? 0x16324f : errIds.has(id) ? 0x7a0000 : 0x000000);
  }

  // Status
  const ext = d.exterior_size;
  $('#st-size').innerHTML = comps ? `Außen: <b>${ext[0].toFixed(0)} × ${ext[1].toFixed(0)} × ${ext[2].toFixed(0)} mm</b> (B×T×H)` : 'Leere Szene';
  $('#st-volume').innerHTML = comps ? `Volumen: <b>${d.volume_l.toFixed(1)} l</b>` : '';
  $('#st-mass').innerHTML = comps ? `Komponenten: <b>${d.total_component_mass_kg.toFixed(1)} kg</b>, ~${d.total_heat_w} W` : '';
  $('#st-air').innerHTML = comps ? `Lüfter: <b>${d.airflow.intake_fans}</b> rein / <b>${d.airflow.exhaust_fans}</b> raus` : '';
  const ne = d.collisions.filter((c) => c.severity === 'error').length;
  const nw = d.collisions.length - ne + d.warnings.length;
  $('#st-issues').innerHTML = ne + nw === 0
    ? '<span class="o">✔ keine Probleme</span>'
    : `<span class="e">${ne} Fehler</span> · <span class="w">${nw} Hinweise</span> (Details)`;
  renderIssues();
  renderOutliner(errIds, warnIds);
  renderMfgResult();
  saveAutosave();
}

function labelOf(id) { return findComp(id)?.label || id; }

const KIND_TEXT = {
  component_overlap: 'überschneidet',
  keepout_violation: 'ragt in Freiraum',
  blocks_tray_or_cable_space: 'blockiert Tray/Kabelraum von',
};
function renderIssues() {
  const p = $('#issues-panel');
  const d = lastSpec.derived;
  const items = [
    ...d.collisions.map((c) => `<li class="${c.severity === 'error' ? 'e' : 'w'}">${labelOf(c.a)} ${KIND_TEXT[c.kind] || `→ ${c.kind.replace('soft_keepout:', 'Freiraum ')} von`} ${labelOf(c.b)} (${c.depth_mm} mm)</li>`),
    ...d.warnings.map((w) => `<li class="w">${w}</li>`),
  ];
  p.innerHTML = `<h2>Prüfung</h2><ul>${items.join('') || '<li>Alles in Ordnung.</li>'}</ul>`;
}
$('#st-issues').onclick = () => { $('#issues-panel').hidden = !$('#issues-panel').hidden; };

// ---------------------------------------------------------------- Auswahl / Outliner
function findComp(id) { return state.components.find((c) => c.id === id); }

function select(id) {
  selectedId = id;
  const obj = id && objects.get(id);
  if (obj) tc.attach(obj.group); else tc.detach();
  renderProps();
  renderOutliner();
  scheduleDerived();
}

function renderOutliner(errIds = new Set(), warnIds = new Set()) {
  const ul = $('#outliner');
  ul.innerHTML = '';
  for (const c of state.components) {
    const li = document.createElement('li');
    if (c.id === selectedId) li.className = 'sel';
    const color = '#' + LIBRARY[c.type].color.toString(16).padStart(6, '0');
    li.innerHTML = `<span class="swatch" style="background:${color}"></span><span>${escapeHtml(c.label)}</span>`;
    if (errIds.has(c.id)) li.innerHTML += '<span class="badge">Kollision</span>';
    else if (warnIds.has(c.id)) li.innerHTML += '<span class="badge warn">Hinweis</span>';
    li.onclick = () => select(c.id);
    ul.appendChild(li);
  }
  if (!state.components.length) ul.innerHTML = '<li class="hint">Noch keine Komponenten.</li>';
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// Klick-Auswahl im Viewport (ohne Ziehen)
const raycaster = new THREE.Raycaster();
let downPos = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downPos = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downPos || Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 4 || tc.dragging) return;
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const meshes = [];
  objects.forEach((o) => o.group.traverse((c) => { if (c.isMesh && c.userData.compId) meshes.push(c); }));
  const hit = raycaster.intersectObjects(meshes, false)[0];
  if (hit) select(hit.object.userData.compId);
  else if (!tc.axis) select(null);
});

// ---------------------------------------------------------------- Transform-Gizmo
tc.addEventListener('dragging-changed', (e) => {
  orbit.enabled = !e.value;
  if (!e.value) pushHistory();
});
tc.addEventListener('objectChange', () => {
  const comp = findComp(tc.object?.userData.compId);
  if (!comp) return;
  const g = tc.object;
  comp.position = [g.position.x, g.position.y, g.position.z].map(r2);
  const e = new THREE.Euler().setFromQuaternion(g.quaternion, 'XYZ');
  comp.rotation = [e.x, e.y, e.z].map((v) => r2(THREE.MathUtils.radToDeg(v)));
  updateVecInputs(comp);
  scheduleDerived();
});

function setMode(mode) {
  tc.setMode(mode);
  $('#mode-translate').classList.toggle('active', mode === 'translate');
  $('#mode-rotate').classList.toggle('active', mode === 'rotate');
}
function toggleSpace() {
  tc.setSpace(tc.space === 'world' ? 'local' : 'world');
  $('#space-toggle').textContent = tc.space === 'world' ? 'Welt' : 'Lokal';
  $('#space-toggle').classList.toggle('active', tc.space === 'local');
}
function applySnap() {
  const m = Number($('#snap-move').value), r = Number($('#snap-rot').value);
  tc.setTranslationSnap(m || null);
  tc.setRotationSnap(r ? THREE.MathUtils.degToRad(r) : null);
}
$('#mode-translate').onclick = () => setMode('translate');
$('#mode-rotate').onclick = () => setMode('rotate');
$('#space-toggle').onclick = toggleSpace;
$('#snap-move').onchange = applySnap;
$('#snap-rot').onchange = applySnap;
applySnap();

for (const id of ['#show-holes', '#show-keepouts', '#show-air']) $(id).onchange = () => { objects.forEach(applyOverlayVisibility); scheduleDerived(); };
$('#show-shell').onchange = scheduleDerived;

// ---------------------------------------------------------------- Bibliothek (links)
function renderLibrary() {
  const lib = $('#library');
  const cats = {};
  for (const [type, def] of Object.entries(LIBRARY)) (cats[def.category] ||= []).push([type, def]);
  for (const [cat, items] of Object.entries(cats)) {
    const h = document.createElement('div'); h.className = 'cat'; h.textContent = cat; lib.appendChild(h);
    const wrap = document.createElement('div'); wrap.className = 'items';
    for (const [type, def] of items) {
      const b = document.createElement('button');
      b.innerHTML = `<span class="swatch" style="background:#${def.color.toString(16).padStart(6, '0')}"></span>${def.label}`;
      b.onclick = () => addComponent(type);
      wrap.appendChild(b);
    }
    lib.appendChild(wrap);
  }
}

function addComponent(type) {
  const def = LIBRARY[type];
  const n = state.components.filter((c) => c.type === type).length + 1;
  const comp = makeComp(type, n > 1 ? `${def.label} ${n}` : def.label, {}, [0, 0, 0]);
  // neben bestehende Komponenten setzen und auf den Boden stellen
  const pos = lastSpec && state.components.length ? lastSpec.derived.components_aabb.min[0] - 150 : 0;
  comp.position = [r2(pos), 0, 0];
  state.components.push(comp);
  dropToFloor(comp);
  rebuildObject(comp);
  pushHistory();
  select(comp.id);
}

function dropToFloor(comp) {
  const r = resolveComponent(comp);
  const minZ = r.obb.axes.reduce((s, a, k) => s - Math.abs(a.z) * r.obb.half[k], r.obb.c.z);
  comp.position[2] = r2(comp.position[2] - minZ);
}

// ---------------------------------------------------------------- Eigenschaften (rechts)
function field(container, label, inputEl, wide = false) {
  const row = document.createElement('div');
  row.className = 'row' + (wide ? ' wide' : '');
  const l = document.createElement('label'); l.textContent = label;
  row.append(l, inputEl);
  container.appendChild(row);
  return inputEl;
}

function inputFor(schema, value, onInput, onCommit) {
  let el;
  if (schema.type === 'select') {
    el = document.createElement('select');
    for (const o of schema.options) { const op = document.createElement('option'); op.value = o; op.textContent = o; el.appendChild(op); }
    el.value = value;
    el.onchange = () => { onInput(el.value); onCommit(); };
  } else if (schema.type === 'boolean') {
    el = document.createElement('input'); el.type = 'checkbox'; el.checked = !!value;
    el.onchange = () => { onInput(el.checked); onCommit(); };
  } else if (schema.type === 'number') {
    el = document.createElement('input'); el.type = 'number';
    Object.assign(el, { min: schema.min ?? '', max: schema.max ?? '', step: schema.step ?? 'any', value });
    el.oninput = () => { if (el.value !== '' && !isNaN(el.valueAsNumber)) onInput(el.valueAsNumber); };
    el.onchange = onCommit;
  } else {
    el = document.createElement('input'); el.type = 'text'; el.value = value ?? '';
    el.oninput = () => onInput(el.value);
    el.onchange = onCommit;
  }
  return el;
}

const vecInputs = { position: [], rotation: [] };
function vecRow(container, label, comp, key, step) {
  const h = document.createElement('h3'); h.textContent = label; container.appendChild(h);
  const row = document.createElement('div'); row.className = 'vec';
  vecInputs[key] = [];
  ['x', 'y', 'z'].forEach((ax, i) => {
    const s = document.createElement('span'); s.className = ax; s.textContent = ax.toUpperCase();
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = step; inp.value = comp[key][i];
    inp.oninput = () => {
      if (isNaN(inp.valueAsNumber)) return;
      comp[key][i] = inp.valueAsNumber;
      const g = objects.get(comp.id).group;
      g.position.set(...comp.position);
      g.rotation.set(...comp.rotation.map(THREE.MathUtils.degToRad), 'XYZ');
      scheduleDerived();
    };
    inp.onchange = pushHistory;
    vecInputs[key].push(inp);
    row.append(s, inp);
  });
  container.appendChild(row);
}

function updateVecInputs(comp) {
  if (comp.id !== selectedId) return;
  vecInputs.position.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = comp.position[i]; });
  vecInputs.rotation.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = comp.rotation[i]; });
}

function renderProps() {
  const box = $('#props');
  box.innerHTML = '';
  const comp = findComp(selectedId);
  if (!comp) { box.innerHTML = '<p class="hint">Komponente anklicken oder links hinzufügen.<br><br><b>Tasten:</b> W Verschieben · E Drehen · Q Welt/Lokal · Entf Löschen · Strg+D Duplizieren · F Fokus · Strg+Z/Y Undo/Redo</p>'; return; }
  const def = LIBRARY[comp.type];

  field(box, 'Name', inputFor({ type: 'text' }, comp.label, (v) => { comp.label = v; renderOutliner(); }, pushHistory));
  const typeInfo = document.createElement('p'); typeInfo.className = 'hint'; typeInfo.textContent = `Typ: ${def.label}`; box.appendChild(typeInfo);

  for (const [key, schema] of Object.entries(def.params)) {
    const label = schema.label + (schema.unit ? ` (${schema.unit})` : '');
    field(box, label, inputFor(schema, comp.params[key], (v) => {
      comp.params[key] = v;
      if (key === 'preset') { applyPreset(comp); renderProps(); }
      else if (def.presets && def.presets[comp.params.preset] && key in def.presets[comp.params.preset]) {
        comp.params.preset = 'Benutzerdefiniert';
        const sel = box.querySelector('select'); if (sel) sel.value = 'Benutzerdefiniert';
      }
      rebuildObject(comp);
      scheduleDerived();
    }, pushHistory));
  }

  vecRow(box, 'Position (mm)', comp, 'position', 1);
  vecRow(box, 'Rotation (°)', comp, 'rotation', 15);

  const btns = document.createElement('div'); btns.className = 'btns';
  const btn = (text, fn, cls = '') => { const b = document.createElement('button'); b.textContent = text; b.className = cls; b.onclick = fn; btns.appendChild(b); };
  for (const [ax, i] of [['X', 0], ['Y', 1], ['Z', 2]]) btn(`↻90° ${ax}`, () => rotate90(comp, i));
  btn('Auf Boden', () => { dropToFloor(comp); syncObject(comp); pushHistory(); });
  btn('Fokus', () => focusOn(comp));
  btn('Duplizieren', () => duplicate(comp));
  btn('Löschen', () => remove(comp), 'danger');
  box.appendChild(btns);

  // Löcher anpassen
  const h = document.createElement('h3'); h.textContent = comp.customHoles ? 'Befestigungslöcher (angepasst)' : 'Befestigungslöcher'; box.appendChild(h);
  const hint = document.createElement('p'); hint.className = 'hint';
  hint.textContent = 'Lokale Koordinaten (mm, Ursprung = Boxmitte). p = Position, n = Richtung zur tragenden Struktur.';
  box.appendChild(hint);
  const ta = document.createElement('textarea');
  ta.value = JSON.stringify(buildComponent(comp).holes, null, 0).replace(/\},\{/g, '},\n{');
  box.appendChild(ta);
  const hb = document.createElement('div'); hb.className = 'btns';
  const apply = document.createElement('button'); apply.textContent = 'Löcher übernehmen';
  apply.onclick = () => {
    try {
      const holes = JSON.parse(ta.value);
      if (!Array.isArray(holes) || holes.some((x) => !Array.isArray(x.p) || !Array.isArray(x.n))) throw new Error('Jedes Loch braucht p:[x,y,z] und n:[x,y,z]');
      comp.customHoles = holes; rebuildObject(comp); pushHistory(); renderProps(); toast('Löcher übernommen');
    } catch (err) { toast('Ungültiges JSON: ' + err.message); }
  };
  const reset = document.createElement('button'); reset.textContent = 'Standard';
  reset.onclick = () => { delete comp.customHoles; rebuildObject(comp); pushHistory(); renderProps(); };
  hb.append(apply, reset); box.appendChild(hb);
}

function syncObject(comp) {
  const g = objects.get(comp.id).group;
  g.position.set(...comp.position);
  g.rotation.set(...comp.rotation.map(THREE.MathUtils.degToRad), 'XYZ');
  updateVecInputs(comp);
  scheduleDerived();
}

function rotate90(comp, axisIdx) {
  const g = objects.get(comp.id).group;
  const axis = new THREE.Vector3(); axis.setComponent(axisIdx, 1);
  g.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, Math.PI / 2));
  const e = new THREE.Euler().setFromQuaternion(g.quaternion, 'XYZ');
  comp.rotation = [e.x, e.y, e.z].map((v) => r2(THREE.MathUtils.radToDeg(v)));
  syncObject(comp);
  pushHistory();
}

function duplicate(comp) {
  const copy = JSON.parse(JSON.stringify(comp));
  copy.id = `${comp.type}-${Date.now().toString(36)}`;
  copy.label = comp.label + ' (Kopie)';
  copy.position = [comp.position[0] - 30, comp.position[1], comp.position[2]];
  state.components.push(copy);
  rebuildObject(copy);
  pushHistory();
  select(copy.id);
}

function remove(comp) {
  const o = objects.get(comp.id);
  if (o) { if (tc.object === o.group) tc.detach(); scene.remove(o.group); disposeTree(o.group); objects.delete(comp.id); }
  state.components = state.components.filter((c) => c !== comp);
  pushHistory();
  select(null);
}

// ---------------------------------------------------------------- Gehäuse- & Fertigungseinstellungen (links)
const CASE_FIELDS = {
  name: { label: 'Name', type: 'text' },
  style: { label: 'Bauweise', type: 'select', options: ['hybrid', 'frame', 'panels'] },
  clearance: { label: 'Abstand zu Wänden (mm)', type: 'number', min: 0, max: 60, step: 1 },
  cableSpace: { label: 'Kabelraum hinter Tray (mm)', type: 'number', min: 0, max: 60, step: 1 },
  feetHeight: { label: 'Füße (mm)', type: 'number', min: 0, max: 60, step: 1 },
  sideWindow: { label: 'Seitenfenster', type: 'boolean' },
  windowSide: { label: 'Fensterseite', type: 'select', options: ['links (-X)', 'rechts (+X)'] },
  dustFilters: { label: 'Staubfilter', type: 'boolean' },
  ventilation: { label: 'Belüftung', type: 'text' },
  notes: { label: 'Wünsche an die KI', type: 'text' },
};
const STYLE_HINT = { hybrid: 'Rahmen + Platten', frame: 'offenes Gerüst', panels: 'tragende Platten' };

function renderSettings() {
  const cs = $('#case-settings'); cs.innerHTML = '';
  for (const [key, schema] of Object.entries(CASE_FIELDS)) {
    const el = inputFor(schema, state.settings[key], (v) => { state.settings[key] = v; scheduleDerived(); }, pushHistory);
    if (key === 'style') [...el.options].forEach((o) => { o.textContent = `${o.value} (${STYLE_HINT[o.value]})`; });
    field(cs, schema.label, el, key === 'notes');
  }

  const m = state.settings.manufacturing;
  const ms = $('#mfg-settings'); ms.innerHTML = '';
  const methodSel = inputFor({ type: 'select', options: ['print', 'sheet'] }, m.method, (v) => { m.method = v; renderSettings(); scheduleDerived(); }, pushHistory);
  methodSel.options[0].textContent = '3D-Druck'; methodSel.options[1].textContent = 'Blech';
  field(ms, 'Fertigungsart', methodSel);
  if (m.method === 'print') {
    const matSel = inputFor({ type: 'select', options: Object.keys(PRINT_MATERIALS) }, m.print.material, (v) => { m.print.material = v; scheduleDerived(); }, pushHistory);
    field(ms, 'Material', matSel);
    field(ms, 'Düse (mm)', inputFor({ type: 'select', options: ['0.4', '0.6', '0.8'] }, String(m.print.nozzle), (v) => { m.print.nozzle = Number(v); scheduleDerived(); }, pushHistory));
    const bedSel = inputFor({ type: 'select', options: ['180', '220', '256', '300', '350'] }, String(m.print.bed[0]), (v) => { const n = Number(v); m.print.bed = [n, n, n]; scheduleDerived(); }, pushHistory);
    field(ms, 'Druckbett (mm)', bedSel);
    field(ms, 'Gewinde', inputFor({ type: 'select', options: ['Einpressmutter M3 (Heat-Set)', 'Direkt verschraubt (selbstschneidend)', 'Sechskantmutter eingelegt'] }, m.print.insert, (v) => { m.print.insert = v; scheduleDerived(); }, pushHistory));
  } else {
    const matSel = inputFor({ type: 'select', options: Object.keys(SHEET_MATERIALS) }, m.sheet.material, (v) => { m.sheet.material = v; scheduleDerived(); }, pushHistory);
    [...matSel.options].forEach((o) => { o.textContent = SHEET_MATERIALS[o.value].name; });
    field(ms, 'Material', matSel);
    field(ms, 'Oberfläche', inputFor({ type: 'select', options: ['Pulverbeschichtet', 'Eloxiert', 'Gebürstet', 'Roh'] }, m.sheet.finish, (v) => { m.sheet.finish = v; scheduleDerived(); }, pushHistory));
  }
}

function renderMfgResult() {
  const c = lastSpec?.manufacturing.computed;
  const el = $('#mfg-result');
  if (!c) { el.innerHTML = ''; return; }
  let html = `<div>${c.material}</div>`;
  if (c.method === 'print') {
    html += `Wände: <b>${c.panel_thickness} mm</b> · Tray: <b>${c.tray_thickness} mm</b><br>`
      + `Rahmenprofil: <b>${c.frame_profile.size}×${c.frame_profile.size} mm</b><br>`
      + `Schraubdome: Ø${c.fasteners.boss_outer_d} mm, Bohrung ${c.fasteners.insert_hole_d} mm<br>`
      + `${c.print_settings.perimeters} Perimeter, Schicht ${c.print_settings.layer_height} mm`;
    if (c.oversize_parts.length) html += `<br><span class="w">Zu groß fürs Bett: ${c.oversize_parts.map((p) => `${p.part} → ${p.pieces} Teile`).join(', ')}</span>`;
  } else {
    html += `Seitenwände: <b>${c.panel_thickness} mm</b> · Chassis: <b>${c.chassis_thickness} mm</b> · Tray: <b>${c.tray_thickness} mm</b><br>`
      + `Biegeradius: <b>${c.bend.inner_radius} mm</b>, K-Faktor ${c.bend.k_factor}<br>`
      + `Min. Schenkel: ${c.bend.min_flange} mm · Loch↔Biegung ≥ ${c.bend.min_hole_to_bend} mm<br>`
      + `Blechgewicht ca. <b>${c.estimated_sheet_mass_kg} kg</b>`;
  }
  for (const w of c.warnings) html += `<br><span class="w">⚠ ${w}</span>`;
  el.innerHTML = html;
}

// ---------------------------------------------------------------- Verlauf (Undo/Redo) + Autosave
function snapshot() { return JSON.stringify({ settings: state.settings, components: state.components }); }
function pushHistory() {
  const snap = snapshot();
  if (history.stack[history.index] === snap) return;
  history.stack = history.stack.slice(0, history.index + 1);
  history.stack.push(snap);
  if (history.stack.length > 100) history.stack.shift();
  history.index = history.stack.length - 1;
  scheduleDerived();
}
function restore(snap) { state = JSON.parse(snap); rebuildAll(); }
function undo() { if (history.index > 0) restore(history.stack[--history.index]); }
function redo() { if (history.index < history.stack.length - 1) restore(history.stack[++history.index]); }
$('#btn-undo').onclick = undo;
$('#btn-redo').onclick = redo;

function saveAutosave() { try { localStorage.setItem(STORAGE_KEY, snapshot()); } catch { /* voll */ } }
function loadAutosave() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (s && Array.isArray(s.components)) return { settings: { ...defaultSettings(), ...s.settings }, components: s.components };
  } catch { /* ignorieren */ }
  return null;
}

// ---------------------------------------------------------------- Datei: Neu / Öffnen / Export / Beispiele
function loadProject(p, fit = true) {
  state = { settings: { ...defaultSettings(), ...p.settings }, components: p.components };
  selectedId = null;
  rebuildAll();
  pushHistory();
  if (fit) setTimeout(() => setView('iso'), 80);
}

$('#btn-new').onclick = () => { if (!state.components.length || confirm('Aktuelles Projekt verwerfen?')) loadProject({ settings: defaultSettings(), components: [] }); };
$('#btn-open').onclick = () => $('#file-input').click();
$('#file-input').onchange = async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.format === SPEC_FORMAT && data.editor_state) loadProject(data.editor_state);
    else if (data.format === SPEC_FORMAT) {
      loadProject({
        settings: defaultSettings(),
        components: data.components.map((c) => ({ id: c.id, type: c.type, label: c.label, params: c.params, position: c.transform.position, rotation: c.transform.rotation_deg })),
      });
    } else if (Array.isArray(data.components)) loadProject(data);
    else throw new Error('Unbekanntes Format');
    toast(`Geladen: ${file.name}`);
  } catch (err) { toast('Konnte Datei nicht laden: ' + err.message); }
  e.target.value = '';
};
$('#example-select').onchange = (e) => {
  const v = e.target.value; e.target.value = '';
  if (!v || (state.components.length && !confirm('Aktuelles Projekt durch Beispiel ersetzen?'))) return;
  loadProject(v === 'atx' ? exampleAtx() : exampleItx());
};
$('#btn-export').onclick = () => {
  const spec = buildSpec(state);
  const blob = new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (state.settings.name || 'pc-case').replace(/[^\w\-äöüÄÖÜß ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.pccase.json';
  a.click();
  URL.revokeObjectURL(a.href);
  const errors = spec.derived.collisions.filter((c) => c.severity === 'error').length;
  toast(errors ? `Exportiert – Achtung: ${errors} Kollision(en) in der Datei vermerkt` : 'JSON exportiert');
};

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}

// ---------------------------------------------------------------- Kamera
function sceneBox() {
  const box = new THREE.Box3();
  objects.forEach((o) => box.expandByObject(o.group));
  if (box.isEmpty()) box.set(new THREE.Vector3(-200, -200, 0), new THREE.Vector3(200, 200, 400));
  return box;
}
function setView(v) {
  const box = sceneBox();
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() * 0.5;
  const dist = r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.05;
  const dirs = { iso: [-0.9, -1.1, 0.75], front: [0, -1, 0.0001], side: [-1, 0, 0.0001], top: [0, -0.0001, 1], fit: null };
  const d = new THREE.Vector3(...(dirs[v] || camera.position.clone().sub(orbit.target).toArray())).normalize();
  camera.position.copy(c).addScaledVector(d, dist);
  orbit.target.copy(c);
}
function focusOn(comp) {
  const box = new THREE.Box3().setFromObject(objects.get(comp.id).group);
  const c = box.getCenter(new THREE.Vector3());
  const d = camera.position.clone().sub(orbit.target).normalize();
  const dist = Math.max(box.getSize(new THREE.Vector3()).length() * 1.8, 250);
  orbit.target.copy(c);
  camera.position.copy(c).addScaledVector(d, dist);
}
document.querySelectorAll('#view-buttons button').forEach((b) => { b.onclick = () => setView(b.dataset.view); });

// ---------------------------------------------------------------- Tastatur
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  const comp = findComp(selectedId);
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'd' && comp) { e.preventDefault(); duplicate(comp); }
  else if (k === 'w') setMode('translate');
  else if (k === 'e') setMode('rotate');
  else if (k === 'q') toggleSpace();
  else if (k === 'f' && comp) focusOn(comp);
  else if ((k === 'delete' || k === 'backspace') && comp) remove(comp);
  else if (k === 'escape') select(null);
});

// ---------------------------------------------------------------- Start
renderLibrary();
rebuildAll();
pushHistory();
setTimeout(() => setView(state.components.length ? 'iso' : 'fit'), 50);
