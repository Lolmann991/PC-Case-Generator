# Umfrage: Wie soll der PC-Case-Generator aussehen?

Kreuze an (`[x]`), streiche oder ergänze. Bei jeder Frage steht **meine Empfehlung** und der Stand:
✅ = umgesetzt (bis v1.0) · 🟡 = teilweise · 💡 = Vorschlag, noch nicht gebaut.
Die ausgefüllte Datei kannst du mir einfach zurückgeben, dann baue ich die nächste Version danach.

> **Stand v1.0 (Dezember 2026):** Alle angekreuzten Punkte sind umgesetzt, im Editor (statische Seite für
> GitHub Pages) und im Skill-Generator v2 (Varianten, Alu-Profil, Mischbau, Design, Druckbett-Segmente mit
> Schwalbenschwanz, Filament, DXF-Abwicklung mit Biegetabelle), dazu GPU-Steckplätze (PCIe-Slot oder Riser). Antworten auf die offenen Fragen siehe Abschnitt 11.

---

## 1. Grundkonzept

**1.1 Wer baut das Gerüst?**
- [ ] A: Der Editor baut das Gerüst selbst und die KI optimiert danach
- [x] B: Der Editor platziert nur, exportiert JSON, und die KI baut das Gerüst über einen Skill ✅ **(Empfehlung)**
- [ ] C: Beides: Editor zeigt eine Vorschau-Hülle, KI baut das echte Gerüst ✅ (die Hüllenvorschau gibt es schon)

> Warum B/C: Platzieren ist interaktiv und braucht 3D, Konstruieren braucht Regeln und Abwägung.
> Den exakten Teil (Löcher, Ausschnitte, Wände) macht im Skill ein Skript, die KI übernimmt nur das
> Verfeinern. So entstehen keine "halluzinierten" Lochpositionen.

**1.2 Plattform des Editors**
- [x] Web-App im Browser (Three.js) ✅ **(Empfehlung: läuft überall, kein Installieren)**
- [ ] Desktop-App (Electron/Tauri) 💡 später möglich, gleicher Code
- [ ] Plugin für Blender / FreeCAD / Fusion 360

**1.3 Ausgabeformat des Gerüsts**
- [x] OpenSCAD (.scad, parametrisch, Customizer, STL-Export) ✅ **(Empfehlung)**
- [ ] CadQuery/Build123d (Python, STEP-Export, bessere Fasen/Rundungen) 💡
- [ ] STEP direkt (für Fusion/SolidWorks)
- [ ] DXF-Abwicklungen für Blech (Laserschneiden) 💡 sinnvoll für Blech
- [ ] STL direkt

---

## 2. 3D-Ansicht und Bedienung

**2.1 Bewegen und Drehen**
- [x] Gizmo mit X/Y/Z-Pfeilen (Verschieben) ✅
- [x] Drehringe (Drehen) ✅
- [x] Welt- / lokale Achsen umschaltbar ✅ (Taste Q)
- [x] Raster-Einrasten 1/5/10 mm + PCIe-Slotraster 20,32 mm ✅
- [x] Winkel-Einrasten 15°/45°/90° ✅
- [x] Exakte Zahleneingabe für Position/Rotation ✅
- [x] 90°-Drehknöpfe pro Achse, „Auf Boden setzen" ✅
- [ ] Andocken: Fläche an Fläche schnappen (z. B. Lüfter an Radiator, GPU in Slot) 💡 **(Empfehlung, großer Komfortgewinn)**
- [ ] Ausrichten/Verteilen mehrerer Teile 💡
- [x] Mehrfachauswahl (Shift-Klick) und Gruppen ✅

**2.2 Ansicht**
- [x] Ansichten Iso / Vorne / Seite / Oben / Alles ✅
- [x] Ein-/Ausblenden: Löcher, Freiräume, Hülle, Luftstrom ✅
- [x] Maßketten/Abstände zwischen Teilen anzeigen ✅ **(Empfehlung)**
- [x] Schnittansicht (Clipping-Ebene) ✅
- [ ] Orthografische Kamera 💡

**2.3 Komfort**
- [x] Rückgängig/Wiederholen ✅ · [x] Automatisch speichern (Browser) ✅ · [x] Tastenkürzel ✅
- [x] Beispielprojekte (ATX-Tower, Mini-ITX) ✅
- [ ] Sprache: nur Deutsch / Deutsch + Englisch?

---

## 3. Komponentenbibliothek

