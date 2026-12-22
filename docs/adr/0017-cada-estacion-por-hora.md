# 0017. Cada estación por hora, mantenida por la ingesta

Fecha: 2026-12-22. Estado: aceptada.

## Contexto

«¿Qué estaciones suelen quedarse sin bicis, y a qué hora?» pide mirar las 548 estaciones en todos los
días importados. El patrón de una sola (`/api/stations/{id}/pattern`) se calcula al pedirlo; hacerlo
con toda la red recorría 6,4 millones de observaciones en cada visita.

## Decisión

- Una tabla, `station_hours`: por estación y hora UTC, en cuántos de sus doce pasos de 5 minutos
  estuvo operativa, vacía, con pocas, llena o fuera de servicio, y la suma de bicis y anclajes. Sin
  fila si no hubo ningún paso con dato. Las horas de Barcelona empiezan a la vez que las UTC, así que
  agrupar por hora local es exacto.
- La mantienen la ingesta y la purga en su transacción, en la misma pasada que el resumen de la línea
  temporal (ADR 0015): `HistorySummaries` calcula los dos.
- `GET /api/sources/{id}/rhythm` suma esa tabla por hora de reloj y tipo de día (laborable o fin de
  semana). Es lo que pasó en los días importados, no una previsión. Desde el B8, los festivos cuentan con
  el fin de semana (`BarcelonaCalendar`): se decide al sumar, así que la tabla no cambia.
- La categoría de una observación se escribe una sola vez en SQL (`AvailabilitySql`) y la usan los
  resúmenes, el patrón y el ritmo. Antes estaba copiada en cada consulta.

## Consecuencias

- 544 775 filas y 62 MB para 42 días (la tabla de observaciones, 1,2 GB). `summarize` rehace los dos
  resúmenes en 20 s.
- El ritmo de toda la red: 0,52 s la primera vez, 5 ms después; 123 KB con Brotli.
- La migración `StationHours` crea la tabla y `migrate` la rellena antes de que arranque la API: en
  el servidor, el primer despliegue tardará unas decenas de segundos más.
- Dos tablas derivadas que mantener. Si se borran observaciones por otra vía que `purge`, o cambia la
  regla, `summarize` las deja bien.
