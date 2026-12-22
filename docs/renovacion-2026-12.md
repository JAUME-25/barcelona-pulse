# La renovación de diciembre de 2026

Todo lo que cambia respecto a lo publicado en octubre (commit `65c79e3`). Escrito el 22-12-2026 y
publicado ese mismo día (commit `e6dc2bb`).

| Antes | Ahora |
| --- | --- |
| ![Antes, en escritorio](img/antes-escritorio.jpg) | ![Ahora, en escritorio](img/portada.jpg) |
| ![Antes, en móvil](img/antes-movil.jpg) | ![Ahora, en móvil](img/portada-movil.jpg) |

## En corto

- **La portada contesta una pregunta útil:** «Voy de A a B los laborables a las 8:00», ¿habrá bici, y sitio
  donde dejarla? El mapa entero queda detrás, en «Explorar la ciudad».
- **El diseño es otro.** De un mapa oscuro con puntos a una maqueta blanca de Barcelona donde cada
  estación es una columna tan alta como bicis tiene. La ilumina el sol de esa hora de ese día; de noche se
  encienden las avenidas y la interfaz pasa a oscuro.
- **El tiempo manda.** La hora es el titular y la franja de abajo, con el cielo del día, es a la vez
  mando y gráfica. Moverse por el día es inmediato: no pide nada a la API.
- **Cuatro preguntas sobre un mismo mapa** en vez de cuatro pantallas: Estado, Cambios, Ritmos (nueva) y
  Cobertura.
- **La API sirve un día entero en 161 KB**; antes eran 24 trozos y 2,6 MB.
- **El tiempo real está programado y apagado**, a falta de que el portal admita la IP del servidor.

## La portada

Antes la web enseñaba datos; ahora sirve para decidir. Pones tu trayecto y cuenta en cuántos de los días
importados había bici al salir y hueco al llegar. Si una estación de al lado va mejor, lo dice y a cuántos
metros está. Debajo, a qué hora conviene salir y qué pasó cada día.

El ejemplo con el que abre es real: de França Xica, 4 a Sancho de Ávila, 60-64 a las 8:00 salió bien 3 de 19
laborables de mayo. Cogiéndola en Paral·lel, 146 bis y dejándola en Meridiana, 47, 18 de 19.

- Se escribe una vez: el trayecto se guarda en tu navegador, y se puede olvidar o compartir con un enlace.
- «Los laborables» no cuentan los festivos de Barcelona.
- Es lo que pasó, no una previsión, y lo dice. Un día sin datos no cuenta ni a favor ni en contra.
- Los enlaces de antes siguen abriendo lo que abrían, no la portada.

## Qué se ve distinto en «Explorar la ciudad»

![El mapa a las 08:30](img/estado.jpg)

**Estado.** Altura, forma y número dicen lo mismo, así que ningún estado depende solo del color. «¿Qué
buscas?» (una bici, una eléctrica o aparcar) cambia de golpe el número, la altura y lo que se atenúa. La
leyenda lleva los recuentos y es también el filtro.

![De noche](img/noche.jpg)

**Cambios** (antes «Balance»). Dos horas del mismo día: maciza la estación que gana bicis, hueca la que
pierde. Una frase dice qué distritos ganan y cuáles pierden.

![Cambios entre las 07:00 y las 10:00](img/cambios.jpg)

**Ritmos** (nueva). Cómo es un laborable o un fin de semana típico, con todos los días importados. «La
huella de la ciudad» pone cada estación en una línea, ordenadas por altitud, con sus 24 horas: se ve que
las de arriba se quedan sin bicis y las de abajo se llenan. Es lo que pasó, no una previsión.

![Ritmos de un laborable](img/ritmos.jpg)

**Cobertura** (antes «Experimentar»). La misma simulación, con los mismos cálculos y supuestos, dibujada
sobre la maqueta. El cian sigue siendo solo suyo.

![Cobertura con una estación hipotética](img/cobertura.jpg)

**La ficha de una estación.** Los anclajes uno a uno, como en la calle; la curva de ese día; cómo suele
estar por horas; las cinco más cercanas, y sus altas, bajas y cambios.

![Ficha de una estación](img/ficha.jpg)

**Además:**

- **El día en un minuto.** Hasta seis escenas con cámara y texto, calculadas con los datos de ese día. Si
  un día no da para una escena, no sale.
- **La primera visita amanece**: de las 05:35 a las 08:30 en cinco segundos. Cualquier gesto lo salta, y
  no sale con «reducir movimiento» ni al llegar con un enlace.
- **Móvil**: una hoja con tres alturas y el mapa siempre a la vista.
- **«Qué muestra y qué no»**, reescrita en una sola hoja: huecos hora a hora, estaciones que no informan
  y por qué, importaciones y procedencia de todo.
- **Relieve** de Collserola y Montjuïc, sombreado por el sol de la hora.
- Tipografía Archivo, icono, imagen de vista previa y página del contrato nuevos.
- Los enlaces antiguos siguen abriendo lo que abrían; `modo=reproducir` lleva a Estado.

## Qué cambia por dentro

**API**

- `GET /api/sources/{id}/days/{day}`: el día entero, un carácter por estación y paso
  ([ADR 0016](adr/0016-el-dia-entero-en-una-respuesta.md)). Sustituye a `/frames`, que ya no existe.
- `GET /api/sources/{id}/stations/{estación}/nearby`: lo que pasó día por día en una estación y en las que
  tiene cerca, para la portada ([ADR 0020](adr/0020-lo-que-paso-alrededor-de-una-estacion.md)).
