# Konstruktionsregeln PC-Gehäuse

Faustwerte für den Entwurf. Kritische Maße (Lochbilder, I/O) vor der Fertigung mit Datenblatt/Spezifikation prüfen.

## Standards (Richtwerte)
| Was | Wert |
|---|---|
| Mainboard-Standoff-Höhe | 6,35 mm (0,25"), Gewinde 6-32 UNC außen / M3 innen |
| I/O-Blende Ausschnitt | 158,75 × 44,45 mm |
| Slot-Abstand (PCIe) | 20,32 mm; Slotblech ca. 120 mm lang, Lasche oben |
| ATX-Board | 305 × 244 mm, 7 Slots, 9 Löcher |
| Micro-ATX | 244 × 244 mm, 4 Slots |
| Mini-ITX | 170 × 170 mm, 1 Slot, 4 Löcher (157,48 × 154,94 mm Raster) |
| Lüfter-Lochabstand | 80→71,5 · 92→82,5 · 120→105 · 140→124,5 mm |
| ATX-Netzteil | 150 × 86 × 140–200 mm, 4× 6-32 UNC an der Rückseite |
| SFX / SFX-L | 125 × 63,5 × 100 / 130 mm |
| 3,5"-HDD | 101,6 × 147 × 26,1 mm, 6-32 UNC |
| 2,5"-SSD | 69,85 × 100 × 7/9,5 mm, M3 |

## Abstände
- Mainboard-Rückseite → Tray: Standoff-Höhe; hinter dem Tray ≥ 20 mm Kabelraum (≥ 15 mm bei SFF).
- CPU-Kühler → Seitenwand: ≥ 5 mm; GPU-Stromstecker → Seitenwand: ≥ 30 mm (12VHPWR: ≥ 35 mm gerade).
- GPU-Lüfter → nächste Fläche: ≥ 15 mm (besser 25 mm).
- Lüfter → Gitter/Wand: 0–5 mm (bündig ok); vor Radiatoren 0 mm, Schläuche ≥ 50 mm Platz.
- Netzteil-Ansaugung → Boden: ≥ 10 mm (Füße) + Staubfilter.
- Kabeldurchführungen (Grommets) ca. 20 × 60 mm an Mainboard-Vorderkante und -Unterkante, 24-Pin rechts vom Board.

## 3D-Druck
- Wandstärke = Vielfaches der Linienbreite, mind. 3 Perimeter. Platten flach drucken.
- Schraubdome: Außen-Ø ≥ 2,2 × Gewinde-Ø; Heat-Set-Insert M3: Bohrung 4,0–4,2 mm, Tiefe 5,7 mm, Dom-Ø 8 mm.
- Dome über 2–4 Rippen mit der Wand verbinden, Rippenhöhe ≈ 3 × Wandstärke.
- Toleranz Bohrungen +0,2 mm, Passungen zwischen Teilen 0,2–0,3 mm Spalt.
- Überhänge ≤ 45°, Brücken ≤ 30 mm, große Ausschnitte oben mit Fasen statt waagerechter Decken.
- Teilung großer Platten: Schwalbenschwanz oder 15-mm-Überlappung mit 2+ Schrauben pro Fuge;
  Fugen nicht durch Lüfterausschnitte, Dome oder hochbelastete Bereiche.
- Material: PLA nur für kühle Builds (< 50 °C), sonst PETG/ASA/ABS/PA-CF. Bereich über GPU-Backplate
  und Netzteil-Abluft kann 60–70 °C erreichen.

## Blech
- Typisch: Seitenwände 0,8–1,0 mm Stahl, Chassis 1,0–1,2 mm, Tray 1,2–1,5 mm; Alu ca. 1,5 × Stahldicke.
- Innenradius ≥ 1 × t (Stahl), ≥ 1,5 × t (Alu 5052, nicht 6061 biegen!).
- Mindestschenkel ≥ 4 × t + r. Loch → Biegekante ≥ 2 × t + r. Loch-Ø ≥ t.
- Freistich an Biegeecken (Breite ≥ t, Tiefe ≥ r + t).
- Abstandsbolzen einpressen (PEM SO/BSO), Muttern einpressen (PEM S/CLS) oder Blindnietmuttern.
- Große Flächen: Sicken, Abkantungen oder Lochraster zur Versteifung; Lüftungsraster Ø 4–5 mm, 60° versetzt.
- Erdung: lackfreie Kontaktstelle an Netzteil und Mainboard-Standoff. Kanten entgraten.
- Abwicklung: K-Faktor aus `manufacturing.computed.bend.k_factor`.

## Struktur und Lastpfade
- Schwere Massen (Netzteil, GPU, Radiator) möglichst nah an Boden/Rückwand anbinden.
- GPU > 300 mm oder > 1,5 kg: GPU-Stütze oder vertikale Halterung vorschlagen.
- Rahmenbauweise: jede Querstrebe an zwei Kantenprofilen anbinden; Diagonalen oder Eckknoten
  gegen Parallelogramm-Verformung (offene Rahmen ohne Platten).
- Füße an den Ecken, Gesamtschwerpunkt innerhalb der Fußfläche.

## Luftstrom
- Front/Boden: Zuluft, Heck/Deckel: Abluft. Leichter Überdruck (mehr Zuluft) gegen Staub.
- Kein Kurzschluss: Zuluft und Abluft nicht direkt nebeneinander.
- Offene Fläche vor Lüftern ≥ 50 % (Lochraster/Mesh).
