// Lectores de cada tienda. Todo es consulta pública de solo lectura.
import { clasificar } from './clasificar.mjs';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const espera = ms => new Promise(r => setTimeout(r, ms));

async function pedir(url, { json, cuerpo, intentos = 2 } = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, {
        method: cuerpo ? 'POST' : 'GET', signal: AbortSignal.timeout(30000),
        headers: { 'user-agent': UA, 'accept-language': 'es-PE,es;q=0.9', ...(cuerpo && { 'content-type': 'application/json' }) },
        body: cuerpo && JSON.stringify(cuerpo),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return json || cuerpo ? await r.json() : await r.text();
    } catch (e) {
      if (i >= intentos || /HTTP 4/.test(e.message)) throw e;
      await espera(1500);
    }
  }
}
async function enLotes(lista, n, fn) {
  const cola = [...lista.entries()], res = [];
  await Promise.all(Array.from({ length: Math.min(n, cola.length) }, async () => {
    for (let x; (x = cola.shift());) { res[x[0]] = await fn(x[1]); await espera(150); }
  }));
  return res;
}
const leerScript = (html, id) => {
  const m = html.match(new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)</script>`));
  if (!m) throw new Error('la página cambió de formato');
  return JSON.parse(m[1]);
};

// ---- Tiendas VTEX: catálogo + prueba de carrito para el distrito ----
const BUSQUEDAS = ['repelente', 'repelente off', 'repelente deet', 'repelente insectos', 'floresta repelente'];

function vtex(host) {
  return async ({ distrito, vigilados }) => {
    const base = `https://${host}/api`;
    const prods = new Map();
    const agregar = l => { if (!Array.isArray(l)) throw new Error('respuesta inesperada'); for (const p of l) prods.set(p.productId, p); };
    for (const q of BUSQUEDAS) {
      agregar(await pedir(`${base}/catalog_system/pub/products/search?ft=${encodeURIComponent(q)}&_from=0&_to=49`, { json: true }));
      await espera(200);
    }
    // Los ya conocidos que el buscador esconde se consultan por su código.
    const faltan = vigilados.map(v => v.id.split('-')[0]).filter((id, i, a) => !prods.has(id) && a.indexOf(id) === i).slice(0, 40);
    if (faltan.length) agregar(await pedir(`${base}/catalog_system/pub/products/search?${faltan.map(i => `fq=productId:${i}`).join('&')}&_from=0&_to=49`, { json: true }));

    const items = [];
    for (const p of prods.values()) for (const it of p.items ?? []) {
      const nombre = p.productName;
      const c = clasificar({ nombre, marca: p.brand, descripcion: p.description });
      if (!c) continue;
      const v = (it.sellers ?? []).filter(s => s.commertialOffer?.AvailableQuantity > 0 && s.commertialOffer.Price > 0)
        .sort((a, b) => a.commertialOffer.Price - b.commertialOffer.Price);
      const of = v[0]?.commertialOffer ?? it.sellers?.[0]?.commertialOffer;
      items.push({
        id: `${p.productId}-${it.itemId}`, sku: it.itemId, nombre, marca: p.brand, ...c,
        url: `https://${host}/${p.linkText}/p`, imagen: it.images?.[0]?.imageUrl,
        precio: of?.Price || null, cantidad: v[0]?.commertialOffer.AvailableQuantity ?? 0,
        vendedor: v[0]?.sellerName ?? null, vendedores: v.slice(0, 3).map(s => s.sellerId),
        estado: v.length ? 'dudoso' : 'agotado',
      });
    }
    // Catálogo y carrito no siempre coinciden: manda el carrito.
    const zona = await pedir(`${base}/checkout/pub/regions?country=PER&postalCode=${distrito}`, { json: true })
      .then(r => (r?.[0]?.sellers ?? []).map(s => s.id).slice(0, 6), () => []);
    const pruebas = items.filter(i => i.nivel !== 'D' || i.estado === 'dudoso')
      .flatMap(i => [...new Set([...i.vendedores, ...zona])].map(s => ({ i, s })));
    for (let k = 0; k < pruebas.length; k += 40) {
      const lote = pruebas.slice(k, k + 40);
      const r = await pedir(`${base}/checkout/pub/orderForms/simulation?sc=1`, {
        cuerpo: { country: 'PER', postalCode: distrito, items: lote.map(x => ({ id: x.i.sku, quantity: 1, seller: x.s })) },
      }).catch(() => null);
      if (!r) { for (const x of lote) x.i.sinVerificar = true; continue; }
      for (const l of r.items ?? []) {
        const i = lote[l.requestIndex]?.i; if (!i) continue;
        if (l.availability === 'available' && l.sellingPrice > 0) {
          if (i.estado !== 'disponible' || l.sellingPrice / 100 < i.precio) i.precio = l.sellingPrice / 100;
          i.estado = 'disponible';
        } else if (l.availability === 'cannotBeDelivered' && i.estado !== 'disponible') i.estado = 'sin_envio';
      }
      await espera(200);
    }
    return items.map(({ sku, vendedores, ...i }) => i);
  };
}

