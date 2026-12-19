// UI-Baukasten: kleine DOM-Helfer für Formulare und Dialoge (ohne Framework).
import { icon } from './icons.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function row(label, control, opts = {}) {
  const lab = h('label', { class: 'lab', title: opts.hint }, label, opts.unit ? h('span', { class: 'unit', text: opts.unit }) : null);
  return h('div', { class: `row${opts.stack ? ' stack' : ''}` }, lab, control);
}

export function numberField(value, s = {}, onInput, onCommit) {
  const el = h('input', { class: 'field', type: 'number', step: s.step ?? 'any', min: s.min, max: s.max, value: value ?? 0 });
  el.addEventListener('input', () => { if (el.value !== '' && !Number.isNaN(el.valueAsNumber)) onInput?.(el.valueAsNumber); });
  el.addEventListener('change', () => {
    let v = el.valueAsNumber;
    if (Number.isNaN(v)) v = Number(s.min ?? 0);
    if (s.min !== undefined && v < s.min) v = s.min;
    if (s.max !== undefined && v > s.max) v = s.max;
    if (v !== el.valueAsNumber) { el.value = v; onInput?.(v); }
    onCommit?.(v);
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.blur(); });
  return el;
}

export function selectField(options, value, onChange, cls = 'field') {
  const el = h('select', { class: cls });
  for (const o of options) {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    el.append(h('option', { value: v, text: l }));
  }
  el.value = value;
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

export function textField(value, onInput, onCommit, opts = {}) {
  const el = opts.multiline
    ? h('textarea', { class: `field ${opts.cls || ''}`, placeholder: opts.placeholder, rows: opts.rows || 3, spellcheck: opts.code ? 'false' : undefined })
    : h('input', { class: `field${opts.wide ? ' wide' : ''}`, type: 'text', placeholder: opts.placeholder });
  el.value = value ?? '';
  el.addEventListener('input', () => onInput?.(el.value));
  el.addEventListener('change', () => onCommit?.(el.value));
  return el;
}

export function toggle(checked, onChange) {
  const inp = h('input', { type: 'checkbox', role: 'switch' });
  inp.checked = !!checked;
  inp.addEventListener('change', () => onChange(inp.checked));
  return h('span', { class: 'switch' }, inp, h('span'));
}

export function segmented(options, value, onChange, opts = {}) {
  const el = h('div', { class: `seg${opts.full ? ' full' : ''}${opts.small ? ' small' : ''}`, role: 'tablist' });
  for (const o of options) {
    const b = h('button', { type: 'button', title: o.title, class: o.value === value ? 'active' : '', html: (o.icon ? icon(o.icon, 15) : '') + (o.label ? `<span>${esc(o.label)}</span>` : '') });
    b.addEventListener('click', () => {
      el.querySelectorAll('button').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      onChange(o.value);
    });
    el.append(b);
  }
  return el;
}

export function vecField(values, step, onInput, onCommit) {
  const wrap = h('div', { class: 'vec' });
  const inputs = ['x', 'y', 'z'].map((ax, i) => {
    const inp = h('input', { type: 'number', step, value: values[i] });
    inp.addEventListener('input', () => { if (!Number.isNaN(inp.valueAsNumber)) onInput(i, inp.valueAsNumber); });
    inp.addEventListener('change', () => onCommit());
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    wrap.append(h('label', {}, h('span', { class: ax, text: ax.toUpperCase() }), inp));
    return inp;
  });
  wrap.set = (vals) => inputs.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = vals[i]; });
  return wrap;
}

export const card = (...children) => h('div', { class: 'card' }, ...children);

export function section(title, content, opts = {}) {
  const head = h('summary', { class: 'sec-title' }, h('span', { style: { display: 'flex', alignItems: 'center', gap: '6px' } },
    h('span', { class: 'chev', html: icon('chevron', 12) }), title), opts.action || null);
  const d = h('details', { class: 'disc' }, head, content);
  d.open = opts.open !== false;
  if (opts.key) {
    const k = `pcg:sec:${opts.key}`;
    const saved = localStorage.getItem(k);
    if (saved !== null) d.open = saved === '1';
    d.addEventListener('toggle', () => localStorage.setItem(k, d.open ? '1' : '0'));
  }
  return d;
}

export function button(label, iconName, onClick, cls = '') {
  return h('button', { class: `btn ${cls}`, type: 'button', title: label, onclick: onClick, html: (iconName ? icon(iconName, 16) : '') + (label && !cls.includes('icon') ? `<span>${esc(label)}</span>` : '') });
}

// ---------------------------------------------------------------- Dialoge
export function toast(msg, iconName = 'check') {
  const box = document.getElementById('toasts');
  const t = h('div', { class: 'toast glass', html: `${icon(iconName, 16)}<span>${esc(msg)}</span>` });
  box.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, 2600);
}

let openPop = null;
export function closePopover() { openPop?.(); openPop = null; }

