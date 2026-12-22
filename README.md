# Barcelona Pulse

¿Habrá bici, y sitio donde dejarla? Pones tu trayecto de siempre en Bicing y la web te dice en cuántos
días salió bien, qué estación de al lado va mejor y a qué hora salir. Detrás está la ciudad entera en una
maqueta: cada estación es una columna tan alta como bicis tiene, a la luz del sol de esa hora. Con datos
reales del archivo público del Ajuntament, los huecos a la vista y la procedencia de cada cifra.

![La portada: un trayecto, los días que salió bien y qué estaciones usar](docs/img/portada.jpg)

![Barcelona a las 08:30 del 20 de agosto de 2026](apps/web/public/og.jpg)

**Estado (22 de diciembre de 2026):** en marcha en https://pulse.jaumeperez.com con las cuatro semanas
del 4 al 31 de mayo de 2026. La renovación de diciembre (diseño, API y web) ya está publicada:
[qué cambia](docs/renovacion-2026-12.md). Detalle y lo que viene, en [docs/roadmap.md](docs/roadmap.md).

## Qué hay

- **Mi trayecto, la portada.** «Voy de A a B los laborables a las 8:00»: en cuántos de los días importados
  había bici al salir y hueco al llegar, con las de siempre y con las de al lado, cómo cambia saliendo
  antes o después, qué tal la vuelta y qué hacer si falla la de siempre. Es lo que pasó, no una previsión. Tu trayecto se guarda en tu navegador.
- **Explorar la ciudad: cuatro lentes sobre el mismo mapa.** Estado: qué había en cada estación a cada hora. Cambios:
  dónde se acumulan y dónde se vacían las bicis entre dos horas. Ritmos: cómo es un laborable o un fin
  de semana típico. Cobertura: qué parte de la ciudad tiene una estación cerca, y qué pasa si añades,
  mueves o quitas alguna.
- **El día en un minuto:** un relato de cada día calculado con sus datos, no escrito a mano.
- **«Qué muestra y qué no»:** de cuándo son los datos, los huecos hora a hora, qué estaciones no
  informan y por qué, y de dónde sale cada cosa.
- **Web** React + MapLibre con una capa propia de WebGL2, en castellano, catalán e inglés. Ver
  [docs/design.md](docs/design.md).
- **API** ASP.NET Core sobre .NET 10 con PostgreSQL 18 y PostGIS 3.6, con OpenAPI.
- **Ingesta** idempotente y con registro de cada ejecución: el histórico público por línea de comandos
  y, apagado hasta que se pida, el feed de tiempo real cada 5 minutos.

## Requisitos

- Docker Desktop con Compose v2. Basta para la base de datos, la API y las pruebas de backend:
  el SDK de .NET se ejecuta en un contenedor (`sdk`).
- Node.js 24 LTS (24.15 o posterior) y npm 11, para la web.
- Opcional: SDK de .NET 10.0.401 en el equipo, para el IDE y un ciclo más rápido.

## Arranque desde cero

```bash
cp .env.example .env
docker compose up -d --build api
docker compose run --rm api ingest demo
docker compose run --rm api ingest study-areas
npm --prefix apps/web ci
npm --prefix apps/web run dev
```

La web queda en http://localhost:5173 y la API en http://127.0.0.1:5080 (documento OpenAPI en
`/api/openapi/v1.json`, legible en http://localhost:5173/contrato.html; salud en `/health/live`
y `/health/ready`).

`docker compose up` arranca PostGIS, aplica las migraciones (servicio `migrate`) y después
levanta la API. `ingest demo` se puede repetir: la segunda vez informa de 0 observaciones nuevas
y 572 ya existentes. `ingest study-areas` carga las áreas de estudio de la cobertura (Barcelona y
sus 10 distritos, del Ajuntament); repetirlo deja lo mismo.

Para ver datos reales, importa un día del histórico de Bicing (descarga unos 25 MB del portal
de Open Data BCN y tarda ~20 s):

```bash
docker compose run --rm api ingest bicing-archive --day 2026-08-20
```

Para un periodo, hasta 31 días (una semana son ~930 000 observaciones, unos 200 MB en la base):

```bash
docker compose run --rm api ingest bicing-archive --from 2026-08-17 --to 2026-08-23
```

