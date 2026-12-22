# 0016. El día entero en una respuesta

Fecha: 2026-12-22. Estado: aceptada. Sustituye a la ADR 0010 (fotogramas).

## Contexto

Reproducir un día pedía 24 fotogramas de una hora: 2,6 MB comprimidos y 43,7 s a la velocidad más
alta, con esperas si una hora no llegaba a tiempo. Comparar dos horas pedía otros dos estados. Con
el tiempo como mando principal de la aplicación, moverse por el día tiene que ser inmediato.

## Decisión

- `GET /api/sources/{id}/days/{day}` devuelve el día de Barcelona entero en pasos de 5 minutos (288;
  276 o 300 en los cambios de hora). Los atributos de cada versión van una vez y el estado, en
  cuatro cadenas con **un carácter por paso**: la situación (`i` en servicio, `c` cerrada, `s` sin
  dato reciente, `n` ninguna observación…) y tres recuentos en base 62. `_` es «sin cifra»: la falta
  de dato no es un cero tampoco aquí.
- El estado lo resuelve la API con la regla de siempre (ADR 0005). El navegador descodifica, no
  decide. Una prueba de integración compara cada paso con `GET /api/stations?at=…`.
- La respuesta se guarda ya comprimida (Brotli, calidad 9) en la caché en memoria, con la versión de
  los datos de la fuente en la clave (ADR 0014), y lleva ETag. De toda la fuente y no solo de ese día,
  porque lleva la primera y la última vez que se vio cada estación.
- `elapsed` dice cuántos pasos han pasado ya: si el día es hoy, los que faltan no son huecos.
- `GET /api/sources/{id}/days` da los días importados con su forma, hora a hora, para el calendario.
- `GET /api/sources/{id}/frames` se quita. No lo usaba nadie más.

## Consecuencias

- Medido en local con el 20-8-2026: 161 KB con Brotli frente a 2,6 MB en fotogramas; 1,0 s la primera
  vez y 19 ms después. La lista de los 42 días, 9,8 KB y 42 ms.
- Mientras corre el día no se pide nada: a 60 min/s, un día entero en 24,2 s a 60 fotogramas por
  segundo, sin tareas largas (GPU, escritorio y móvil emulado).
- El navegador guarda los últimos 6 días descodificados.
- El formato no se lee a simple vista. A cambio es la dieciseisava parte, y el contrato describe cada
  letra.
