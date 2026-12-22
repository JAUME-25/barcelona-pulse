# 0018. Ingesta en directo dentro de la API, apagada

Fecha: 2026-12-22. Estado: aceptada. Sin probar contra el portal real.

## Contexto

El feed de tiempo real pide un token personal y el portal bloquea la IP del servidor (403). El
8-10-2026 se decidió la opción A: que el servidor lo pida cada 5 minutos el día que el portal lo
admita. Lo que faltaba era el servicio.

## Decisión

- Un servicio en la propia API (`BicingLivePoller`), **apagado por defecto**. Se enciende con
  `BICING_LIVE_ENABLED=true` y `OPENDATA_BCN_TOKEN` en el `.env`. Sin token no arranca y lo dice.
- Pide el estado cada 5 minutos, el ritmo con que se publica, y los atributos cada hora (o antes, si
  aparece una estación que no conoce). Una instantánea ya vista no se ingiere otra vez.
- Entra por el mismo camino que el histórico: misma fuente, misma clave, misma validación. Cuando
  llegue el archivo del mes, lo que ya entró será repetido.
- Es considerado con el portal:
  - 401, 403, 404 o una redirección (la de un token no válido lleva a `/tokens`): **se para** hasta
    que alguien reinicie la API, y lo deja escrito en `ingestion_runs`. No sigue redirecciones.
  - 429: espera lo que diga `Retry-After`, y como mínimo la espera creciente.
  - 5xx, tiempo agotado o un documento con otra forma: 5, 10, 20, 40 y 60 minutos.
- El token va solo en la cabecera de la petición; una prueba comprueba que no sale en el registro.
- `GET /api/sources/{id}/ingestions` suma las instantáneas de un día en una línea (`runs` dice
  cuántas): si no, serían 288 filas al día.

## Consecuencias

- Probado con un portal simulado, en las pruebas y con la imagen de la API por HTTP: entra, no repite
  y se para al rechazarlo. **Con el portal de verdad no se ha probado.**
- La web ya está preparada: si la fuente ha informado hace menos de lo que tarda en caducar un dato, abre
  en su último instante y dice «Lo último que ha publicado la fuente». No dice «En directo» ni se refresca
  sola: para eso hay que ver antes la frescura real.
- Un endpoint de escritura no existe ni hace falta.
