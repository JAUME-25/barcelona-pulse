# Caso técnico: Barcelona Pulse

¿Habrá bici, y sitio donde dejarla? Pones tu trayecto de siempre en Bicing y la web cuenta en cuántos
días salió bien, qué estación de al lado habría ido mejor y a qué hora convenía salir. Detrás está la red
entera en un mapa, a cualquier hora de los días importados. De cada dato se dice de dónde sale y de cuándo
es.

Proyecto propio de Jaume Pérez Sentís para su portfolio. Lo ha hecho con un asistente de IA para
programar; suyos son el alcance, las reglas de datos, las fuentes, la portada (elegida entre tres
propuestas), la revisión y la decisión de publicar.

| | |
| --- | --- |
| Demo | https://pulse.jaumeperez.com, con las cuatro semanas del 4 al 31 de mayo de 2026 |
| Código | https://github.com/JAUME-25/barcelona-pulse, licencia MIT |
| Datos | Histórico de Bicing y distritos del Ajuntament de Barcelona (CC BY 4.0) |
| Estado | En producción desde el 6 de octubre de 2026; renovada entera el 22 de diciembre |

## El problema

Bicing publica cada cinco minutos el estado de sus estaciones, unas 540. Lo que se puede descargar
sin registrarse es un archivo por mes: dos .7z con CSV. Agosto de 2026 son 3 987 120 filas de
estado y otras tantas de información, que repiten el nombre y la ubicación de cada estación en
cada instantánea: 870 MB descomprimidos de datos que casi no cambian. Hay horas sin
instantáneas, estaciones que llevan meses sin informar y filas que se contradicen.

Al convertir eso en un mapa, es fácil decir más de lo que dicen los datos: pintar como vacía una
estación de la que no se sabe nada, o una hora sin datos como una caída a cero. Y un mapa correcto
tampoco le resuelve nada a quien coge la bici cada mañana. Barcelona Pulse intenta las dos cosas: ser
útil y no decir de más.

## Qué hace

**Mi trayecto, la portada.** Una frase que se rellena: «Voy de A a B los laborables a las 8:00». La
respuesta son días, no porcentajes. El ejemplo con el que abre es real: de França Xica, 4 a Sancho de
Ávila, 60-64 salió bien 3 de 19 laborables de mayo; cogiéndola en Paral·lel, 146 bis y dejándola en
Meridiana, 47, 18 de 19. Debajo:

- **A qué hora salir:** un gráfico que es también el mando, una hora arriba y abajo.
- **La vuelta:** el mismo trayecto al revés, y en cuántos días salieron bien las dos cosas.
- **Si te falla la de siempre:** esperar o ir a otra. En el ejemplo, de los 11 días sin bici, esperar un
  cuarto de hora lo arreglaba en 4; ir a Paral·lel, 132, a 339 m, en los 11.
- **Día por día:** cada día lleva al mapa, a esa hora y en esa estación, para comprobarlo.

**Explorar la ciudad.** Un mapa y cuatro lentes, cada una con su pregunta:

| Lente | Pregunta |
| --- | --- |
| Estado | ¿Qué había en cada estación a esta hora? |
| Cambios | ¿Dónde se acumulan y dónde se vacían las bicis entre dos horas? |
| Ritmos | ¿Cómo es un laborable o un fin de semana típico? |
| Cobertura | ¿Qué parte de la ciudad tiene una estación cerca (el 56 % a 300 m), y qué pasa si se añade, mueve o quita alguna? |

**Qué muestra y qué no.** Una hoja con de cuándo son los datos, los huecos hora a hora, qué estaciones
no informan y por qué, las altas y bajas, qué entró en cada importación y lo que la aplicación no dice.
Todo, en castellano, catalán e inglés.

## Decisiones

**Contar lo que pasó, no predecir.** La portada dice en cuántos de los días importados había bici al
salir y hueco al llegar. Un día sin dato no cuenta ni a favor ni en contra, y se dice cuántos son. Los
laborables descuentan los festivos de Barcelona: el 25 de mayo de 2026, Segunda Pascua, es fiesta. La API
da los hechos, día por día, y la regla que elige estación está en un solo archivo de la web: la de
siempre si valió al menos el 95 % de los días; si no, la más cercana que llegue. Si cambiar no da más días
buenos, no propone andar. El trayecto se guarda en el navegador, no en el servidor.

