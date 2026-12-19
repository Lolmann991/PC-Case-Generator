# PC-Case-Generator

PC-Komponenten in 3D platzieren → JSON exportieren → KI baut daraus das Gehäusegerüst.

```
┌──────────────────────┐   .pccase.json   ┌────────────────────────────┐   .scad / .stl / .dxf
│  Editor (Browser)    │ ───────────────▶ │  Claude + Skill            │ ─────────────▶ 3D-Druck / Blech / Profil
│  Teile platzieren,   │  Löcher, Öff-    │  pc-case-skeleton:         │
│  Maße, Fertigung,    │  nungen, Kabel,  │  Skript baut Grundgerüst,  │ ◀──── STL zurück in den Editor
│  Analysen, Varianten │  Varianten       │  KI verfeinert & optimiert │       (Überlagerung zum Prüfen)
└──────────────────────┘                  └────────────────────────────┘
```

## 1. Editor

Der Editor ist eine statische Seite ohne Build-Schritt und ohne Server-Logik (Three.js liegt in `vendor/`).

**Online (GitHub Pages):** Repository → *Settings → Pages* → *Deploy from a branch* → Branch `main`, Ordner `/ (root)`.
Danach läuft er unter `https://<benutzer>.github.io/PC-Case-Generator/`. Keine GitHub Actions nötig.

**Lokal:**

```bash
npm start          # statischer Server auf http://localhost:8080 (nur Node, keine Abhängigkeiten)
```

(Direkt per `file://` öffnen geht nicht, weil Browser ES-Module dort blockieren.)

### Bedienung
- **Start:** Vorlage wählen (ATX, mATX, ITX, Sandwich mit Riser, Desktop, Test-Bench, leer).
- **Bibliothek links:** Mainboard, GPU, Netzteil (ATX/SFX/SFX-L/TFX/Flex-ATX/Server), Kühler, Lüfter, Radiator,
  HDD/SSD, 5,25"-Schacht, Hot-Swap-Käfig, vertikale GPU-Halterung mit Riser, Display, LED-Streifen,
  Lüftersteuerung, Front-I/O, Tragegriff, Rollen, eigene Box, Freiraum. Klicken oder in die Szene ziehen:
  Teile docken an Flächen an. **Meine Teile:** eigene Vorlagen, im Browser gespeichert.
- **Auswählen & bewegen:** Klick wählt, `Shift`-Klick wählt mehrere, Pfeile ziehen. `W` Verschieben, `E` Drehen,
  `Q` Welt/Lokal, Pfeiltasten/Bild↑↓ verschieben exakt, `F` Fokus, `Strg+G` gruppieren, `Strg+D` duplizieren.
- **Inspektor rechts:** *Objekt* (Maße, Lage, Befestigungsart, Löcher, Anschlüsse), *Gehäuse* (Bauform, Bauweise
  inkl. Alu-Profil, Ziel, Seitenteile, Abstände, Zielmaße, Design), *Fertigung* (3D-Druck mit Drucker/Bett,
  Blech, Mischbau; Stärken, Filament, Kosten live; Varianten), *Analyse* (Wärme, Luftstrom, Kipp-Stabilität,
  Kompatibilitätsregeln, Kabellängen).
- **Ansicht unten:** Iso/Vorne/Seite/Oben (`1`–`4`), Schnitt (`X`), Maßketten (`M`), Kabelwege (`K`), Luftstrom.
- `Strg+K` Befehlspalette, `?` alle Tastenkürzel, `Strg+E` Export, `Strg+O` öffnen, Datei → KI-Gerüst (STL) zur Vorschau laden.

Das Projekt wird automatisch im Browser gespeichert. **Exportieren** erzeugt `<name>.pccase.json`
(Schema: [`schema/pc-case-spec.schema.json`](schema/pc-case-spec.schema.json)); dieselbe Datei lässt sich wieder öffnen.

## 2. Gerüst von der KI bauen lassen

In Claude Code in diesem Ordner:

> Bau mir aus `meins.pccase.json` das Gehäuse-Gerüst.

Der Skill [`.claude/skills/pc-case-skeleton`](.claude/skills/pc-case-skeleton/SKILL.md) wird automatisch genutzt.
Für claude.ai: im Editor *Datei → Skill für claude.ai herunterladen (ZIP)* und das ZIP unter *Einstellungen → Skills* hochladen.

Ohne KI geht das Grundgerüst auch direkt (Python ≥ 3.8, keine Pakete):

```bash
G=.claude/skills/pc-case-skeleton/scripts/generate_skeleton.py
python3 $G examples/atx.pccase.json -o out/                      # Basis
python3 $G meins.pccase.json -o out/ --all-variants              # alle Varianten aus der Datei
openscad out/atx.scad                                            # ansehen
openscad -D 'PART="wall_front"' -o front.stl out/atx.scad        # Einzelteil
openscad -D 'PART="wall_left.1-2"' -o seg.stl out/atx.scad       # Druck-Segment (Schwalbenschwanz)
```

Ausgabe: `.scad` (ein Modul je Teil und Segment), Bericht `.report.md/.json` (Teile, Segmente, Filament,
Stückliste, Zuschnittliste, Biegetabelle, Warnungen), bei Blech DXF-Abwicklungen je Teil.

## Projektstruktur

| Pfad | Inhalt |
|---|---|
| `index.html`, `src/main.js` | Editor-Oberfläche und Steuerung |
| `src/viewer.js` | 3D-Ansicht (Three.js): Gizmo, Maße, Schnitt, Kabel, STL-Overlay |
| `src/ui/` | Oberflächen-Bausteine, Inspektor, Icons, Styles |
| `src/library.js` | Komponenten, Formfaktoren, Lochbilder, Anschlüsse |
| `src/manufacturing.js` | Wandstärken, Drucker, Materialien, Kosten |
| `src/analysis.js` | Kabelwege, Wärme, Stabilität, Kompatibilität |
| `src/spec.js` | Export-Format v2, Kollisionen (OBB/SAT), Hüllmaße, Varianten |
| `.claude/skills/pc-case-skeleton/` | Skill: Anleitung, Generator, Format- und Designregeln |
| `schema/`, `examples/` | JSON-Schema, Beispiel-Specs (`npm run example`) |
| `scripts/` | lokaler Server, Beispiel-Erzeugung, Tests (`npm test`) |
| `docs/UMFRAGE.md` | Feature-Umfrage und Stand |

> Lochbilder und I/O-Positionen sind Richtwerte nach Standard. Vor der Fertigung mit den Datenblättern deiner Teile abgleichen (im Editor pro Komponente anpassbar).