// ---- Mifarma / Inkafarma: el buscador siempre dice "2"; la verdad está en cada ficha ----
function farmacia(base) {
  const buscarFicha = (o, id) => {
    if (!o || typeof o !== 'object') return null;
    if (o.id === id && 'productStatus' in o) return o;
    for (const v of Object.values(o)) { const r = buscarFicha(v, id); if (r) return r; }
    return null;
  };
  return async ({ vigilados }) => {
    const cand = new Map(vigilados.map(v => [v.id, { id: v.id, nombre: v.nombre, marca: v.marca, slug: v.url.split('/').at(-2) }]));
    let leidas = 0, fallo;
    for (const q of ['repelente', 'repelente off', 'off extra duracion', 'deet', 'repelente extremo', 'repelente spray', 'repelente locion']) {
      try {
        const j = leerScript(await pedir(`${base}/buscador?keyword=${encodeURIComponent(q)}`), 'ng-state');
        const k = Object.keys(j).find(k => k.startsWith('search-landing'));
        for (const r of j[k]?.seed?.carouselPreviewRows ?? []) cand.set(r.id, { id: r.id, nombre: r.name, marca: r.brand, slug: r.slug, presentacion: r.presentations?.[0]?.description });
        leidas++;
      } catch (e) { fallo = e; }
      await espera(200);
    }
    if (!leidas) throw fallo;
    const utiles = [...cand.values()].filter(c => clasificar(c));
    const res = await enLotes(utiles, 3, async c => {
      const url = `${base}/producto/${c.slug}/${c.id}`;
      let f = null;
      // A veces la ficha llega sin datos: se reintenta antes de darla por no leída.
      for (let i = 0; i < 5 && !f; i++) {
        if (i) await espera(700 * i);
        f = await pedir(url).then(h => buscarFicha(leerScript(h, 'ng-state'), c.id)).catch(() => null);
      }
      const nombre = f?.name ?? c.nombre, marca = f?.brand ?? c.marca;
      const cl = clasificar({ nombre, marca, presentacion: f?.presentation ? `${f.presentation} ${c.presentacion ?? ''}` : c.presentacion, descripcion: f ? `${f.shortDescription ?? ''} ${f.longDescription ?? ''}` : '' });
      if (!cl) return null;
      const estado = !f ? 'desconocido' : f.productStatus === 'AVAILABLE' && f.stock > 0 ? 'disponible' : f.productStatus === 'SOLD_OUT' || !f.stock ? 'agotado' : 'dudoso';
      return { id: c.id, nombre: cl.volumen && !/\d ?(ml|gr?)\b/i.test(nombre) ? `${nombre} (${cl.volumen} ml/g)` : nombre, marca, ...cl, url, imagen: f?.imageList?.[0]?.url, precio: f?.price || null, cantidad: f?.stock ?? null, vendedor: null, estado };
    });
    return res.filter(Boolean);
  };
}

