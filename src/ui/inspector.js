// Inspektor (rechtes Panel): Objekt · Gehäuse · Fertigung · Analyse.
import { LIBRARY, paramSchema, buildComponent, applyPreset, CABLES, MOUNT_METHODS } from '../library.js';
import { PRINT_MATERIALS, SHEET_MATERIALS, PRINTERS, PROFILES, MIXED_PARTS } from '../manufacturing.js';
import { icon } from './icons.js';
import { seatOptions, slotsUsed } from '../fit.js';
import { h, row, numberField, selectField, textField, toggle, segmented, vecField, section, button, toast, ask } from './kit.js';

const TABS = [
  { value: 'object', label: 'Objekt' },
  { value: 'case', label: 'Gehäuse' },
  { value: 'mfg', label: 'Fertigung' },
  { value: 'analysis', label: 'Analyse' },
];

const MOUNT_HINT = {
  'Schrauben': 'Verschraubt an Löchern nach Standard.',
  'Gummi-entkoppelt': 'Gummitüllen gegen Vibrationen, Löcher werden größer (Ø 7 mm).',
  'Schiene': 'Einschub auf zwei Führungsschienen, werkzeuglos.',
  'Klemme': 'Gehalten von Klemmbügel/Spannband, keine Löcher nötig.',
  'Klett': 'Klettband oder Klebepad auf einer Auflagefläche.',
};
const STYLE_OPTS = [
  ['hybrid', 'Rahmen + Platten'], ['frame', 'Offenes Gerüst'], ['panels', 'Tragende Platten'], ['profile', 'Alu-Nutprofil + Platten'],
];
const ORIENT_OPTS = [
  { value: 'tower', label: 'Tower', icon: 'tower' }, { value: 'desktop', label: 'Desktop', icon: 'desktop' },
  { value: 'sandwich', label: 'Sandwich', icon: 'layers' }, { value: 'bench', label: 'Bench', icon: 'bench' },
];
const GOALS = ['ausgewogen', 'kompakt', 'wenig Material', 'leise', 'druckfreundlich', 'stabil'];
const PATTERNS = [
  { value: 'hex', label: 'Hex' }, { value: 'round', label: 'Rund' }, { value: 'slots', label: 'Schlitze' }, { value: 'voronoi', label: 'Voronoi' }, { value: 'none', label: 'Offen' },
];

export class Inspector {
  constructor(app, el, tabsEl) {
    this.app = app;
    this.el = el;
    this.tabsEl = tabsEl;
    this.live = [];
    this.vecs = null;
  }

  render() {
    const { app } = this;
    this.tabsEl.replaceChildren(segmented(TABS.map((t) => ({ ...t, label: t.value === 'analysis' ? this.analysisLabel() : t.label })), app.prefs.tab, (v) => app.setTab(v), { full: true }));
    this.live = [];
    this.vecs = null;
    this.el.replaceChildren();
    const tab = app.prefs.tab;
    if (tab === 'object') this.renderObject();
    else if (tab === 'case') this.renderCase();
    else if (tab === 'mfg') this.renderMfg();
    else this.renderAnalysis();
    this.refresh();
  }

  analysisLabel() {
    const s = this.app.spec;
    if (!s) return 'Analyse';
    const n = this.app.issuesOf(s).filter((i) => i.severity === 'error').length;
    return n ? `Analyse (${n})` : 'Analyse';
  }

  /** Bereich, der bei jeder Neuberechnung frisch gezeichnet wird. */
  liveRegion(fn) {
    const el = h('div');
    this.live.push({ el, fn });
    return el;
  }

  refresh() {
    if (!this.app.spec) return;
    for (const { el, fn } of this.live) el.replaceChildren(...[fn()].flat().filter(Boolean));
    const btn = this.tabsEl.querySelectorAll('button')[3];
    if (btn) btn.querySelector('span').textContent = this.analysisLabel();
  }

  syncTransform() {
    const c = this.app.selectedComps();
    if (this.vecs && c.length === 1) { this.vecs.pos.set(c[0].position); this.vecs.rot.set(c[0].rotation); }
  }

