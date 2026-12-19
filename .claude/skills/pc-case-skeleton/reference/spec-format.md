# pc-case-spec v2: Formatbeschreibung

Eine Datei = ein Gehäuseprojekt (`*.pccase.json`), erzeugt vom Editor (`src/spec.js`).
JSON-Schema: `schema/pc-case-spec.schema.json` im Repo. Längen in **mm**, Winkel in **Grad**,
Massen in **kg**, Leistung in **W**, Luft in **CFM**.

## Koordinatensystem
- X: Breite, links → rechts (von vorne gesehen) · Y: Tiefe, vorne → hinten (Front = kleines y) · Z: Höhe
- rechtshändig, Szenenboden bei z = 0

## Oberste Ebene

| Feld | Inhalt |
|---|---|
| `$schema`, `format`, `version` | Schema-Pfad, `"pc-case-spec"`, `2` |
| `units`, `coordinate_system`, `conventions` | Beschreibungen |
| `case` | Gehäusewünsche (siehe unten) |
| `manufacturing.input` / `.computed` | Auswahl im Editor / **berechnete Werte** |
| `variants[]` | Alternativen mit gleichen Komponenten (siehe unten) |
| `components[]` | platzierte Komponenten |
| `derived` | Hüllmaße, Kollisionen, Analysen |
| `editor_state` | Rohdaten zum Wiederladen im Editor (`settings`, `components`, `variants`) |

## `case`

| Feld | Inhalt |
|---|---|
| `name`, `notes` | Projektname, Freitext-Wünsche an die KI |
| `style` | `hybrid` (Rahmen + Platten), `frame` (offen), `panels` (tragende Platten), `profile` (Alu-Nutprofil) |
| `orientation` | `tower`, `desktop`, `sandwich`, `bench` |
| `goal` | `ausgewogen`, `kompakt`, `wenig Material`, `leise`, `druckfreundlich`, `stabil` |
| `clearance_mm`, `cable_space_mm` | Abstand Komponenten → Wand, Kabelraum hinter dem Tray |
| `side_window`, `window_side`, `feet_height_mm`, `dust_filters`, `ventilation` | Ausstattung |
| `fixing` | Seitenteile: `Schrauben`, `Rändelschrauben`, `Magnete`, `Rastnasen` |
| `design` | `corner_radius`, `chamfer`, `pattern` (`hex`, `round`, `slots`, `voronoi`, `none`); bei Blech 0/0/`round` |
| `profile` | nur `style: profile`: `size` (`2020`/`1515`/`3030`), `slot`, `nut`, `screw`, `price_per_m`, `mass_per_m` |
| `target` | nur wenn aktiv: `maxWidth`, `maxDepth`, `maxHeight`, `maxVolume` (Zielmaße) |

## `components[]`

| Feld | Inhalt |
|---|---|
| `id`, `type`, `type_label`, `label` | Typen: `motherboard`, `gpu`, `psu`, `cooler`, `fan`, `radiator`, `drive35`, `drive25`, `bay525`, `hotswap`, `gpumount`, `display`, `ledstrip`, `fanhub`, `frontio`, `handle`, `caster`, `custom`, `keepout` |
| `params` | Editor-Parameter (Formfaktor, Maße, Vorlage, `mount` …) |
| `group` | Gruppen-ID, falls gruppiert |
| `attached_to` | nur GPU: Steckplatz `{id, type, slot}`; `type: motherboard` = PCIe-Slot `slot` (1 = oberster, an der CPU), `type: gpumount` = auf der Riser-Halterung (deren Slotblech-Löcher tragen die Karte, die eigenen Slotblech-Löcher der GPU werden dann nicht angebunden) |
| `external` | `true` für Teile außen am Gehäuse (Griff, Rolle); nicht im Innenraum |
| `mount_method` | `Schrauben`, `Gummi-entkoppelt`, `Schiene`, `Klemme`, `Klett` |
| `transform` | `position` (Mittelpunkt), `rotation_deg` (Euler XYZ) |
| `world` | `center`, `size`, `axes.x/y/z` (lokale Achsen in Welt), `aabb` |
| `mounting_holes[]` | `position`, `normal` (Komponente → Struktur), `thread`, `role` (`standoff`, `screw`, `bracket_screw`), `clearance_d`, ggf. `standoff_height` |
| `openings[]` | `shape` `rect` (`center`, `normal`, `u`, `width` entlang u, `height` entlang normal×u) oder `circle` (`diameter`); `role`: `io_shield`, `expansion_slots` (+`slots`, `slot_pitch`), `fan`, `psu_rear`, `psu_fan`, `front_io`, `display`, … |
| `keepouts[]` | Freiräume als OBB: `role`, `hard` |
| `airflow[]` | `position`, `direction`, `kind` (`intake`, `fan`, `through`), ggf. `cfm` |
| `ports[]` | Anschlüsse für Kabelwege: `kind` (`atx24`, `eps8`, `pcie8`, `hpwr`, `sata_power`, `sata_data`, `fan4`, `argb`, `usb3_front`, `usbc_front`, `audio_front`, `panel`, `usb2`, `video`, `riser`), `label`, `dir` (`out` Quelle / `in` Ziel), `position` |
| `mass_kg`, `heat_w`, `info`, `custom_holes`, `keepout` | wie v1 |

