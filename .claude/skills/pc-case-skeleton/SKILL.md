---
name: pc-case-skeleton
description: Baut aus einer pc-case-spec JSON (Export des PC-Case-Generator Editors, Dateiendung .pccase.json) ein fertigungsgerechtes PC-Gehäuse-Gerüst als parametrisches OpenSCAD-Modell mit Bericht, Stückliste, Druck-Segmenten und Filamentschätzung (3D-Druck), DXF-Abwicklungen mit Biegetabelle (Blech) oder Profil-Zuschnittliste (Alu-Nutprofil). Verwenden, wenn der Nutzer eine solche JSON liefert oder ein Gehäuse/Gerüst/Skelett aus platzierten PC-Komponenten erzeugen, prüfen, optimieren oder in Varianten vergleichen möchte.
---

# PC-Gehäuse-Gerüst aus pc-case-spec bauen

Der Nutzer hat im Editor (`index.html`, läuft auf GitHub Pages) Komponenten in 3D platziert und eine
`.pccase.json` exportiert. Darin stehen alle Komponenten mit Weltlage, Schraublöchern (Position + Richtung),
Wandöffnungen, Freiräumen, Anschlüssen, Kollisionen, Analysen und die berechneten Wandstärken.
Deine Aufgabe: daraus ein **tragfähiges, fertigbares Gerüst** machen, ausgerichtet auf das gewählte Ziel.

Formatbeschreibung: [reference/spec-format.md](reference/spec-format.md)
Konstruktionsregeln: [reference/design-rules.md](reference/design-rules.md)

## Ablauf

### 1. Spec lesen und prüfen
- `format == "pc-case-spec"`, `version` ≤ 2.
- `derived.collisions` mit `severity: "error"` oder `derived.checks` mit `severity: "error"`: **stoppen** und
  dem Nutzer melden, was kollidiert (Labels + Tiefe). Kollisionen behebt der Nutzer im Editor; verschiebe
  Komponenten nie eigenmächtig. Warnungen nennen, aber weitermachen.
- `case.notes`: Wünsche des Nutzers an dich. `case.goal`: Optimierungsziel (siehe 3).
- `manufacturing.computed.method`: `print` | `sheet` | `mixed` (Blech-Chassis + gedruckte Teile aus `printed_parts`).
- `case.style`: `hybrid` (Rahmen + Platten im Falz), `frame` (offenes Gerüst), `panels` (tragende Platten),
  `profile` (Alu-Nutprofil 2020/1515/3030 mit gedruckten Eckwürfeln, Platten außen).
- `variants[]`: weitere Fertigungs-/Bauweisen-Varianten derselben Komponenten. Fragt der Nutzer nach einem
  Vergleich, alle erzeugen (`--all-variants`) und gegenüberstellen.

### 2. Grundgerüst deterministisch erzeugen
Immer zuerst das Skript, es rechnet Lochpositionen, Normalen, Ausschnitte, Segmente und Abwicklungen exakt:

```bash
python3 .claude/skills/pc-case-skeleton/scripts/generate_skeleton.py <spec.pccase.json> -o <ordner>
#   --list-variants | --variant "<Name|Nr>" | --all-variants
#   --render (STL je Teil + PNG) | --render-pieces (STL je Druck-Segment) | --openscad <pfad>
#   --no-snap  --no-grille  --no-split  --opening-reach 40  --mc-samples 6000
```

Ergebnis je Variante: `<name>.scad`, `<name>.report.md`, `<name>.report.json`, bei Blech `<name>.dxf/<teil>.dxf`
(Layer `CUT` und `BEND`). Lies den Bericht vollständig: Teile, Segmente, Filament, Zuschnitt, Biegetabelle,
Befestigungen, Stückliste, Hinweise, Warnungen.

Was das Skript schon erledigt (nicht doppelt bauen):
- Wände je Bauweise, im Hybrid-Rahmen mit Falz; Querstreben/Querprofile unter jeder Lochreihe.
- Tray mit Standoffs, Kabeldurchführungen, CPU-Ausschnitt und Laschen zu den Wänden.
- Befestigung je `mount_method`: Schrauben, Gummi (Ø7 + Tüllen), Schiene (Leisten), Klett (Schlitze), Klemme.
- Außenteile (`external: true`, Griffe, Rollen): Durchgangslöcher + Gegenplatte innen; Rollen ersetzen Füße.
- Seitenteile nach `case.fixing`: Schrauben/Rändelschrauben (Gewinde im Rahmen bzw. Eckblöcke), Magnettaschen, Rastnasen (Hinweis).
- Design (nur Druck): `CORNER_R` senkrechte Kanten, `CHAMFER` waagerechte Kanten, Lüftungsmuster hex/round/slots/voronoi/none.
- Druckbett-Aufteilung (`bed_size`, Standard Bambu A1 mini 180³): Platten mit Schwalbenschwänzen
  (Spiel `split.clearance`), 3D-Teile in Zellen mit geraden Stößen. Segmentnamen `teil.i-j`.