  // ================================================================ Objekt
  renderObject() {
    const { app } = this;
    const comps = app.selectedComps();
    if (!comps.length) return this.renderTips();
    if (comps.length > 1) return this.renderMulti(comps);
    const c = comps[0];
    const def = LIBRARY[c.type];
    const schema = paramSchema(c.type);

    const name = h('input', { value: c.label, 'aria-label': 'Name' });
    name.addEventListener('input', () => { c.label = name.value; app.scheduleDerived(); });
    name.addEventListener('change', () => app.commit());
    this.el.append(h('div', { class: 'obj-head' },
      h('div', { class: 'tile', style: { background: app.colorHex(c.type) }, html: icon(def.icon, 22) }),
      h('div', { style: { flex: 1, minWidth: 0 } }, name, h('div', { class: 'muted', text: `${def.label}${c.groupId ? ' · in Gruppe' : ''}${def.external ? ' · außen am Gehäuse' : ''}` }))));

    if (def.external) {
      this.el.append(h('div', { class: 'card pad' }, h('div', { class: 'muted', text: 'Außenteil: wird an die Gehäuse-Außenseite geschraubt. Platziere es grob und docke es dann an.', style: { marginBottom: '8px' } }),
        button('An Gehäuse andocken', 'magnet', () => app.dockExternal(c), 'tinted block')));
    }

    // Eigenschaften
    const props = h('div', { class: 'card' });
    for (const [key, s] of Object.entries(schema)) {
      if (key === 'mount') continue;
      props.append(row(s.label, this.paramInput(c, key, s), { unit: s.unit }));
    }
    this.el.append(section('Eigenschaften', props, { key: 'obj-props' }));

    // Steckplatz (GPU) bzw. aufgesetzte Karte (Riser-Halterung)
    if (c.type === 'gpu') {
      const comps = app.state.components;
      const opts = seatOptions(comps);
      const value = c.attach ? `${c.attach.to}:${c.attach.slot || 0}` : '';
      const hint = c.attach
        ? `Sitzt fest ${app.seatName(c.attach)} und folgt dem Träger. Belegt ${slotsUsed(c)} Slot${slotsUsed(c) > 1 ? 's' : ''}. Ziehen oder ←/→/↑/↓ springt zum Nachbar-Slot.`
        : (opts.length > 1 ? 'Frei platziert: Slot wählen oder die Karte in die Nähe eines Slots ziehen, dann rastet sie ein.' : 'Füge ein Mainboard oder eine vertikale GPU-Halterung hinzu, dann steckt die Karte automatisch.');
      this.el.append(section('Steckplatz', h('div', { class: 'card' },
        row('Slot', selectField(opts.map((o) => [o.value, o.label]), value, (v) => app.attachGpu(c, v))),
        h('div', { class: 'muted', text: hint, style: { padding: '2px 0 8px' } })), { key: 'obj-seat' }));
    } else if (c.type === 'gpumount') {
      const gpus = app.state.components.filter((g) => g.type === 'gpu');
      const on = gpus.find((g) => g.attach?.to === c.id);
      const opts = [['', 'keine'], ...gpus.map((g) => [g.id, g.label])];
      this.el.append(section('Grafikkarte', h('div', { class: 'card' },
        row('Aufgesetzt', selectField(opts, on?.id || '', (id) => {
          if (on && on.id !== id) app.attachGpu(on, '');
          const g = gpus.find((x) => x.id === id);
          if (g) app.attachGpu(g, `${c.id}:0`);
        })),
        h('div', { class: 'muted', text: on ? 'Die Karte sitzt mit den Slotblechen auf der Halterung und bewegt sich mit ihr. „Kontaktkante“ oben dreht sie um (Lüfter zur anderen Seite).' : 'Wähle die Karte, die über das Riser-Kabel hier sitzen soll.', style: { padding: '2px 0 8px' } })), { key: 'obj-seat' }));
    }

    // Lage
    const pos = vecField(c.position, app.prefs.snap.move || 1, (i, v) => { c.position[i] = v; app.updateComp(c); }, () => app.commit());
    const rot = vecField(c.rotation, app.prefs.snap.rot || 15, (i, v) => { c.rotation[i] = v; app.updateComp(c); }, () => app.commit());
    this.vecs = { pos, rot };
    const quick = h('div', { class: 'actions', style: { gridTemplateColumns: '1fr 1fr 1fr', margin: '4px 0 8px' } },
      button('X 90°', 'rotate', () => app.rotate90(0)), button('Y 90°', 'rotate', () => app.rotate90(1)), button('Z 90°', 'rotate', () => app.rotate90(2)));
    const quick2 = h('div', { class: 'actions', style: { marginBottom: '6px' } }, button('Auf Boden', 'floor', () => app.dropToFloor()), button('Fokussieren', 'focus', () => app.focusSelection()));
    this.el.append(section('Lage', h('div', { class: 'card' },
      h('div', { class: 'muted', text: 'Position (mm)', style: { paddingTop: '8px' } }), pos,
      h('div', { class: 'muted', text: 'Rotation (°)' }), rot, quick, quick2), { key: 'obj-pose' }));

    // Befestigung
    if (!def.isKeepout) {
      const built = buildComponent(c);
      const hint = h('div', { class: 'muted', text: MOUNT_HINT[c.params.mount] || '', style: { padding: '2px 0 8px' } });
      const mount = selectField(MOUNT_METHODS, c.params.mount, (v) => { c.params.mount = v; hint.textContent = MOUNT_HINT[v]; app.updateComp(c, { rebuild: true }); app.commit(); });
      const ta = textField(JSON.stringify(built.holes).replace(/\},\{/g, '},\n{'), null, null, { multiline: true, cls: 'code', code: true, rows: 6 });
      const holesBox = h('details', { class: 'disc' },
        h('summary', { class: 'sec-title', style: { padding: '8px 0 4px' } }, h('span', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, h('span', { class: 'chev', html: icon('chevron', 12) }), `Löcher bearbeiten (${built.holes.length})`)),
        h('div', { class: 'muted', text: 'Lokale Koordinaten in mm (Ursprung = Boxmitte). p = Position, n = Richtung zur tragenden Struktur.', style: { marginBottom: '6px' } }),
        ta,
        h('div', { class: 'actions', style: { marginTop: '6px' } },
          button('Übernehmen', 'check', () => {
            try {
              const holes = JSON.parse(ta.value);
              if (!Array.isArray(holes) || holes.some((x) => !Array.isArray(x.p) || !Array.isArray(x.n) || x.p.length !== 3 || x.n.length !== 3)) throw new Error('jedes Loch braucht p:[x,y,z] und n:[x,y,z]');
              c.customHoles = holes; app.updateComp(c, { rebuild: true }); app.commit(); this.render(); toast('Löcher übernommen');
            } catch (e) { toast(`Ungültig: ${e.message}`, 'alert'); }
          }),
          button('Standard', 'undo', () => { delete c.customHoles; app.updateComp(c, { rebuild: true }); app.commit(); this.render(); })));
      if (c.customHoles) holesBox.open = true;
      this.el.append(section('Befestigung', h('div', { class: 'card' }, row('Art', mount), hint, holesBox), { key: 'obj-mount' }));
    }

    // Anschlüsse & Kabel
    if (buildComponent(c).ports.length) {
      this.el.append(section('Anschlüsse', h('div', { class: 'card' }, this.liveRegion(() => this.portsView(c))), { key: 'obj-ports' }));
    }

    this.el.append(h('div', { class: 'actions', style: { marginTop: '6px' } },
      button('Duplizieren', 'copy', () => app.duplicate()),
      button('Als Vorlage', 'star', () => app.savePreset(c)),
      c.groupId ? button('Gruppe lösen', 'group', () => app.ungroup()) : button('Fokus', 'focus', () => app.focusSelection()),
      button('Löschen', 'trash', () => app.remove(), 'danger')));
  }

