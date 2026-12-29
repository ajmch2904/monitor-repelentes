// Decide si un producto sirve como reemplazo del OFF! Extra Duración 177 ml
// (DEET 25 %; el envase declara "hasta 7 horas").
export const quitarTildes = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const sinHtml = s => String(s ?? '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// Cosas que salen al buscar "repelente" pero no se aplican en la piel.
const EXCLUIR = /insecticid|mata ?(cucarach|mosc|mosquit|zancud|hormig|todo)|\bplop\b|espanta ?(todo|zancud|pajar)|\braid\b|sapolio|baygon|ultrason|electr[io]|enchuf|pastilla|espiral|pulsera|parche|collar|pipeta|lampara|linterna|\bled\b|foco|luminaria|raqueta|insectocutor|trampa|ventilador|thermacell|recargable|solar\b|radarcan|vela|cortina|malla|perro|gato|mascota|pet care|pipi|animales|aves|pajaro|raton|ratas|cucaracha|plaga|planta|jardin|reddas|kelp|potasico|colchon|almohada|al agua|de agua|polvo|parabrisas|simoniz|rain-x|shampoo|champu|repuesto|aparato|murcielag|moscas|roedor|educador|brazalete|luminoso|tendencia 20|para mesa|cuero|hidro+repel/;

// Datos de fichas de Inkafarma, títulos de tiendas y la guía de América TV.
// Solo se usan si la propia tienda no publica la concentración.
const CONOCIDOS = [
  [/off.*(extra ?duracion)/, { deet: 25, horas: 8 }],
  [/^(?=.*\boff\b)(?=.*family)(?=.*(aerosol|170))/, { deet: 15, horas: 6 }],
  [/off.*family.*crema|crema.*off.*family/, { deet: 7.5, horas: 2 }],
  [/floresta.*extremo/, { deet: 15, horas: 5 }],
  [/floresta.*familiar/, { deet: 7.5, horas: 2 }],
  [/bubble.*familiar/, { deet: 7.5, horas: 2 }],
  [/vais.*extreme/, { deet: 25, horas: 8 }],
];

const num = s => Number(String(s).replace(',', '.'));

export function leerDeet(texto) {
  const t = quitarTildes(texto);
  const m = t.match(/(?:deet|diethyl ?toluamida?|dietil[a-z -]*toluamida)[^0-9a-z]{0,4}(?:al |de |: ?)?(\d{1,2}(?:[.,]\d+)?)(?![\d.,]*\d)(?! ?(?:ml|gr?|h|und?)\b)/)
    ?? t.match(/(?<![\d.,])(\d{1,2}(?:[.,]\d+)?) ?% ?(?:[a-z]+ )?(?:deet|diethyl ?toluamida?)/);
  if (!m) return null;
  const v = num(m[1]);
  return v >= 4 && v <= 50 ? v : null; // "DEET 75 %" suele ser una errata de 7.5 %
}
export function leerIcaridina(texto) {
  const t = quitarTildes(texto);
  const m = t.match(/(?:icaridina?|picaridina?)[^0-9a-z]{0,4}(?:al |de )?(\d{1,2}(?:[.,]\d+)?) ?%/) ?? t.match(/(\d{1,2}(?:[.,]\d+)?) ?% (?:de )?(?:icaridina?|picaridina?)/);
  return m ? num(m[1]) : null;
}
export function leerHoras(texto) {
  const t = quitarTildes(texto);
  const v = [...t.matchAll(/(\d{1,2}) ?(?:hrs?|horas?)\b[^.]{0,25}(?:protec|contra)|(?:protec\w*|repele)[^.]{0,30}?(\d{1,2}) ?(?:hrs?|horas?)\b/g)].map(m => Number(m[1] ?? m[2])).filter(h => h > 0 && h <= 14);
  return v.length ? Math.max(...v) : null;
}
export function leerVolumen(texto) {
  const t = quitarTildes(texto);
  const m = t.match(/(\d+(?:[.,]\d+)?) ?(ml|grs?|g|lt?|oz)\b/);
  if (!m) return null;
  let v = num(m[1]);
  if (m[2][0] === 'l') v *= 1000;
  if (m[2] === 'oz') v *= 29.57;
  const p = t.match(/(?:pack ?(?:de )?x? ?|\bx ?)(\d{1,2})\b(?! ?(?:ml|gr?|lt?|cm)\b)|(\d{1,2}) ?(?:und?|unidades|sachets?)\b/);
  const n = p ? Number(p[1] ?? p[2]) : 1;
  return Math.round(v * (n > 0 && n <= 40 ? n : 1));
}

/** Devuelve null si no es un repelente para la piel. */
export function clasificar({ nombre, marca = '', descripcion = '', presentacion = '' }) {
  const n = quitarTildes(nombre), completo = `${n} ${quitarTildes(marca)}`;
  if (!/\brepel|\bdeet\b/.test(n) || EXCLUIR.test(completo)) return null;
  const desc = sinHtml(descripcion);
  let deet = leerDeet(n) ?? leerDeet(desc);
  const icaridina = leerIcaridina(n) ?? leerIcaridina(desc);
  let horas = leerHoras(desc), fuente = deet || icaridina ? 'tienda' : null;
  const sabido = icaridina ? null : CONOCIDOS.find(([re]) => re.test(completo) || re.test(`${quitarTildes(marca)} ${n}`))?.[1];
  if (sabido) {
    if (!deet) { deet = sabido.deet; fuente = 'referencia'; }
    horas ??= sabido.horas;
  }
  const volumen = leerVolumen(nombre) ?? leerVolumen(presentacion);
  const esOff = /\boff\b/.test(completo);
  let nivel = 'D';
  if (esOff && /extra ?duracion/.test(n) && volumen === 177) nivel = 'A';
  else if (deet >= 20 || icaridina >= 20) nivel = 'B';
  else if (deet >= 15 || icaridina >= 10) nivel = 'C';
  return { nivel, deet, icaridina, horas, volumen, fuente };
}

export function esCaro(precio, volumen, cfg) {
  if (!precio) return false;
  return volumen ? precio / volumen * 100 > cfg.precioMaxPor100ml : precio > cfg.precioMaxSinVolumen;
}
