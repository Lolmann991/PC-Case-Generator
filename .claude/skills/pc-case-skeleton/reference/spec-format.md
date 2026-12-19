# pc-case-spec v1: Formatbeschreibung

Eine Datei = ein Gehäuseprojekt. Erzeugt vom Editor (`app/src/spec.js`). Alle Längen in **mm**,
Winkel in **Grad**, Massen in **kg**, Leistung in **W**.

## Koordinatensystem
- X: Breite, links → rechts (von vorne gesehen)
- Y: Tiefe, vorne → hinten (Front = kleines y)
- Z: Höhe, unten → oben (Boden der Szene bei z = 0)
- rechtshändig

## Oberste Ebene

| Feld | Inhalt |
|---|---|
| `format`, `version` | `"pc-case-spec"`, `1` |
| `units`, `coordinate_system`, `conventions` | Beschreibungen (siehe oben) |
| `case` | Gehäusewünsche: `name`, `style` (`hybrid` Rahmen+Platten, `frame` offenes Gerüst, `panels` tragende Platten), `clearance_mm` (Abstand Komponenten → Wand), `cable_space_mm` (hinter dem Tray), `side_window`, `window_side`, `feet_height_mm`, `dust_filters`, `ventilation`, `notes` (Freitext-Wünsche an die KI) |
| `manufacturing.input` | Auswahl im Editor (Methode, Material, Düse, Druckbett …) |
| `manufacturing.computed` | **berechnete Werte**, siehe unten |
| `components[]` | platzierte Komponenten |
| `derived` | abgeleitete Hüllmaße, Kollisionen, Warnungen |
| `editor_state` | Rohdaten zum Wiederladen im Editor (für die KI unwichtig) |

## `components[]`

| Feld | Inhalt |
|---|---|
| `id`, `type`, `type_label`, `label` | Typ: `motherboard`, `gpu`, `psu`, `cooler`, `fan`, `radiator`, `drive35`, `drive25`, `frontio`, `custom`, `keepout` |
| `params` | Parameter aus dem Editor (Formfaktor, Maße, Vorlage …) |
| `transform` | `position` (Mittelpunkt), `rotation_deg` (Euler XYZ) |
| `world.center`, `world.size` | Mittelpunkt und Größe der Hüllbox (lokale Maße) |
| `world.axes.x/y/z` | lokale Achsen in Weltkoordinaten (Spalten der Rotationsmatrix) |
| `world.aabb` | achsparallele Hüllbox in Welt |
| `mounting_holes[]` | `position`, `normal` (von Komponente zur Struktur), `thread`, `role` (`standoff`, `screw`, `bracket_screw`), `clearance_d`, ggf. `standoff_height` |
| `openings[]` | Wandausschnitte: `shape` `rect` (`center`, `normal`, `u`, `width` entlang u, `height` entlang normal×u) oder `circle` (`diameter`). `role`: `io_shield`, `expansion_slots` (+`slots`, `slot_pitch`), `fan`, `psu_rear`, `psu_fan`, `front_io`, `custom` |
| `keepouts[]` | Freiräume (OBB wie `world`): `role`, `hard` (false = nur Warnung). z. B. `gpu_power_connector`, `gpu_intake_air`, `psu_cables` |
| `airflow[]` | `position`, `direction`, `kind` (`intake`, `fan`, `through`) |
| `mass_kg`, `heat_w` | für Lastpfade/Wärme |
| `keepout` | nur bei `type: keepout`: `{hard, purpose}` |
| `custom_holes` | `true`, wenn Nutzer die Löcher manuell gesetzt hat |
| `info` | Zusatzinfos, z. B. `slots` beim Mainboard, `slots_used` bei der GPU |

## `manufacturing.computed`

**3D-Druck (`method: "print"`):** `material`, `heat_deflection_c`, `panel_thickness`, `tray_thickness`,
`frame_profile {shape, size, wall}`, `rib {height, thickness}`,
`fasteners {type, insert_hole_d, insert_depth, boss_outer_d, clearance_hole_m3, standoff_height}`,
`print_settings`, `bed_size`, `oversize_parts[]`, `warnings[]`.

**Blech (`method: "sheet"`):** `material`, `finish`, `panel_thickness` (Seitenwände), `chassis_thickness`,
`tray_thickness`, `frame_profile`, `bend {inner_radius, k_factor, min_flange, min_hole_to_bend, min_hole_d}`,
`fasteners {standoffs, nuts, clearance_hole_m3, press_in_hole_m3, standoff_height}`,
`estimated_sheet_mass_kg`, `warnings[]`.

## `derived`

| Feld | Inhalt |
|---|---|
| `components_aabb` | Hülle aller Komponenten + Freiräume + Tray/Kabelraum |
| `interior_aabb`, `interior_size` | + `clearance_mm` = Innenraum |
| `exterior_aabb`, `exterior_size`, `volume_l` | + Wandstärke + Füße |
| `tray_and_cable_space[]` | Raum hinter dem Mainboard (Standoffs + Tray + Kabel), als OBB |
| `collisions[]` | `severity` (`error`/`warning`), `a`, `b` (IDs), `kind`, `depth_mm` |
| `warnings[]` | Klartext-Hinweise |
| `airflow` | Anzahl Zuluft-/Abluftlüfter (Heuristik: Richtung zur Gehäusemitte = Zuluft) |