  paramInput(c, key, s) {
    const { app } = this;
    const def = LIBRARY[c.type];
    const set = (v) => {
      c.params[key] = v;
      if (key === 'preset') { applyPreset(c); app.updateComp(c, { rebuild: true }); this.render(); return; }
      def.onParamChange?.(key, c.params);
      if (def.presets && def.presets[c.params.preset] && key in def.presets[c.params.preset]) {
        c.params.preset = 'Benutzerdefiniert';
        const sel = this.el.querySelector('select.field');
        if (sel && [...sel.options].some((o) => o.value === 'Benutzerdefiniert')) sel.value = 'Benutzerdefiniert';
      }
      app.updateComp(c, { rebuild: true });
      if (def.onParamChange && key === 'formFactor') this.render();
    };
    if (s.type === 'select') return selectField(s.options, c.params[key], (v) => { set(v); app.commit(); });
    if (s.type === 'boolean') return toggle(c.params[key], (v) => { set(v); app.commit(); });
    if (s.type === 'number') return numberField(c.params[key], s, set, () => app.commit());
    return textField(c.params[key], set, () => app.commit());
  }

  portsView(c) {
    const spec = this.app.spec;
    const built = buildComponent(c);
    const chips = h('div', { class: 'chips' }, ...built.ports.map((p) => h('span', { class: `chip ${p.dir}`, text: `${p.dir === 'in' ? '← ' : '→ '}${CABLES[p.kind]?.label || p.kind}` })));
    const cables = (spec?.derived.cables.cables || []).filter((k) => k.to === c.id || k.from === c.id);
    const rows = cables.map((k) => h('div', { class: 'cable-row' },
      h('span', { text: `${k.cable}: ${k.from === c.id ? `→ ${k.to_label}` : `von ${k.from_label}`}` }),
      h('span', { class: `len${k.ok ? '' : ' bad'}`, text: `${k.length_mm} / ${k.standard_mm} mm` })));
    return [chips, ...rows];
  }