**Tres tipos de dato que no se mezclan.** Observado (el histórico), sintético (una demo inventada,
para probar sin datos reales) e hipotético (los escenarios de cobertura). Cada fuente declara su tipo y
no lo puede cambiar, y cada vista enseña una sola fuente. Los escenarios no se guardan: viajan en la URL
y se calculan al pedirlos, así que ninguna tabla tiene estaciones inventadas.

**Sin dato no es cero.** El estado de una estación en el instante T es su última observación
anterior o igual a T, si no tiene más de 15 minutos. El margen sale de medir el archivo: las
estaciones informan cada 361 s de mediana (p99, 375 s). Pasado ese margen, la estación sale «sin
dato reciente» y sus recuentos son nulos en la base de datos, en la API y en pantalla. Una
estación cerrada que publica ceros tampoco sale vacía. No se interpola: que cambie el número de
bicis no dice de dónde a dónde fue nadie.

**Una sola regla para todo.** El mapa, el día entero, la línea temporal, Ritmos y la portada usan esa
misma regla. Las pruebas de integración comparan cada paso del día y de la línea temporal con el estado
pedido para ese instante. Lo que decide si una estación está vacía, llena o con pocas está escrito dos
veces, una en SQL y otra en la web: si cambia una, hay que cambiar la otra.

**El tiempo es el mando.** Una franja con el cielo de ese día sirve para moverse y es a la vez la
gráfica: hacia arriba, las estaciones sin bicis; hacia abajo, las llenas. La web baja el día entero de una
vez, así que cambiar de hora, reproducir o comparar dos horas no pide nada más.

**Diseño: la maqueta.** Barcelona blanca, como la maqueta de un arquitecto, y cada estación una columna
tan alta como bicis tiene. La ilumina el sol de esa hora de ese día, calculado; de noche se encienden las
avenidas y la interfaz pasa a oscuro. El color es de los datos, y ningún estado depende solo de él: forma,
altura y número dicen lo mismo.

**Medir en metros.** Las ubicaciones se guardan en WGS84, pero distancias y superficies se
calculan en metros, no en grados. La cobertura usa EPSG:25831, el sistema del Ajuntament: Web Mercator
alarga las distancias 1,33 veces en Barcelona. Es la unión de los círculos, sin contar dos veces los
solapes, recortada a un área de estudio declarada: Barcelona (101,7 km²) o uno de sus distritos.

**Un monolito modular.** Una API ASP.NET Core que lleva la ingesta en el mismo binario, como línea
de comandos y sin endpoint HTTP; una web estática, y PostgreSQL con PostGIS. Sin colas ni
servicios aparte mientras ninguna medición los pida. El contrato OpenAPI se genera al compilar,
los tipos de la web salen de él y la CI falla si alguno no está al día.

**Importaciones que se pueden repetir y revisar.** Una observación se identifica por estación e
instante observado: importar dos veces el mismo día no duplica nada. Cada ejecución guarda qué
archivo entró y su sha256, cuántas filas eran nuevas, repetidas, contradictorias o rechazadas, y
cada rechazo con su motivo. Nombre, ubicación y capacidad van en versiones con fecha, para que un
cambio no reescriba el pasado.

**Solo fuentes con licencia clara.** El feed GBFS del operador es público, pero no publica licencia: no
se usa, tampoco como sustituto. El tiempo real saldría del portal municipal, con un token personal. El
servicio que lo pide cada cinco minutos está hecho y apagado.

## Dificultades reales

**La consulta central se hacía más lenta con cada día importado.** «Para cada estación, su última
observación anterior a T», escrita con LINQ, EF Core la traducía como un `ROW_NUMBER()` sobre
todo el histórico: 119 ms con un solo día. En SQL explícito, con `LEFT JOIN LATERAL`, baja por el
índice `(station_id, observed_at)` una vez por estación: 14–16 ms por petición (6 ms en
PostgreSQL). Medida después con una semana y con dos, tarda lo mismo en los dos casos.

**Reproducir un día costó tres versiones.** Con una petición por paso de 5 minutos, a los 20 s la API
respondía 429 y el mapa se congelaba. Con una hora por petición desaparecieron los 429, pero un día eran
2,6 MB y 43,7 s a la velocidad más alta. Ahora el día va entero en una respuesta, con un carácter por
estación y paso: 161 KB y 24,2 s. «_» es sin cifra y «0» es cero, también en ese formato.

