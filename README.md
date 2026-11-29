# AiNotas

Notas de reuniones con IA, **autoalojadas**: grabas con el iPhone (o importas un audio) y obtienes transcripción por tiempo con hablantes, resumen, ideas principales, mapa mental, tareas por persona y un chat para preguntar por lo que se habló. Se comparte todo con un enlace. Todo se guarda en tu NAS o VPS, sin suscripciones ni límites de uso. Pagas, si quieres, a los proveedores de IA que elijas (algunos tienen plan gratuito).

> **Estado: en desarrollo.** El servidor está probado con proveedores de demostración (135 comprobaciones) y la app funciona en el navegador contra ese servidor. Aún **no** probado: grabación real en iPhone, proveedores reales con claves reales, la imagen Docker y la app del reloj. El acceso por usuario y contraseña es **temporal**: no expongas el servidor a internet hasta sustituirlo por el sistema de usuarios definitivo.

## Qué hay

| Carpeta | Qué es |
| --- | --- |
| `web/` | Servidor: API y página pública de compartir (Next.js, SQLite, ficheros en disco, cola de tareas en proceso). Se despliega con Docker |
| `app/` | App móvil (Expo / React Native): grabar, importar, ver notas, preguntar, compartir, ajustes |

## Instalar el servidor (NAS o VPS con Docker)

1. Crea en el NAS una carpeta para los datos, por ejemplo `/volume1/docker/ainotas/data`.
2. Con Docker Compose: copia `web/` al NAS y ejecuta, con esa ruta absoluta:
   ```
   DATA_PATH=/volume1/docker/ainotas/data docker compose up -d --build
   ```
   Con Portainer: *Stacks > Add stack > Repository*, ruta del compose `web/docker-compose.yml`, y la variable `DATA_PATH`.
3. Primer arranque: lee el código de configuración en el registro (`docker compose logs ainotas | grep "Setup code"`), o define `ADMIN_NAME` y `ADMIN_PASSWORD`.
4. Abre la app, escribe la dirección del servidor y crea la cuenta de administrador con ese código.
5. En **Ajustes** elige el proveedor de transcripción y el modelo de texto y pega sus claves (el administrador). Cada tarjeta indica si es gratis, sus límites gratuitos o su precio.

**HTTPS:** iOS lo exige. Lo más sencillo es Tailscale en el móvil y el NAS. Para que otras personas abran enlaces compartidos necesitas una dirección pública (Cloudflare Tunnel o dominio con proxy inverso) en `APP_URL`.

**Copias de seguridad:** todo está en la carpeta de datos (base de datos, audios y la clave que cifra las claves de los proveedores). Cópiala entera.

## Variables (todas opcionales)

`APP_URL`, `DATA_PATH`, `ADMIN_NAME`, `ADMIN_PASSWORD`, `CORS_ORIGINS`, `APP_SECRET`. Mira `web/.env.example`. Las claves de los proveedores **no** van en variables: se introducen en la app y se guardan cifradas.

## Proveedores de transcripción

Demo (sin clave), AssemblyAI, Deepgram, OpenAI, Groq, ElevenLabs y un servidor Whisper propio compatible con OpenAI. Se pueden transcribir el mismo audio con dos proveedores y comparar. Los precios y límites gratuitos están en `web/src/lib/pricing.ts` con la fecha en que se comprobaron: cambian, confírmalos en cada web.

## Desarrollo

```
cd web && npm install && npm run dev        # servidor en http://localhost:3000
cd app && npm install && npx expo start     # app (w = navegador)
node web/test/e2e.mjs <urlServidor> <códigoDeConfiguración> <app.db> <carpetaAudio>   # 135 comprobaciones
```
Para usar la app en el navegador contra un servidor local, arranca el servidor con `CORS_ORIGINS=http://localhost:8081`.

## Privacidad

El audio sale de tu servidor solo hacia el proveedor de transcripción que elijas, y las transcripciones hacia el modelo de texto que elijas. Con Whisper propio y Ollama en tu red no sale nada. Avisa siempre a los participantes de que se graba.
