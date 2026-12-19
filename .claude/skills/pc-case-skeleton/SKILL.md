---
name: pc-case-skeleton
description: Baut aus einer pc-case-spec JSON (Export des PC-Case-Generator Editors, Dateiendung .pccase.json) ein fertigungsgerechtes PC-Gehäuse-Gerüst als parametrisches OpenSCAD-Modell mit Bericht und Stückliste, für 3D-Druck oder Blech. Verwenden, wenn der Nutzer eine solche JSON liefert oder ein Gehäuse/Gerüst/Skelett aus platzierten PC-Komponenten erzeugen, prüfen oder überarbeiten möchte.
---

# PC-Gehäuse-Gerüst aus pc-case-spec bauen

Der Nutzer hat im Editor (`app/`) Komponenten in 3D platziert und eine JSON exportiert.
Darin stehen alle Komponenten mit Weltlage, Schraublöchern (Position + Richtung),
Wandöffnungen, Freiräumen, Kollisionen und die berechneten Wandstärken für die gewählte Fertigung.
Deine Aufgabe: daraus ein **tragfähiges, fertigbares Gerüst** machen.

Formatbeschreibung: [reference/spec-format.md](reference/spec-format.md)
Konstruktionsregeln: [reference/design-rules.md](reference/design-rules.md)

## Ablauf

### 1. Spec lesen und prüfen
- `format == "pc-case-spec"` und `version` prüfen.
- `derived.collisions` mit `severity: "error"`: **stoppen** und dem Nutzer melden, welche Teile kollidieren
  (Labels + Eindringtiefe). Kollisionen muss der Nutzer im Editor beheben, verschiebe Komponenten nie
  eigenmächtig. Warnungen (`severity: "warning"`, `derived.warnings`) nennen, aber weitermachen.
- `case.notes` lesen: Das sind die Wünsche des Nutzers an dich (z. B. "Griff oben", "möglichst kompakt").
- Fertigungsart: `manufacturing.computed.method` (`print` | `sheet`).

### 2. Grundgerüst deterministisch erzeugen
Immer zuerst das Skript laufen lassen, es rechnet Lochpositionen, Normalen und Ausschnitte exakt:

```bash
python3 .claude/skills/pc-case-skeleton/scripts/generate_skeleton.py <spec.json> -o <ausgabeordner>
# Optionen: --no-snap (Wände nicht an Komponenten heranziehen), --no-grille, --opening-reach 40, --render
```

Ergebnis: `<name>.scad` (Teile als Module, `PART`-Schalter), `<name>.report.md`, `<name>.report.json`.
Lies den Bericht vollständig: Befestigungen, Stückliste, Warnungen.

### 3. Gerüst verfeinern (dein eigentlicher Beitrag)
Bearbeite die `.scad`-Datei gezielt. Ändere **niemals** Lochpositionen, Normalen oder Komponentenvolumen
aus der Spec. Die sind vom Nutzer so platziert. Arbeite die Punkte ab, die zutreffen:

1. **Anbindung prüfen:** Jede Halteplatte/jeder Dom muss mit Wand oder Rahmen verbunden sein.
   Meldet der Bericht "NICHT angebunden": Strebe/Winkel ergänzen, die an keinem Komponentenvolumen
   vorbeiführt (Komponenten-AABBs aus der Spec prüfen).
2. **Steifigkeit:** Große Flächen (> 200 mm frei) mit Rippen (3D-Druck, Maße aus
   `manufacturing.computed.rib`) bzw. Sicken/Abkantungen (Blech) versteifen. Schwere Teile (GPU > 1,5 kg,
   Radiatoren) brauchen kurze Lastpfade zum Boden oder zur Rückwand, bei langen GPUs eine GPU-Stütze vorschlagen.
3. **Verbindungen zwischen Teilen:**
   - 3D-Druck: Laschen/Überlappungen mit M3-Einpressmuttern, Abstand ≤ 80 mm, Schwalbenschwanz-Teilung für
     Teile, die nicht aufs Druckbett passen (`bed_size`, Bericht-Warnungen). Teilungsfugen nicht durch Schraubdome
     oder Lüfterausschnitte legen.
   - Blech: Abkantungen (min. Schenkel `bend.min_flange`), Laschen mit Nietmuttern/Einpressmuttern, Löcher
     ≥ `bend.min_hole_to_bend` von Biegekanten, Freistiche an Ecken.
4. **Luftstrom:** Lüfteröffnungen sind als Lochraster ausgeschnitten. Fehlt eine Zu- oder Abluftseite
   (`derived.airflow`), Lüftungsfelder vorschlagen. Netzteil-Ansaugung braucht Abstand zum Boden (Füße) und
   Staubfilter-Aufnahme, wenn `case.dust_filters`.
5. **Seitenteile abnehmbar machen:** Fensterseite und Kabelseite als abnehmbare Platten (Rändelschrauben,
   Magnete oder Rastnasen). Kabelraum hinter dem Tray freihalten.
6. **Sicherheit:** keine scharfen Kanten (Fasen/Entgraten), Netzteil fest verschraubt, Erdung bei Blech
   (Kontaktstelle ohne Lack), keine Lüfteröffnung ohne Gitter in Fingerreichweite.
7. **Nutzerwünsche** aus `case.notes` umsetzen.

Halte die Struktur der Datei: Parameterblock oben, ein Modul pro Teil (`<teil>_raw()` + `<teil>()`),
neue Teile in `PART`-Liste und `assembly()` eintragen. Kommentiere jede Ergänzung kurz auf Deutsch.

### 4. Prüfen
- Wenn `openscad` verfügbar ist: `openscad -o vorschau.png <datei>.scad` und jedes Teil mit
  `openscad -D 'PART="<teil>"' -o <teil>.stl <datei>.scad` exportieren. Fehler/Warnungen beheben.
  `Simple: yes` im Log heißt: das Teil ist geschlossen (manifold).
- Ohne OpenSCAD: Syntax sorgfältig prüfen (Klammern, Semikolons) und dem Nutzer sagen, dass nicht
  gerendert wurde.
- Prüfen, dass keine neue Geometrie in `component_volumes` ragt (die Differenz entfernt sie sonst stillschweigend,
  dadurch entstehen Löcher in Streben).

### 5. Übergabe an den Nutzer
Kurz und konkret:
- Außenmaße, Volumen, Fertigungsart/Material, Wandstärken
- Liste der Teile (Name, Maße, Druck-/Biegehinweis), Stückliste der Schrauben/Einpressmuttern
- Was du gegenüber dem Grundgerüst ergänzt hast
- Offene Punkte/Risiken (z. B. Richtwert-Lochbilder vor Fertigung mit Datenblatt prüfen)
- Befehle zum Export der STL-Dateien

## Wichtige Konventionen
- Einheit mm, Z oben, Y = Tiefe (Front = kleines y), X = Breite (von vorne: links → rechts).
- Lochnormale zeigt **von der Komponente zur tragenden Struktur**.
  `role: "screw"`: Gewinde sitzt in der Komponente → Struktur bekommt Durchgangsloch (`clearance_d`).
  `role: "standoff"` / `"bracket_screw"`: Gewinde sitzt in der Struktur → Einpressmutter/-bolzen.
- Lochbilder in der Bibliothek sind **Richtwerte nach Standard**. Wenn `custom_holes: true`, hat der
  Nutzer sie selbst eingegeben: diese haben Vorrang.
- Alternativen zu OpenSCAD (CadQuery, Fusion-Skript, DXF-Abwicklungen für Blech) nur auf Wunsch des Nutzers,
  dann dieselben Koordinaten aus der Spec verwenden.
