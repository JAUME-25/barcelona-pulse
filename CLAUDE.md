# Barcelona Pulse: instrucciones para Claude

Proyecto propio de Jaume para el portfolio de jaumeperez.com. Mapa de estaciones de Bicing con
procedencia visible de los datos. Estado y siguiente paso: `docs/roadmap.md`.

## Reglas de datos (no negociables)

- Observado, demo sintética y escenario hipotético no se mezclan nunca: ni en tablas, ni en la
  API, ni en la interfaz. Una fuente no cambia de tipo (lo impide `StationIngestor`).
- Falta de dato no es cero. Estación cerrada no es estación vacía. Los recuentos ausentes son
  `null` de punta a punta.
- Instantes en UTC (`timestamptz`); se muestran en `Europe/Madrid`. Una hora sin zona no se
  convierte por suposición: se rechaza (`Instants.TryParseExplicit`).
- Los identificadores de estación se guardan como texto, tal como los publica la fuente.
- Estado en un instante T: última observación ≤ T dentro de la tolerancia de la fuente; fuera
  de ella, desconocido. Sin interpolar (ADR 0005).
- Metros y superficies nunca sobre grados: EPSG:25831 o `geography` (ADR 0004).
- No se dice «En directo» sin una integración con frescura comprobada.

## Cómo se trabaja aquí

- Bloques pequeños, cada uno comprobado antes del siguiente. Sin commit ni push si Jaume no
  los pide.
- Commits a nombre de Jaume (la identidad git configurada), en español y al estilo
  `feat(B2): …` / `docs: …`, sin líneas `Co-Authored-By` ni menciones a Claude.
- El repositorio es público: nada de secretos, tokens ni datos personales en código, commits,
  logs o issues. Un secreto que llegue a un commit se da por expuesto: se revoca. Tampoco
  códigos de seguimiento de peticiones o tickets (con el código se consulta y se valora la
  petición): se quedan en el correo y en la memoria de la sesión.
- Un cambio de esquema lleva su migración. Un cambio de contrato HTTP lleva el documento
  OpenAPI regenerado (se hace al compilar) y los tipos del cliente (`npm run gen:api`).
- SQL espacial y consultas EF se prueban contra PostGIS real, no con un proveedor en memoria.
- Una pantalla no está hecha hasta usarla en el navegador: escritorio y móvil (320–375 px).

## Comandos

```bash
docker compose up -d --build api                                   # PostGIS + migraciones + API
docker compose run --rm api ingest demo                            # importar el demo (idempotente)
docker compose run --rm api ingest bicing-archive --day 2026-08-20  # un día real del histórico
docker compose run --rm api ingest bicing-live --status-file a.json --info-file b.json  # una instantánea del feed (token)
docker compose run --rm api purge bicing-bcn --day 2026-08-20      # qué borraría (con --yes, lo borra)
docker compose run --rm api ingest study-areas                     # áreas de estudio de la cobertura (B4)
docker compose run --rm api summarize bicing-bcn                   # recalcular los resúmenes del histórico (ADR 0015 y 0017)
docker compose run --rm -e BP_REQUIRE_DB=true sdk dotnet test      # pruebas de backend
docker compose run --rm --no-deps sdk dotnet format BarcelonaPulse.slnx --verify-no-changes
npm --prefix apps/web run dev                                      # web en http://localhost:5173
npm --prefix apps/web test                                         # vitest
npm --prefix apps/web run test:e2e                                 # humo con Playwright
node scripts/build-relief.mjs                                      # relieve de la web (Terrain Tiles)
```

En este equipo no hay SDK de .NET instalado: todo lo de .NET va por el contenedor `sdk`.

Producción: `pulse.jaumeperez.com` en el VPS de Forge, con `infra/compose.prod.yml` y
`infra/deploy.sh` detrás del nginx de Forge (`docs/despliegue.md`). Al servidor no se entra:
Jaume ejecuta los comandos en Forge y pega la salida.

## Trampas conocidas

- `ExecuteSqlRaw` trata el SQL como cadena de formato: nada de llaves literales (`'{}'`); usa
  `ARRAY[]::text[]` o parámetros.