// ---- Grupo Falabella (Falabella, Sodimac y Tottus): resultados del buscador ----
function falabella(host, ruta) {
  return async () => {
    const m = new Map(); let leidas = 0, fallo;
    for (const q of ['repelente insectos', 'repelente deet', 'repelente off extra duracion']) {
      try {
        const p = leerScript(await pedir(`https://${host}/${ruta}/search?Ntt=${encodeURIComponent(q)}`), '__NEXT_DATA__').props?.pageProps;
        for (const r of p?.results ?? []) {
          const c = clasificar({ nombre: r.displayName, marca: r.brand });
          if (!c) continue;
          const precios = (r.prices ?? []).filter(x => !x.crossed && x.type !== 'cmrPrice').map(x => Number(String(x.price?.[0]).replace(/,/g, ''))).filter(Boolean);
          m.set(r.productId, { id: r.productId, nombre: r.displayName, marca: r.brand, ...c, url: r.url, imagen: r.mediaUrls?.[0], precio: precios.length ? Math.min(...precios) : null, cantidad: null, vendedor: r.sellerName ?? null, estado: 'disponible' });
        }
        leidas++;
      } catch (e) { fallo = e; }
      await espera(400);
    }
    if (!leidas) throw fallo;
    return [...m.values()];
  };
}

async function vivanda() {
  const h = await pedir('https://www.vivanda.com.pe/repelente');
  const listas = [...h.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => { try { return JSON.parse(m[1]); } catch { return null; } });
  const l = listas.find(x => x?.['@type'] === 'ItemList');
  if (!l) throw new Error('la página cambió de formato');
  const items = (l.itemListElement ?? []).map(({ item: p }) => {
    const c = clasificar({ nombre: p.name, marca: p.brand?.name });
    return c && { id: String(p.sku), nombre: p.name, marca: p.brand?.name, ...c, url: p.url, imagen: p.image?.[0], precio: Number(p.offers?.price) || null, cantidad: null, vendedor: null, estado: /InStock/.test(p.offers?.availability) ? 'disponible' : 'agotado' };
  }).filter(Boolean);
  // El campo "availability" de sus fichas no es fiable; las unidades sí.
  for (const i of items) {
    const u = (await pedir(i.url).catch(() => '')).match(/availableUnits\\?":(\d+)/);
    if (u) { i.cantidad = Number(u[1]); i.estado = i.cantidad > 0 ? 'disponible' : 'agotado'; }
  }
  return items;
}

export const TIENDAS = {
  metro: { nombre: 'Metro', leer: vtex('www.metro.pe') },
  wong: { nombre: 'Wong', leer: vtex('www.wong.pe') },
  plazavea: { nombre: 'Plaza Vea', leer: vtex('www.plazavea.com.pe') },
  promart: { nombre: 'Promart', leer: vtex('www.promart.pe') },
  oechsle: { nombre: 'Oechsle', leer: vtex('www.oechsle.pe') },
  makro: { nombre: 'Makro', leer: vtex('www.makro.plazavea.com.pe') },
  universal: { nombre: 'Farmacia Universal', leer: vtex('www.farmaciauniversal.com') },
  mifarma: { nombre: 'Mifarma', leer: farmacia('https://www.mifarma.com.pe') },
  inkafarma: { nombre: 'Inkafarma', leer: farmacia('https://inkafarma.pe') },
  vivanda: { nombre: 'Vivanda', leer: vivanda },
  falabella: { nombre: 'Falabella', leer: falabella('www.falabella.com.pe', 'falabella-pe') },
  sodimac: { nombre: 'Sodimac', leer: falabella('sodimac.falabella.com.pe', 'sodimac-pe') },
  tottus: { nombre: 'Tottus', leer: falabella('tottus.falabella.com.pe', 'tottus-pe') },
};
