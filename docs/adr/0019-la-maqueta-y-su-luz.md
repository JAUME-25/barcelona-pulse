# 0019. La maqueta: columnas propias en WebGL, relieve propio y el sol de cada hora

Fecha: 2026-12-22. Estado: aceptada. Matiza la ADR 0007 (mapa base de OpenFreeMap).

## Contexto

El diseño anterior era el estilo oscuro de OpenFreeMap con iconos encima. A escala de ciudad los 540
marcadores se tapaban y no decían cuántas bicis había, y al moverse en un móvil el mapa se quedaba en
48 fotogramas por segundo por los números dentro de los iconos.

## Decisión

- **Columnas en una capa propia de WebGL2** (`features/scene/ColumnsLayer.ts`) dentro de MapLibre:
  una sola llamada de dibujo por parte, con instancias. La altura es el número de bicis. El paso de un
  estado al siguiente lo hace la GPU; el número es siempre el del dato, no el de la animación.
- **Estilo escrito entero en el repositorio** (`features/scene/style.ts`): pocas capas, blancas. De
  OpenFreeMap solo se usan las teselas vectoriales; las fuentes y los pictogramas van con la web.
- **La luz es la hora.** `sun.ts` calcula dónde está el sol sobre Barcelona en el instante mostrado
  (aproximación de la NOAA). De ahí salen el color del suelo, la dirección y el largo de las sombras y
  el modo oscuro de la interfaz. Es astronomía, no un dato de la fuente, y la ficha «Qué muestra y qué
  no» lo dice. No es meteorología: un día nublado se ve igual.
- **Relieve propio** (1,4 MB en `public/relief`, hecho con `scripts/build-relief.mjs` a partir de
  Terrain Tiles): Barcelona es una ladera y esa ladera explica por qué la parte alta se vacía.

## Consecuencias

- 60 fotogramas por segundo en escritorio y en móvil emulado con el día corriendo (antes, 48 en móvil).
- Ningún servidor nuevo: la política de seguridad de nginx no cambia (comprobado con ella puesta).
- El código de WebGL es nuestro y hay que mantenerlo. Si se pierde el contexto se vuelve a crear, y
  sin WebGL2 la lista sigue funcionando.
- Las columnas de detrás pueden quedar tapadas por las de delante. Los distritos, la lista y girar el
  mapa lo resuelven.