**Las estaciones se tapaban.** A escala de ciudad, 540 iconos planos no dejaban ver cuántas bicis había, y
mover el mapa en un móvil emulado bajaba a 48 fotogramas por segundo por los números dentro de los
iconos. Las columnas son ahora una capa propia de WebGL2 dentro de MapLibre, y el reloj vive fuera de
React: el mapa va fotograma a fotograma y los componentes solo cambian cuando cambia el dato. 60 fps, sin
tareas largas.

**Los huecos tardaban 12,5 s en salir.** La rejilla calculaba las cuatro semanas de mayo la primera vez que
alguien la abría tras arrancar la API. Precalcularla al desplegar, y después al arrancar, solo escondía el
problema. La solución fue una tabla de resumen que la ingesta mantiene en su misma transacción: en
producción, cada semana pasó de unos 2 900 ms a unos 10. La misma idea, por estación y hora, sostiene
Ritmos.

**Un dato de 2025 estiraba el calendario.** Una estación repite desde junio de 2025 la misma hora
de último informe. El dato es correcto (por él sale «sin dato reciente»), pero el periodo de la
fuente pasaba a decir «de junio de 2025 a agosto de 2026». Los días que se pueden ver salen ahora de lo
que cubre cada importación terminada.

**El archivo se repite y se contradice.** La información de estaciones se reduce a los momentos
en que algo cambia. En un solo día hay 202 casos de la misma estación en el mismo instante con
cifras distintas: se conserva la primera y se cuentan, en vez de elegir en silencio. Los .7z se
leen en streaming: los dos de agosto (256 y 870 MB descomprimidos) en 1–2 s cada uno, con menos
de 40 MB de memoria.

**El portal bloquea al servidor.** Open Data BCN contesta 403 a todo lo que pide el VPS de producción y
200 a una conexión doméstica. No se sortea: los archivos se descargan aparte, se suben y se importan desde
disco con el mismo código, que registra su sha256 igual que si los hubiera descargado. Por eso el tiempo
real sigue apagado.

**Detrás de nginx, todas las visitas eran la misma IP.** Compartían el límite de 120 peticiones
por minuto. La API usa ahora `X-Forwarded-For`, pero solo si la conexión llega de la red de
Docker del proyecto: desde fuera, nadie puede hacerse pasar por otra IP.

**Que no pase nada también hay que explicarlo.** Una estación nueva en Navas no ganaba superficie (la zona
ya estaba cubierta) y parecía que la aplicación no respondía. Ahora cada estación nueva o movida enseña su
círculo de alcance, y un aviso dice por qué la cifra no cambia. Por el camino apareció otro caso: restos de
coma flotante (1e-8 m²) contaban como superficie ganada. Las superficies se redondean al metro cuadrado.

**Fallos que solo salen usándola.** En el móvil, deslizar la página por encima del gráfico de la portada
cambiaba la hora de salida: ahora espera a saber si el gesto es horizontal. A 320 px, «−1686» se leía
«−168». Los dos tienen ya su prueba.

## Mediciones

En local: Windows 11, API y PostGIS en Docker en el mismo equipo, compilación de producción y Chromium con
GPU. El móvil es emulado, a 375 × 812. Sin ventana, Chromium pinta el mapa por software, así que la fluidez
se mide con la GPU.

La web, medida el 22 de diciembre de 2026:

| Qué | Resultado |
| --- | --- |
| Un día entero (local) | 161 KB; 1,0 s la primera vez, 19 ms después |
| Reproducirlo a la velocidad más alta (local) | 24,2 s a 60 fps en escritorio y móvil, ninguna tarea larga |
| Una estación de la portada con sus vecinas (local, 42 días) | 5–12 KB; 0,3–1 s la primera vez, 3 ms después |
| Ritmo de toda la red (local, 42 días) | 0,52 s la primera vez, 5 ms después |
| Abrir la portada, hasta ver la respuesta (producción) | 0,60 s en escritorio y 1,14 s en móvil |
| Abrir la ciudad, hasta ver las cifras de la hora (producción) | 1,03 s en escritorio y 2,05 s en móvil |
| JavaScript comprimido | 146 KB la aplicación y 282 KB el mapa, aparte, más 144 KB de su worker |

Las dos de producción son medianas de cinco cargas sin caché del navegador, desde una conexión doméstica,
con los tiempos del propio navegador y, en móvil, la CPU cuatro veces más lenta.

La API y la ingesta, medidas en octubre de 2026 y sin repetir desde entonces:

