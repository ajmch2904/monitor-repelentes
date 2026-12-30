# Monitor de repelentes

Revisa 13 tiendas de Perú cada 15 minutos y avisa cuando aparece OFF! Extra Duración 177 ml o un repelente comparable.

**Usarlo:** doble clic en `iniciar.bat`. Se abre http://localhost:3177. Deja la ventana negra abierta y la PC encendida.

**Ajustes en `config.json`** (cierra y vuelve a abrir para aplicarlos)

| Clave | Qué hace |
|---|---|
| `minutos` | Cada cuánto revisa (mínimo 5) |
| `distrito` | Se cambia mejor desde el panel |
| `avisarNiveles` | A = el exacto, B = DEET o icaridina de 20 % o más, C = DEET 15 a 19 % o icaridina 10 a 19 % |
| `precioMaxPor100ml` | Por encima de esto se marca "Precio inflado" y no avisa (el OFF! normal ronda S/ 13 a 14) |
| `celularDesdePC` | `true` si los avisos al celular salen de esta PC; `false` si los envía GitHub (evita avisos dobles) |

**Celular y familia:** cada persona instala la app gratuita ntfy, toca + y escribe el tema que muestra el panel en "Avisos al celular". Quien conozca el tema puede leer los avisos y publicar en él. El tema se guarda en `privado.json`, que no se sube a GitHub.

**En GitHub (sin PC):** `.github/workflows/monitor.yml` ejecuta `nube.mjs` cada 15 minutos aproximadamente (cada revisión programa la siguiente con el temporizador del entorno `espera`) y publica el panel, solo de lectura, desde la rama `gh-pages`. Necesita el secreto `NTFY_TEMA` (Settings > Secrets and variables > Actions). El distrito es el de `config.json` del repositorio. Para probar un aviso: Actions > Monitor > Run workflow.

**Datos:** `datos/estado.json` guarda la última lectura y `datos/eventos.jsonl` el historial.

**Pruebas:** `npm test`
