# PC-Case-Generator

PC-Komponenten in 3D platzieren → JSON exportieren → KI baut daraus das Gehäusegerüst.

```
┌──────────────────────┐   .pccase.json   ┌────────────────────────────┐   .scad / .stl
│  Editor (Browser)    │ ───────────────▶ │  Claude + Skill            │ ─────────────▶ 3D-Druck / Blech
│  Teile platzieren,   │  Löcher, Öff-    │  pc-case-skeleton:         │
│  Formfaktoren, Maße, │  nungen, Frei-   │  Skript baut Grundgerüst,  │
│  Fertigung wählen    │  räume, Stärken  │  KI verfeinert und prüft   │
└──────────────────────┘                  └────────────────────────────┘
```

## 1. Editor starten

```bash
cd app
npm install
npm run dev        # öffnet http://localhost:5173
```

**Bedienung**
- Links Komponente hinzufügen (Mainboard, GPU, Netzteil, Kühler, Lüfter, Radiator, Laufwerke, Front-I/O, eigene Box, Freiraum).
- Anklicken → Pfeile (X/Y/Z) ziehen. `W` Verschieben, `E` Drehen, `Q` Welt/Lokal, `F` Fokus, `Entf` Löschen, `Strg+D` Duplizieren, `Strg+Z/Y` Undo/Redo.
- Rechts: Formfaktor/Maße/Vorlage, exakte Position/Rotation, 90°-Drehen, „Auf Boden", Schraublöcher anpassen.
- Links unten: Gehäuse (Bauweise, Abstände, Fenster, Füße, Wünsche an die KI) und **Fertigung** (3D-Druck: Material/Düse/Druckbett, Blech: Material). Wandstärken werden live berechnet.
- Unten: Außenmaße, Volumen, Masse, Luftstrom, Kollisionen (klicken für Details).
- **JSON exportieren** speichert `<name>.pccase.json`. Dieselbe Datei lässt sich wieder öffnen.

Farben in der 3D-Ansicht: gold = Schraublöcher/Standoffs, cyan = Wandausschnitte, orange = Freiräume, lila = Tray + Kabelraum, blau = berechnete Hülle, rot = Kollision.

## 2. Gerüst von der KI bauen lassen

In Claude Code in diesem Ordner:

> Bau mir aus `meins.pccase.json` das Gehäuse-Gerüst.

Der Skill [`.claude/skills/pc-case-skeleton`](.claude/skills/pc-case-skeleton/SKILL.md) wird automatisch genutzt. Ohne KI geht das Grundgerüst auch direkt:

```bash
python3 .claude/skills/pc-case-skeleton/scripts/generate_skeleton.py examples/atx-tower.json -o out/
openscad out/atx-tower.scad                                     # ansehen
openscad -D 'PART="wall_front"' -o front.stl out/atx-tower.scad  # Einzelteil exportieren
```

Für claude.ai: den Ordner `.claude/skills/pc-case-skeleton` als ZIP unter *Einstellungen → Skills* hochladen.

## Projektstruktur

| Pfad | Inhalt |
|---|---|
| `app/src/library.js` | Komponenten, Formfaktoren, Lochbilder |
| `app/src/manufacturing.js` | Wandstärken-/Fertigungsberechnung |
| `app/src/spec.js` | Export-Format, Kollisionsprüfung (OBB/SAT), Hüllmaße |
| `app/src/main.js` | 3D-Editor (Three.js) |
| `.claude/skills/pc-case-skeleton/` | Skill: Anleitung, Generator, Format- und Designregeln |
| `examples/` | Beispiel-Specs (neu erzeugen: `cd app && npm run example`) |
| `docs/UMFRAGE.md` | Feature-Umfrage und Roadmap |

> Lochbilder und I/O-Positionen sind Richtwerte nach Standard. Vor der Fertigung mit den Datenblättern deiner Teile abgleichen (im Editor pro Komponente anpassbar).
