// Revisión de tiendas, avisos y resumen: lo comparten el monitor local y el de GitHub.
import { TIENDAS } from './tiendas.mjs';
import { comparar, avisable } from './motor.mjs';
import { DISTRITOS } from './distritos.mjs';

/** Lee todas las tiendas, actualiza `estado` y devuelve los eventos nuevos. */
export async function revisarTiendas(estado, cfg) {
  const nuevos = [];
  await Promise.all(Object.entries(TIENDAS).map(async ([id, t]) => {
    const antes = estado.tiendas[id] ?? {};
    try {
      const vigilados = Object.values(estado.productos).filter(p => p.tienda === id && p.nivel !== 'D');
      const lectura = await t.leer({ distrito: cfg.distrito, vigilados });
      const ahora = Date.now();
      nuevos.push(...comparar(estado.productos, id, lectura, ahora, cfg));
      estado.tiendas[id] = { ok: true, ultima: ahora, productos: lectura.length };
    } catch (e) {
      // Se mantiene lo anterior: que falle una tienda no significa que se agotó.
      estado.tiendas[id] = { ...antes, ok: false, error: e.name === 'TimeoutError' ? 'no respondió a tiempo' : e.message, fallo: Date.now() };
    }
  }));
  estado.ultima = Date.now(); estado.revisiones++;
  return nuevos;
}
/** Aviso para los eventos que lo merecen, o null. */
export function mensaje(nuevos, cfg) {
  const av = nuevos.filter(e => avisable(e, cfg)).sort((a, b) => a.nivel.localeCompare(b.nivel) || (a.precio ?? 999) - (b.precio ?? 999));
  if (!av.length) return null;
  const linea = e => `${TIENDAS[e.tienda].nombre}: ${e.nombre}${e.precio ? ` a S/ ${e.precio.toFixed(2)}` : ''}${e.estado === 'sin_envio' ? ' (revisa envío o recojo)' : ''}`;
  return { titulo: av[0].nivel === 'A' ? '¡Hay OFF! Extra Duración 177 ml!' : `Hay repelente con stock${av.length > 1 ? ` (${av.length})` : ''}`, texto: av.slice(0, 3).map(linea).join('\n'), url: av[0].url, cuantos: av.length };
}
export async function avisoCelular(tema, titulo, texto, url) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch('https://ntfy.sh/', { method: 'POST', body: JSON.stringify({ topic: tema, title: titulo, message: texto, ...(url && { click: url }), priority: 5, tags: ['mosquito'] }), signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return true;
    } catch (e) {
      if (i >= 3) { console.error('No se pudo avisar al celular:', e.message); return false; }
      await new Promise(r => setTimeout(r, 3000 * i));
    }
  }
}
export const resumen = (estado, eventos, cfg) => ({
  ultima: estado.ultima, minutos: cfg.minutos, distrito: cfg.distrito, distritos: DISTRITOS, revisiones: estado.revisiones,
  tiendas: Object.entries(TIENDAS).map(([id, t]) => ({ id, nombre: t.nombre, ...estado.tiendas[id] })),
  productos: Object.values(estado.productos),
  eventos: eventos.slice(-80).reverse(),
  horas: eventos.reduce((h, e) => { if (e.nivel !== 'D' && (e.tipo === 'aparecio' || e.tipo === 'subio')) h[Number(new Date(e.fecha).toLocaleString('en-US', { timeZone: 'America/Lima', hour: 'numeric', hourCycle: 'h23' }))]++; return h; }, Array(24).fill(0)),
});
export const malas = estado => Object.entries(estado.tiendas).filter(([, t]) => !t.ok).map(([k, t]) => `${k} (${t.error})`);