- Npgsql 10.0.3 no tiene `EF.Functions.IntersectsBbox`; `geom.Intersects(rect)` se traduce a
  `ST_Intersects` y usa el índice GiST.
- `dotnet ef ... -c` es `--context`, no la configuración: usa `--configuration`.
- En Windows, `localhost` puede tardar ~200 ms (prueba IPv6 primero): usa `127.0.0.1`.
- MapLibre 6 exige WebGL2, solo ESM y `setWorkerUrl` con `?worker&url` en Vite.
- `openapi-fetch` capturaría `fetch` al crearse: el cliente lo resuelve en cada petición para
  poder simularlo en pruebas.
- TypeScript 5.9 a propósito: typescript-eslint y openapi-typescript aún no admiten TS 7.
- No edites archivos con `sed` o heredocs si llevan `${...}`, comillas invertidas o barras: usa
  Edit o Write.
- La consulta del estado en un instante es SQL explícito (ADR 0008): EF la traducía con
  `ROW_NUMBER()` sobre todo el histórico. Si cambian columnas de `station_observations`, revísala.
- `returning` es palabra reservada de PostgreSQL: no la uses como alias.
- La cobertura (ADR 0013) se mide en EPSG:25831: las áreas de estudio ya se guardan así y los
  puntos se transforman con `ST_Transform`. Nunca áreas ni buffers sobre 4326.
- EF no traduce un `Where` sobre un registro ya proyectado (`Select(new X(...)).Where(x => x.Id
  == …)`): filtra la entidad y proyecta después.
- El recuento de observaciones de cada fuente (`data_sources.observation_count`) lo llevan la
  ingesta y `purge` en su transacción (ADR 0012): si se borran observaciones por otra vía,
  descuadra.
- Los dos resúmenes del histórico (`Features/History/HistorySummaries.cs`: `timeline_summaries`, la red
  por paso, ADR 0015, y `station_hours`, cada estación por hora, ADR 0017) los mantienen la ingesta y
  la purga en su transacción. La precedencia de la leyenda está en SQL una sola vez
  (`Features/Stations/AvailabilitySql.cs`) y en la web otra (`availability.ts`): si cambia una, cambia
  la otra, y después se recalcula con `summarize`. Lo vigila
  `Every_step_matches_the_map_at_that_instant`. Si se borran observaciones por otra vía que `purge`,
  descuadran: `summarize` lo arregla.
- El patrón de la estación (`Features/Stations/StationPattern.cs`) necesita el JIT apagado (0,9 s en vez
  de 28 ms), se guarda en la caché con la versión de la fuente y pasa por un `ComputationGate` (2 a la
  vez, 5 s de espera, luego 503 con `Retry-After`). El paso es estático: las pruebas que lo ocupan van
  en la colección `station-pattern` con las demás que piden patrones.
- El día entero (ADR 0016, `DayQuery.cs` y `features/day/day.ts`) lleva un carácter por paso: «_» es
  sin cifra y «0» es cero. Un estado nuevo pide letra en los dos lados y en la descripción del
  contrato. El día, los días, el ritmo y el patrón se guardan ya comprimidos (`CompressedJsonCache`).
- Las respuestas llevan ETag con la versión de los datos (`Infrastructure/DataVersion.cs`, ADR
  0014): la línea temporal (y su caché) con la de su rango; el estado, el detalle, el
  día entero, el ritmo y el patrón con la de toda la fuente, porque llevan atributos de estación (`firstSeenAt`,
  `lastSeenAt`, versiones) que cualquier día importado cambia. Si una consulta nueva depende de
  datos de otros días, su versión tiene que cubrirlos, o servirá un 304 (o una caché) viejo.
  «Ahora» no se valida.
  La versión lleva la compilación (`DataVersion.Build`) y el periodo de una ingesta es el de sus
  filas nuevas: una observación de 2025 repetida en cada archivo no lo estira (si lo hiciera,
  cada ingesta tocaría todos los rangos).
- `station_versions` tiene una restricción `EXCLUDE` (no hay dos versiones de una estación
  vigentes a la vez) diferida al commit: dentro de la transacción de la ingesta se puede cerrar
  y abrir en cualquier orden; si al confirmar quedan dos vigentes, la ingesta entera falla.
