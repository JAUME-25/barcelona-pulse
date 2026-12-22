# Sistema visual: La maqueta

Barcelona como la maqueta blanca de un arquitecto, iluminada por el sol de la hora que se mira. Cada
estación es una columna tan alta como bicis tiene. Desde el 22 de diciembre de 2026; sustituye a
«Fanals» (Barcelona de noche con marcadores planos), que queda en el historial de git.

Dónde está cada cosa: los colores de los datos en `apps/web/src/app/theme.ts`, los de la interfaz en
`src/styles/tokens.css`, la luz en `src/features/scene/light.ts` y el mapa en `src/features/scene`.

## Principios

- **La hora es la luz.** El sol sale, sube y se pone en el mapa como en Barcelona ese día y a esa
  hora. De noche se encienden las avenidas y la interfaz pasa a oscuro. No hay interruptor de tema.
- **La ciudad es blanca; el color es de los datos.** Suelo, edificios y calles son yeso. Lo único de
  color, aparte del mar y los parques, son las estaciones.
- **Primero, tu pregunta.** La portada contesta a quien va a coger una bici; la ciudad entera está detrás.
- **Una maqueta y cuatro lentes.** En «Explorar la ciudad» no hay pantallas: hay cuatro preguntas sobre la
  misma ciudad.
- **Ningún estado depende solo del color**: forma, altura y número dicen lo mismo.
- **La procedencia siempre a la vista**: qué día es, y que son datos del archivo, no de ahora.

## La portada: «Mi trayecto»

Elegida por Jaume el 22-12-2026 entre tres direcciones (las otras: «¿Me sirve desde esta casa?» y «La ficha
de tu estación»), para que la aplicación sirva a quien hace siempre el mismo camino.

- **El formulario es una frase**: «Voy de … a … los laborables a las 8:00 en cualquier bici». Lo subrayado
  se toca. Sin trayecto propio sale uno de ejemplo, y se dice que lo es.
- **La respuesta son dos torres**, una planta por día: con las de siempre y con las que conviene usar. En
  días («18 de 19»), no en porcentajes. Debajo, por qué falló: sin bici, sin hueco o cerrada.
- **Qué hacer**: dónde cogerla, dónde dejarla y a cuántos metros está. Se despliegan las demás de cerca,
  para elegir otra.
- **Y a la vuelta**: el mismo trayecto al revés, por la tarde si se va por la mañana, con los días que
  salieron bien las dos cosas. «Verla entera» le da la vuelta a la página.
- **Si te falla la de siempre**: esperar o ir a otra, con los días de cada opción. Solo si falló tres días o
  más; con menos no hay de qué sacar un consejo.
- **A qué hora salir**: el gráfico es también el mando, una hora arriba y abajo. Con el dedo, deslizar en
  vertical mueve la página y no la hora.
- **Día por día**: cada día lleva al mapa, a esa hora y en esa estación, para comprobarlo.
- **En el mapa**, la altura de la columna son los días que valió, no las bicis, y el número lo dice. Las
  estaciones que no entran en el trayecto son puntos en el suelo.
- Colores: ámbar, tres de cada cuatro días o más; naranja, de dos de cada cinco a tres de cada cuatro;
  rojo o violeta, menos (sin bicis o sin hueco). La cifra siempre va al lado.
- La luz es la de la hora de salida, como en el resto.
- Escritorio: la respuesta a la izquierda y el mapa fijo a la derecha. Móvil: una página que se desplaza,
  con el mapa tras la frase; el mapa no captura el dedo.

## Las cuatro lentes

| Lente | Pregunta | En el mapa | URL |
| --- | --- | --- | --- |
| Estado | ¿Qué había a esta hora? | Altura = bicis (o eléctricas, o anclajes libres) | `modo=estado` |
| Cambios | ¿Dónde se acumulan y dónde se vacían entre dos horas? | Maciza lo que gana, hueca lo que pierde | `modo=balance` |
| Ritmos | ¿Cómo es un día típico? | Altura = parte del tiempo sin bicis (rojo) o llena (violeta) | `modo=ritmos` |
| Cobertura | ¿Qué parte de la ciudad tiene una estación cerca? | Cian: superficie a menos de R metros | `modo=experimentar` |

Los enlaces de antes siguen valiendo: `modo=reproducir` abre Estado en su día y su hora, y uno sin `modo`
pero con día, estación o cualquier otra cosa de la ciudad no abre la portada, abre la ciudad
(`src/app/page.ts`).

## Columnas

La planta es un octógono: una manzana del Eixample. Una junta cada diez bicis ayuda a contar.

| Estado | Forma | Día | Noche |
| --- | --- | --- | --- |
| Con bicis (4 o más) | columna | `#ffb400` | `#ffd04d` |
| Pocas (1 a 3) | columna baja | `#f0600e` | `#ff7f2b` |
| Sin bicis | anillo en el suelo | `#c4103c` | `#f4366f` |
| Llena (sin anclajes libres) | columna con tapa ancha | `#6d3be8` | `#9f86ff` |
| Fuera de servicio | disco tachado | `#6b7890` | `#7f8db0` |
| Sin dato reciente | anillo discontinuo y «?» | `#8694ad` | `#8c9ac2` |

- La altura pasa de un estado al siguiente en 240 ms. El número es siempre el del dato observado, no
  el de la animación.
- Lo que no cumple un filtro se atenúa: sigue en su sitio y se puede tocar.
- En Cambios, ganar es violeta y perder es rojo: son los colores de «llena» y «sin bicis», hacia
  donde va cada estación.