  renderMulti(comps) {
    const { app } = this;
    this.el.append(h('div', { class: 'obj-head' },
      h('div', { class: 'tile', style: { background: 'linear-gradient(145deg,#8e8e93,#636366)' }, html: icon('group', 22) }),
      h('div', {}, h('div', { style: { fontSize: '15px', fontWeight: 600 }, text: `${comps.length} Objekte` }), h('div', { class: 'muted', text: 'Gemeinsam verschieben und drehen mit dem Gizmo.' }))));
    this.el.append(h('div', { class: 'card pad' }, h('div', { class: 'chips' }, ...comps.map((c) => h('span', { class: 'chip', text: c.label })))));
    const grouped = comps.every((c) => c.groupId && c.groupId === comps[0].groupId);
    this.el.append(h('div', { class: 'actions' },
      grouped ? button('Gruppe lösen', 'group', () => app.ungroup()) : button('Gruppieren', 'group', () => app.group()),
      button('Duplizieren', 'copy', () => app.duplicate()),
      button('X 90°', 'rotate', () => app.rotate90(0)), button('Y 90°', 'rotate', () => app.rotate90(1)),
      button('Z 90°', 'rotate', () => app.rotate90(2)), button('Auf Boden', 'floor', () => app.dropToFloor()),
      button('Fokussieren', 'focus', () => app.focusSelection()), button('Löschen', 'trash', () => app.remove(), 'danger')));
  }

  renderTips() {
    const { app } = this;
    const tip = (ic, html) => h('div', { class: 'tip', html: `${icon(ic, 17)}<div>${html}</div>` });
    this.el.append(h('div', { class: 'card pad' },
      h('div', { style: { fontWeight: 600, fontSize: '15px', marginBottom: '4px' }, text: 'So geht’s' }),
      tip('plus', '<b>Ziehe</b> eine Komponente aus der Bibliothek in die Szene. Auf einer Fläche abgelegt, dockt sie direkt an.'),
      tip('move', '<b>Klicken</b> wählt aus, die Pfeile verschieben. <kbd>⇧</kbd>-Klick wählt mehrere, <kbd>E</kbd> dreht.'),
      tip('ruler', 'Bei Auswahl zeigen <b>Maßketten</b> den Abstand zu Nachbarn und Wänden.'),
      tip('board', 'Schraublöcher, Öffnungen und Freiräume entstehen automatisch aus dem Formfaktor.'),
      tip('printer', 'Im Tab <b>Fertigung</b> wählst du 3D-Druck, Blech oder Mix. Wandstärken rechnen sich mit.'),
      tip('export', '<b>Exportieren</b> erzeugt die JSON. In Claude: „Bau mir das Gerüst aus dieser Datei“.')));
    this.el.append(h('div', { class: 'card pad' },
      h('div', { style: { fontWeight: 600, marginBottom: '6px' }, text: 'KI-Skill' }),
      h('div', { class: 'muted', text: 'Für claude.ai: Skill als ZIP laden und unter Einstellungen → Skills hochladen. In Claude Code ist er im Repo schon aktiv.', style: { marginBottom: '8px' } }),
      button('Skill herunterladen', 'skill', () => app.downloadSkill(), 'tinted block')));
    if (!app.state.components.length) this.el.append(button('Vorlage wählen', 'wand', () => app.openTemplates(), 'primary block'));
  }

