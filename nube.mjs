// Una sola revisión para GitHub Actions: node nube.mjs <carpeta del sitio>
// La carpeta guarda la memoria entre revisiones y es también la web publicada.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { revisarTiendas, mensaje, avisoCelular, resumen, malas } from './lib/revision.mjs';

const sitio = process.argv[2] ?? 'sitio', tema = process.env.NTFY_TEMA;
const leer = async (f, def) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return def; throw e; } };
await mkdir(sitio, { recursive: true });
const cfg = await leer(new URL('config.json', import.meta.url));
const { estado, eventos } = await leer(join(sitio, 'memoria.json'), { estado: { productos: {}, tiendas: {}, revisiones: 0, ultima: null }, eventos: [] });

const nuevos = await revisarTiendas(estado, cfg);
const fallos = malas(estado);
console.log(`${nuevos.length} cambios. Sin respuesta: ${fallos.join(', ') || 'ninguna'}`);
for (const [k, t] of Object.entries(estado.tiendas)) if (t.ok) console.log(`  ${k}: ${t.productos} productos`);
if (fallos.length === Object.keys(estado.tiendas).length) { console.error('No respondió ninguna tienda; no se publica nada.'); process.exit(1); }

const m = mensaje(nuevos, cfg);
if (!tema) console.log('::warning::Falta el secreto NTFY_TEMA: no se envían avisos al celular.');
else {
  if (process.env.PROBAR === 'true') console.log('Aviso de prueba enviado:', await avisoCelular(tema, 'Aviso de prueba desde GitHub', 'El monitor ya funciona sin tu laptop.'));
  if (m) console.log(`Aviso de ${m.cuantos} producto(s) enviado:`, await avisoCelular(tema, m.titulo, m.texto, m.url));
}
eventos.push(...nuevos);
const memoria = { estado, eventos: eventos.slice(-3000) };
await writeFile(join(sitio, 'memoria.json'), JSON.stringify(memoria));
await writeFile(join(sitio, 'estado.json'), JSON.stringify(resumen(estado, memoria.eventos, cfg)));
const html = await readFile(new URL('public/index.html', import.meta.url), 'utf8');
await writeFile(join(sitio, 'index.html'), html.replace('<html lang="es-PE">', '<html lang="es-PE" data-web>').replace('<title>', '<meta name="robots" content="noindex">\n<title>'));
await writeFile(join(sitio, '.nojekyll'), '');
