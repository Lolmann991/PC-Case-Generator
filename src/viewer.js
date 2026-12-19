// 3D-Ansicht: Szene, Kamera, Gizmo, Overlays. Kennt keine UI, meldet Ereignisse über Callbacks.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { LIBRARY, buildComponent } from './library.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const r2 = (v) => Math.round(v * 100) / 100;
const DEG = THREE.MathUtils.radToDeg;
const RAD = THREE.MathUtils.degToRad;

export class Viewer {
  constructor(container, labelsEl, cb = {}) {
    this.cb = cb;
    this.container = container;
    this.objects = new Map(); // id -> { group, mesh, overlays }
    this.selection = [];
    this.layers = { holes: true, keepouts: true, shell: true, air: false, dims: true, cables: false, ports: false };
    this.clipPlanes = [];
    this.stls = new Map();
    this.panelInsets = { left: 0, right: 0 };

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.localClippingEnabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer({ element: labelsEl });

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 30000);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(-800, -1000, 700);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8890a0, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.8); key.position.set(-500, -700, 1000); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xbfd4ff, 0.6); rim.position.set(600, 800, 300); this.scene.add(rim);

    this.grid = new THREE.Group();
    this.scene.add(this.grid);
    this.setTheme(false);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.target.set(0, 0, 200);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.12;
    this.orbit.screenSpacePanning = true;

    this.pivot = new THREE.Object3D();
    this.scene.add(this.pivot);
    this.tc = new TransformControls(this.camera, this.renderer.domElement);
    this.tc.setSize(0.85);
    this.scene.add(this.tc.getHelper ? this.tc.getHelper() : this.tc);
    this.tc.addEventListener('dragging-changed', (e) => this.onDragging(e.value));
    this.tc.addEventListener('objectChange', () => this.onPivotChange());

    this.shellGroup = new THREE.Group(); this.scene.add(this.shellGroup);
    this.dimGroup = new THREE.Group(); this.scene.add(this.dimGroup);
    this.cableGroup = new THREE.Group(); this.scene.add(this.cableGroup);
    this.stlGroup = new THREE.Group(); this.scene.add(this.stlGroup);

    this.raycaster = new THREE.Raycaster();
    this.hovered = null;
    this.tween = null;
    this.bindPointer();

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ------------------------------------------------------------ Grundlagen
  setTheme(dark) {
    this.dark = dark;
    this.grid.clear();
    const major = new THREE.GridHelper(2000, 20, dark ? 0x4a4a52 : 0xb4b8c2, dark ? 0x4a4a52 : 0xb4b8c2);
    const minor = new THREE.GridHelper(2000, 200, dark ? 0x2c2c31 : 0xd2d5dc, dark ? 0x2c2c31 : 0xd2d5dc);
    for (const g of [minor, major]) {
      g.rotation.x = Math.PI / 2;
      g.material.transparent = true;
      g.material.opacity = g === major ? 0.7 : 0.6;
      g.material.depthWrite = false;
      this.grid.add(g);
    }
    const axes = new THREE.AxesHelper(80); axes.position.z = 0.2; this.grid.add(axes);
  }

  setPanelInsets(left, right) { this.panelInsets = { left, right }; this.resize(); }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    // Szene zwischen den schwebenden Panels zentrieren
    const d = (this.panelInsets.left - this.panelInsets.right) / 2;
    this.camera.setViewOffset(w, h, -d, 0, w, h);
    this.camera.updateProjectionMatrix();
  }

  frame() {
    if (this.tween) {
      const t = Math.min(1, (performance.now() - this.tween.t0) / this.tween.dur);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      this.camera.position.lerpVectors(this.tween.p0, this.tween.p1, e);
      this.orbit.target.lerpVectors(this.tween.c0, this.tween.c1, e);
      if (t >= 1) this.tween = null;
    }
    this.orbit.update();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }

  // ------------------------------------------------------------ Komponenten
  material(opts) {
    return new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.08, clippingPlanes: this.clipPlanes, ...opts });
  }

  build(comp) {
    const def = LIBRARY[comp.type];
    const built = buildComponent(comp);
    const group = new THREE.Group();
    group.userData.compId = comp.id;
    const keep = !!def.isKeepout;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...built.size), this.material({
      color: def.color, transparent: keep || comp.type === 'fan', opacity: keep ? 0.16 : comp.type === 'fan' ? 0.82 : 1, depthWrite: !keep,
    }));
    mesh.userData.compId = comp.id;
    group.add(mesh);
    group.add(this.edges([0, 0, 0], built.size, keep ? 0xff9500 : this.dark ? 0x000000 : 0x1d1d1f, keep ? 0.9 : 0.35));

    for (const d of built.details) {
      const m = this.material({ color: d.color, transparent: d.opacity !== undefined, opacity: d.opacity ?? 1 });
      const o = d.kind === 'box' ? new THREE.Mesh(new THREE.BoxGeometry(...d.size), m) : new THREE.Mesh(new THREE.CylinderGeometry(d.d / 2, d.d / 2, d.h, 40), m);
      if (d.kind !== 'box') o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...d.axis).normalize());
      o.position.set(...d.center);
      o.userData.compId = comp.id;
      group.add(o);
    }

    const ov = { holes: new THREE.Group(), keepouts: new THREE.Group(), air: new THREE.Group(), ports: new THREE.Group() };
    const holeMat = this.material({ color: 0xffb300, emissive: 0x4d3400 });
    const standoffMat = this.material({ color: 0xd4af37, metalness: 0.6, roughness: 0.35 });
    for (const h of built.holes) {
      const len = h.standoff_height || 6;
      const r = (h.clearance_d || 3.4) / 2 + (h.standoff_height ? 1.2 : 0.3);
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16), h.standoff_height ? standoffMat : holeMat);
      const n = new THREE.Vector3(...h.n).normalize();
      cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      cyl.position.copy(new THREE.Vector3(...h.p).addScaledVector(n, len / 2));
      ov.holes.add(cyl);
    }
    for (const o of built.openings) ov.holes.add(o.shape === 'rect' ? this.rect(o.center, o.n, o.u, o.width, o.height) : this.circle(o.center, o.n, o.diameter));
    for (const k of built.keepouts) ov.keepouts.add(this.edges(k.center, k.size, k.hard ? 0xff3b30 : 0xff9500, 0.6));
    for (const a of built.airflow) ov.air.add(new THREE.ArrowHelper(new THREE.Vector3(...a.dir), new THREE.Vector3(...a.p), 80, 0x0a84ff, 20, 12));
    const portMat = { in: this.material({ color: 0xff2d55 }), out: this.material({ color: 0x34c759 }) };
    for (const p of built.ports) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), portMat[p.dir]);
      s.position.set(...p.p);
      ov.ports.add(s);
    }
    Object.values(ov).forEach((g) => group.add(g));
    group.position.set(...comp.position);
    group.rotation.set(...comp.rotation.map(RAD), 'XYZ');
    return { group, mesh, overlays: ov, built, color: def.color };
  }

  edges(center, size, color, opacity = 1) {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...size)),
      new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, clippingPlanes: this.clipPlanes }));
    e.position.set(...center);
    return e;
  }

  line(points, color, opacity = 1) {
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, clippingPlanes: this.clipPlanes }));
  }

  rect(center, n, u, w, h) {
    const N = new THREE.Vector3(...n), U = new THREE.Vector3(...u), V = new THREE.Vector3().crossVectors(N, U);
    const C = new THREE.Vector3(...center).addScaledVector(N, 0.5);
    return this.line([[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]) => C.clone().addScaledVector(U, a * w / 2).addScaledVector(V, b * h / 2)), 0x00c7be);
  }

  circle(center, n, d) {
    const N = new THREE.Vector3(...n);
    const U = Math.abs(N.z) < 0.9 ? new THREE.Vector3(0, 0, 1).cross(N).normalize() : new THREE.Vector3(1, 0, 0);
    const V = new THREE.Vector3().crossVectors(N, U);
    const C = new THREE.Vector3(...center).addScaledVector(N, 0.5);
    const pts = [];
    for (let i = 0; i <= 56; i++) { const a = (i / 56) * Math.PI * 2; pts.push(C.clone().addScaledVector(U, Math.cos(a) * d / 2).addScaledVector(V, Math.sin(a) * d / 2)); }
    return this.line(pts, 0x00c7be);
  }

  upsert(comp) {
    this.remove(comp.id, false);
    const obj = this.build(comp);
    this.objects.set(comp.id, obj);
    this.scene.add(obj.group);
    this.applyLayers(obj);
    this.refreshSelection();
  }

  remove(id, refresh = true) {
    const o = this.objects.get(id);
    if (!o) return;
    this.scene.remove(o.group);
    o.group.traverse((c) => { c.geometry?.dispose(); c.material?.dispose?.(); });
    this.objects.delete(id);
    if (refresh) this.refreshSelection();
  }

  setComponents(comps) {
    for (const id of [...this.objects.keys()]) this.remove(id, false);
    comps.forEach((c) => this.upsert(c));
  }

  syncTransform(comp) {
    const o = this.objects.get(comp.id);
    if (!o) return;
    o.group.position.set(...comp.position);
    o.group.rotation.set(...comp.rotation.map(RAD), 'XYZ');
    if (!this.dragging) this.refreshSelection();
  }

  // ------------------------------------------------------------ Ebenen & Darstellung
  setLayers(layers) {
    Object.assign(this.layers, layers);
    this.objects.forEach((o) => this.applyLayers(o));
    this.shellGroup.visible = this.layers.shell;
    this.cableGroup.visible = this.layers.cables;
    this.dimGroup.visible = this.layers.dims;
    if (!this.layers.dims) this.clearLabels(this.dimGroup);
    if (this.lastSpec) this.setDerived(this.lastSpec);
  }

  applyLayers(o) {
    o.overlays.holes.visible = this.layers.holes;
    o.overlays.keepouts.visible = this.layers.keepouts;
    o.overlays.air.visible = this.layers.air;
    o.overlays.ports.visible = this.layers.cables || this.layers.ports;
  }

  setStatus(errorIds, warnIds) {
    this.status = { errorIds, warnIds };
    this.paint();
  }

  paint() {
    const sel = new Set(this.selection);
    const err = this.status?.errorIds || new Set();
    for (const [id, o] of this.objects) {
      const hex = sel.has(id) ? 0x0a3d7a : err.has(id) ? 0x8a0b00 : this.hovered === id ? 0x2a2a2a : 0x000000;
      o.group.traverse((c) => { if (c.isMesh && c.userData.compId && c.material.emissive) c.material.emissive.setHex(hex); });
    }
  }

  clearLabels(group) {
    group.traverse((c) => { if (c.isCSS2DObject) c.element.remove(); });
    group.clear();
  }

  label(text, pos, cls = '') {
    const el = document.createElement('div');
    el.className = `dim-label ${cls}`;
    el.textContent = text;
    const o = new CSS2DObject(el);
    o.position.copy(pos);
    return o;
  }

  setDerived(spec) {
    this.lastSpec = spec;
    const d = spec.derived;
    this.shellGroup.clear();
    this.clearLabels(this.dimGroup);
    const has = spec.components.some((c) => !c.external);
    if (has && this.layers.shell) {
      const ext = d.exterior_aabb, int = d.interior_aabb;
      const size = [0, 1, 2].map((i) => ext.max[i] - ext.min[i]);
      const center = [0, 1, 2].map((i) => (ext.max[i] + ext.min[i]) / 2);
      const bad = d.target && !d.target.ok;
      const col = bad ? 0xff3b30 : 0x0a84ff;
      const box = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.045, depthWrite: false, side: THREE.BackSide, clippingPlanes: this.clipPlanes }));
      box.position.set(...center);
      this.shellGroup.add(box, this.edges(center, size, col, 0.9));
      const isize = [0, 1, 2].map((i) => int.max[i] - int.min[i]);
      const icenter = [0, 1, 2].map((i) => (int.max[i] + int.min[i]) / 2);
      this.shellGroup.add(this.edges(icenter, isize, col, 0.25));
      if (this.layers.keepouts) for (const t of d.tray_and_cable_space) {
        const e = this.edges([0, 0, 0], t.size, 0xaf52de, 0.55);
        e.position.set(...t.center);
        e.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...t.axes.x), new THREE.Vector3(...t.axes.y), new THREE.Vector3(...t.axes.z)));
        this.shellGroup.add(e);
      }
      if (spec.case.target && d.target) {
        const t = d.target.max_size;
        if (t.every((v) => v > 0)) {
          const tc = [center[0], center[1], ext.min[2] + t[2] / 2];
          const e = this.edges(tc, t, 0x34c759, 0.8);
          this.shellGroup.add(e);
        }
      }
      if (this.layers.dims) {
        const [x0, y0, z0] = ext.min, [x1, y1, z1] = ext.max;
        this.dimGroup.add(this.label(`${Math.round(size[0])} mm`, new THREE.Vector3((x0 + x1) / 2, y0, z0), 'shell'));
        this.dimGroup.add(this.label(`${Math.round(size[1])} mm`, new THREE.Vector3(x0, (y0 + y1) / 2, z0), 'shell'));
        this.dimGroup.add(this.label(`${Math.round(size[2])} mm`, new THREE.Vector3(x0, y0, (z0 + z1) / 2), 'shell'));
      }
    }
    if (this.layers.dims && this.selection.length === 1) this.drawGaps(spec, this.selection[0]);
    this.drawCables(d.cables);
  }

  // Maßketten: Abstand der Auswahl zu Nachbarn/Innenwand in ±X/±Y/±Z
  drawGaps(spec, id) {
    const me = spec.components.find((c) => c.id === id);
    if (!me) return;
    const a = me.world.aabb;
    const others = spec.components.filter((c) => c.id !== id && !c.external && c.type !== 'keepout');
    const inner = spec.derived.interior_aabb;
    for (let axis = 0; axis < 3; axis++) {
      const o1 = (axis + 1) % 3, o2 = (axis + 2) % 3;
      for (const dir of [-1, 1]) {
        const from = dir > 0 ? a.max[axis] : a.min[axis];
        let best = dir > 0 ? inner.max[axis] : inner.min[axis];
        let toWall = true;
        for (const c of others) {
          const b = c.world.aabb;
          const ov = Math.min(a.max[o1], b.max[o1]) - Math.max(a.min[o1], b.min[o1]) > 0 && Math.min(a.max[o2], b.max[o2]) - Math.max(a.min[o2], b.min[o2]) > 0;
          if (!ov) continue;
          const face = dir > 0 ? b.min[axis] : b.max[axis];
          if ((face - from) * dir >= -0.5 && (face - best) * dir < 0) { best = face; toWall = false; }
        }
        const gap = (best - from) * dir;
        if (gap < 0.5 || gap > 600) continue;
        const p = new THREE.Vector3(...[0, 1, 2].map((i) => (a.min[i] + a.max[i]) / 2));
        const p0 = p.clone(); p0.setComponent(axis, from);
        const p1 = p.clone(); p1.setComponent(axis, best);
        this.dimGroup.add(this.line([p0, p1], toWall ? 0x0a84ff : 0xff9500, 0.9));
        const mid = p0.clone().lerp(p1, 0.5);
        this.dimGroup.add(this.label(`${r2(gap)} mm`, mid, gap < 10 ? 'tight' : ''));
      }
    }
  }

  drawCables(cables) {
    this.cableGroup.clear();
    if (!cables || !this.layers.cables) return;
    for (const c of cables.cables) {
      const pts = c.path.map((p) => new THREE.Vector3(...p));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(16, pts.length * 12), 2.2, 6), this.material({ color: c.ok ? 0x34c759 : 0xff9500, roughness: 0.5 }));
      this.cableGroup.add(tube);
    }
  }

  // ------------------------------------------------------------ Schnittansicht
  setSection(sec) {
    const before = this.clipPlanes.length;
    this.clipPlanes.length = 0;
    if (sec.enabled) {
      const n = new THREE.Vector3(); n.setComponent(sec.axis, sec.flip ? 1 : -1);
      this.clipPlanes.push(new THREE.Plane(n, sec.flip ? -sec.value : sec.value));
    }
    if (before !== this.clipPlanes.length) this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }

  // ------------------------------------------------------------ STL-Overlay (Rückweg vom KI-Gerüst)
  loadStl(name, buffer) {
    const geo = new STLLoader().parse(buffer);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.material({ color: 0xc7ccd6, roughness: 0.5, metalness: 0.15, transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
    mesh.userData.stl = name;
    this.removeStl(name);
    this.stls.set(name, mesh);
    this.stlGroup.add(mesh);
    geo.computeBoundingBox();
    return { triangles: geo.attributes.position.count / 3, size: geo.boundingBox.getSize(new THREE.Vector3()).toArray().map(Math.round) };
  }
  removeStl(name) { const m = this.stls.get(name); if (m) { this.stlGroup.remove(m); m.geometry.dispose(); this.stls.delete(name); } }
  setStlVisible(v) { this.stlGroup.visible = v; }
  setStlOpacity(v) { this.stls.forEach((m) => { m.material.opacity = v; m.material.transparent = v < 1; }); }

  // ------------------------------------------------------------ Auswahl & Gizmo
  setSelection(ids) {
    this.selection = [...ids];
    this.refreshSelection();
    this.paint();
    if (this.lastSpec) this.setDerived(this.lastSpec);
  }

  refreshSelection() {
    const groups = this.selection.map((id) => this.objects.get(id)?.group).filter(Boolean);
    if (!groups.length) { this.tc.detach(); return; }
    if (groups.length === 1) {
      this.pivot.position.copy(groups[0].position);
      this.pivot.quaternion.copy(groups[0].quaternion);
    } else {
      const box = new THREE.Box3();
      groups.forEach((g) => box.expandByObject(g));
      this.pivot.position.copy(box.getCenter(new THREE.Vector3()));
      this.pivot.quaternion.identity();
    }
    this.pivot.updateMatrixWorld();
    if (this.tc.object !== this.pivot) this.tc.attach(this.pivot);
  }

  onDragging(active) {
    this.dragging = active;
    this.orbit.enabled = !active;
    if (active) {
      this.pivot.updateMatrixWorld();
      this.dragStart = {
        pivotInv: this.pivot.matrixWorld.clone().invert(),
        groups: this.selection.map((id) => ({ id, m: this.objects.get(id)?.group.matrixWorld.clone() })).filter((g) => g.m),
      };
      this.cb.onTransformStart?.();
    } else {
      this.cb.onTransformEnd?.();
      this.refreshSelection();
    }
  }

  onPivotChange() {
    if (!this.dragStart) return;
    this.pivot.updateMatrixWorld();
    const delta = this.pivot.matrixWorld.clone().multiply(this.dragStart.pivotInv);
    const updates = [];
    for (const { id, m } of this.dragStart.groups) {
      const g = this.objects.get(id).group;
      const nm = delta.clone().multiply(m);
      nm.decompose(g.position, g.quaternion, new THREE.Vector3());
      const e = new THREE.Euler().setFromQuaternion(g.quaternion, 'XYZ');
      updates.push({ id, position: g.position.toArray().map(r2), rotation: [e.x, e.y, e.z].map((v) => r2(DEG(v))) });
    }
    this.cb.onTransform?.(updates);
  }

  setMode(mode) { this.tc.setMode(mode); }
  setSpace(space) { this.tc.setSpace(space); }
  setSnap(move, rot) { this.tc.setTranslationSnap(move || null); this.tc.setRotationSnap(rot ? RAD(rot) : null); }

  // ------------------------------------------------------------ Picking
  ndc(x, y) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  }

  pick(x, y) {
    this.raycaster.setFromCamera(this.ndc(x, y), this.camera);
    const meshes = [];
    this.objects.forEach((o) => o.group.traverse((c) => { if (c.isMesh && c.userData.compId) meshes.push(c); }));
    const clip = this.clipPlanes[0];
    const hit = this.raycaster.intersectObjects(meshes, false).find((h) => !clip || clip.distanceToPoint(h.point) >= 0);
    if (!hit) return null;
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 0, 1);
    return { id: hit.object.userData.compId, point: hit.point, normal: n };
  }

  /** Ablagepunkt für Drag & Drop: auf Bauteilfläche (Andocken) oder Boden. */
  dropPoint(x, y) {
    const hit = this.pick(x, y);
    if (hit) return { point: hit.point, normal: hit.normal, onId: hit.id };
    this.raycaster.setFromCamera(this.ndc(x, y), this.camera);
    const p = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), p)) return { point: p, normal: new THREE.Vector3(0, 0, 1) };
    return { point: new THREE.Vector3(), normal: new THREE.Vector3(0, 0, 1) };
  }

  bindPointer() {
    const el = this.renderer.domElement;
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, b: e.button }; });
    el.addEventListener('pointerup', (e) => {
      if (!down || this.tc.dragging || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) { down = null; return; }
      const hit = this.pick(e.clientX, e.clientY);
      if (down.b === 0 && !this.tc.axis) this.cb.onPick?.(hit?.id || null, e);
      down = null;
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const hit = this.pick(e.clientX, e.clientY);
      this.cb.onContext?.(hit?.id || null, e.clientX, e.clientY);
    });
    let raf = 0;
    el.addEventListener('pointermove', (e) => {
      if (raf || e.buttons) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const id = this.pick(e.clientX, e.clientY)?.id || null;
        if (id !== this.hovered) { this.hovered = id; el.style.cursor = id ? 'pointer' : ''; this.paint(); }
      });
    });
  }

  // ------------------------------------------------------------ Kamera
  sceneBox(ids) {
    const box = new THREE.Box3();
    (ids?.length ? ids.map((id) => this.objects.get(id)).filter(Boolean) : [...this.objects.values()]).forEach((o) => box.expandByObject(o.group));
    if (box.isEmpty()) box.set(new THREE.Vector3(-200, -200, 0), new THREE.Vector3(200, 200, 400));
    return box;
  }

  view(name, ids, animate = true) {
    const box = this.sceneBox(ids);
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(box.getSize(new THREE.Vector3()).length() * 0.5, 60);
    const dist = (r / Math.sin(RAD(this.camera.fov / 2))) * 1.1;
    const dirs = { iso: [-0.95, -1.15, 0.8], front: [0, -1, 0.0001], back: [0, 1, 0.0001], side: [-1, 0, 0.0001], right: [1, 0, 0.0001], top: [0, -0.0001, 1] };
    const d = new THREE.Vector3(...(dirs[name] || this.camera.position.clone().sub(this.orbit.target).toArray())).normalize();
    const p1 = c.clone().addScaledVector(d, dist);
    if (!animate) { this.camera.position.copy(p1); this.orbit.target.copy(c); return; }
    this.tween = { t0: performance.now(), dur: 650, p0: this.camera.position.clone(), p1, c0: this.orbit.target.clone(), c1: c };
  }

  screenshot() { this.renderer.render(this.scene, this.camera); return this.renderer.domElement.toDataURL('image/png'); }
}