  // ================================================================ Gehäuse
  renderCase() {
    const { app } = this;
    const s = app.state.settings;
    const set = (p, opts) => (v) => app.setSetting(p, v, opts);
    const commit = () => app.commit();

    this.el.append(section('Bauform', h('div', { class: 'card pad' },
      segmented(ORIENT_OPTS, s.orientation, (v) => { app.setSetting('orientation', v, { commit: true }); }, { full: true, small: true }),
      h('div', { class: 'muted', text: 'Tipp: Datei → Neu lädt eine passende Vorlage für jede Bauform.', style: { marginTop: '8px' } })), { key: 'case-form' }));

    const styleSel = selectField(STYLE_OPTS, s.style, (v) => app.setSetting('style', v, { commit: true, rerender: true }));
    const general = h('div', { class: 'card' },
      row('Bauweise', styleSel),
      s.style === 'profile' ? row('Profil', selectField(Object.keys(PROFILES).map((k) => [k, `${k} (Nut ${PROFILES[k].slot})`]), s.profile.size, (v) => app.setSetting('profile.size', v, { commit: true }))) : null,
      row('Optimierungsziel', selectField(GOALS, s.goal, (v) => app.setSetting('goal', v, { commit: true })), { hint: 'Die KI richtet das Gerüst darauf aus.' }),
      row('Seitenteile', selectField(['Schrauben', 'Rändelschrauben', 'Magnete', 'Rastnasen'], s.fixing, (v) => app.setSetting('fixing', v, { commit: true }))));
    this.el.append(section('Aufbau', general, { key: 'case-build' }));

    this.el.append(section('Abstände', h('div', { class: 'card' },
      row('Abstand zu Wänden', numberField(s.clearance, { min: 0, max: 60, step: 1 }, set('clearance'), commit), { unit: 'mm' }),
      row('Kabelraum hinter Tray', numberField(s.cableSpace, { min: 0, max: 60, step: 1 }, set('cableSpace'), commit), { unit: 'mm' }),
      row('Füße', numberField(s.feetHeight, { min: 0, max: 60, step: 1 }, set('feetHeight'), commit), { unit: 'mm' })), { key: 'case-gaps' }));

    this.el.append(section('Ausstattung', h('div', { class: 'card' },
      row('Seitenfenster', toggle(s.sideWindow, (v) => app.setSetting('sideWindow', v, { commit: true }))),
      row('Fensterseite', selectField(['links (-X)', 'rechts (+X)'], s.windowSide, (v) => app.setSetting('windowSide', v, { commit: true }))),
      row('Staubfilter', toggle(s.dustFilters, (v) => app.setSetting('dustFilters', v, { commit: true }))),
      row('Belüftung', textField(s.ventilation, set('ventilation'), commit))), { key: 'case-equip' }));

    const t = s.target;
    const targetBox = h('div', { class: 'card' },
      row('Zielmaße aktiv', toggle(t.enabled, (v) => app.setSetting('target.enabled', v, { commit: true, rerender: true }))),
      ...(t.enabled ? [
        row('max. Breite', numberField(t.maxWidth, { min: 0, step: 1 }, set('target.maxWidth'), commit), { unit: 'mm' }),
        row('max. Tiefe', numberField(t.maxDepth, { min: 0, step: 1 }, set('target.maxDepth'), commit), { unit: 'mm' }),
        row('max. Höhe', numberField(t.maxHeight, { min: 0, step: 1 }, set('target.maxHeight'), commit), { unit: 'mm' }),
        row('max. Volumen', numberField(t.maxVolume, { min: 0, step: 0.5 }, set('target.maxVolume'), commit), { unit: 'l' }),
        h('div', { class: 'muted', text: '0 = ohne Grenze. Überschreitungen erscheinen als Fehler, die Hülle wird rot.', style: { padding: '0 0 8px' } }),
      ] : []));
    this.el.append(section('Zielmaße', targetBox, { key: 'case-target' }));

    if (s.manufacturing.method !== 'sheet') {
      const d = s.design;
      this.el.append(section('Design (3D-Druck)', h('div', { class: 'card' },
        row('Eckenradius', numberField(d.cornerRadius, { min: 0, max: 30, step: 1 }, set('design.cornerRadius'), commit), { unit: 'mm' }),
        row('Fase', numberField(d.chamfer, { min: 0, max: 5, step: 0.5 }, set('design.chamfer'), commit), { unit: 'mm' }),
        h('div', { class: 'row stack' }, h('span', { class: 'lab', text: 'Lüftungsmuster' }),
          segmented(PATTERNS, d.pattern, (v) => app.setSetting('design.pattern', v, { commit: true }), { full: true, small: true }))), { key: 'case-design' }));
    } else {
      this.el.append(h('div', { class: 'card pad muted', text: 'Blech: funktionales Design (Lochraster rund, keine Rundungen). Design-Optionen gibt es für 3D-Druck.' }));
    }

    this.el.append(section('Wünsche an die KI', h('div', { class: 'card pad' },
      textField(s.notes, set('notes'), commit, { multiline: true, rows: 4, placeholder: 'z. B. „Griff oben, möglichst leise, Front aus Holzoptik“' })), { key: 'case-notes' }));
  }