**3.1 Welche Komponenten?** (✅ = vorhanden)
- [x] Mainboard: ATX, Micro-ATX, Mini-ITX, Mini-DTX, E-ATX ✅ · [ ] SSI-EEB, Thin-ITX, Flex-ATX 💡
- [x] Grafikkarte, frei bemaßbar + Vorlagen (RTX 4090/4070, RX 7900 XTX, Low-Profile …) ✅
- [x] Netzteil: ATX, SFX, SFX-L, TFX ✅ · [x] Flex-ATX, Server-PSU ✅
- [x] CPU-Kühler (Tower, Top-Flow, Low-Profile, AIO-Pumpe) ✅
- [x] Lüfter 40–200 mm ✅ · [x] Radiatoren 120/140 × 1–4 ✅
- [x] HDD 3,5", SSD 2,5" ✅ · [x] 5,25"-Schacht, Hot-Swap-Käfig ✅
- [x] Front-I/O ✅ · [x] Eigene Box (mit Ausschnitt + Befestigung) ✅ · [x] Freiraum/Keepout ✅
- [x] PCIe-Riser + vertikale GPU-Halterung ✅ **(Empfehlung, wichtig für SFF/Sandwich)**
- [ ] Ausgleichsbehälter/Pumpe (Custom-Wakü), Schlauchführung 💡
- [x] Display/Touchscreen, LED-Streifen, Lüftersteuerung ✅
- [x] Griffe, Rollen, Tragegriff ✅

**3.2 Woher kommen die Maße?**
- [x] Formfaktor wählen, Standardmaße + Standard-Lochbild ✅
- [x] Eigene Maße eintippen (GPU-Länge/Höhe/Dicke usw.) ✅
- [x] Vorlagen echter Modelle ✅ (wenige)
- [ ] Große Datenbank echter Modelle (GPU/Kühler/Netzteil, suchbar) 💡
- [ ] Hersteller-STEP/STL importieren und als Komponente nutzen 💡 **(Empfehlung, mittlere Priorität)**

---

## 4. Komponenten anpassen