- El cian es solo de la cobertura y los escenarios.

## El tiempo

- **La franja** de abajo es el mando y a la vez la gráfica del día: hacia arriba, las estaciones sin
  bicis; hacia abajo, las llenas, a la misma escala. El fondo es el cielo de ese día y el sol marca la
  hora. Un tramo sin datos corta la figura: no baja a cero.
- Se arrastra, se usa con el teclado (5 minutos por flecha) y corre a 15, 30 o 60 minutos por segundo.
- Abre en el último laborable importado a las 08:30. Una fuente al día abre en su último dato.
- **La primera visita a la ciudad amanece**: el sol sale de las 05:35 a las 08:30 en cinco segundos. Cualquier
  gesto lo salta; no sale con un enlace a algo concreto ni con «reducir movimiento».
- **El día en un minuto**: hasta seis escenas calculadas con los datos de ese día (la madrugada, la
  parte alta que se vacía, la baja que se llena, la estación que más cambia…). Si un día no da para una
  escena, no sale. No hay frases escritas a mano para un día concreto.

## Composición

De «Explorar la ciudad» (la portada, más arriba):

- **Escritorio.** El mapa ocupa la ventana. Arriba a la izquierda, la hora enorme y una frase que
  resume la ciudad; en el centro, las lentes; a la derecha, un panel de 376 px; abajo, la franja.
- **Móvil.** El mando es una hoja con tres alturas: baja (la franja y las lentes), media y alta. Con
  una ficha o una lente distinta de Estado abre a media altura, para que el mapa siga a la vista.
- Esquinas con chaflán, como las del Eixample. Superficies opacas: ni cristal ni degradados de adorno.

## Tipografía

Archivo variable (SIL OFL), en dos anchos: extendida para la hora y los títulos, normal para leer. La
hora es el titular: hasta 128 px en escritorio y 72 en móvil. Va servida con la web, también dentro
del mapa.

## Mapa

- Cámara inclinada 52° y girada 44,6° hacia el oeste: con la trama del Eixample derecha, el mar abajo
  y la montaña arriba, como se dibuja la ciudad aquí.
- Relieve sombreado con la dirección del sol; edificios en 3D desde la escala de barrio.
- Nombres de calle como en la placa y cortos («Av. Diagonal», «Pg. de Gràcia»). Metro, parques y
  números de portal al acercarse. Carriles bici en verde, solo los que OpenStreetMap dibuja aparte de
  la calzada: no están todos y se dice.
- Sin WebGL2, o si el mapa falla, un aviso lo dice y la lista sigue funcionando.

## La ficha de una estación

Bicis y anclajes en grande; debajo, los anclajes uno a uno, como están en la calle. Después, su curva
de ese día, cómo suele estar (por hora, en laborables y en fin de semana), las cinco más cercanas y sus
altas, bajas y cambios con fecha. Si la suma no llega a la capacidad, los que faltan salen como «sin
explicar». «Salir de aquí» y «Llegar aquí» la ponen en «Mi trayecto».

## Buscar

- «¿Qué buscas?»: todo, una bici, una eléctrica o aparcar. Cambia el número, el filtro y lo que se
  atenúa en un solo gesto.
- La leyenda es también el filtro y lleva los recuentos. El buscador encuentra por nombre, calle,
  barrio o distrito, sin acentos, en catalán o en castellano. Con un número de portal, salen primero las más
  próximas de esa calle y se dice que en ese número no hay ninguna. Quien busca una calle no recibe el barrio
  entero (`features/stations/search.ts`).
- «Cerca de mí» pide la ubicación solo al pulsarlo. No sale del navegador, no va en la URL y «Copiar
  enlace» quita la posición del mapa mientras se sepa.

## Límites a la vista

«Qué muestra y qué no» (`vista=limites`) lo explica en un solo sitio: de cuándo son los datos, qué no
dicen, los huecos hora a hora, las altas y bajas, qué estaciones no informan y por qué, qué entró en
cada importación y de dónde sale cada cosa, incluidos el relieve y la luz.

## Nombres e idiomas

- La fuente publica «AV. CAN MARCET, 3» y la web escribe «Av. Can Marcet, 3» sin cambiar el dato
  guardado (`features/stations/names.ts`). Las erratas se corrigen a mano solo si no admiten duda.
- Castellano, catalán e inglés (`src/i18n`), con la misma forma: si a uno le falta un texto, no
  compila. El idioma va en la URL. Los nombres de estación, barrio y distrito no se traducen y llevan
  `lang="ca"`.
- `/contrato.html` es el contrato OpenAPI legible, con los mismos colores e idiomas y sin mapa.

## Contraste medido

Ratios WCAG con los colores de `tokens.css` (22-12-2026):

| Par | Día | Noche |
| --- | --- | --- |
| Texto / panel | 17,2 | 14,6 |
| Texto secundario / panel | 8,1 | 9,8 |
| Texto terciario / panel | 5,4 | 6,9 |
| Texto terciario / fondo de control | 4,7 | 5,9 |
| Foco / panel | 5,6 | 8,2 |
| Número sobre «con bicis» | 9,6 | 11,8 |
| Número sobre «pocas» | 5,2 | 6,8 |
| Número sobre «llena» | 6,1 | 6,0 |
| Rojo «sin bicis» / panel | 6,0 | 4,4 |

Límite conocido: el ámbar sobre blanco se queda en 1,8. No lleva texto, y cada columna tiene una cara
en sombra, el número y su fila en la lista; pero suelto no bastaría.