  // ================================================================ Fertigung
  renderMfg() {
    const { app } = this;
    const m = app.state.settings.manufacturing;
    const set = (p, opts) => (v) => app.setSetting(`manufacturing.${p}`, v, opts);
    const commit = () => app.commit();
    this.el.append(h('div', { style: { margin: '4px 0 12px' } }, segmented([
      { value: 'print', label: '3D-Druck', icon: 'printer' }, { value: 'sheet', label: 'Blech', icon: 'sheet' }, { value: 'mixed', label: 'Mix', icon: 'mix' },
    ], m.method, (v) => app.setSetting('manufacturing.method', v, { commit: true, rerender: true }), { full: true })));

    if (m.method !== 'sheet') {
      const p = m.print;
      const printerSel = selectField(Object.keys(PRINTERS), p.printer, (v) => {
        app.setSetting('manufacturing.print.printer', v);
        if (PRINTERS[v]) app.setSetting('manufacturing.print.bed', [...PRINTERS[v]]);
        app.commit(); this.render();
      });
      const bedVec = vecField(p.bed, 1, (i, v) => { p.bed[i] = v; p.printer = 'Eigener Drucker'; app.scheduleDerived(); }, () => { app.commit(); this.render(); });
      this.el.append(section(m.method === 'mixed' ? 'Gedruckte Teile' : '3D-Druck', h('div', { class: 'card' },
        row('Drucker', printerSel),
        h('div', { class: 'muted', text: 'Bauraum X · Y · Z (mm)', style: { paddingTop: '8px' } }), bedVec,
        row('Material', selectField(Object.keys(PRINT_MATERIALS), p.material, (v) => { app.setSetting('manufacturing.print.material', v); app.setSetting('manufacturing.print.pricePerKg', PRINT_MATERIALS[v].price, { commit: true, rerender: true }); })),
        row('Düse', selectField(['0.4', '0.6', '0.8'], String(p.nozzle), (v) => app.setSetting('manufacturing.print.nozzle', Number(v), { commit: true })), { unit: 'mm' }),
        row('Gewinde', selectField(['Einpressmutter M3 (Heat-Set)', 'Direkt verschraubt (selbstschneidend)', 'Sechskantmutter eingelegt'], p.insert, (v) => app.setSetting('manufacturing.print.insert', v, { commit: true }))),
        row('Filamentpreis', numberField(p.pricePerKg, { min: 0, max: 200, step: 1 }, set('print.pricePerKg'), commit), { unit: '€/kg' }),
        row('Große Teile automatisch teilen', toggle(p.split !== false, (v) => app.setSetting('manufacturing.print.split', v, { commit: true })), { hint: 'Schwalbenschwanz-Verbindungen, passend zum Druckbett' })), { key: 'mfg-print' }));
    }
    if (m.method !== 'print') {
      this.el.append(section(m.method === 'mixed' ? 'Blech-Chassis' : 'Blech', h('div', { class: 'card' },
        row('Material', selectField(Object.entries(SHEET_MATERIALS).map(([k, v]) => [k, v.name]), m.sheet.material, (v) => app.setSetting('manufacturing.sheet.material', v, { commit: true }))),
        row('Oberfläche', selectField(['Pulverbeschichtet', 'Eloxiert', 'Gebürstet', 'Roh'], m.sheet.finish, (v) => app.setSetting('manufacturing.sheet.finish', v, { commit: true })))), { key: 'mfg-sheet' }));
    }
    if (m.method === 'mixed') {
      const parts = new Set(m.mixed.printedParts);
      this.el.append(section('Welche Teile werden gedruckt?', h('div', { class: 'card' },
        ...Object.entries(MIXED_PARTS).map(([k, l]) => row(l, toggle(parts.has(k), (v) => {
          v ? parts.add(k) : parts.delete(k);
          app.setSetting('manufacturing.mixed.printedParts', [...parts], { commit: true });
        })))), { key: 'mfg-mixed' }));
    }

    this.el.append(section('Berechnet', this.liveRegion(() => this.mfgResult()), { key: 'mfg-result' }));

    // Varianten
    const name = h('input', { class: 'field wide', placeholder: 'z. B. „PETG Prototyp“' });
    const add = button('Speichern', 'plus', () => {
      const n = name.value.trim() || `Variante ${app.state.variants.length + 1}`;
      app.saveVariant(n);
    }, 'tinted');
    this.el.append(section('Varianten', h('div', { class: 'card pad' },
      h('div', { class: 'muted', text: 'Speichere Fertigung + Bauweise als Variante. Alle Varianten landen gemeinsam in der JSON.', style: { marginBottom: '8px' } }),
      h('div', { style: { display: 'flex', gap: '6px' } }, name, add),
      this.liveRegion(() => this.variantList())), { key: 'mfg-variants' }));
  }