- Filament per Monte-Carlo-Volumen × Dichte × Füllgrad; Blech: Abwicklung mit K-Faktor, Kosten-Richtwert.

### 3. Verfeinern und auf das Ziel optimieren (dein eigentlicher Beitrag)
Bearbeite die `.scad` gezielt. Ändere **niemals** Lochpositionen, Normalen oder Komponentenvolumen.

1. **Anbindung:** Jede Halteplatte, jeder Dom, jede Lasche muss mit Wand/Rahmen verbunden sein
   ("NICHT angebunden" im Bericht → Strebe/Winkel ergänzen, an Komponenten-AABBs vorbei).
2. **Steifigkeit:** Freie Flächen > 200 mm mit Rippen (`manufacturing.computed.rib`) bzw. Sicken/Kanten.
   GPU > 1,5 kg oder > 300 mm: Stütze vorschlagen (siehe `derived.checks` Regel `gpu_sag`).
3. **Ziel `case.goal`:**
   - `ausgewogen`: Standard.
   - `kompakt`: Leerräume im Bericht suchen, dem Nutzer konkrete Verschiebungen vorschlagen (mm, Richtung, Gewinn in Litern).
   - `wenig Material`: Gewichtsaussparungen (Dreiecks-/Hexraster) in unbelasteten Flächen, schlanke Streben, Ziel −30 % Filament.
   - `leise`: Entkopplung (macht das Skript), dichte Seitenteile, Lüftungsmuster mit großem Querschnitt, Dämmung vorschlagen.
   - `druckfreundlich`: Überhänge ≤ 45°, Fasen statt waagerechter Decken, Segmentfugen weg von Domen/Lüftern.
   - `stabil`: zusätzliche Diagonalen/Rippen, Domfüße, Laschen-Abstand ≤ 60 mm.
4. **Segmentfugen prüfen:** Liegen Fugen durch Lüfterausschnitte oder Dome, `dovetail_pos` oder die Zellgrenzen
   anpassen. 3D-Zellen (Rahmen) brauchen Verbinderlaschen über den Stoß.
5. **Luftstrom:** `derived.thermal` und `derived.airflow`; fehlt Zu-/Abluft, Lüftungsfelder ergänzen.
6. **Kabel:** `derived.cables` (Längen gegen Standard): bei `ok: false` Durchführung näher setzen oder Verlängerung in die Stückliste.
7. **Sicherheit:** Fasen/Entgraten, Netzteil fest, Erdung bei Blech, Gitter vor Lüftern in Fingerreichweite.
8. **Nutzerwünsche** aus `case.notes`.

Struktur beibehalten: Parameterblock oben, je Teil `<teil>_raw()` + `<teil>()`, neue Teile in `PART`-Liste und `assembly()`.
Ergänzungen kurz auf Deutsch kommentieren.

### 4. Prüfen
- Mit OpenSCAD: `openscad -o vorschau.png <datei>.scad`, jedes Teil/Segment mit
  `openscad -D 'PART="<teil>"' -o <teil>.stl <datei>.scad`. `Simple: yes` = geschlossen (manifold).
- Ohne OpenSCAD: Syntax sorgfältig prüfen und dem Nutzer sagen, dass nicht gerendert wurde.
- Keine neue Geometrie in Komponentenvolumen (die Differenz schneidet sie sonst stillschweigend weg).

### 5. Varianten und Rückweg
- Mehrere Entwürfe gewünscht: Varianten über `--all-variants` erzeugen und in einer Tabelle vergleichen
  (Außenmaße, Volumen, Teile/Segmente, Filament g/€, Blech kg/€, Profil m/€, Warnungen). Eigene Vorschläge
  als neue Einträge in `editor_state.variants` (`{id, name, overrides: {style, fixing, design, profile, manufacturing}}`)
  in eine Kopie der JSON schreiben: der Nutzer lädt sie im Editor (Datei → Öffnen) und schaltet um.
- Rückweg in den Editor: STL-Dateien lassen sich im Editor über Datei → KI-Gerüst (STL) zur Vorschau laden (oder per Drag & Drop) als
  halbtransparente Überlagerung anzeigen, so prüft der Nutzer das Gerüst gegen seine Komponenten.

### 6. Übergabe
Kurz und konkret: Außenmaße/Volumen, Fertigung/Material/Stärken, Teile mit Segmenten, Filament bzw. Blech-/Profilkosten,
Stückliste, was du ergänzt hast, offene Risiken (Lochbilder sind Richtwerte), Export-Befehle.

## Konventionen
- mm, Z oben, Y Tiefe (Front = kleines y), X Breite (von vorne links → rechts).
- Lochnormale zeigt **von der Komponente zur tragenden Struktur** (bei `external` also ins Gehäuse).
  `screw`: Gewinde in der Komponente → Durchgangsloch. `standoff`/`bracket_screw`: Gewinde in der Struktur → Einpressmutter/-bolzen.
- `custom_holes: true`: vom Nutzer gesetzt, Vorrang vor Bibliothekswerten.
- Editor und Skript rechnen dieselben Außenmaße (bündig herangezogene Wände: `derived.snapped_walls`).