- Un `MAX(observed_at)` sobre el join de observaciones y estaciones recorre todo el histórico
  (~100 ms con una semana): usa `StationQueries.LatestObservationAsync`, que va por estación.
- Moverse por el día no pide nada: la web baja el día entero (`useDay.ts`, guarda 6). Si un cambio hace
  que reproducir pida algo por paso, está mal.
- El humo se pasa sin nada más en marcha: con las pruebas del backend a la vez, que usan la misma base,
  fallan esperas que a solas pasan.
- El límite de la API es 120 peticiones por minuto e IP en producción y 600 en el Compose local
  (`API_RATE_LIMIT`): el humo en paralelo agotaba los 120.
- «Qué muestra y qué no» pide una línea temporal por semana importada y la guarda en la página
  (`features/limits/quality.ts`). Se lee de `timeline_summaries`: milisegundos, sin caché.
- Una estación sin ninguna observación hasta el momento mostrado no «nunca ha informado»: al
  principio del periodo importado puede no haber empezado aún. Se dice «Ningún dato hasta este
  momento».
- Los nombres de estación se enseñan con `stationName` (`features/stations/names.ts`): la API y
  la base de datos guardan el de la fuente («LA RAMBLA, 75») y la pantalla dice «La Rambla, 75».
  Una prueba que busca una estación en pantalla usa el nombre legible. Una errata nueva de la
  fuente se corrige en `CORRECTIONS` solo si no admite duda.
- Un texto nuevo de la interfaz va en `src/i18n/es.tsx`, `ca.tsx` y `en.tsx` (TypeScript avisa si
  falta en uno) y se lee con `t()` al pintar, no en una constante de módulo: al cambiar de idioma
  la app se vuelve a montar, pero una constante se quedaría en el idioma de entrada. Las pruebas
  van en castellano (Vitest por defecto; Playwright con `locale: 'es-ES'`).
- Las traducciones de los supuestos de la cobertura van por posición y solo para
  `cobertura-geometrica` v1 con 7 supuestos: si cambian en `CoverageQuery.Model`, sube la versión
  o cambia también `ca.tsx` y `en.tsx`, o saldrán supuestos que no son.
- La fluidez se mide con la compilación de producción y la GPU (`e2e/reproduccion.measure.ts`): en el
  servidor de desarrollo React va varias veces más lento y, sin ventana, Chromium pinta WebGL por
  software.
- Hay dos páginas en la misma SPA: la portada (`features/trip/TripPage.tsx`) y «Explorar la ciudad»
  (`app/App.tsx`). Decide `app/page.ts`: un parámetro nuevo de la ciudad va en `CITY_PARAMS`, o su enlace
  abrirá la portada. La ciudad lleva siempre `modo` (`modo=estado`); en el humo, `open` abre la ciudad y
  `openTrip`, la portada.
- La portada cuenta lo que pasó y no predice (ADR 0020): la API da hechos (`Features/Trips`) y la regla
  está solo en `features/trip/trip.ts`. Cambiar la hora, la bici o la estación no pide nada.
- Los festivos salen de `Infrastructure/BarcelonaCalendar.cs`: la portada, Ritmos y el patrón de la ficha los
  cuentan con el fin de semana. En el contrato, los campos de Ritmos siguen llamándose `weekdays` y
  `weekendDays`.
- La regla de la portada está en `trip.ts`, y lo que junta un sentido, la vuelta y «si te falla», en `leg.ts`.
- El buscador (`features/stations/search.ts`) lo comparten la portada y la ciudad. Un nombre en castellano que
  no encuentra nada se añade a `SAME_WORD`, sin acentos.
- Los iconos de `public/icons` salen de `favicon.svg` con `e2e/iconos.capture.ts`. El manifiesto es
  `manifest.json` y no `.webmanifest`: ese tipo no está en el nginx de Forge.
- Un control que se arrastra dentro de una página que se desplaza espera a saber si el gesto del dedo es
  horizontal (`Departures.tsx`): si actúa al apoyarlo, desplazar la página cambia el valor.