- [x] Alle Maße als Parameter ✅ · [x] Masse (kg) und TDP (W) ✅
- [x] Schraublöcher pro Komponente überschreiben (JSON-Editor im Panel) ✅
- [ ] Löcher grafisch setzen (auf Fläche klicken) 💡 **(Empfehlung)**
- [x] Eigene Komponenten als Vorlage speichern („Meine Teile") ✅
- [x] Anschlüsse markieren (24-Pin, PCIe-Strom, SATA), damit die KI Kabelwege plant ✅

---

## 5. Schraublöcher und Befestigung

- [x] Mainboard-Standoffs nach Formfaktor ✅
- [x] GPU-Slotblech-Schrauben (pro belegtem Slot) ✅
- [x] Netzteil-Rückseite, Lüfter-/Radiatorraster, HDD/SSD unten ✅
- [x] Richtung jedes Lochs (zur tragenden Struktur) + Gewindeangabe ✅
- [x] Unterscheidung: Gewinde in Komponente vs. in Struktur ✅
- [x] HDD/SSD seitliche Löcher wählbar ✅
- [x] Alternative Befestigungen: Klemmen, Schienen, Klett, Gummi-Entkopplung ✅

---

## 6. Gehäuse-Parameter

- [x] Bauweise: Rahmen+Platten (hybrid) / offenes Gerüst / tragende Platten ✅
- [x] Abstand zu Wänden, Kabelraum hinter dem Tray, Füße ✅
- [x] Seitenfenster (links/rechts), Staubfilter, Belüftungswunsch, Freitext an die KI ✅
- [x] Zielmaße / Maximalvolumen vorgeben (z. B. „max. 20 l") ✅ **(Empfehlung)**
- [x] Ausrichtung: Tower / Desktop liegend / Sandwich / Test-Bench ✅
- [x] Design-Stil: Ecken-Radius, Fasen, Muster (Hex, Schlitze, Voronoi) ✅
- [x] Werkzeuglos (Rastnasen, Magnete) vs. verschraubt ✅

---

## 7. Fertigung

**7.1 3D-Druck** ✅
- [x] Material: PLA, PETG, ABS, ASA, PA-CF, PETG-CF (mit Temperaturwarnung) ✅
- [x] Düse 0,4/0,6/0,8 → Wandstärke als Vielfaches der Linienbreite ✅
- [x] Druckbettgröße → Warnung + Hinweis zum Teilen ✅
- [x] Gewindeart: Einpressmutter / selbstschneidend / eingelegte Mutter ✅
- [x] Automatisches Teilen in druckbare Segmente mit Schwalbenschwanz ✅ **(Empfehlung, hohe Priorität)**
- [x] Filamentschätzung ✅

**7.2 Blech** ✅
- [x] Stahl (DC01/SECC), Aluminium 5052, Edelstahl ✅
- [x] Dicke aus Größe + Last, Normdicken ✅
- [x] Biegeradius, K-Faktor, Mindestschenkel, Lochabstand zur Biegung ✅
- [x] Gewichtsschätzung ✅
- [x] DXF-Abwicklungen + Biegetabelle für den Laserdienst ✅ **(Empfehlung, wenn Blech wichtig ist)**
- [x] Kostenabschätzung (Fläche, Biegungen) ✅

**7.3 Mischbauweise**
- [x] Blech-Chassis + gedruckte Front/Blenden ✅
- [x] Alu-Profil-Rahmen (2020/1515 Nutprofil) + Platten ✅ **(Vorschlag, sehr stabil, einfach zu bauen)**

---

## 8. Prüfungen

- [x] Kollisionen Bauteil ↔ Bauteil (auch gedreht, exakte OBB-Prüfung) ✅
- [x] Harte/weiche Freiräume (Kabelraum, GPU-Stecker, Luftansaugung) ✅
- [x] Luftstrom-Bilanz (Zu-/Abluft) ✅
- [x] Gesamtmasse, Wärmeleistung, Außenmaße, Volumen ✅
- [x] Kompatibilitätsregeln (Kühlerhöhe vs. Gehäusebreite, GPU-Länge vs. Radiator vorne) ✅
- [x] Kabelwege + Kabellängen prüfen ✅
- [x] Einfache Temperatur-/Strömungsabschätzung ✅
- [x] Schwerpunkt / Kippsicherheit ✅

---

## 9. JSON-Export

- [x] Ein Format für Speichern **und** KI ✅ (`pc-case-spec v1`, lädt sich wieder in den Editor)
- [x] Weltkoordinaten von Löchern, Öffnungen, Freiräumen (die KI muss nichts umrechnen) ✅
- [x] Berechnete Fertigungswerte und Kollisionen in der Datei ✅
- [x] JSON-Schema-Datei zur Validierung ✅
- [x] Mehrere Varianten in einer Datei (z. B. 3D-Druck vs. Blech) ✅

---

## 10. KI-Skill

- [x] Skill `pc-case-skeleton`: Spec prüfen → Skript baut Grundgerüst → KI verfeinert → prüft → berichtet ✅
- [x] Deterministischer Generator (Python, ohne Abhängigkeiten) ✅
- [x] Wände bündig an angeschraubte Teile ziehen, Halteplatten mit kollisionsfreier Anbindung ✅
- [x] Mainboard-Tray mit Standoffs, Kabeldurchführungen, CPU-Ausschnitt ✅
- [x] Wandausschnitte: I/O, Slots, Lüfter (Lochraster), Netzteil, Front-I/O, Fenster ✅
- [x] Stückliste (Schrauben, Einpressmuttern, Füße) ✅
- [x] KI optimiert auf ein Ziel: kleinstes Volumen / wenig Material / leise / einfach zu drucken ✅
- [x] Mehrere Design-Varianten vorschlagen lassen ✅
- [x] Rückweg: KI-Gerüst im Editor als Vorschau anzeigen (STL-Import) ✅ **(Empfehlung)**

---

## 11. Offene Fragen an dich

1. Was baust du zuerst: **3D-Druck** oder **Blech**? (Dann priorisiere ich Teilung bzw. DXF-Abwicklung.) A: ist mir egal ich brauche erstmal das tool um die planung anzufangen ich würde aber sagen 3d beforzugen für prototyping 
2. Welche Gehäusegröße: SFF (< 15 l), mATX, ATX-Tower, Test-Bench?
A: Alle
3. Druckbettgröße deines Druckers?
ein A1 mini von bambulab mit 180mm hoch 3 aber man soll die druckbetgröße einstellen können falls man andere drucker noch hat  
4. Arbeitest du mit OpenSCAD, Fusion 360, FreeCAD oder etwas anderem weiter? A: mit fusion bin aber nicht so gut und es braucht zu fviel zeit deswegen das tool 
5. Wie wichtig ist Optik (Rundungen, Muster) gegenüber Funktion?
A: es soll funktional sein aber auch optik haben aber nur bei 3d druck bei blech ist egal 
6. Sollen echte Produktmaße aus einer Datenbank kommen, oder reicht Eintippen?
A: es reicht eintippen aber fieleicht das man presets machen kann die im browser gespeichert werden falls man maßenhaft produziert oder bearbeitet
7. Sonst noch Wünsche?
A: eine gute UI für die seite es soll proffesionel sein an apple uis angelent sein und auch beim benutzen spass machen und möglichst keine hindernisse erzeugen und wen möglich soll es nur über github pages laufen ohne server oder github actions 