Con datos reales, la web los muestra por defecto. La portada admite
`?de=539&a=211&sale=08:00&vuelve=18:00&dias=finde&bici=electrica&viaje=20` (identificadores de origen;
`viaje`, en minutos). «Explorar la ciudad» se abre con `?modo=estado`, y la URL admite `&fuente=demo` o
`&fuente=bicing-bcn`, `&dia=2026-08-20&hora=08:30` (hora de Barcelona), `&estacion=<id de origen>`,
`&modo=balance&desde=07:00&hora=10:00` (Cambios), `&modo=ritmos`, `&vista=limites` y
`#mapa=zoom/lat/lon/rumbo/inclinación`. Para un escenario:
`&modo=experimentar&radio=300&area=barcelona&nuevas=2.166,41.3635&retiradas=48`
(`trasladadas=409:2.152,41.356` para mover una estación real). El idioma: `&idioma=es`, `ca` o `en`;
sin él, el del navegador y, si no es ninguno de los tres, inglés.

## Pruebas

| Qué | Comando | Necesita |
| --- | --- | --- |
| Backend: unitarias e integración con PostGIS real | `docker compose run --rm -e BP_REQUIRE_DB=true sdk dotnet test` | Docker |
| Web: unitarias y de componentes | `npm --prefix apps/web test` | Node |
| Web: lint, tipos y formato | `npm --prefix apps/web run lint`, `typecheck`, `format:check` | Node |
| Humo en navegador (escritorio y móvil) | `npm --prefix apps/web run test:e2e` | API con el demo y las áreas de estudio importados |

- Sin `BP_TEST_POSTGRES`, las pruebas de integración salen como **omitidas**, nunca como
  pasadas. Con `BP_REQUIRE_DB=true` fallan. Dentro del contenedor `sdk` la variable ya está
  definida.
- La CI pasa todas, también la de humo: levanta PostGIS, las migraciones y la API con Docker
  Compose, como aquí, e importa el demo y las áreas de estudio.
- La prueba de humo bloquea el mapa base para no depender de un servicio público: comprueba la
  lógica y que la aplicación sigue siendo usable sin mapa. El mapa conectado se revisa con las
  capturas de la portada y las cuatro lentes en escritorio y móvil (desde `apps/web`:
  `npx playwright test --config e2e/tools.config.ts --grep captura`). Necesitan los datos reales
  importados.

## Operación

- **Despliegue:** en el VPS de Forge, con la API y PostGIS en Docker detrás de nginx
  (`infra/`). Pasos, recursos y cómo quitarlo: [docs/despliegue.md](docs/despliegue.md).
- **Migraciones:** `docker compose run --rm migrate`.
- **Nueva migración:**
  `docker compose run --rm sdk sh -c "dotnet tool restore && dotnet ef migrations add NombreCambio --project apps/api/BarcelonaPulse.Api.csproj --output-dir Infrastructure/Migrations"`.
- **Contrato HTTP:** compilar la API regenera `apps/api/openapi/barcelona-pulse-api.json`, y
  `npm --prefix apps/web run gen:api` regenera los tipos del cliente. La CI falla si alguno no
  está al día con el código.
- **Demo:** `node scripts/generate-demo-fixture.mjs` lo regenera de forma determinista. Si cambia
  su contenido, reinicia la base local: la importación conserva las observaciones que ya tenían
  la misma clave.
- **Quitar días importados:** `docker compose run --rm api purge bicing-bcn --from 2026-08-24 --to 2026-08-30`
  dice qué borraría; con `--yes` lo borra. Volver a importarlos los recupera (ADR 0012).
- **Feed de tiempo real:** `docker compose run --rm api ingest bicing-live --status-file a.json --info-file b.json`
  importa una instantánea (los dos JSON de Open Data BCN, descargados con el token personal;
  `docs/data-sources.md`). Misma fuente que el histórico: lo repetido no se duplica. Con
  `BICING_LIVE_ENABLED=true` y el token en `.env`, la API lo pide sola cada 5 minutos (ADR 0018); sin
  probar todavía contra el portal real.
- **Resúmenes del histórico** (la red por paso y cada estación por hora): los mantienen la ingesta y
  la purga (ADR 0015 y 0017); si cambia la
  regla o se tocan las observaciones por otra vía, `docker compose run --rm api summarize bicing-bcn`
  los recalcula enteros (sin fuente, todas).
- **Reiniciar la base local:** `docker compose down` y `docker volume rm barcelona-pulse_db-data`.

## Problemas frecuentes