- El reloj (`features/day/clock.ts`) vive fuera de React y avisa de dos cosas: cada fotograma (mapa y
  franja) y cada paso del dato (componentes). Un componente suscrito a los fotogramas se carga los 60 fps.
- Las columnas son una capa propia de WebGL2 (`features/scene/ColumnsLayer.ts`): en las pruebas no hay
  mapa, lo sustituye `src/test/FakeCityMap.tsx`. `mockApi` y `renderApp` están en `src/test/app.tsx`.
- Tras editar varios archivos seguidos, Vite puede servir uno a medio escribir: espera un segundo y
  recarga antes de dar una captura por mala.
- El navegador integrado de Claude no pinta WebGL si su ventana no está al frente: el mapa se
  revisa con las capturas de Playwright (`e2e/capturas.capture.ts`, con `--grep captura`). En móvil,
  capturas de pantalla y no
  `fullPage`: en páginas largas Chromium deja el mapa en negro.
- La cobertura (ADR 0013) redondea las superficies al metro cuadrado: sin eso, una estación en
  zona ya cubierta «ganaba» 1e-8 m². «Sin cambio» en la web es ganar y perder 0 exactos.
- `infra/compose.prod.yml` se llama `barcelona-pulse`, como el entorno de desarrollo: para
  ensayarlo en local, `-p bp-prodtest` y otro `API_PORT`, o recrearía los contenedores de
  desarrollo. Y `infra/deploy.sh` no se ejecuta en Windows: su `npm ci` en un contenedor deja
  binarios de Linux en `node_modules`.
- El tiempo real (`Features/Ingestion/BicingLive/BicingLivePoller.cs`, ADR 0018) está apagado y no se ha
  probado contra el portal de verdad. No lo enciendas para probar: usa un portal simulado
  (`BicingLivePollerTests`). Ante 401, 403 o la redirección a `/tokens` se para hasta reiniciar.
- Detrás de nginx, el límite por IP depende de `ForwardedHeaders:KnownNetworks`: sin él, todas
  las visitas comparten los 120 por minuto de la IP del proxy.
- SharpCompress 1.0.0: `SevenZipArchive.Open(...)` (la documentación de `master` dice
  `OpenArchive`) y no escribe 7z. Los fixtures del histórico se generan con
  `node scripts/make-bicing-archive-fixtures.mjs` usando bsdtar.
- Importar un día real descarga ~25 MB del portal de Open Data BCN: no lo metas en pruebas ni
  en CI; para eso están los fixtures.
- `OperatorTestStationTests` migra la base solo hasta `RemoveOperatorTestStation` y añade a mano
  lo que el modelo de hoy espera (`purge_generation`, `altitude`, `timeline_summaries`,
  `station_hours`):
  una columna o tabla nueva en el modelo hay que añadirla ahí, o la prueba falla con «column …
  does not exist» o «relation … does not exist».
- Los fixtures del histórico (`tests/…/Fixtures/BicingArchive/*.7z`) se regeneran con
  `node scripts/make-bicing-archive-fixtures.mjs` al cambiar una columna; el CSV de información
  va junto al .7z para leerlo sin descomprimir.
- `stations.last_seen_at` es la primera publicación del último día en que la fuente lista la
  estación (el adaptador del histórico reduce cada día a sus cambios de atributos): se sabe el
  día de la baja, no la hora. `purge` no toca `stations`: un día quitado sigue contando como
  publicación. Si es un alta o una baja lo decide la web con los días importados
  (`features/stations/lifecycle.ts`): la API solo da las dos fechas.

## Diseño

La portada es «Mi trayecto»: una frase que se rellena y dos torres de días. Diseño «La maqueta»
(`docs/design.md`): la ciudad blanca, la luz del sol de la hora mostrada y las
estaciones como columnas. Colores de los datos en `apps/web/src/app/theme.ts`, los de la interfaz en
`src/styles/tokens.css`, la luz en `src/features/scene/light.ts`. Ningún estado depende solo del color.
El cian está reservado para cobertura y escenarios: no lo uses para otra cosa. La planta de la columna
es un octógono: una manzana del Eixample. No hay interruptor de tema: de noche, la interfaz es oscura.