  mfgResult() {
    const spec = this.app.spec;
    const c = spec.manufacturing.computed;
    const kv = (pairs) => h('div', { class: 'kv' }, ...pairs.flatMap(([k, v]) => [h('span', { text: k }), h('b', { text: v })]));
    const est = spec.derived.material_estimate;
    const out = [];
    if (c.method === 'print') {
      out.push(kv([
        ['Material', c.material], ['Wände', `${c.panel_thickness} mm`], ['Tray', `${c.tray_thickness} mm`],
        ['Rahmenprofil', `${c.frame_profile.size} × ${c.frame_profile.size} mm`], ['Rippen', `${c.rib.height} × ${c.rib.thickness} mm`],
        ['Schraubdome', `Ø ${c.fasteners.boss_outer_d} mm, Bohrung ${c.fasteners.insert_hole_d} mm`],
        ['Druck', `${c.print_settings.perimeters} Perimeter, ${c.print_settings.layer_height} mm Schicht`],
        ['Filament (Schätzung)', `${(est.grams / 1000).toFixed(2)} kg · ${est.filament_m} m`], ['Kosten (Schätzung)', `~${est.cost_eur} €`],
      ]));
      if (c.oversize_parts.length) out.push(h('div', { class: 'muted', style: { paddingBottom: '10px', color: 'var(--orange)' }, text: `Größer als das Bett: ${c.oversize_parts.map((p) => `${p.part} → ${p.pieces} Teile`).join(', ')}. Der Generator teilt automatisch.` }));
    } else {
      out.push(kv([
        ['Material', c.material], ['Seitenwände', `${c.panel_thickness} mm`], ['Chassis', `${c.chassis_thickness} mm`], ['Tray', `${c.tray_thickness} mm`],
        ['Biegeradius innen', `${c.bend.inner_radius} mm`], ['K-Faktor', String(c.bend.k_factor)], ['Schenkel', `${c.bend.flange_length} mm`],
        ['Loch ↔ Biegung', `≥ ${c.bend.min_hole_to_bend} mm`], ['Blechgewicht', `${c.estimated_sheet_mass_kg} kg`],
        ['Kosten (Richtwert)', `~${c.cost_estimate_eur.total} €`],
      ]));
      if (c.method === 'mixed') out.push(kv([['Gedruckt', `${c.printed_parts.map((p) => MIXED_PARTS[p]).join(', ')} (${c.printed.material}, ${c.printed.panel_thickness} mm)`]]));
    }
    for (const w of c.warnings) out.push(h('div', { class: 'muted', style: { color: 'var(--orange)', paddingBottom: '8px' }, text: `⚠ ${w}` }));
    return h('div', { class: 'card' }, ...out);
  }

  variantList() {
    const { app } = this;
    const vs = app.spec.variants;
    if (!vs.length) return null;
    return h('div', { style: { marginTop: '8px' } }, ...vs.map((v) => h('div', { class: 'variant' },
      h('div', { class: 'info' }, h('div', { text: v.name, style: { fontWeight: 600 } }),
        h('div', { class: 'muted', text: `${v.manufacturing.computed.material} · ${v.summary.exterior_size.map(Math.round).join('×')} mm · ${v.summary.volume_l} l` })),
      h('button', { class: 'btn icon', title: 'Anwenden', html: icon('check', 16), onclick: () => app.applyVariant(v.id) }),
      h('button', { class: 'btn icon danger', title: 'Löschen', html: icon('trash', 16), onclick: async () => { if (await ask('Variante löschen?', v.name, 'Löschen', true)) app.deleteVariant(v.id); } }))));
  }