| Qué | Resultado |
| --- | --- |
| Estado de la red en un instante (540 estaciones, un día real) | 14–16 ms de mediana, 29 KB comprimido |
| El mismo estado con una semana y con dos (1,08 y 2,16 millones de observaciones) | 27 ms en los dos casos |
| Una semana de huecos (producción) | unos 10 ms, 84 la primera tras arrancar; antes del resumen, unos 2 900 |
| Cobertura de la red real a 300 m | 0,33–0,37 s, 35 KB comprimido |
| Importar un día / una semana del histórico | ~19 s / 72 s (925 784 observaciones) |
| Datos en producción, mayo de 2026 | 28 días, 4 229 260 observaciones, 547 estaciones; con dato, el 98,5 % de las estaciones de media y ningún paso vacío |

Detalle: [arquitectura](architecture.md#mediciones-de-la-renovación-22-12-2026).

## Pruebas

- 266 pruebas de backend, unitarias y de integración contra PostGIS real (no un proveedor en
  memoria), y 283 de la web, unitarias y de componentes. La CI las pasa y comprueba además el
  formato, el lint, los tipos, que el contrato OpenAPI esté al día y que no falte ninguna
  migración.
- 41 pruebas de humo con Playwright en escritorio y móvil, también en la CI: levanta la API y
  PostGIS con Docker Compose e importa el demo. Las capturas con el mapa real se hacen en local.
- Casos buscados a propósito: días de 23 y 25 horas en los cambios de hora, huecos, festivos, estaciones
  cerradas que publican ceros, recuentos ausentes que no suman cero, cada paso del día igual al estado
  de ese instante, un círculo de 300 m que mide lo que debe, dos estaciones en el mismo punto que
  cuentan una vez, el mismo escenario con la misma respuesta byte a byte y el navegador en la zona
  horaria de Nueva York, para que las horas sigan siendo las de Barcelona.

Son los recuentos de la CI de `fe98654`, la versión publicada.

## Límites

- No es tiempo real: son cuatro semanas de mayo de 2026. El servicio está hecho, pero solo se ha probado
  con un portal simulado, y falta que el de verdad admita la IP del servidor.
- No predice. Con 19 laborables, un día pesa un 5 %: por eso la portada dice «18 de 19» y no un porcentaje.
- Hay una foto cada cinco minutos. Que a los diez minutos hubiera bici no asegura que la cogiera quien
  esperaba. Los tiempos a pie y en bici son estimaciones sobre la línea recta.
- La cobertura es geometría en línea recta sobre la superficie: no es tiempo a pie, ni
  población, ni demanda. Collserola, Montjuïc y el puerto cuentan como cualquier otra zona.
- No se ha probado en un teléfono de verdad, solo emulado, ni en Safari. En Firefox, las cuatro lentes en
  escritorio.
- Añadir y mover estaciones en Cobertura funciona con el teclado, pero no se ha probado con un lector de
  pantalla.
- En el mapa, las columnas de delante pueden tapar a las de detrás. La lista, los distritos y girar el mapa
  lo resuelven.
- El ámbar de las columnas contrasta poco sobre el blanco (1,8). Lo compensan la cara en sombra, el número y
  la lista.
- El mapa base es un servicio gratuito sin garantía (OpenFreeMap). Si falla, o si no hay WebGL2, la lista de
  estaciones sigue funcionando.
- La API responde en castellano: la web traduce los textos de la API que conoce (fuentes y supuestos de la
  cobertura) y uno nuevo saldría en castellano hasta traducirlo.

## Ficha técnica

| | |
| --- | --- |
| API | .NET 10, ASP.NET Core, EF Core con Npgsql y NetTopologySuite; SQL explícito donde EF no rinde |
| Datos | PostgreSQL 18 con PostGIS 3.6; SharpCompress para leer los .7z |
| Web | React 19, TypeScript, Vite y MapLibre GL JS 6 con estilo propio, una capa de WebGL2 para las columnas y teselas de OpenFreeMap; cliente tipado desde OpenAPI |
| Pruebas | xUnit v3, Vitest y Playwright |
| Entrega | Docker Compose, GitHub Actions y un VPS de Hetzner gestionado con Laravel Forge, detrás de nginx; monitor externo cada 5 minutos |

Más detalle: [qué cambió en la renovación](renovacion-2026-12.md), [arquitectura](architecture.md),
[decisiones (ADR)](adr/), [modelo de datos](data-model.md), [fuentes](data-sources.md) y
[despliegue](despliegue.md).
