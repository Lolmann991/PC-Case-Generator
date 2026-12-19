// Steckplätze: Grafikkarten sitzen fest auf einem Mainboard-Slot oder auf einer vertikalen Halterung (Riser).
// Lage und Drehung werden immer aus dem Träger berechnet, dadurch stimmt das Slotraster automatisch.
import { Matrix4, Vector3, Euler, MathUtils } from 'three';
import { buildComponent, SLOT_PITCH } from './library.js';
import { compMatrix } from './spec.js';

/** Abstand Mainboard-Oberseite → Kartenkante (Slot-Steckerhöhe). */
export const SLOT_GAP = 5;
const r2 = (v) => { const x = Math.round(v * 100) / 100; return Object.is(x, -0) ? 0 : x; };

export const isHost = (c) => c?.type === 'motherboard' || c?.type === 'gpumount';

/** Anzahl Steckplätze eines Trägers (Mainboard: PCIe-Slots, Halterung: 1). */
export function slotCount(host) {
  if (host.type === 'motherboard') return buildComponent(host).info?.slot_centers_local_z?.length || 0;
  return host.type === 'gpumount' ? 1 : 0;
}

/** Wie viele Slots die Karte belegt. */
export function slotsUsed(gpu) {
  return Math.max(1, Math.ceil(Number(gpu.params.thickness) / SLOT_PITCH));
}

/** Lage + Drehung der Karte, wenn sie in Slot `slot` (0 = oberster, nächster zur CPU) des Trägers steckt. */
export function seatTransform(gpu, host, slot = 0) {
  const g = buildComponent(gpu);
  const [H, L, T] = g.size;
  const P = SLOT_PITCH;
  const hb = buildComponent(host);
  let local;
  const R = new Matrix4();
  if (host.type === 'motherboard') {
    // Karte parallel zum Board, Kontaktseite (+x) zum Board, Slotblech-Ende (+y) an der Board-Hinterkante,
    // erste Slotblech-Schraube genau auf der Slot-Mitte; der Kühler belegt die Slots darunter.
    const zs = hb.info.slot_centers_local_z;
    const k = Math.min(Math.max(0, slot), zs.length - 1);
    const [t, D] = hb.size;
    local = new Vector3(-t / 2 - SLOT_GAP - H / 2, D / 2 - L / 2, zs[k] - (T / 2 - P / 2));
  } else if (host.type === 'gpumount') {
    // Vertikal: Kontaktkante nach unten (Riser-Slot), Slotbleche an der Halterung, Karte ragt nach vorne.
    const [W, D, Hm] = hb.size;
    const S = Math.round(host.params.slots);
    const up = host.params.edge === 'oben' ? 1 : -1;      // Richtung der Kontaktkante
    const xs = (i) => -W / 2 + 10 + P / 2 + i * P;          // Slotblech-Schrauben der Halterung
    // Kartenachsen in der Halterung: x (Kontaktkante) = up·z, y (Slotblech-Ende) = +y, z = x × y = −up·x
    const zx = -up;
    const hole0 = zx > 0 ? xs(S - 1) : xs(0);               // erste Kartenschraube auf die äußerste Halter-Schraube
    local = new Vector3(hole0 - zx * (T / 2 - P / 2), -D / 2 - 0.5 - L / 2, -up * (Hm / 2 - 6) - up * (H / 2 - 114));
    R.makeBasis(new Vector3(0, 0, up), new Vector3(0, 1, 0), new Vector3(zx, 0, 0));
  } else {
    return null;
  }
  const Mh = compMatrix(host);
  const position = local.applyMatrix4(Mh).toArray().map(r2);
  const rot = new Matrix4().extractRotation(Mh).multiply(R);
  const e = new Euler().setFromRotationMatrix(rot, 'XYZ');
  return { position, rotation: [e.x, e.y, e.z].map((v) => r2(MathUtils.radToDeg(v))) };
}

/** Steckplatz anwenden (ändert position/rotation). Gibt false zurück, wenn der Träger fehlt. */
export function applySeat(gpu, components) {
  const host = gpu.attach && components.find((c) => c.id === gpu.attach.to);
  if (!host || !isHost(host)) { delete gpu.attach; return false; }
  const s = seatTransform(gpu, host, gpu.attach.slot || 0);
  gpu.position = s.position;
  gpu.rotation = s.rotation;
  return true;
}

/** Belegte Slots je Träger (ohne `except`). */
function occupied(components, except) {
  const occ = new Map();
  for (const c of components) {
    if (c.type !== 'gpu' || c === except || !c.attach) continue;
    const set = occ.get(c.attach.to) || new Set();
    const host = components.find((h) => h.id === c.attach.to);
    const n = host?.type === 'gpumount' ? 1 : slotsUsed(c);
    for (let i = 0; i < n; i++) set.add((c.attach.slot || 0) + i);
    occ.set(c.attach.to, set);
  }
  return occ;
}

/** Erster freier Platz: freie Riser-Halterung, sonst erster freier Mainboard-Slot. */
export function firstFreeSeat(gpu, components) {
  const occ = occupied(components, gpu);
  const free = (host, k, n) => { const o = occ.get(host.id); for (let i = 0; i < n; i++) if (o?.has(k + i)) return false; return true; };
  for (const m of components.filter((c) => c.type === 'gpumount')) if (free(m, 0, 1)) return { to: m.id, slot: 0 };
  for (const mb of components.filter((c) => c.type === 'motherboard')) {
    const n = slotCount(mb);
    for (let k = 0; k < n; k++) if (free(mb, k, Math.min(slotsUsed(gpu), n - k))) return { to: mb.id, slot: k };
  }
  return null;
}

/** Nächster Steckplatz zur aktuellen Lage der Karte (für Einrasten nach dem Ziehen). */
export function nearestSeat(gpu, components) {
  let best = null;
  for (const host of components.filter(isHost)) {
    for (let k = 0; k < slotCount(host); k++) {
      const s = seatTransform(gpu, host, k);
      const d = Math.hypot(...s.position.map((v, i) => v - gpu.position[i]));
      if (!best || d < best.dist) best = { to: host.id, slot: k, dist: d };
    }
  }
  return best;
}

/** Alle Steckplätze als Auswahlliste [{value, label}]. */
export function seatOptions(components) {
  const out = [{ value: '', label: 'Frei platziert' }];
  const boards = components.filter((c) => c.type === 'motherboard').length;
  for (const host of components.filter(isHost)) {
    if (host.type === 'gpumount') out.push({ value: `${host.id}:0`, label: `Riser · ${host.label}` });
    else for (let k = 0; k < slotCount(host); k++) out.push({ value: `${host.id}:${k}`, label: `PCIe-Slot ${k + 1}${boards > 1 ? ` · ${host.label}` : ''}` });
  }
  return out;
}
