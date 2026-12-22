# 0020. Lo que pasó alrededor de una estación, día por día

Fecha: 2026-12-22. Estado: aceptada.

## Contexto

La web enseñaba cómo estaba la red, pero no contestaba lo que se pregunta quien usa Bicing: «mañana a las
8, ¿habrá bici, y sitio donde dejarla?». Con el histórico importado se puede decir en cuántos días la hubo,
si una estación de al lado habría ido mejor y si convenía salir antes. Es la portada desde esta fecha
(«Mi trayecto»); el mapa con sus cuatro lentes queda detrás, en «Explorar la ciudad».

Para eso hace falta el estado de dos estaciones y sus vecinas, a cualquier hora, en todos los días de un
tipo. El día entero (ADR 0016) lo tiene, pero son 161 KB por día; el patrón de una estación, solo por
horas y sin el día.

## Decisión

- **`GET /api/sources/{id}/stations/{estación}/nearby?days=workday|day_off`** devuelve la estación y las
  que están a menos de 400 m en línea recta (`geography`, ADR 0004), con un carácter por día y paso de 5
  minutos: si se podía coger una bici (y si alguna era eléctrica) y si se podía dejar. «_» es sin dato y
  «x», cerrada: ninguno de los dos es un cero.
- **La API da hechos; la cuenta es de la web.** `features/trip/trip.ts` cuenta los días, elige la estación
  y dice cuándo salir. Mover la hora no pide nada, y la regla se lee en un solo archivo.
- **Qué cuenta como salir bien:** había una bici de las que se buscan al salir y un anclaje libre al
  llegar. Un día sin dato en alguno de los dos momentos no cuenta ni a favor ni en contra, y se dice
  cuántos son.
- **Qué estación se propone:** la de siempre si valió al menos el 95 % de los días; si no, la más cercana
  que llegue a ese 95 %; y si ninguna llega, la mejor, siempre que gane más de 5 puntos. Se mira también
  un cuarto de hora antes y después, porque nadie sale en punto. Si las dos juntas no dan más días buenos
  que las de siempre, no se propone andar.
- **Cuándo salir:** a una hora de distancia como mucho, la más próxima que fue bien tres de cada cuatro
  días.
- **Si falla la de siempre, esperar o ir a otra.** De los días que falló, en cuántos lo arreglaba esperar 5,
  10 o 15 minutos y en cuántos ir a la más cercana que lo resolvía nueve de cada diez veces. Con menos de
  tres fallos no se dice nada. Andar se cuenta a 75 m por minuto y seguir en bici a 250, sobre la línea
  recta por 1,3: es una estimación, y se enseña como tal.
- **La vuelta** es el mismo trayecto al revés con otra hora. No pide nada nuevo: cada estación trae ya las dos
  series, la de coger y la de dejar.
- **Laborables de verdad.** `BarcelonaCalendar` descuenta los festivos de Cataluña y los dos de la ciudad,
  calculados (los que se mueven salen de la Pascua). El 25 de mayo de 2026, Segunda Pascua, es fiesta.
- **No se mezclan épocas.** Con más de 14 días sin importar entre dos, son periodos distintos: se cuenta
  el que tiene más días y se puede elegir otro. Mayo y agosto no se parecen.
- **El tiempo en bici es una estimación** (distancia en línea recta por 1,3, a 15 km/h, redondeada a 5
  minutos), se enseña y se corrige con dos botones.
- El trayecto se guarda en el navegador, no en el servidor. Un enlace ajeno no lo pisa.

## Consecuencias

- De 5 a 12 KB por estación; de 0,3 a 1 s la primera vez y 3 ms después (caché comprimida con la versión de
  la fuente, como el día entero). Medido en local con 42 días importados.
- Es lo que pasó, no una previsión, y la página lo dice. Con 19 laborables, un día es el 5 %: por eso
  salen «18 de 19» y no porcentajes.
- Cuenta fotos cada 5 minutos: «esperando 10 minutos» es que a los 10 minutos había bici en la foto, no que la
  cogiera quien esperaba.
- «Ritmos» y el patrón de la ficha usan el mismo calendario desde el B8: un festivo cuenta con el fin de
  semana en los tres sitios.
- Un cambio excepcional del calendario oficial hay que añadirlo a mano.
