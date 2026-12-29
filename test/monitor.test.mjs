import test from 'node:test';
import assert from 'node:assert/strict';
import { clasificar, leerVolumen, leerDeet, esCaro } from '../lib/clasificar.mjs';
import { comparar, avisable } from '../lib/motor.mjs';
const cfg = { avisarNiveles: ['A', 'B', 'C'], precioMaxPor100ml: 25, precioMaxSinVolumen: 45 };
const niv = (nombre, marca, descripcion, presentacion) => clasificar({ nombre, marca, descripcion, presentacion })?.nivel ?? null;

test('reconoce el producto exacto en cada tienda', () => {
  assert.equal(niv('Repelente de Insectos en Aerosol OFF! Extra Duración 177ml', 'Off'), 'A');
  assert.equal(niv('Repelente extra duración líquido Spray 177ml OFF', 'OFF'), 'A');
  assert.equal(niv('Repelente Líquido de Insectos con Atomizador OFF! Extra Duración', "JOHNSON'S", '8hrs de protección. Deet 25%.', 'FRASCO 177 ML'), 'A');
});
test('OFF Family 177 ml no se confunde con Extra Duración', () => assert.equal(niv('Repelente en Spray de Insectos OFF Family Frasco 177ml', 'OFF'), 'D'));
test('equivalentes, alternativas y baja concentración', () => {
  assert.equal(niv('Repelente en Crema OFF Extra Duración Frasco 200g', 'OFF'), 'B');
  assert.equal(niv('Repellwork 20% DEET Loción Repelente en Spray - Frasco 100 ml', 'Siegfried'), 'B');
  assert.equal(niv('Loción Repelente Palmera Deet 18%', 'PALMERA'), 'C');
  assert.equal(niv('REPELENTE SPRAY 15 % DEET EXTREME 120 ML', 'FLORESTA'), 'C');
  assert.equal(niv('Repelente de Insectos BUBBLE Familiar FCO 120 ML DEET 7.5', 'BUBBLE'), 'D');
  assert.equal(niv('REPELENTE FAMILIAR X2 UND ECO REPELT DEET 75% X1 LT', 'COOPER'), 'D');
});
test('descarta lo que no va en la piel', () => {
  for (const [n, m] of [['Insecticidas Plop Essentials Espanta Todo 500ml', 'PLOP'], ['Repelente Gatillo Essential para Mosquito 500ml', 'PLOP'], ['Repelente en pastilla Raid', 'Raid'], ['Repelente De Mosquitos Pulsera LED', ''], ['Protector de Colchón Krea Premium Repelente Queen', 'Krea'], ['Spray Natural Disane Pet Care Repelente de insectos', ''], ['Repelente Ultrasónico Para Mosquitos', ''], ['Crema Hidrorrepelente para Cueros y Pieles', 'Sonax'], ['Licencia Office 2021', '']]) assert.equal(niv(n, m), null, n);
});
test('lee volumen, packs y DEET', () => {
  assert.equal(leerVolumen('BUBBLE Familiar FCO 120 ML PACK X 3'), 360);
  assert.equal(leerVolumen('Crema 120g 2 UND'), 240);
  assert.equal(leerVolumen('Loción x 60 ml'), 60);
  assert.equal(leerDeet('Contiene Diethyl Toluamida (25%)'), 25);
  assert.equal(leerDeet('Repelente Deet 120ml'), null);
  assert.equal(leerDeet('Repelente DEET 7.5 X 1 L'), 7.5);
  assert.equal(leerDeet('Crema 7.5% Repelt Deet 120g'), 7.5);
  assert.equal(leerDeet('Floresta Repelente Extremo Crema Deet 15'), 15);
});
test('marca precios inflados', () => { assert.equal(esCaro(23.5, 177, cfg), false); assert.equal(esCaro(89, 177, cfg), true); });

const P = (estado, extra = {}) => ({ id: '1', nombre: 'OFF', nivel: 'A', volumen: 177, precio: 24, cantidad: 10, url: 'https://x', estado, ...extra });
test('avisa al reaparecer, y solo una vez', () => {
  const db = {};
  assert.deepEqual(comparar(db, 't', [P('agotado')], 1, cfg), []);
  const e = comparar(db, 't', [P('disponible')], 2, cfg);
  assert.equal(e[0].tipo, 'aparecio'); assert.ok(avisable(e[0], cfg));
  assert.deepEqual(comparar(db, 't', [P('disponible')], 3, cfg), []);
  assert.equal(comparar(db, 't', [P('agotado')], 4, cfg)[0].tipo, 'agotado');
});
test('un fallo de lectura no cuenta como agotado ni repite el aviso', () => {
  const db = {}; comparar(db, 't', [P('disponible')], 1, cfg);
  assert.deepEqual(comparar(db, 't', [P('desconocido')], 2, cfg), []);
  assert.equal(db['t|1'].estado, 'disponible');
  assert.deepEqual(comparar(db, 't', [P('dudoso', { sinVerificar: true })], 3, cfg), []);
  assert.deepEqual(comparar(db, 't', [P('disponible')], 4, cfg), []);
});
test('hacen falta dos ausencias para darlo por agotado', () => {
  const db = {}; comparar(db, 't', [P('disponible')], 1, cfg);
  assert.deepEqual(comparar(db, 't', [], 2, cfg), []);
  assert.equal(comparar(db, 't', [], 3, cfg)[0].tipo, 'agotado');
});
test('registra aumentos de stock y no avisa si está caro', () => {
  const db = {}; comparar(db, 't', [P('disponible')], 1, cfg);
  assert.equal(comparar(db, 't', [P('disponible', { cantidad: 40 })], 2, cfg)[0].tipo, 'subio');
  const e = comparar({}, 't', [P('disponible', { precio: 99 })], 1, cfg);
  assert.equal(avisable(e[0], cfg), false);
});
