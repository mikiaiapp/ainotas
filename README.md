# AiNotas

Notas de reuniones con IA, **autoalojadas**: grabas con el iPhone (o importas un audio) y obtienes transcripción por tiempo con hablantes, resumen, ideas principales, mapa mental, tareas por persona y un chat para preguntar por lo que se habló. Se comparte todo con un enlace. Todo se guarda en tu NAS o VPS, sin suscripciones ni límites de uso. Pagas, si quieres, a los proveedores de IA que elijas (algunos tienen plan gratuito).

> **Estado: en desarrollo.** El servidor está probado con proveedores de demostración (158 comprobaciones de cuentas y datos, y 23 de claves de acceso) y la app compila y funciona en el navegador contra ese servidor. Aún **no** probado: grabación real en iPhone, proveedores reales con claves reales, la imagen Docker y la app del reloj.

## Qué hay

| Carpeta | Qué es |
| --- | --- |
| `web/` | Servidor: API y página pública de compartir (Next.js, SQLite, ficheros en disco, cola de tareas en proceso). Se despliega con Docker |
| `app/` | App móvil (Expo / React Native): grabar, importar, ver notas, preguntar, compartir, ajustes |

## Instalar el servidor (NAS o VPS con Docker)

1. Crea en el NAS una carpeta para los datos, por ejemplo `/volume1/docker/ainotas/data`.
2. Define las **tres variables obligatorias** (sin ellas el servidor no arranca): `ALLOWED_EMAILS`, `APP_URL` y `JWT_SECRET` (ver «Cuentas»).
3. Con Docker Compose: copia `web/` al NAS y ejecuta, con esa ruta absoluta:
   ```
   DATA_PATH=/volume1/docker/ainotas/data docker compose up -d --build
   ```
   Con Portainer: *Stacks > Add stack > Repository*, ruta del compose `web/docker-compose.yml`, y las variables `DATA_PATH`, `ALLOWED_EMAILS`, `APP_URL` y `JWT_SECRET`.
4. Abre la app, escribe la dirección del servidor y pulsa **Crear cuenta** con uno de los correos autorizados; el enlace del correo la activa. En el primer acceso se configura la app autenticadora.
5. En **Ajustes** elige el proveedor de transcripción y el modelo de texto y pega sus claves (solo el propietario). Cada tarjeta indica si es gratis, sus límites gratuitos o su precio.

**HTTPS:** iOS lo exige. Lo más sencillo es Tailscale en el móvil y el NAS. Para que otras personas abran enlaces compartidos necesitas una dirección pública (Cloudflare Tunnel o dominio con proxy inverso) en `APP_URL`.

**Copias de seguridad:** todo está en la carpeta de datos (base de datos, audios y la clave que cifra las claves de los proveedores). Cópiala entera.

## Cuentas

AiNotas es para una familia o un grupo pequeño: **registro cerrado**, sin roles y con las grabaciones privadas entre personas (ni el propietario ve las de otro).

- **Registro cerrado:** solo los correos de `ALLOWED_EMAILS` (separados por comas) pueden crear cuenta. La respuesta es la misma para un correo autorizado, uno no autorizado o uno ya registrado, así que la lista no se puede averiguar. **El primer correo es el propietario:** el único que escribe las claves de los proveedores y fija el proveedor por defecto.
- **Verificación por correo:** la cuenta se crea sin verificar y el enlace del correo (token de 32 bytes) la activa. Sin verificar no se entra.
- **Doble factor obligatorio** con app autenticadora (TOTP: Google Authenticator, Authy, 1Password…). Se configura en el primer acceso; cada código solo vale una vez.
- **Contraseña** de 10 caracteres como mínimo (scrypt). **Bloqueo de 15 minutos tras 5 intentos fallidos** (contraseña o código).
- **Recuperar contraseña:** enlace por correo válido 1 hora, de un solo uso; cierra las demás sesiones. Cambiar la contraseña desde Ajustes también las cierra. «Cerrar sesión en todos mis dispositivos» en Ajustes.
- **Claves de acceso (Face ID / huella / PIN, WebAuthn):** el servidor las admite (`/api/passkeys`, credenciales descubribles, verificación de usuario obligatoria; la del dispositivo cuenta como contraseña y código). Requieren `https` (o `localhost`); el dominio sale de `APP_URL` (o `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGIN`) y si cambia, las claves dejan de valer. La app móvil todavía no las ofrece (necesita un dominio asociado en iOS).
- **Administración por línea de comandos** (no hay pantalla de administración): `docker exec -it ainotas node scripts/usuarios.mjs listar | verificar <correo> | reset2fa <correo> | desbloquear <correo> | clave <correo> | borrar <correo>` (`borrar` elimina también sus grabaciones y audios).

### Envío de correo

Los correos de alta y de recuperación se envían por **una** de estas vías (en este orden):

| Vía | Variables |
| --- | --- |
| Servicio de correo central (opcional) | `CENTRAL_EMAIL_URL` y `CENTRAL_EMAIL_KEY` (`POST <URL>/send {to, subject, text, html, key, fromName}`) |
| SMTP directo | `SMTP_HOST`, `SMTP_PORT` (587 por defecto; 465 = TLS directo), `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` |
| Ninguna (modo de prueba) | el correo se escribe en el registro del contenedor; la API nunca devuelve el enlace |

## Variables

| Variable | Para qué |
| --- | --- |
| `ALLOWED_EMAILS` | **Obligatoria.** Correos que pueden crear cuenta; el primero es el propietario |
| `APP_URL` | **Obligatoria.** Dirección pública https (enlaces de los correos y de compartir, dominio de las claves de acceso) |
| `JWT_SECRET` | **Obligatoria**, 16 caracteres o más. Firma los pasos entre contraseña y código |
| `CENTRAL_EMAIL_*`, `SMTP_*` | Envío de correo (arriba) |
| `DATA_PATH` | Carpeta de datos del NAS (creada antes de desplegar) |
| `PORT_EXTERNO` | Puerto del NAS donde se publica el servidor (3000 por defecto) |
| `APP_SECRET` | Opcional. Cifra las claves de los proveedores y los secretos del autenticador; vacío = clave aleatoria en la carpeta de datos |
| `CORS_ORIGINS` | Opcional. Solo para usar la app en el navegador |
| `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN`, `APP_NAME` | Opcionales |

Mira `web/.env.example`. Las claves de los proveedores **no** van en variables: se introducen en la app y se guardan cifradas.

## Proveedores de transcripción

Demo (sin clave), AssemblyAI, Deepgram, OpenAI, Groq, ElevenLabs y un servidor Whisper propio compatible con OpenAI. Se pueden transcribir el mismo audio con dos proveedores y comparar. Los precios y límites gratuitos están en `web/src/lib/pricing.ts` con la fecha en que se comprobaron: cambian, confírmalos en cada web.

## Desarrollo

```
cd web && npm install && npm run dev        # servidor en http://localhost:3000
cd app && npm install && npx expo start     # app (w = navegador)
node web/test/e2e.mjs <urlServidor> <app.db> <carpetaAudio>   # 158 comprobaciones (ver la cabecera del fichero: servidor vacío y correo simulado)
```
Para usar la app en el navegador contra un servidor local, arranca el servidor con `CORS_ORIGINS=http://localhost:8081`. Las pruebas de claves de acceso: `web/test/passkeys.mjs`.

## Privacidad

El audio sale de tu servidor solo hacia el proveedor de transcripción que elijas, y las transcripciones hacia el modelo de texto que elijas. Con Whisper propio y Ollama en tu red no sale nada. Avisa siempre a los participantes de que se graba.
