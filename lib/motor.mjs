// Compara cada lectura con la anterior y genera eventos.
import { esCaro } from './clasificar.mjs';
export const HAY = new Set(['disponible', 'sin_envio']);

/** Aplica la lectura de una tienda sobre `productos` y devuelve los eventos nuevos. */
export function comparar(productos, tienda, lectura, ahora, cfg) {
  const eventos = [], vistos = new Set();
  const evento = (tipo, p, extra) => eventos.push({ fecha: ahora, tipo, clave: p.clave, tienda, nombre: p.nombre, nivel: p.nivel, precio: p.precio, cantidad: p.cantidad, caro: p.caro, url: p.url, estado: p.estado, ...extra });
  for (const n of lectura) {
    const clave = `${tienda}|${n.id}`; vistos.add(clave);
    const a = productos[clave];
    // Si no se pudo leer, se conserva lo último sabido: un fallo no es "agotado".
    if (n.estado === 'desconocido' || (n.sinVerificar && a)) {
      if (a) a.sinLeer = true;
      else productos[clave] = { ...n, clave, tienda, caro: false, primeraVez: ahora, desde: ahora, visto: ahora, ausencias: 0 };
      continue;
    }
    const p = productos[clave] = { ...n, clave, tienda, caro: esCaro(n.precio, n.volumen, cfg), primeraVez: a?.primeraVez ?? ahora, desde: a?.estado === n.estado ? a.desde : ahora, ultimaVezConStock: HAY.has(n.estado) ? ahora : a?.ultimaVezConStock ?? null, visto: ahora, ausencias: 0 };
    const habia = a && HAY.has(a.estado), hay = HAY.has(p.estado);
    if (hay && !habia) evento(a ? 'aparecio' : 'encontrado', p);
    else if (!hay && habia) evento('agotado', p);
    else if (hay && a.cantidad != null && p.cantidad != null && p.cantidad >= a.cantidad + 5 && p.cantidad > a.cantidad * 1.3) evento('subio', p, { antes: a.cantidad });
    if (hay && habia && a.precio && p.precio && p.precio <= a.precio * 0.9) evento('bajo_precio', p, { antes: a.precio });
  }
  // Un producto ausente dos veces seguidas del buscador se da por agotado.
  for (const p of Object.values(productos)) {
    if (p.tienda !== tienda || vistos.has(p.clave)) continue;
    p.ausencias = (p.ausencias ?? 0) + 1;
    if (p.ausencias >= 2 && p.estado !== 'agotado') {
      const habia = HAY.has(p.estado);
      p.estado = 'agotado'; p.desde = ahora; p.cantidad = 0;
      if (habia) evento('agotado', p);
    }
  }
  return eventos;
}
export const avisable = (e, cfg) => ['aparecio', 'encontrado'].includes(e.tipo) && cfg.avisarNiveles.includes(e.nivel) && !e.caro;