/** items: [{ label, icon, kbd, onClick, checked, head, sep, muted }] ; anchor: Element oder {x,y} */
export function popover(anchor, items, opts = {}) {
  closePopover();
  const el = h('div', { class: 'pop glass', role: 'menu' });
  for (const it of items) {
    if (it.sep) { el.append(h('div', { class: 'sep' })); continue; }
    if (it.head) { el.append(h('div', { class: 'head', text: it.head })); continue; }
    if (it.custom) { el.append(it.custom); continue; }
    const b = h('button', { class: 'item', type: 'button', role: 'menuitem', html:
      (it.icon ? icon(it.icon, 16) : '<span style="width:16px"></span>') + `<span style="flex:1">${esc(it.label)}</span>`
      + (it.checked !== undefined ? (it.checked ? icon('check', 15) : '<span style="width:15px"></span>') : '')
      + (it.kbd ? `<span class="kbd">${esc(it.kbd)}</span>` : '') });
    b.addEventListener('click', () => { if (!it.keepOpen) closePopover(); it.onClick?.(); });
    el.append(b);
  }
  document.body.append(el);
  const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const w = el.offsetWidth, hgt = el.offsetHeight;
  let x = opts.alignRight ? r.right - w : r.left;
  let y = r.bottom + 6;
  x = Math.max(8, Math.min(x, innerWidth - w - 8));
  if (y + hgt > innerHeight - 8) y = Math.max(8, r.top - hgt - 6);
  Object.assign(el.style, { left: `${x}px`, top: `${y}px` });
  const away = (e) => { if (!el.contains(e.target) && !(anchor instanceof Element && anchor.contains(e.target))) closePopover(); };
  const key = (e) => { if (e.key === 'Escape') closePopover(); };
  setTimeout(() => { document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', key); });
  openPop = () => { el.remove(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', key); };
  return el;
}

export function sheet(content, opts = {}) {
  const bd = h('div', { class: 'backdrop' });
  const box = h('div', { class: opts.cls || 'sheet glass', role: 'dialog', 'aria-modal': 'true' }, content);
  bd.append(box);
  const close = () => { bd.remove(); document.removeEventListener('keydown', key); opts.onClose?.(); };
  const key = (e) => { if (e.key === 'Escape' && opts.dismissible !== false) close(); };
  bd.addEventListener('pointerdown', (e) => { if (e.target === bd && opts.dismissible !== false) close(); });
  document.addEventListener('keydown', key);
  document.body.append(bd);
  return close;
}

export function ask(title, text, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; close(); resolve(v); } };
    const content = h('div', {},
      h('h1', { text: title, style: { fontSize: '19px' } }),
      h('p', { class: 'lead', text }),
      h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px' } },
        button('Abbrechen', null, () => finish(false), 'tinted'),
        button(okLabel, null, () => finish(true), danger ? 'primary danger-bg' : 'primary')));
    const close = sheet(content, { cls: 'sheet glass', onClose: () => finish(false) });
    content.closest('.sheet').style.width = 'min(420px, calc(100vw - 40px))';
    setTimeout(() => content.querySelector('.btn.primary')?.focus());
  });
}

/** commands: [{ label, icon, hint, kbd, run }] */
export function palette(commands) {
  const input = h('input', { placeholder: 'Befehl oder Komponente suchen…', 'aria-label': 'Suchen' });
  const list = h('div', { class: 'list' });
  let hl = 0, shown = [];
  const render = () => {
    const q = input.value.trim().toLowerCase();
    shown = commands.filter((c) => !q || q.split(/\s+/).every((w) => (c.label + ' ' + (c.hint || '')).toLowerCase().includes(w))).slice(0, 60);
    hl = Math.min(hl, Math.max(0, shown.length - 1));
    list.innerHTML = '';
    shown.forEach((c, i) => {
      const it = h('div', { class: `item${i === hl ? ' hl' : ''}`, html: `${icon(c.icon || 'chevron', 16)}<span style="flex:1">${esc(c.label)}</span>${c.hint ? `<span class="muted">${esc(c.hint)}</span>` : ''}${c.kbd ? `<span class="kbd">${esc(c.kbd)}</span>` : ''}` });
      it.addEventListener('mousemove', () => { if (hl !== i) { hl = i; render(); } });
      it.addEventListener('click', () => run(c));
      list.append(it);
    });
    if (!shown.length) list.append(h('div', { class: 'empty-note', text: 'Nichts gefunden.', style: { padding: '12px' } }));
  };
  const run = (c) => { close(); c.run(); };
  input.addEventListener('input', () => { hl = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { hl = Math.min(hl + 1, shown.length - 1); render(); e.preventDefault(); list.children[hl]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'ArrowUp') { hl = Math.max(hl - 1, 0); render(); e.preventDefault(); list.children[hl]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && shown[hl]) run(shown[hl]);
  });
  const close = sheet(h('div', {}, h('div', { class: 'search', html: icon('search', 18) }, input), list), { cls: 'palette glass' });
  render();
  setTimeout(() => input.focus());
}