  // ================================================================ Analyse
  renderAnalysis() {
    this.el.append(this.liveRegion(() => this.analysisView()));
  }

  analysisView() {
    const { app } = this;
    const d = app.spec.derived;
    const out = [];
    const stat = (ic, lab, val, unit, cls = '', bar) => h('div', { class: `stat ${cls}` },
      h('div', { class: 'lab', html: `${icon(ic, 13)}${lab}` }), h('div', { class: 'val', html: `${val}<small> ${unit}</small>` }),
      bar !== undefined ? h('div', { class: 'bar' }, h('i', { style: { width: `${Math.max(3, Math.min(100, bar))}%` } })) : null);
    const t = d.thermal, st = d.stability, tgt = d.target;
    const volBar = tgt?.max_volume_l ? (d.volume_l / tgt.max_volume_l) * 100 : undefined;
    out.push(h('div', { class: 'stat-grid' },
      stat('cube', 'Volumen', d.volume_l.toFixed(1), 'l', tgt && !tgt.ok ? 'bad' : '', volBar),
      stat('scale', 'Masse gesamt', st ? st.total_mass_kg.toFixed(1) : d.total_component_mass_kg, 'kg'),
      stat('thermo', 'Erwärmung', t.rating === 'offen' ? 'offen' : `+${t.delta_t_k}`, t.rating === 'offen' ? '' : `K · ${t.rating}`, t.rating === 'kritisch' ? 'bad' : t.rating === 'mittel' ? 'warn' : '', t.rating === 'offen' ? undefined : 100 - Math.min(100, t.delta_t_k * 5)),
      stat('wind', 'Luftstrom', `${t.intake_cfm}/${t.exhaust_cfm}`, `CFM · ${t.pressure}`),
      st ? stat('alert', 'Kippwinkel', st.tip_angle_deg, `° · ${st.weakest_direction}`, st.ok ? '' : 'warn', Math.min(100, st.tip_angle_deg * 2.5)) : null,
      stat('board', 'Abwärme', d.total_heat_w, 'W')));

    const issues = app.issuesOf(app.spec);
    const order = { error: 0, warning: 1, info: 2 };
    issues.sort((a, b) => order[a.severity] - order[b.severity]);
    const list = h('div', { class: 'card' }, ...(issues.length ? issues.map((i) => {
      const el = h('div', { class: `issue ${i.severity}`, html: `${icon(i.severity === 'info' ? 'info' : 'alert', 15)}<span class="txt"></span>` });
      el.querySelector('.txt').textContent = i.text;
      if (i.ids.length) el.addEventListener('click', () => { app.select(i.ids, { raw: true, keepTab: true }); app.viewer.view(null, i.ids); });
      return el;
    }) : [h('div', { class: 'issue', html: `${icon('check', 15, 'style="color:var(--green)"')}<span>Keine Probleme gefunden.</span>` })]));
    out.push(section(`Prüfung · ${issues.length}`, list, { key: 'an-issues' }));

    const cables = d.cables.cables;
    if (cables.length) {
      const box = h('div', { class: 'card' }, ...cables.map((k) => h('div', { class: 'cable-row' },
        h('span', { text: k.cable }), h('span', { class: `len${k.ok ? '' : ' bad'}`, text: `${k.length_mm} mm` }),
        h('span', { class: 'muted', text: `${k.from_label} → ${k.to_label}` }), h('span', { class: 'muted', text: `Std. ${k.standard_mm}` }))));
      const showBtn = h('button', { class: 'btn', html: `${icon('cable', 13)}<span>${app.prefs.layers.cables ? 'ausblenden' : 'anzeigen'}</span>`, onclick: (e) => { e.preventDefault(); app.prefs.layers.cables = !app.prefs.layers.cables; app.viewer.setLayers(app.prefs.layers); localStorage.setItem('pcg:prefs:v1', JSON.stringify(app.prefs)); this.refresh(); } });
      out.push(section(`Kabel · ${cables.length}`, box, { key: 'an-cables', action: showBtn }));
    }
    if (st) out.push(h('div', { class: 'muted', style: { padding: '2px 2px 10px' }, text: `${t.note} ${st.note}` }));
    return out;
  }
}