- **«Falta .env»** al usar Compose: copia `.env.example` a `.env`.
- **Puerto ocupado** (55432, 5080, 5173): cambia `DB_PORT` o `API_PORT` en `.env`; para el
  proxy de Vite, `VITE_DEV_API_TARGET`.
- **Peticiones a `localhost` lentas (~200 ms) en Windows:** usa `127.0.0.1`; los puertos se
  publican solo en IPv4.
- **«No se ha podido cargar el mapa base»:** no hay conexión con `tiles.openfreemap.org`. La
  lista de estaciones sigue funcionando.
- **Mezclar SDK local y contenedor:** no se pisan. En local se compila en `artifacts/`; en el
  contenedor, en un volumen.

## Estructura

```
apps/api/                 API, ingesta y migraciones (un proyecto, agrupado por funcionalidad)
apps/web/                 SPA React + Vite + MapLibre
tests/BarcelonaPulse.Api.Tests/   pruebas de backend (unitarias e integración con PostGIS)
scripts/                  generadores del fixture de demostración, de los del histórico y del relieve
docs/                     arquitectura, fuentes, modelo de datos, hoja de ruta, ADR y muestras
docker-compose.yml        PostGIS, migraciones, API y contenedor del SDK
.github/workflows/ci.yml  CI: API con PostGIS, web y humo en navegador
```

## Decisiones que conviene entender

- **Por qué este modelo de datos.** Cada estación tiene una identidad estable dentro de su
  fuente, sus atributos (nombre, ubicación, capacidad) van en versiones con fecha y cada
  observación se identifica por estación e instante observado. Así, repetir una importación no
  duplica nada y un cambio de ubicación no reescribe el pasado. Ver
  [docs/data-model.md](docs/data-model.md).
- **Cómo se detecta un dato desactualizado.** Para un instante T se toma la última observación
  anterior o igual a T. Si es más antigua que la tolerancia de su fuente, la estación pasa a «sin
  dato reciente» y sus recuentos quedan vacíos: no se rellena, no se interpola y no se supone
  vacía. Ver [ADR 0005](docs/adr/0005-estado-en-un-instante.md).
- **Qué significa la cobertura (B4).** La superficie a menos de cierta distancia en línea recta
  de alguna estación, medida en metros (EPSG:25831), sin contar dos veces los solapes y recortada
  a un área de estudio declarada: Barcelona (101,7 km², la unión de sus distritos) o un distrito.
  Con la red real del 20-8-2026 y 300 m, el 56 % de esa superficie. No es tiempo caminando, ni
  población cubierta, ni una predicción de viajes o esperas, y la capacidad no la cambia. Los
  escenarios no se guardan. Ver [ADR 0013](docs/adr/0013-cobertura-geometrica-sin-guardar.md).

## Licencia y atribuciones

El código de este repositorio se publica con licencia [MIT](LICENSE): se puede usar, también
comercialmente, conservando el aviso de copyright y la licencia.

La licencia MIT no cubre los datos ni los recursos de terceros, que mantienen sus condiciones:

- **Bicing y límites administrativos:** Ajuntament de Barcelona, CC BY 4.0. Cita exigida:
  «Fuente de los datos: Ayuntamiento de Barcelona». Las muestras de `docs/samples/` están
  recortadas; cada `PROVENANCE.md` dice qué se modificó.
- **Mapa base:** [OpenFreeMap](https://openfreemap.org/) © OpenMapTiles, datos ©
  colaboradores de OpenStreetMap (ODbL).
- **Relieve:** [Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) de
  Mapzen, de varias fuentes públicas; `scripts/build-relief.mjs` recorta Barcelona.
- **Tipografía:** Archivo, SIL Open Font License 1.1.
- **Dependencias** (MapLibre GL JS, React, .NET, Npgsql…): cada una con su licencia.
- **Demo:** datos inventados por `scripts/generate-demo-fixture.mjs`, bajo la misma licencia
  MIT. No representan disponibilidad real y la interfaz lo indica siempre.

## Documentación

- [La renovación de diciembre de 2026](docs/renovacion-2026-12.md): qué cambió y por qué
- [Caso técnico](docs/caso-tecnico.md): problema, decisiones, dificultades, mediciones y límites
- [Arquitectura y versiones](docs/architecture.md)
- [Fuentes de datos](docs/data-sources.md)
- [Modelo de datos](docs/data-model.md)
- [Hoja de ruta y backlog](docs/roadmap.md)
- [Despliegue](docs/despliegue.md)
- [Decisiones de arquitectura (ADR)](docs/adr/)
