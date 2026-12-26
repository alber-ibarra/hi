# Panel de Instagram: diseño

Estado: aprobado en la conversación del 2026-12-26.

## Intención

Una persona maneja unas 5 cuentas de Instagram. Quiere un solo panel desde el
que cada cuenta tenga **sus propios videos**, sus textos y su calendario, sin
entrar cuenta por cuenta.

## Objetivos

- Conectar cada cuenta con un botón, iniciando sesión en instagram.com.
- Subir varios videos de golpe a una cuenta y escribir el texto de cada uno.
- Cada cuenta publica sola el siguiente video de su cola según su horario.
- Poder elegir una fecha concreta, cambiar el orden o publicar al momento.
- Ver en cola, publicados y con error, con un botón para reintentar.
- Si una cuenta falla o se desconecta, las demás siguen.

## Fuera de alcance

- Historias, carruseles y fotos. La primera versión solo publica Reels.
- Enviar un mismo video a varias cuentas a la vez.
- Varios usuarios del panel, o cuentas de clientes.
- Avisos por correo: las cuentas caídas se avisan dentro del panel.
- Estadísticas.

## Qué sería un fracaso

- Publicar un video dos veces, o en la cuenta equivocada.
- Pedir o guardar contraseñas de Instagram.
- Perder un video sin decir por qué.
- Publicar de golpe una acumulación de videos atrasados tras una caída.

## Enfoques considerados

1. **API oficial con inicio de sesión de Instagram (elegido).** Sin página de
   Facebook. Exige crear una app de Meta una vez y que las cuentas sean
   profesionales. Las cuentas propias se añaden como "tester" de la app.
2. **API oficial con inicio de sesión de Facebook.** Exige una página de
   Facebook por cuenta. Más trámites sin ventaja para este uso.
3. **Simular la app de Instagram con usuario y contraseña.** Incumple las
   reglas de Instagram y pone en riesgo las cuentas. Descartado.

## Límites externos

| Límite | Valor |
|---|---|
| Archivo de un Reel | MP4 o MOV, H.264 o HEVC, 300 MB, de 3 s a 15 min |
| Texto | 2200 caracteres |
| Publicaciones por API | 50 o 100 por cuenta cada 24 h, según la página de Meta |
| Permiso de cada cuenta | dura 60 días, renovable tras 24 h |
| Petición a Cloudflare gratis | 100 MB, así que los videos se suben por partes |

## Comportamiento

**Acceso.** Una contraseña única. Varios intentos fallidos seguidos bloquean
la entrada un rato.

**Cuentas.** Lista lateral con el número de videos en cola y el estado:
conectada, en pausa o por reconectar. El permiso se renueva solo. Quitar una
cuenta borra sus videos pendientes, previa confirmación.

**Horario.** Días de la semana y horas, por cuenta, en la zona horaria del
navegador al guardar. A cada hora sale el primer video de la cola que no tenga
fecha propia. Si la cola está vacía o la cuenta está en pausa o desconectada,
esa hora se salta. Una hora perdida por más de 60 minutos también se salta.

**Fecha propia.** Un video con fecha sale a esa hora y no ocupa turno del
horario. Si a esa hora la cuenta está desconectada, pasa a error. En pausa,
espera a que se reanude solo si han pasado menos de 60 minutos; si no, error.

**Publicar.** Instagram descarga el video desde una dirección firmada que
caduca, lo procesa y se publica cuando está listo. Si la respuesta al publicar
es dudosa, se consulta el estado antes de reintentar para no duplicar.

**Errores.** Mensaje en español, en el propio video, con "Reintentar".

**Limpieza.** El archivo se borra 3 días después de publicarse; el registro
queda en el historial.

**Aspecto.** Basado en el proyecto "AI Social Media Management SaaS Dashboard"
de Behance, elegido como referencia: menú lateral, tarjetas con borde fino,
botón principal negro y modo claro y oscuro. En el móvil, el menú es una barra
flotante. No se usan su marca, sus ilustraciones ni su tipografía, que es de
pago; el panel lleva Instrument Sans, que es libre.

- *Inicio*: qué sale hoy, qué hay que atender y todas las cuentas juntas.
- *Cuenta*: lo pendiente arriba, los próximos 7 días en calendario con los
  turnos libres, lo que sale más adelante y lo publicado.

## Decisiones técnicas (del constructor)

- Un solo Cloudflare Worker sirve la web y la API. D1 guarda los datos, R2 los
  videos y una tarea por minuto publica.
- TypeScript, Hono en el servidor y Preact en la web.
- La base de datos se prepara sola en el primer uso, para que desplegar sea
  conectar el repositorio y rellenar cuatro secretos.
- Los permisos de Instagram se guardan cifrados con una clave que no está en la
  base de datos.
- Las direcciones de Instagram son configurables, para probar el recorrido
  completo contra un Instagram simulado.