- `GET /api/sources/{id}/days` (los días con su forma) y `/rhythm` (la red por hora y tipo de día).
- Tabla nueva `station_hours`, con su migración: cada estación por hora, mantenida por la ingesta y la
  purga ([ADR 0017](adr/0017-cada-estacion-por-hora.md)).
- La regla que decide si una estación está vacía, llena o con pocas está en SQL una sola vez; antes,
  copiada en cada consulta.
- Respuestas grandes guardadas ya comprimidas, con la versión de los datos en la clave.
- Servicio de tiempo real cada 5 minutos, apagado. Si el portal lo rechaza, se para y lo registra
  ([ADR 0018](adr/0018-ingesta-en-directo-apagada.md)).
- Los días cubiertos de `/api/sources` se calculan en SQL, las instantáneas de un mismo día se agrupan en
  el registro y `/health/ready` tiene límite por IP.

**Web**

- El mapa tiene estilo propio y una capa de WebGL2 para las columnas, con sombras según el sol
  ([ADR 0019](adr/0019-la-maqueta-y-su-luz.md)).
- El reloj vive fuera de React: el mapa va fotograma a fotograma y los componentes solo cambian cuando
  cambia el dato.
- Borrados 57 archivos (tres, de la API) que ya no hacían falta, entre ellos 23 guiones de capturas y medición; quedan tres.
- Vite 8.4.5, ESLint 10.17.0 y typescript-eslint 8.77.0.

**Despliegue.** `infra/deploy.sh` cambia la web cuando la API nueva ya responde, no antes, y nginx guarda
el relieve 30 días.

**Lo que no se ha tocado:** las reglas de los datos. Observado, demo e hipotético siguen separados; sin
dato no es cero, y no se interpola.

## Medido

Mismo equipo, compilación de producción, 42 días importados. «Móvil» es emulado.

| Qué | Antes | Ahora |
| --- | --- | --- |
| Datos para reproducir un día | 2,6 MB | 161 KB |
| Reproducirlo a la velocidad más alta | 43,7 s | 24,2 s |
| Fluidez mientras corre | tareas largas un 13 % del tiempo | 60 fps, ninguna tarea larga |
| El día en la API | — | 1,0 s la primera vez, 19 ms después |
| El ritmo de toda la red | no existía | 0,52 s la primera vez, 5 ms después |
| Una estación de la portada con sus vecinas | no existía | 0,3 a 1 s la primera vez, 3 ms después; 5 a 12 KB |

A cambio: la primera vez que alguien pide un día tarda un segundo, y la base ocupa 62 MB más.

## Comprobado

- API: 264 pruebas con PostGIS real, formato limpio y ninguna migración pendiente.
- Web: 263 pruebas, tipos, lint y formato limpios.
- Navegador: 40 de 40 pruebas de humo en escritorio y móvil, hasta 320 px, contra la compilación de
  producción, con los datos reales y con una base que solo tiene la demo, como en la CI.
- La portada, usada de principio a fin con los datos reales a 1440, 375 y 320 px, una en cada idioma: buscar
  las dos estaciones, con y sin ubicación, quedarse con las propuestas, ver la vuelta, arrastrar la hora,
  cambiar de época y de fuente, ir a la ciudad, volver con Atrás y olvidarlo. Salió un fallo de verdad: en
  el móvil, deslizar la página por encima del gráfico cambiaba la hora. Arreglado y con su prueba.
- Las cuatro lentes, la ficha y «Qué muestra y qué no», cada una en los tres idiomas y a 320, 375 y
  1440 px (54 combinaciones): nada cortado, nada fuera de la pantalla y ningún error en la consola. Esa
  pasada encontró y arregló un fallo de verdad: a 320 px, «−1686» se leía «−168». La prueba de humo
  mira ahora también las cifras.
- Todo lo anterior es en Chromium. En Firefox, las cuatro lentes y la noche en escritorio (1600 y
  2560 px): se ve igual y sin errores. Ahí salió que a 2560 px la vista de entrada enseñaba los números
  de las columnas a medio aparecer; ahora salen un poco más cerca y de golpe.
- Las cabeceras de seguridad de nginx, puestas en el navegador de pruebas: sin errores.
- El despliegue, hecho el 22-12-2026: `infra/deploy.sh` con la migración (la API, parada unos 31 segundos)
  y nginx recargado. Desde fuera, el relieve llega ya con 30 días de caché.

## Sin comprobar

- **Un teléfono de verdad.** La hoja, la franja y el mapa solo se han probado en móvil emulado.
- **Safari**, y Firefox en móvil.
- **El tiempo real contra el portal.** Solo con un portal simulado.
- **Un equipo sin tarjeta gráfica decente.** La fluidez se midió con GPU.

## Límites conocidos

- La portada cuenta 19 laborables de mayo: un día pesa un 5 %. Con más meses importados diría más.
- El ámbar sobre blanco contrasta 1,8. Lo compensan la cara en sombra, el número y la lista, pero es el
  punto más flojo de la paleta.
- ~~En Cobertura no se pueden añadir ni mover estaciones con el teclado.~~ Resuelto en el B8.
- ~~El caso técnico y las tres capturas de jaumeperez.com enseñan todavía el diseño anterior.~~ Al día desde
  el 22-12-2026.

## Para verla

En http://localhost:5173, con la API en Docker:

```bash
docker compose up -d --build api
npm --prefix apps/web run dev
```

Por dónde empezar: pon tu trayecto con «Poner el mío» y arrastra la hora. Después, «Explorar la ciudad»:
«El día en un minuto», arrastrar la franja hasta las 22:00 y Ritmos.

## Cómo se publicó

El primer despliegue llevaba una migración que rellena una tabla **con la API parada** y pedía recargar
nginx. Detalle en [despliegue.md](despliegue.md), «El despliegue de la renovación».