## `manufacturing.computed`

**3D-Druck (`print`):** `material`, `density_g_cm3`, `price_per_kg`, `heat_deflection_c`, `panel_thickness`,
`tray_thickness`, `frame_profile {shape, size, wall}`, `rib {height, thickness}`,
`fasteners {type, insert_hole_d, insert_depth, boss_outer_d, clearance_hole_m3, standoff_height}`,
`print_settings {nozzle, layer_height, perimeters, infill, …}`, `printer`, `bed_size [x, y, z]`,
`split {enabled, joint: "dovetail", clearance}`, `oversize_parts[]`, `warnings[]`.

**Blech (`sheet`):** `material`, `material_key`, `finish`, `density_g_cm3`, `panel_thickness` (Seitenteile),
`chassis_thickness`, `tray_thickness`, `frame_profile`, `bend {inner_radius, k_factor, min_flange, flange_length, min_hole_to_bend, min_hole_d}`,
`fasteners`, `estimated_sheet_mass_kg`, `cost_estimate_eur {material, cutting, bending, setup, total}`.

**Mischbau (`mixed`):** Blech-Felder wie oben plus `printed` (vollständiger Druck-Block) und
`printed_parts[]` (z. B. `wall_front`, `wall_top`, `wall_left`, `wall_right`), `joint_note`.

## `variants[]`

`{id, name, case_overrides {style, design, fixing, profile}, manufacturing {input, computed}, summary {exterior_size, volume_l, material_estimate}}`.
Achtung: `case_overrides.design` nutzt die Editor-Schlüssel (`cornerRadius`, `chamfer`, `pattern`); das Skript übersetzt sie.

## `derived`

| Feld | Inhalt |
|---|---|
| `components_aabb`, `interior_aabb`, `interior_size` | Hülle aller Innenteile, Freiräume, Tray/Kabelraum, Schraublöcher; + `clearance_mm` |
| `snapped_walls[]` | Wände, die bündig an angeschraubte Komponenten gezogen wurden (`axis`, `sign`, `component`) |
| `exterior_aabb`, `exterior_size`, `volume_l` | + Wandaufbau + Füße (entfallen bei Rollen) |
| `total_component_mass_kg`, `total_heat_w` | Summen |
| `airflow` | Zu-/Abluft-Zählung |
| `thermal` | `intake_cfm`, `exhaust_cfm`, `heat_inside_w`, `delta_t_k`, `rating`, `pressure` |
| `cables` | `cables[]` (`kind`, `from`/`to` + Labels, `length_mm`, `standard_mm`, `ok`, `path`), `missing[]`, `cable_plane` |
| `stability` | `center_of_mass`, `total_mass_kg`, `shell_mass_kg`, `tip_angle_deg`, `weakest_direction`, `ok` |
| `material_estimate` | Druck `{grams, cost_eur, filament_m}` bzw. Blech `{kg, cost_eur}` (Editor-Schätzung, das Skript rechnet genauer) |
| `tray_and_cable_space[]` | Raum hinter dem Mainboard als OBB |
| `collisions[]` | `severity`, `a`, `b`, `kind`, `depth_mm` |
| `checks[]` | Kompatibilitätsregeln: `severity`, `rule`, `text`, `ids` |
| `target` | nur bei Zielmaßen: `max_size`, `max_volume_l`, `ok` |
| `warnings[]` | Klartext-Hinweise |
