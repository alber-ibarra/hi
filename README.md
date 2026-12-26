# Panel de Instagram

Un panel privado para manejar varias cuentas de Instagram. Cada cuenta tiene
sus propios videos, sus textos y su horario, y los Reels salen solos.

- Conectas cada cuenta iniciando sesión en Instagram. El panel nunca ve tu
  contraseña de Instagram.
- Subes varios videos de golpe y escribes el texto de cada uno.
- Sale un video en cada hora que elijas. También puedes poner una fecha fija o
  publicar al momento.
- Si una cuenta falla, las demás siguen, y el panel te dice qué ha pasado.

## Ponerlo en marcha

Solo se hace una vez. Los nombres de los menús de Cloudflare y Meta pueden
cambiar un poco con el tiempo.

### 1. Subirlo a Cloudflare

1. Crea una cuenta en [cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Entra en **R2 Object Storage** y actívalo. Ahí se guardan los videos. Los
   primeros 10 GB al mes son gratis, aunque suele pedir una tarjeta.
3. Entra en **D1 SQL database**, pulsa **Create Database** y ponle de nombre
   `panel-instagram`. Copia su **Database ID** y ponlo en `wrangler.jsonc`:

   ```jsonc
   "d1_databases": [
     { "binding": "DB", "database_name": "panel-instagram", "database_id": "aquí-el-id" }
   ],
   ```

   Hay que hacerlo a mano porque el permiso con el que Cloudflare despliega
   desde GitHub no puede crear bases de datos. El ID no es secreto.
4. Entra en **Workers & Pages**, **Create application**, **GitHub**, y elige
   este repositorio.
5. Deja el nombre `panel-instagram`: tiene que coincidir. Como comando de
   despliegue usa `npx wrangler deploy` y pulsa **Save and Deploy**.

El almacén de videos y las tablas de la base de datos se crean solos. Al
terminar, Cloudflare te da la dirección del panel, parecida a
`https://panel-instagram.tu-nombre.workers.dev`.

### 2. Poner la contraseña del panel

En tu Worker, abre **Settings**, **Variables and Secrets**, y añade dos valores
de tipo **Secret**:

| Nombre | Valor |
|---|---|
| `ADMIN_PASSWORD` | La contraseña para entrar en el panel. Mínimo 12 caracteres. |
| `APP_SECRET` | Un texto inventado de 32 caracteres o más. No hace falta recordarlo. |

Abre la dirección del panel y entra. Verás una **dirección de redirección** que
termina en `/api/instagram/callback`. Cópiala para el paso siguiente.

> Si cambias `APP_SECRET` más adelante, tendrás que volver a conectar las cuentas.

### 3. Crear la app de Meta

1. Entra en [developers.facebook.com](https://developers.facebook.com/apps) y
   crea una app con el caso de uso de Instagram («Manage messaging & content on
   Instagram»).
2. Dentro, abre **API setup with Instagram login**. No hace falta una página de
   Facebook.
3. Comprueba que la app tenga los permisos `instagram_business_basic` e
   `instagram_business_content_publish`.
4. En **Set up Instagram business login**, pega la dirección de redirección que
   copiaste. Tiene que ser idéntica, sin barra al final.
5. Copia el **Instagram app ID** y el **Instagram app secret** de esa pantalla.
   No son los de la app de Meta que aparecen arriba.
6. Añádelos en Cloudflare, como en el paso 2, con los nombres `IG_APP_ID` e
   `IG_APP_SECRET`.

### 4. Preparar cada cuenta de Instagram

Repite esto con cada cuenta:

1. En la app de Instagram, pásala a **cuenta profesional** (empresa o creador).
   Es gratis.
2. En la app de Meta, entra en **App roles**, **Roles**, y añádela como
   **Instagram Tester**.
3. Con esa cuenta, acepta la invitación en Instagram: **Configuración**, **Apps
   y sitios web**, **Invitaciones de tester**.

### 5. Conectarlas

En el panel, pulsa **Conectar Instagram**, inicia sesión con la cuenta y acepta
los permisos. Repítelo con las demás.

## Bueno es saberlo

- **Solo Reels**: MP4 o MOV, de 3 segundos a 15 minutos y hasta 300 MB.
- **Sin texto no salen por horario.** Así un video recién subido no se publica a
  medias. Pulsa «Dejar sin texto» si lo quieres así.
- **Si una hora se pierde por más de 60 minutos, se salta.** Nunca salen varios
  de golpe para recuperar el retraso.
- **El video se borra del panel 3 días después de publicarse.** En Instagram
  sigue, y en el historial también.
- **Instagram limita las publicaciones** de cada cuenta a 50 o 100 cada 24
  horas, según la página de Meta que se consulte.
- **Cuentas de otras personas**: este montaje es para las tuyas. Para cuentas
  de clientes, Meta exige revisar la app.

## Si algo falla

| Mensaje | Qué hacer |
|---|---|
| `Insufficient developer role` al conectar | Esa cuenta no es tester o no ha aceptado la invitación (paso 4). |
| `Invalid redirect_uri` al conectar | La dirección del paso 3.4 no es idéntica a la del panel. |
| «Hay que reconectarla» | Pulsa «Volver a conectar». Pasa, por ejemplo, al cambiar la contraseña de Instagram. |
| «Instagram no ha podido procesar el video» | Vuelve a exportarlo como MP4 (H.264, audio AAC). |

## Para desarrollar

```sh
npm install
cp .dev.vars.example .dev.vars   # y rellena los valores
npm run dev                      # el panel en tu ordenador
npm test                         # pruebas del servidor y de la cola
npm run typecheck
npm run deploy                   # instala los cambios en Cloudflare
npm run walkthrough              # recorre el panel en un navegador con un Instagram simulado
```

`npm run walkthrough` necesita `ffmpeg` y Playwright con Chromium.

El diseño y sus motivos están en
[docs/superpowers/specs](docs/superpowers/specs/2026-12-26-panel-instagram-design.md).
