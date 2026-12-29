// Monitor de repelentes: revisa las tiendas, avisa y sirve el panel en http://localhost:3177
import http from 'node:http';
import { readFile, writeFile, rename, appendFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { revisarTiendas, mensaje, avisoCelular, resumen, malas } from './lib/revision.mjs';
import { DISTRITOS } from './lib/distritos.mjs';

const ruta = f => new URL(f, import.meta.url);
const leerJson = async (f, def) => { try { return JSON.parse(await readFile(ruta(f), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return def; throw e; } };
const guardarJson = async (f, d) => { await writeFile(ruta(f + '.tmp'), JSON.stringify(d, null, 1)); await rename(ruta(f + '.tmp'), ruta(f)); };

await mkdir(ruta('datos/'), { recursive: true });
const cfg = await leerJson('config.json');
cfg.ntfyTema = (await leerJson('privado.json', {})).ntfyTema || ''; // nunca se publica
cfg.minutos = Math.max(5, Number(cfg.minutos) || 15); // no saturar a las tiendas
if (process.env.PUERTO) cfg.puerto = Number(process.env.PUERTO);
const estado = await leerJson('datos/estado.json', { productos: {}, tiendas: {}, revisiones: 0, ultima: null });
const eventos = (await readFile(ruta('datos/eventos.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
let revisando = false, repetir = false, proxima = Date.now();

const PS = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml($env:AVISO_XML)
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($x))`;
const xml = s => String(s).replace(/[\u0000-\u001f]/g, ' ').replace(/[<>&"']/g, c => `&#${c.charCodeAt(0)};`);

function avisoWindows(titulo, texto, url) {
  if (process.platform !== 'win32') return Promise.resolve(false);
  const XML = `<toast activationType="protocol" launch="${xml(url)}" duration="long"><visual><binding template="ToastGeneric"><text>${xml(titulo)}</text><text>${xml(texto)}</text></binding></visual><audio src="ms-winsoundevent:Notification.Reminder"/></toast>`;
  return new Promise(ok => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { env: { ...process.env, AVISO_XML: XML }, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', d => { err += d; });
    p.on('error', () => ok(false));
    p.on('close', c => { const bien = c === 0 && !/Exception|FullyQualifiedErrorId/.test(err); if (!bien) console.error('No se pudo mostrar el aviso de Windows:', err.slice(0, 300)); ok(bien); });
  });
}
// Devuelve true/false por canal, o null si está apagado.
async function avisar(titulo, texto, url, celular = cfg.celularDesdePC) {
  const [windows, cel] = await Promise.all([
    cfg.notificacionWindows ? avisoWindows(titulo, texto, url ?? `http://localhost:${cfg.puerto}/`) : null,
    celular && cfg.ntfyTema ? avisoCelular(cfg.ntfyTema, titulo, texto, url) : null,
  ]);
  return { windows, celular: cel };
}

async function revisar() {
  if (revisando) return;
  revisando = true; repetir = false;
  proxima = Date.now() + cfg.minutos * 60000;
  try {
    const nuevos = await revisarTiendas(estado, cfg);
    if (nuevos.length) { eventos.push(...nuevos); await appendFile(ruta('datos/eventos.jsonl'), nuevos.map(e => JSON.stringify(e)).join('\n') + '\n'); }
    await guardarJson('datos/estado.json', estado);
    const m = mensaje(nuevos, cfg);
    if (m) await avisar(m.titulo, m.texto, m.url);
    console.log(`[${new Date().toLocaleString('es-PE')}] Revisión ${estado.revisiones}: ${nuevos.length} cambios, ${m?.cuantos ?? 0} avisos${malas(estado).length ? `, sin respuesta: ${malas(estado)}` : ''}`);
  } catch (e) { console.error('Error en la revisión:', e); } finally {
    revisando = false;
    if (repetir) revisar();
  }
}

const responder = (res, codigo, cuerpo, tipo = 'application/json; charset=utf-8') => { res.writeHead(codigo, { 'content-type': tipo, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)); };
const servidor = http.createServer(async (req, res) => {
  try {
    // Solo este equipo: se rechazan otros hosts y peticiones de otras webs.
    if (![`localhost:${cfg.puerto}`, `127.0.0.1:${cfg.puerto}`].includes(req.headers.host)) return responder(res, 403, { error: 'no permitido' });
    const { pathname, searchParams } = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && pathname === '/') return responder(res, 200, await readFile(ruta('public/index.html'), 'utf8'), 'text/html; charset=utf-8');
    if (req.method === 'GET' && pathname === '/api/estado') return responder(res, 200, { ...resumen(estado, eventos, cfg), revisando, proxima, tema: cfg.ntfyTema || null, panelWeb: cfg.panelWeb });
    if (req.method === 'POST') {
      if (req.headers.origin !== `http://${req.headers.host}`) return responder(res, 403, { error: 'no permitido' });
      if (pathname === '/api/revisar') { revisar(); return responder(res, 202, { ok: true }); }
      if (pathname === '/api/probar') return responder(res, 200, await avisar('Aviso de prueba', 'Así te avisaré cuando aparezca un repelente.', undefined, true));
      if (pathname === '/api/distrito') {
        const d = searchParams.get('codigo');
        if (!DISTRITOS.some(x => x[0] === d)) return responder(res, 400, { error: 'distrito desconocido' });
        cfg.distrito = d;
        const { ...g } = await leerJson('config.json'); await guardarJson('config.json', { ...g, distrito: d });
        if (revisando) repetir = true; else revisar();
        return responder(res, 200, { ok: true });
      }
    }
    responder(res, 404, { error: 'no existe' });
  } catch (e) { console.error(e); if (!res.headersSent) responder(res, 500, { error: 'error interno' }); }
});
servidor.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `El monitor ya está abierto: http://localhost:${cfg.puerto}` : e.message); process.exit(1); });
servidor.listen(cfg.puerto, '127.0.0.1', () => {
  console.log(`Monitor de repelentes en http://localhost:${cfg.puerto} (cada ${cfg.minutos} min). Deja esta ventana abierta.`);
  revisar();
  setInterval(() => { if (Date.now() >= proxima) revisar(); }, 10000); // también se recupera tras suspender la PC
});
