import { defaultParams, applyPreset } from './library.js';
import { defaultManufacturing } from './manufacturing.js';

export function defaultSettings() {
  return {
    name: 'Mein PC-Gehäuse',
    style: 'hybrid',
    clearance: 10,
    cableSpace: 25,
    sideWindow: true,
    windowSide: 'links (-X)',
    feetHeight: 15,
    dustFilters: true,
    ventilation: 'Mesh-Front, Lochraster oben',
    notes: '',
    manufacturing: defaultManufacturing(),
  };
}

let counter = 0;
export function makeComp(type, label, params = {}, position = [0, 0, 0], rotation = [0, 0, 0]) {
  const comp = {
    id: `${type}-${++counter}-${Math.random().toString(36).slice(2, 6)}`,
    type, label,
    params: { ...defaultParams(type), ...params },
    position, rotation,
  };
  applyPreset(comp);
  return comp;
}

export function exampleAtx() {
  counter = 0;
  const settings = defaultSettings();
  settings.name = 'ATX-Tower Luftkühlung';
  return {
    settings,
    components: [
      makeComp('motherboard', 'Mainboard', { formFactor: 'ATX' }, [0, 0, 258.5]),
      makeComp('psu', 'Netzteil', { formFactor: 'ATX', depth: 160, fanSide: 'unten' }, [-40, 42, 43]),
      makeComp('gpu', 'Grafikkarte', { preset: 'Benutzerdefiniert', length: 300, height: 125, thickness: 55 }, [-68.3, -28, 215]),
      makeComp('cooler', 'CPU-Kühler', { preset: 'Tower-Kühler 158 mm' }, [-86.8, 25, 336]),
      makeComp('fan', 'Hecklüfter', { size: '120', mountSide: 'hinten (+Y)', airflow: 'nach +Y' }, [-110, 109.5, 336]),
      makeComp('fan', 'Frontlüfter oben', { size: '140', mountSide: 'vorne (-Y)', airflow: 'nach +Y' }, [-60, -210.5, 300]),
      makeComp('fan', 'Frontlüfter unten', { size: '140', mountSide: 'vorne (-Y)', airflow: 'nach +Y' }, [-60, -210.5, 150]),
      makeComp('drive25', 'SSD', {}, [-40, -140, 3.5]),
      makeComp('frontio', 'Front-I/O', {}, [-60, -210.5, 400]),
    ],
  };
}

export function exampleItx() {
  counter = 0;
  const settings = defaultSettings();
  settings.name = 'Mini-ITX SFF';
  settings.style = 'panels';
  settings.clearance = 6;
  settings.cableSpace = 15;
  settings.feetHeight = 8;
  return {
    settings,
    components: [
      makeComp('motherboard', 'Mainboard', { formFactor: 'Mini-ITX' }, [0, 0, 140]),
      makeComp('gpu', 'Grafikkarte', { preset: 'RTX 4070 Founders (244×112×40)' }, [-61.8, -37, 57.5]),
      makeComp('cooler', 'CPU-Kühler', { preset: 'Low-Profile 47 mm' }, [-31.3, -10, 150]),
      makeComp('psu', 'Netzteil', { formFactor: 'SFX', depth: 100, fanSide: 'oben' }, [-40, 35, 266.75]),
      makeComp('fan', 'Hecklüfter', { size: '92', mountSide: 'hinten (+Y)', airflow: 'nach +Y' }, [-95, 72.5, 150]),
      makeComp('fan', 'Frontlüfter', { size: '120', mountSide: 'vorne (-Y)', airflow: 'nach +Y' }, [-60, -176.5, 120]),
    ],
  };
}
