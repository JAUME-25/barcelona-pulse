import type { ReactNode } from 'react';
import type { Messages } from './es';
import {
  dayParts,
  dayRuns,
  daysByMonth,
  durationParts,
  formatDateTime,
  formatDay,
  formatDayMonth,
  formatLocalDate,
  formatLocalDayMonth,
  formatShortDay,
  formatTime,
  joinList,
  monthName,
  monthsByYear,
  sameLocalDay,
  sameLocalYear,
  yearsOf,
} from './intl';
import type { AvailabilityKey, NoEffectInput, Origin } from './types';

// Català. Mateixa forma que el castellà (Messages): TypeScript avisa si hi falta o hi sobra res.

const list = (items: readonly string[]) => joinList(items, 'i');
const count = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

// L’article del dia: «el 12 de maig», però «l’1 de juny» i «l’11 de maig» (comencen per vocal).
const apostrophe = (day: string) => /^(1|11) /.test(day);
const elDia = (day: string) => (apostrophe(day) ? `l’${day}` : `el ${day}`);
const desDel = (day: string) => (apostrophe(day) ? `Des de l’${day}` : `Des del ${day}`);
const finsAl = (day: string) => (apostrophe(day) ? `Fins a l’${day}` : `Fins al ${day}`);

/** «la 01:30» però «les 10:54»: la una és singular. */
const theHour = (clock: string) => (clock.startsWith('01:') ? `la ${clock}` : `les ${clock}`);

/** «de maig», «d’agost»: davant de vocal, apòstrof. */
const ofMonth = (month: string) => (/^[aeiouàèéíòóú]/i.test(month) ? `d’${month}` : `de ${month}`);

/** «de Barcelona», «d’Horta-Guinardó», «de l’Eixample», «de les Corts». */
function ofPlace(name: string): string {
  if (name === 'Eixample') return 'de l’Eixample';
  if (name.startsWith('Les ')) return `de les ${name.slice(4)}`;
  return /^[aeiouàèéíòóúh]/i.test(name) ? `d’${name}` : `de ${name}`;
}

/** «de les 23:39» el mateix dia, «del 28 de maig» el mateix any i, si no, «del 12 de juny del 2025». */
function sinceWhen(iso: string, reference: string): string {
  if (sameLocalDay(iso, reference)) return `de ${theHour(formatTime(iso))}`;
  if (sameLocalYear(iso, reference)) return `del ${formatDayMonth(iso)}`;
  return `del ${formatDay(iso)}`;
}

function duration(fromIso: string, toIso: string): string {
  const { minutes, hours, rest, days } = durationParts(fromIso, toIso);
  if (minutes < 1) return 'menys d’1 min';
  if (hours === 0) return `${String(minutes)} min`;
  if (hours >= 48) return `${String(days)} dies`;
  return rest === 0 ? `${String(hours)} h` : `${String(hours)} h ${String(rest)} min`;
}

/** «del 4 al 31 de maig», amb l’any si cal. */
function runText([first, last]: [string, string], withYear: boolean): string {
  const a = dayParts(first);
  const b = dayParts(last);
  const year = (y: string) => (withYear ? ` del ${y}` : '');
  if (first === last) return `el ${String(a.d)} ${ofMonth(a.m)}${year(a.y)}`;
  if (a.y === b.y && a.m === b.m) {
    return `del ${String(a.d)} al ${String(b.d)} ${ofMonth(b.m)}${year(b.y)}`;
  }
  if (a.y === b.y) {
    return `del ${String(a.d)} ${ofMonth(a.m)} al ${String(b.d)} ${ofMonth(b.m)}${year(b.y)}`;
  }
  return `del ${String(a.d)} ${ofMonth(a.m)} del ${a.y} al ${String(b.d)} ${ofMonth(b.m)} del ${b.y}`;
}

/** Minuts en paraules: «35 min», «1 h 40 min». */
function spell(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (hours === 0) return `${String(rest)} min`;
  return rest === 0 ? `${String(hours)} h` : `${String(hours)} h ${String(rest)} min`;
}

const AVAILABILITY_LABEL: Record<AvailabilityKey, string> = {
  available: 'Amb bicis',
  few: 'Poques bicis',
  empty: 'Sense bicis',
  full: 'Plena',
  outOfService: 'Fora de servei',
  unknown: 'Sense dada recent',
};

/** Els supòsits del model «cobertura-geometrica» v1, en l’ordre en què els dona l’API. */
const COVERAGE_ASSUMPTIONS = [
  'Distància en línia recta des de cada estació, no a peu pels carrers: no és una isòcrona.',
  'Cada estació cobreix un cercle del radi triat; els solapaments es compten una sola vegada.',
  'Superfícies en EPSG:25831 (metres), arrodonides al metre quadrat. Cada cercle és un polígon de 64 costats: un 0,16 % menys d’àrea.',
  'El percentatge és sobre l’àrea d’estudi triada, no sobre la població ni sobre cap altra zona.',
  'Hi entren totes les estacions amb ubicació vigent a l’instant de referència, tant si funcionen com si no.',
  'La capacitat no canvia la cobertura. Res d’això diu quants viatges, esperes o demanda hi hauria.',
  'Les geometries se simplifiquen 1 m per dibuixar-les; les superfícies es calculen sense simplificar.',
];

/** «la 1:00», «les 8:00» */
const theClock = (clock: string) => `${clock.startsWith('1:') ? 'la' : 'les'} ${clock}`;

export const ca: Messages = {
  languages: { label: 'Idioma' },
  lens: {
    label: 'Vistes',
    state: { name: 'Estat', hint: 'Què hi havia a cada estació a cada hora' },
    change: { name: 'Canvis', hint: 'On s’acumulen i on es buiden les bicis entre dues hores' },
    rhythm: { name: 'Ritmes', hint: 'Com és un dia típic, amb tots els dies importats' },
    coverage: {
      name: 'Cobertura',
      hint: 'Quina part de la ciutat té una estació a prop, i què passa si canvies la xarxa',
    },
  },

  trip: {
    name: 'El meu trajecte',
    lead: 'Hi haurà bici, i lloc on deixar-la?',
    example: 'És un exemple. Toca el que està subratllat i posa el teu trajecte.',
    putMine: 'Posar el meu',
    back: 'Veure la tornada',
    sentence: {
      from: 'Vaig de',
      to: 'a',
      days: 'els',
      time: (hour) => (hour === 1 ? 'a la' : 'a les'),
      bike: 'amb',
      pick: 'tria estació',
    },
    kinds: { workday: 'feiners', dayOff: 'caps de setmana i festius' },
    bikes: { any: 'qualsevol bici', electric: 'una elèctrica' },
    labels: {
      from: 'On agafes la bici',
      to: 'On la deixes',
      days: 'Quins dies',
      time: 'Hora de sortida',
      bike: 'Quina bici',
    },
    loading: 'Comptant els dies…',
    failed: 'No s’han pogut comptar els dies.',
    missing: 'Aquesta estació no és a les dades. Tria’n una altra.',
    choose: 'Tria on agafes la bici i on la deixes, i et dic quants dies va anar bé.',
    pickMissing: { from: 'Triar on l’agafo', to: 'Triar on la deixo' },
    noData: 'A aquesta hora no hi ha dades per saber-ho. Prova’n una altra.',
    result: 'Quants dies va anar bé',
    usual: (known) => `de ${count(known, 'dia', 'dies')} va anar bé amb les de sempre`,
    other: (known, changed) =>
      `de ${String(known)} ${
        changed === 'both'
          ? 'amb aquestes dues'
          : changed === 'from'
            ? 'si l’agafes en una altra'
            : 'si la deixes en una altra'
      }`,
    keepUsual: 'Amb les de sempre ja vas bé.',
    noBetter: 'A prop no n’hi ha cap que ho millori. Prova de sortir a una altra hora.',
    why: (n) => {
      const bike = `no quedava cap ${n.electric ? 'elèctrica' : 'bici'} en sortir`;
      const dock = 'no hi havia lloc en arribar';
      const shut = 'l’estació no funcionava';
      if (n.failed === 0) return 'No va fallar cap dia.';
      if (Math.max(n.noBike, n.noDock, n.closed) === n.failed) {
        const when = n.failed === 1 ? 'El dia' : `Els ${String(n.failed)} dies`;
        return `${when} que va fallar, ${n.noBike > 0 ? bike : n.noDock > 0 ? dock : shut}.`;
      }
      const parts = [
        ...(n.noBike > 0 ? [`en ${String(n.noBike)} ${bike}`] : []),
        ...(n.noDock > 0 ? [`en ${String(n.noDock)} ${dock}`] : []),
        ...(n.closed > 0 ? [`en ${String(n.closed)} ${shut}`] : []),
      ];
      return `Dels ${String(n.failed)} dies que va fallar, ${list(parts)}.`;
    },
    unknownDays: (n) =>
      n === 1
        ? 'Un altre dia no té dades i no compta.'
        : `Uns altres ${String(n)} dies no tenen dades i no compten.`,
    pickup: 'Agafa-la a',
    dropoff: 'Deixa-la a',
    sameAsUsual: 'la de sempre',
    away: (distance) => `a ${distance} de la teva, en línia recta`,
    outOf: (ok, known) => `${String(ok)} de ${String(known)}`,
    withBike: 'dies amb bici',
    withEbike: 'dies amb elèctrica',
    withDock: 'dies amb lloc',
    yours: (ok) => `la teva, ${String(ok)}`,
    gone: 'La font ja no publica la teva.',
    arrive: (clock, minutes) =>
      `Hi arribes a ${theClock(clock)}, comptant ${String(minutes)} min en bici.`,
    shorter: 'Comptar 5 minuts menys',
    longer: 'Comptar 5 minuts més',
    around: (n) =>
      n === 1 ? 'Veure l’altra que hi ha a prop' : `Veure les ${String(n)} que hi ha a prop`,
    alone: 'No n’hi ha cap altra a menys de 400 m.',
    recommended: 'recomanada',
    recommendedWhy: (clock) =>
      `La recomanada és la que menys falla d’un quart d’hora abans a un després de ${theClock(clock)}, per si no surts en punt.`,
    own: 'la teva',
    pinBest: 'millor aquesta',
    pinOther: 'aquesta altra',
    pinStart: 'Sortida',
    pinEnd: 'Arribada',
    wayBack: {
      title: 'I a la tornada',
      outward: 'I a l’anada',
      seeOutward: 'Veure l’anada',
      whole: 'Veure-la sencera',
      leaving: (hour) => (hour === 1 ? 'Sortint a la' : 'Sortint a les'),
      time: 'Hora de sortida de l’altre sentit',
      worked: 'dies va anar bé',
      usual: 'Amb les de sempre.',
      better: {
        both: ({ from, to, count: n }) => (
          <>
            Agafant-la a {from} i deixant-la a {to}, {n}.
          </>
        ),
        from: ({ from, count: n }) => (
          <>
            Agafant-la a {from}, {n}.
          </>
        ),
        to: ({ to, count: n }) => (
          <>
            Deixant-la a {to}, {n}.
          </>
        ),
      },
      both: (usual, other) =>
        `Totes dues bé el mateix dia: ${usual} amb les de sempre${other === null ? '' : `, ${other} amb les que van millor`}.`,
    },
    fails: {
      title: 'Si et falla la de sempre',
      go: {
        pickup: (station) => <>Sense bici: no esperis, ves a {station}</>,
        dropoff: (station) => <>Sense lloc: no esperis, continua fins a {station}</>,
      },
      wait: {
        pickup: (minutes) => `Sense bici: espera, en ${String(minutes)} min en solia arribar una`,
        dropoff: (minutes) => `Sense lloc: espera, en ${String(minutes)} min en solia quedar un`,
      },
      neither: {
        pickup: 'Sense bici: ni esperar ni anar a una altra no ho solia arreglar',
        dropoff: 'Sense lloc: ni esperar ni anar a una altra no ho solia arreglar',
      },
      when: {
        pickup: ({ days, clock, station, electric }) => (
          <>
            Dels {days} dies que a {theClock(clock)} no quedava cap{' '}
            {electric ? 'elèctrica' : 'bici'} a {station}, l’aconseguies:
          </>
        ),
        dropoff: ({ days, clock, station }) => (
          <>
            Dels {days} dies que a {theClock(clock)} no hi havia lloc a {station}, la deixaves:
          </>
        ),
      },
      waiting: (minutes) => `Esperant ${String(minutes)} min`,
      going: (station) => <>A {station}</>,
      trek: {
        pickup: (distance, minutes) => `a ${distance}, uns ${String(minutes)} min a peu`,
        dropoff: (distance, minutes) =>
          `a ${distance}, ${minutes === 1 ? 'un minut més' : `uns ${String(minutes)} min més`} en bici`,
      },
      note: 'Comptat amb una foto cada 5 minuts: entre l’una i l’altra, algú es va poder avançar.',
    },
    adopt: 'Quedar-me amb aquestes',
    reset: 'Tornar a la recomanada',
    leave: {
      fine: (clock) => `Amb les de sempre, a ${theClock(clock)} ja vas bé`,
      before: (clock) => `Amb les de sempre, surt a ${theClock(clock)} com a molt tard`,
      after: (clock) => `Amb les de sempre, millor a partir de ${theClock(clock)}`,
      at: (clock) => `Amb les de sempre, millor a ${theClock(clock)}`,
      none: 'Amb les de sempre, sortir una hora abans o després no ho arregla',
      unknown: 'A quina hora sortir',
      note: 'Cada barra, una sortida cada 5 minuts. Arrossega per provar una altra hora.',
      usual: 'les de sempre',
      other: 'aquestes altres',
      slider: 'Hora de sortida',
      value: (clock, usual, other) =>
        `${clock}: ${usual} dies amb les de sempre${other === null ? '' : `, ${other} amb les altres`}`,
    },
    days: {
      /** Un día con datos que no es de los que se cuentan. */
      notCounted: { workday: 'festa', dayOff: 'feiner' },
      open: 'Dia per dia',
      usual: 'Amb les de sempre',
      other: 'Amb les altres',
      outcome: {
        ok: 'Va anar bé',
        noBike: 'Sense bici en sortir',
        noDock: 'Sense lloc en arribar',
        closed: 'Estació tancada',
        unknown: 'Sense dades',
      },
    },
    basis: (n, kind, first, last) =>
      `El que va passar en ${count(n, kind === 'workday' ? 'feiner' : 'dia de festa', kind === 'workday' ? 'feiners' : 'dies de festa')}, ${runText([first, last], true)}. No és una previsió: demà pot anar d’una altra manera.`,
    season: 'Quins dies es compten',
    seasonDays: (month, n) => `${month}, ${count(n, 'dia', 'dies')}`,
    demo: 'Dades inventades: és la demo.',
    stored: 'El teu trajecte es desa només en aquest navegador.',
    forget: 'Oblidar-lo',
    explore: 'Explorar la ciutat',
    exploreText:
      'Tota la xarxa en una maqueta: què hi havia a cada estació a cada hora, on es buida i on s’omple la ciutat en un dia, i quina part té una estació a prop.',
    map: { label: 'Què es veu al mapa', from: 'Sortida', to: 'Arribada', whole: 'Tot' },
    picker: {
      from: 'On agafes la bici?',
      to: 'On la deixes?',
      search: 'Carrer i número, o barri',
      near: 'Les més a prop meu',
      none: 'Cap estació no coincideix. Prova amb un altre carrer de prop o amb el barri.',
      closestNumber: (n) => `No n’hi ha cap al ${String(n)}: primer, les de número més proper.`,
      more: 'Escriu alguna cosa més per acotar.',
      close: 'Tancar',
      loading: 'Carregant estacions…',
      rough: (error) => `La teva ubicació és aproximada: pot fallar per ${error}.`,
      outside: 'Ets fora de Barcelona: cerca-la pel nom.',
    },
  },

  headline: {
    demo: 'Dades inventades: és la demo',
    recent: 'L’últim que ha publicat la font',
    past: 'Dades de l’arxiu, no d’ara',
    noData: 'Cap estació té dada en aquest moment.',
    state: (empty, full, bikes) => {
      const none =
        empty === 0
          ? 'Cap estació sense bicis'
          : `${count(empty, 'estació', 'estacions')} sense ni una bici`;
      const packed = full === 0 ? 'cap de plena' : `${String(full)} sense lloc per deixar-la`;
      return `${none} i ${packed}.${bikes === null ? '' : ` Hi ha ${bikes} bicis ancorades.`}`;
    },
  },

  story: {
    open: 'El dia en un minut',
    previous: 'Escena anterior',
    next: 'Escena següent',
    pause: 'Aturar el relat',
    resume: 'Continuar el relat',
    close: 'Tancar el relat',
    explore: 'Explorar el mapa',
    progress: (scene, total) => `Escena ${String(scene)} de ${String(total)}`,
    scene: (s) => {
      switch (s.kind) {
        case 'night':
          return {
            title: 'De matinada, gairebé totes al seu lloc',
            body: `${s.bikes} bicis ancorades, el màxim de la nit. Tot i així, ${count(s.empty, 'estació no en té', 'estacions no en tenen')} cap.`,
          };
        case 'uphill':
          return {
            title: 'La part alta es buida',
            body: `${count(s.empty, 'estació', 'estacions')} sense bicis, el màxim del matí. El ${s.above} és per sobre de ${String(s.altitude)} metres d’altitud, la meitat alta de la xarxa.`,
          };
        case 'downhill':
          return {
            title: 'I a baix no queda lloc',
            body: `${count(s.full, 'estació', 'estacions')} sense cap ancoratge lliure. El ${s.below} és per sota d’aquests ${String(s.altitude)} metres.`,
          };
        case 'swing':
          return {
            title: `${s.name}: de ${String(s.first)} a ${String(s.last)} bicis`,
            body: `A ${theHour(s.firstAt)} tenia ${count(s.first, 'bici', 'bicis')} i a ${theHour(s.lastAt)}, ${String(s.last)}. És l’estació que més va canviar en tot el dia.`,
          };
        case 'street':
          return {
            title: `Falten ${s.missing} bicis`,
            body: `En queden ${s.bikes} d’ancorades. Les altres han sortit des de ${theHour(s.reference)} cap al carrer, al taller o a un camió: les dades no diuen on.`,
          };
        case 'balance':
          return {
            title: 'En acabar el dia, el pendent es nota',
            body: `Les estacions per sobre de ${String(s.altitude)} metres tenen ${String(-s.high)} bicis menys que de matinada; les més baixes, ${s.low < 0 ? `${String(-s.low)} menys` : `${String(s.low)} més`}.`,
          };
      }
    },
  },

  deck: { open: 'Obrir el tauler', close: 'Recollir el tauler' },

  day: {
    label: 'Hora i dia',
    slider: 'Hora del dia',
    sliderFrom: 'Des de',
    sliderTo: 'Fins a',
    emptyShort: 'sense bicis',
    fullShort: 'plenes',
    noData: 'Sense dades',
    loading: 'Carregant el dia…',
    value: (clock, empty, full) =>
      `${clock}. ${String(empty)} sense bicis, ${String(full)} plenes.`,
    previousDay: 'Dia anterior',
    nextDay: 'Dia següent',
    pickDay: 'Triar dia',
    shortDay: (day) => formatShortDay(day),
    pickDayLead: (n) =>
      n === 1
        ? 'Només hi ha un dia importat.'
        : `${String(n)} dies importats. Cada dibuix és la forma d’aquell dia: a dalt, estacions sense bicis; a baix, plenes.`,
    play: 'Posar el dia en marxa',
    pause: 'Aturar',
    speed: (n) => `Velocitat: ${String(n)} minuts per segon. Prem per canviar-la.`,
    speedShort: (n) => `${String(n)} min/s`,
  },

  network: {
    goalLabel: 'Què busques?',
    goals: { all: 'Tot', bike: 'Una bici', ebike: 'Una elèctrica', park: 'Aparcar' },
    heightIs: {
      bikes: 'L’alçada de cada columna són les bicis que hi ha.',
      ebikes: 'L’alçada de cada columna són les elèctriques que hi ha.',
      docks: 'L’alçada de cada columna són els ancoratges lliures.',
    },
    clear: 'Treure els filtres',
  },

  rhythm: {
    loading: 'Carregant els ritmes…',
    failed: 'No s’han pogut carregar els ritmes.',
    kindLabel: 'Tipus de dia',
    typical: { weekday: 'Un dia feiner qualsevol', weekend: 'Un cap de setmana o festiu' },
    typicalShort: { weekday: 'Feiner típic', weekend: 'Cap de setmana típic' },
    bigHour: (hour) => `${String(hour)}–${String(hour + 1)} h`,
    now: (empty, full) => `El ${empty} de les estacions és sense bicis i el ${full}, plena.`,
    basis: (days, period) =>
      `Mitjana de ${count(days, 'dia', 'dies')}, ${period}. És el que va passar, no una previsió.`,
    tip: (empty, full) => `Sense bicis el ${empty} del temps, plena el ${full}`,
    noData: 'Sense dades a aquesta hora',
    keyEmpty: 'Sol ser sense bicis',
    keyFull: 'Sol ser plena',
    keyNote: 'Al mapa, com més alta, més dies va passar a aquesta hora.',
    footprintTitle: 'L’empremta de la ciutat',
    footprintNote: (sorted) =>
      `Cada línia és una estació${sorted ? ', de la més alta a la més baixa sobre el mar' : ''}. D’esquerra a dreta, les 24 hores.`,
    footprintLabel: (n, sorted) =>
      `Ocupació mitjana de ${String(n)} estacions per hora${sorted ? ', ordenades per altitud' : ''}. Les dades de cadascuna són a la seva fitxa.`,
    metres: (metres) => `${String(metres)} m`,
    fillAt: (hour, fill) =>
      `A ${hour === 1 ? 'la' : 'les'} ${String(hour)} h, al ${String(fill)} % de bicis`,
    scaleEmpty: 'buida',
    scaleFull: 'plena',
    rankings: {
      empty: 'Més temps sense bicis',
      full: 'Més temps plenes',
      swing: 'Les que més canvien en un dia',
    },
    points: (n) => `${String(n)} punts`,
    sparkNote: 'El dibuix és l’ocupació mitjana al llarg del dia.',
  },

  balance: {
    title: 'Balanç entre dues hores',
    from: 'De',
    to: 'a',
    hint: (from: string, to: string) =>
      `Bicis ancorades a cada estació a les ${to} menys les que hi havia a les ${from}. Són dos estats, no viatges: el que entra i surt entremig no es veu.`,
    gained: (stations: number) => `bicis més, a ${count(stations, 'estació', 'estacions')}`,
    lost: (stations: number) => `bicis menys, a ${count(stations, 'estació', 'estacions')}`,
    rest: (same: number, nodata: number, known: number, before: number, after: number) =>
      `${String(same)} igual, ${String(nodata)} sense dada en algun dels dos moments; a les ${String(known)} amb dada en tots dos, de ${String(before)} a ${String(after)} bicis ancorades.`,
    story: (gainers: readonly string[], losers: readonly string[]) => {
      const win =
        gainers.length === 0 ? 'Cap districte guanya bicis' : `Guanyen bicis ${list(gainers)}`;
      const lose = losers.length === 0 ? 'cap no en perd' : `en perden ${list(losers)}`;
      return `${win}; ${lose}.`;
    },
    byDistrict: 'Per districte',
    byAltitude: 'Per altitud',
    band: {
      low: (max: number) => `Fins a ${String(max)} m`,
      mid: (min: number, max: number) => `De ${String(min)} a ${String(max)} m`,
      high: (min: number) => `Més de ${String(min)} m`,
    },
    altitudeNote: 'Tres grups amb el mateix nombre d’estacions, per la seva altitud publicada.',
    perStation: 'Bicis de més o de menys, de mitjana, a cada estació.',
    net: (value: string) => `${value} bicis`,
    topGain: 'Les que més s’omplen',
    topLoss: 'Les que més es buiden',
    place: (before: number, after: number, capacity: number | null) =>
      `de ${String(before)} a ${String(after)}${capacity === null ? '' : `, de ${String(capacity)}`}`,
    unit: 'bicis',
    none: 'Cap estació té dada en tots dos moments.',
    tip: (delta) => `${delta} bicis`,
    key: {
      nodata: 'Sense dada en un dels dos moments',
    },
  },

  format: {
    duration,
    months: (days) => {
      const byYear = monthsByYear(days);
      if (byYear.length === 0) return null;
      return list(byYear.map(([year, names]) => `${list(names)} del ${year}`));
    },
    count,
  },

  map: {
    failed: 'No s’ha pogut carregar el mapa base. La llista d’estacions continua disponible.',
    unsupported:
      'Aquest navegador no pot dibuixar el mapa perquè no té WebGL2. La llista d’estacions continua disponible.',
    degraded: 'Una part del mapa base no s’ha carregat.',
    lost: 'El mapa s’ha aturat un moment. Torna tan bon punt el navegador ho permeti.',
    region: 'Mapa d’estacions',
    zoomIn: 'Apropar',
    zoomOut: 'Allunyar',
    attribution: 'Mostrar les atribucions',
    title: 'Mapa',
    controls: 'Controls del mapa',
    topView: 'Veure en pla',
    relief: 'Veure en relleu',
    wholeCity: 'Veure tota la ciutat',
  },

  app: {
    sourcesError: 'No s’han pogut carregar les fonts de dades.',
    retry: 'Torna-ho a provar',
    noData: 'Encara no hi ha dades carregades.',
    noDataHint: (command: ReactNode): ReactNode => <>En local, importa la demo amb {command}.</>,
    stationsError: 'No s’han pogut carregar les estacions.',
    loading: 'Carregant les estacions…',
    search: 'Cercar estació',
    searchPlaceholder: 'Carrer i número, o barri',
    count: (shown, total) =>
      shown === total
        ? count(total, 'estació', 'estacions')
        : `${String(shown)} de ${String(total)} estacions`,
    noMatch: 'Cap estació no coincideix amb la cerca i els filtres.',
    showAll: 'Mostrar-les totes',
    showMore: (rest: number) => `Mostrar les ${String(rest)} restants`,
    order: 'Ordre',
    orders: {
      name: 'Nom',
      bikes: 'Més bicis',
      docks: 'Més ancoratges lliures',
      ebikes: 'Més elèctriques',
      distance: 'Més a prop meu',
    },
    bestMatch: 'El més semblant',
    nearMe: 'A prop meu',
    locating: 'Buscant-te…',
    located:
      'Ordenades de més a prop a més lluny d’on ets, en línia recta. La teva ubicació no surt del navegador.',
    locatedRough: (error: string) =>
      `Ubicació aproximada (±${error}): ordenades de més a prop a més lluny, en línia recta. La teva ubicació no surt del navegador.`,
    locationOutside: 'Ets fora de Barcelona: la llista no s’ordena per distància.',
    locationDenied:
      'El navegador no ha donat permís per saber on ets. Ho pots canviar als ajustos del lloc.',
    locationUnavailable: 'El navegador no ha pogut saber on ets.',
    locationTimeout: 'El navegador ha trigat massa a saber on ets. Torna-ho a provar.',
    locationUnsupported: 'Aquest navegador no dona la ubicació.',
    onlyOnMap: 'Només les del mapa',
    noneOnMap: 'Cap estació a la part del mapa que es veu. Mou el mapa o allunya’l.',
    wholeList: 'Veure tota la llista',
    linkStationMissing: (id) =>
      `L’enllaç demanava l’estació «${id}», que no és en aquesta font: es mostra la llista.`,
    linkDayMissing: (day) =>
      `L’enllaç demanava el ${day}, que no està importat: es mostra un altre dia.`,
    truncated: 'L’API només ha tornat una part de les estacions d’aquesta zona: en falten algunes.',
    source: 'Font',
    demoSuffix: '(demo)',
    crashed: 'Alguna cosa ha fallat en pintar l’aplicació.',
    reload: 'Recarregar',
  },

  api: {
    tooMany: 'L’API ha rebut massa peticions seguides. Espera un minut i torna-ho a provar.',
    status: (status) => `L’API ha respost ${status}.`,
    noStatus: 'sense estat',
    unreachable: 'No s’ha pogut contactar amb l’API. Comprova la connexió i torna-ho a provar.',
  },

  source: {
    demoLead: 'Dades inventades per provar l’aplicació. No és la disponibilitat real de Bicing.',
    license: (license) => `Llicència ${license}.`,
    limits: 'Què mostra i què no',
    share: 'Copiar l’enllaç',
    shared: 'Enllaç copiat.',
    sharedNoCamera: 'Enllaç copiat, sense la posició del mapa.',
    shareFailed: 'El navegador no deixa copiar-lo. Copia’l d’aquí:',
    shareUrl: 'Enllaç d’aquesta vista',
    texts: {
      'bicing-bcn': {
        name: 'Bicing, històric de l’Ajuntament de Barcelona',
        attribution:
          'Font de les dades: Ajuntament de Barcelona. Dades transformades: històric mensual normalitzat.',
      },
      demo: {
        name: 'Demo sintètica',
        attribution:
          'Dades sintètiques de Barcelona Pulse. Ubicacions aproximades, no són estacions reals.',
      },
    },
  },

  availability: {
    label: AVAILABILITY_LABEL,
    hint: (category, fewMax) => {
      switch (category) {
        case 'available':
          return `${String(fewMax + 1)} o més`;
        case 'few':
          return `d’1 a ${String(fewMax)}`;
        case 'empty':
          return 'cap de lliure';
        case 'full':
          return 'sense ancoratges lliures';
        case 'outOfService':
          return 'no opera';
        case 'unknown':
          return 'no és zero';
      }
    },
    status: {
      in_service: 'En servei',
      maintenance: 'En manteniment',
      closed: 'Tancada',
      planned: 'Prevista',
      unknown: 'Desconegut',
    },
    quality: {
      counts_exceed_capacity: 'Bicis i ancoratges sumen més que la capacitat publicada.',
      bike_types_mismatch: 'Mecàniques i elèctriques no sumen el total publicat.',
    },
    legend: 'Què vol dir cada marcador',
  },

  districts: {
    title: 'Per districte',
    none: 'Sense districte',
    note: 'Sense dada va a part: no compta com a sense bicis ni com a plena.',
    noneKnown: 'Sense dades en aquest moment',
    figures: (empty, full, stations) =>
      `${String(empty)} sense bicis i ${String(full)} ${full === 1 ? 'plena' : 'plenes'}, de ${String(stations)}`,
  },

  list: {
    staleSince: (label, iso, at) => `${label} des ${sinceWhen(iso, at)}`,
    never: 'Cap dada fins a aquest moment',
    noRenting: (label) => `${label}, sense préstec`,
    noReturning: (label) => `${label}, sense devolucions`,
    srBikes: (n) => (n === 1 ? '1 bici' : `${String(n)} bicis`),
    srDocks: (n) => (n === 1 ? '1 ancoratge lliure' : `${String(n)} ancoratges lliures`),
    unitBikes: (n) => (n === 1 ? 'bici' : 'bicis'),
    unitDocks: 'lliures',
    unitEbikes: 'elèc.',
  },

  pattern: {
    title: 'Com sol estar',
    lead: (days: number, period: string) =>
      `Com va estar a cada hora en els ${String(days)} dies importats (${period}), mirat cada 15 minuts. És el que va passar, no una previsió.`,
    weekdays: 'Feiners',
    weekend: 'Cap de setmana',
    days: (n: number) => (n === 1 ? '1 dia' : `${String(n)} dies`),
    holidays: 'Els festius de Barcelona compten amb el cap de setmana.',
    emptyMost: (hour: number, share: string) =>
      `De ${String(hour)} a ${String(hour + 1)} h va estar sense bicis el ${share} del temps.`,
    emptyRare: 'Gairebé mai no es va quedar sense bicis.',
    fullMost: (hour: number, share: string) =>
      `De ${String(hour)} a ${String(hour + 1)} h va estar plena, sense lloc per deixar la bici, el ${share} del temps.`,
    unknownShare: (share: string) => `Sense dada el ${share} del temps.`,
    atHour: (hour: number, share: string, median: number | null) =>
      `De ${String(hour)} a ${String(hour + 1)} h va tenir alguna bici el ${share} del temps${
        median === null ? '.' : `; la mediana, ${count(median, 'bici', 'bicis')}.`
      }`,
    noDays: 'Encara no hi ha dies importats d’aquesta font.',
    loading: 'Calculant com sol estar…',
    failed: 'No s’ha pogut calcular com sol estar.',
    demo: 'Amb les dades inventades de la demo.',
    now: 'Hora que es veu al mapa',
    unknown: 'Sense dada',
  },

  detail: {
    back: 'Tornar a la llista',
    trip: 'Al teu trajecte',
    tripFrom: 'Sortir d’aquí',
    tripTo: 'Arribar aquí',
    neverReported: 'Aquesta estació no ha enviat cap observació fins al moment mostrat.',
    lastObservation: (p) => (
      <>
        L’última observació és{' '}
        {p.sameDay ? `de ${p.clock.startsWith('01:') ? 'la' : 'les'}` : 'del'} {p.when},{' '}
        {p.duration} abans del moment mostrat. Passats {p.tolerance} min sense dades, l’estat es
        dona per desconegut: no se suposa que estigui buida.
      </>
    ),
    docks: (n) => count(n, 'ancoratge', 'ancoratges'),
    observedAt: ({ time, day, clock }) => (
      <>
        Dada de {clock.startsWith('01:') ? 'la' : 'les'} {time} del {day}
      </>
    ),
    bikesAvailable: 'Bicis disponibles',
    docksFree: 'Ancoratges lliures',
    outOfService:
      'L’estació no està operativa. Les xifres són les que publica, però potser no s’hi poden agafar ni tornar bicis.',
    notRenting: 'En aquest moment l’estació no permet agafar bicis, encara que en tingui.',
    notReturning:
      'En aquest moment l’estació no admet devolucions, encara que tingui ancoratges lliures.',
    capacity: 'Capacitat publicada',
    notPublished: 'No publicada',
    altitude: 'Altitud',
    metres: (metres: number) => `${String(Math.round(metres))} m`,
    nearby: 'Properes',
    nearbyNote: 'Les més properes, en línia recta (no a peu), amb el seu estat en aquest moment.',
    source: 'Font',
    demoSource: 'Demo amb dades inventades',
    changes: (n) => `Canvis d’aquesta estació (${String(n)})`,
    knownSince: (since) => `Vista per primer cop el ${since}.`,
    noChanges: (since) =>
      `Sense canvis de nom, lloc ni capacitat als dies importats; vista per primer cop el ${since}.`,
    changesFailed: 'No s’han pogut carregar els canvis de l’estació.',
    changeCapacity: (from, to) =>
      `capacitat de ${from === null ? 'no publicada' : String(from)} a ${to === null ? 'no publicada' : String(to)} ancoratges`,
    changeName: (from, to) => `de «${from}» a «${to}»`,
    changeAddress: (from, to) => `adreça de «${from ?? '—'}» a «${to ?? '—'}»`,
    changeMoved: (distance) => `es va moure ${distance}`,
    changeAltitude: (from: number, to: number) => `altitud de ${String(from)} a ${String(to)} m`,
    metadataAssumed:
      'El nom, la ubicació i la capacitat són d’una publicació posterior a aquest moment.',
    added: 'Alta',
    removed: 'Baixa',
    addedValue: (at, absentOn, gap) =>
      gap
        ? `${formatDay(at)} (${elDia(formatLocalDayMonth(absentOn))}, darrer dia importat abans, no era a la llista de la font)`
        : `${formatDateTime(at)} (${elDia(formatLocalDayMonth(absentOn))} no era a la llista de la font)`,
    removedValue: (lastDay, absentFrom, gap) =>
      gap
        ? `${formatLocalDate(lastDay)} (${elDia(formatLocalDayMonth(absentFrom))}, següent dia importat, ja no era a la llista de la font)`
        : `${formatLocalDate(lastDay)} (${elDia(formatLocalDayMonth(absentFrom))} ja no era a la llista de la font)`,
    notYetListed: (at) =>
      `La font encara no publicava aquesta estació: la va llistar per primer cop el ${formatDateTime(at)}.`,
    noLongerListed: (absentFrom) =>
      `La font va deixar de publicar aquesta estació: ${elDia(formatLocalDate(absentFrom))} ja no era a la seva llista.`,
    curveTitle: 'Les bicis durant aquest dia',
    curveNoData: 'Aquest dia no hi ha cap dada d’aquesta estació.',
    curveSummary: (least, most, emptyMinutes, fullMinutes) => {
      const range =
        least === most
          ? `Sempre ${count(most, 'bici', 'bicis')}`
          : `Entre ${String(least)} i ${count(most, 'bici', 'bicis')}`;
      const parts = [
        ...(emptyMinutes > 0 ? [`${spell(emptyMinutes)} sense cap`] : []),
        ...(fullMinutes > 0 ? [`${spell(fullMinutes)} plena`] : []),
      ];
      return parts.length === 0 ? `${range}.` : `${range}: ${list(parts)}.`;
    },
    factsTitle: 'L’estació',
    idLabel: 'Identificador',
    unknownShort: (tolerance) =>
      `Sense dades en els ${String(tolerance)} minuts anteriors: el seu estat és desconegut. No se suposa que sigui buida.`,
    rack: {
      ebikes: (n) => count(n, 'elèctrica', 'elèctriques'),
      bikes: (n) => count(n, 'mecànica', 'mecàniques'),
      free: (n) => count(n, 'lliure', 'lliures'),
      broken: (n) => count(n, 'no disponible', 'no disponibles'),
      silent: (n) => `${String(n)} sense explicar`,
    },
  },

  limits: {
    coverage: {
      complete: 'gairebé totes amb dada',
      partial: 'en falten algunes',
      none: 'cap amb dada',
    },
    silenceTitle: {
      never: ['Cap dada fins a aquest moment', 'Cap dada fins a aquest moment'],
      days: ['Fa dies que no informa', 'Fa dies que no informen'],
      hours: ['Fa hores que no informa', 'Fa hores que no informen'],
      minutes: ['Acaba de deixar d’informar', 'Acaben de deixar d’informar'],
    },
    month: (year, month) => `${monthName(year, month)} del ${String(year)}`,
    dayRow: (day, coverage) => `${day}: ${coverage} en el pitjor moment. Veure aquest dia.`,
    measuring: 'Mesurant els forats…',
    holesError: 'No s’han pogut mesurar els forats.',
    average: (share, step) =>
      `De mitjana, el ${share} de les estacions tenen dada a cada pas de ${String(step)} minuts.`,
    noneBelow: 'Cap pas per sota del 95 %.',
    below: (n, steps, days) =>
      `${String(n)} de ${String(steps)} passos per sota del 95 %: ${days}.`,
    legend: 'Què vol dir cada casella',
    legendComplete: '95 % o més amb dada',
    legendPartial: 'En falten algunes',
    legendNone: 'Cap',
    gridNote: (step) =>
      `Cada fila és un dia i cada casella, una hora (mesurada cada ${String(step)} minuts). Prem un dia per veure’l.`,
    allWithData: (when, total) => `${when}: les ${String(total)} estacions tenen dada.`,
    someSilent: (when, silent, total) =>
      `${when}: ${String(silent)} de ${String(total)} estacions sense dada. No compten com a buides: el seu estat és desconegut.`,
    back: 'Tornar',
    title: 'Què mostra i què no',
    lead: (stations, period) =>
      `Com estaven les ${String(stations)} estacions de Bicing ${period ?? ''}, segons l’arxiu que publica l’Ajuntament de Barcelona. És el passat: no el que passa ara.`,
    data: 'Les dades',
    holes: 'Forats',
    silent: 'Sense dada en aquest moment',
    notSaidTitle: 'El que no diu',
    originsTitle: 'D’on surt cada cosa',
    period: 'Període',
    periodValue: (period, days) => `${period ?? ''} (${count(days, 'dia', 'dies')})`,
    lastData: 'Última dada',
    rhythm: 'Ritme',
    rhythmValue: 'Una foto de tota la xarxa cada 5 minuts',
    expiry: 'Caducitat',
    expiryValue: (tolerance) =>
      `Als ${String(tolerance)} minuts sense informar, l’estat d’una estació passa a desconegut`,
    stations: 'Estacions',
    observations: 'Observacions guardades',
    lastIngestion: 'Última importació',
    ingestionStatus: {
      running: 'en marxa',
      succeeded: 'acabada',
      succeeded_with_issues: 'acabada amb avisos',
      failed: 'fallida',
    },
    lastIngestionValue: (when, status, accepted, duplicate, conflicting, rejected) =>
      `${when}, ${status}: ${accepted} noves, ${duplicate} repetides, ${conflicting} en conflicte, ${rejected} rebutjades.`,
    ingestionsLead: (n) => {
      const text =
        `${count(n.runs, 'importació', 'importacions')} en ${count(n.periods, 'dia', 'dies')}: ` +
        `${n.accepted} observacions noves, ${n.duplicate} repetides, ${n.conflicting} en conflicte i ${n.rejected} rebutjades.`;
      const failed =
        n.failed === 0 ? '' : ` ${count(n.failed, 'dia va fallar', 'dies van fallar')}.`;
      const purged =
        n.purged === 0 ? '' : ` ${count(n.purged, 'dia esborrat', 'dies esborrats')} després.`;
      return text + failed + purged;
    },
    ingestionsTitle: 'El que va entrar cada dia',
    ingestionsLoading: 'Llegint les importacions…',
    ingestionsError: 'No s’han pogut llegir les importacions.',
    ingestionsNone: 'Encara no s’ha importat cap dia.',
    ingestionDay: 'Dia',
    ingestionNew: 'Noves',
    ingestionDuplicate: 'Repetides',
    ingestionConflicting: 'En conflicte',
    ingestionRejected: 'Rebutjades',
    ingestionTimes: (n) => `${String(n)} vegades`,
    ingestionFailed: 'va fallar',
    ingestionPurged: 'esborrat',
    ingestionsNote:
      'Observacions. Repetides: ja hi eren, amb els mateixos valors. En conflicte: ja hi eren amb altres valors i es va conservar la primera. Rebutjades: no van entrar (estacions incloses).',
    rejectionsTitle: 'Rebuigs, per motiu:',
    noRejections: 'Cap registre rebutjat.',
    rejectionLine: (n, kind, reason) => {
      const kinds: Record<string, [string, string]> = {
        station: ['estació', 'estacions'],
        observation: ['observació', 'observacions'],
        input: ['entrada', 'entrades'],
      };
      const [one, many] = kinds[kind] ?? [kind, kind];
      return `${count(n, one, many)}: ${reason}`;
    },
    rejectionReason: {
      missing_field: 'falta un camp',
      invalid_value: 'valor no vàlid',
      ambiguous_timestamp: 'hora sense zona horària',
      timestamp_in_future: 'hora en el futur',
      coordinates_out_of_range: 'coordenades impossibles',
      outside_service_area: 'fora de l’àrea de servei',
      negative_count: 'recompte negatiu',
      duplicate_in_batch: 'repetit al mateix arxiu',
      unknown_station: 'estació desconeguda',
      metadata_older_than_current: 'atributs més antics que els vigents',
      metadata_inside_known_period: 'canvi d’atributs dins d’un període ja conegut',
    },
    dataset: 'El conjunt de dades de Bicing a Open Data BCN',
    code: 'Codi, decisions i mesures:',
    silentNever: 'Cap dada fins a aquest moment',
    silentSince: (iso, at) => `Sense dades des ${sinceWhen(iso, at)}`,
    silentFor: (iso, at) => `${duration(iso, at)} sense dades`,
    notYetListed: (at) =>
      `Encara no publicada: la font la va llistar per primer cop el ${formatDayMonth(at)}, ${formatTime(at)}`,
    noLongerListed: (absentFrom) =>
      `Ja no publicada: ${elDia(formatLocalDayMonth(absentFrom))} no era a la llista de la font`,
    lifecycleTitle: 'Altes i baixes',
    lifecycleOneDay:
      'Amb un sol dia importat no es pot saber si cap estació va entrar o sortir de la llista de la font.',
    lifecycleLead: (added, removed) => {
      if (added === 0 && removed === 0) {
        return 'Als dies importats, la font no va començar ni va deixar de publicar cap estació.';
      }
      const started =
        added === 0
          ? 'no va començar a publicar cap estació'
          : `va començar a publicar ${count(added, 'estació', 'estacions')}`;
      const stopped =
        removed === 0
          ? 'no va deixar de publicar-ne cap'
          : `va deixar de publicar ${count(removed, 'estació', 'estacions')}`;
      return `Als dies importats, la font ${started} i ${stopped}.`;
    },
    addedGroup: 'Altes',
    removedGroup: 'Baixes',
    addedWhy: (at, absentOn, gap) =>
      gap
        ? `${desDel(formatDayMonth(at))}; ${elDia(formatLocalDayMonth(absentOn))}, darrer dia importat abans, no hi era`
        : `${desDel(formatDayMonth(at))}, ${formatTime(at)}; ${elDia(formatLocalDayMonth(absentOn))} no hi era`,
    removedWhy: (lastDay, absentFrom, gap) =>
      gap
        ? `${finsAl(formatLocalDayMonth(lastDay))}; ${elDia(formatLocalDayMonth(absentFrom))}, següent dia importat, ja no hi era`
        : `${finsAl(formatLocalDayMonth(lastDay))}; ${elDia(formatLocalDayMonth(absentFrom))} ja no hi era`,
    lifecycleNote:
      'Només amb el que s’ha importat: una estació que la font deixa de llistar pot tornar més endavant, i una que apareix va poder entrar en servei qualsevol dia anterior sense importar. Que una estació deixi d’informar no és una baixa: segueix a la llista de la font.',
    periodOf: (days) => {
      const runs = dayRuns(days);
      if (runs.length === 0) return null;
      const years = yearsOf(days);
      const oneYear = years.length === 1;
      const joined = list(runs.map((r) => runText(r, !oneYear)));
      return oneYear ? `${joined} del ${years[0] ?? ''}` : joined;
    },
    listDays: (days) =>
      list(daysByMonth(days).map(([m, ds]) => `${list(ds.map(String))} ${ofMonth(m)}`)),
    notSaid: (tolerance) => [
      'No és temps real: és un arxiu del passat.',
      `Sense dada no és zero: una estació que fa més de ${String(tolerance)} minuts que no informa surt com a desconeguda, no com a buida.`,
      'Un canvi en el nombre de bicis no és un viatge: no se sap d’on venen ni on van.',
      'La cobertura és geometria en línia recta. No és a peu, ni població, ni demanda.',
      'No prediu: compta el que va passar. «El meu trajecte» tria estació amb aquests dies, i demà pot anar d’una altra manera.',
      'Els carrils bici del mapa no són tots: només els que OpenStreetMap dibuixa a part de la calçada.',
    ],
    origins: (months): Origin[] => {
      const when = months === null ? '' : `, ${months}`;
      return [
        {
          what: 'Estat de les estacions',
          who: `Ajuntament de Barcelona, Open Data BCN${when}`,
          terms: 'CC BY 4.0, dades transformades',
        },
        {
          what: 'Nom, ubicació i capacitat',
          who: `Ajuntament de Barcelona, Open Data BCN${when}`,
          terms: 'CC BY 4.0',
        },
        {
          what: 'Districtes per a la cobertura',
          who: 'Ajuntament de Barcelona, Open Data BCN (2017)',
          terms: 'CC BY 4.0',
        },
        {
          what: 'Mapa base i edificis',
          who: 'OpenFreeMap, OpenMapTiles i OpenStreetMap',
          terms: 'ODbL',
        },
        {
          what: 'Relleu',
          who: 'Terrain Tiles de Mapzen, amb EU-DEM (Copernicus), SRTM i ETOPO1',
          terms: 'Dades obertes, amb atribució',
        },
        {
          what: 'La llum del mapa',
          who: 'La posició del sol a Barcelona a aquella hora, calculada',
          terms: 'No és una dada observada',
        },
        {
          what: 'Carrers, carrils bici, metro i parcs',
          who: 'OpenStreetMap, a través d’OpenMapTiles i OpenFreeMap',
          terms: 'ODbL',
        },
        { what: 'Estacions hipotètiques', who: 'Les poses tu', terms: 'No es guarden' },
      ];
    },
  },

  contract: {
    title: 'Contracte de l’API',
    tagline: 'El que l’API publica, llegit del document OpenAPI que genera en compilar.',
    intro: (json: ReactNode): ReactNode => (
      <>
        Rutes, paràmetres, respostes i esquemes tal com els declara el codi: aquesta pàgina llegeix{' '}
        {json} del mateix servidor que la serveix, no una còpia. Les descripcions són en castellà,
        com les escriu l’API.
      </>
    ),
    jsonLink: 'el document OpenAPI (JSON)',
    version: (openapi: string, version: string) => `OpenAPI ${openapi}, versió ${version}.`,
    rules: 'Regles comunes',
    ruleList: [
      'Els instants van en ISO 8601 amb zona explícita; una hora sense zona es rebutja amb 400. Les respostes els tornen en UTC.',
      'Falta de dada no és zero: un recompte absent és `null`, i una estació sense observació dins la tolerància de la seva font té l’estat `unknown`.',
      'L’observat i el sintètic no es barregen: cada resposta diu de quina font surt i de quin tipus és.',
      'Límit de 120 peticions per minut i IP; per sobre, 429 amb `Retry-After`.',
      'Estat, detall, patró, línia temporal, dies i ritme porten `ETag`: amb `If-None-Match`, 304 mentre no canviïn les dades d’aquell rang.',
      'El patró d’una estació espera un forat uns segons; si no n’hi ha, 503 amb `Retry-After`.',
      'Els errors van en `application/problem+json`.',
    ],
    index: 'Rutes',
    tags: {
      Sources: 'Fonts',
      Stations: 'Estacions',
      History: 'Història',
      Trips: 'Trajectes',
      Scenarios: 'Escenaris',
    },
    parameters: 'Paràmetres',
    noParameters: 'Sense paràmetres.',
    body: 'Cos de la petició',
    responses: 'Respostes',
    required: 'obligatori',
    in: { query: 'a la consulta', path: 'a la ruta', header: 'a la capçalera' },
    schemas: 'Esquemes',
    schemasNote:
      'Els que anomena alguna ruta, amb les seves propietats. Un tipus amb «| null» admet nul.',
    values: 'Valors:',
    loading: 'Llegint el contracte…',
    failed: 'No s’ha pogut llegir el contracte de l’API.',
    retry: 'Torna-ho a provar',
    backToApp: 'Tornar al mapa',
    code: 'Codi, decisions i mesures:',
  },

  scope: {
    straight: {
      term: 'En línia recta',
      note: 'Distància en línia recta des de cada estació, no a peu pels carrers: no és una isòcrona.',
    },
    surface: {
      term: 'Superfície, no població',
      note: 'El percentatge és sobre l’àrea d’estudi triada, no sobre la població ni sobre cap altra zona.',
    },
    trips: {
      term: 'No mesura viatges',
      note: 'La capacitat no canvia la cobertura. Res d’això diu quants viatges, esperes o demanda hi hauria.',
    },
  },

  scenario: {
    undo: 'Desfer',
    reset: 'Tornar a la xarxa real',
    panelTitle: 'Escenari de cobertura',
    panelLead:
      'Quina part de la ciutat queda a prop d’una estació, en línia recta. Canvia la xarxa sobre el mapa i compara. Mesura geometria: no diu quants viatges hi hauria.',
    reference: (when, n) => `Xarxa real del ${when}: ${String(n)} estacions.`,
    changes: 'Canvis',
    empty: 'Encara és la xarxa real. Tria Afegir, Moure o Treure i toca el mapa.',
    assumptions: 'Supòsits del càlcul',
    toolsLabel: 'Eines de l’escenari',
    tools: {
      add: { label: 'Afegir', hint: 'Toca el mapa on vulguis una estació nova.' },
      move: { label: 'Moure', hint: 'Arrossega una estació, real o nova, a un altre lloc.' },
      remove: { label: 'Treure', hint: 'Toca una estació per treure-la de l’escenari.' },
    },
    aim: {
      add: 'Retorn: posar aquí una estació',
      placed: (name) => `${name}, posada aquí`,
      nothing: 'Porta la mira fins a una estació',
      grab: (name) => `Retorn: agafar ${name}`,
      drop: (name) => `Retorn: deixar aquí ${name}`,
      remove: (name) => `Retorn: treure ${name}`,
      gone: (name) => `${name} ja està treta`,
      outside: 'Fora de la zona del servei',
      keys: 'Fletxes: moure el mapa · Esc: tornar',
      keysHeld: 'Fletxes: moure el mapa · Esc: deixar anar',
    },
    toolDefault: 'Tria una eina per canviar la xarxa.',
    radius: 'Radi',
    radiusValue: (radius) => `${String(radius)} metres`,
    area: 'Àrea d’estudi',
    districts: 'Districtes',
    hypothetical: 'Hipotètic',
    up: 'Puja',
    down: 'Baixa',
    what: { added: 'afegida', moved: 'moguda', removed: 'treta' },
    undoChange: { added: 'Treure', moved: 'Tornar', removed: 'Recuperar' },
    stationFallback: (id) => `Estació ${String(id)}`,
    newStation: (n) => `Nova ${n}`,
    model: (name, version) => `Model «${name}», versió ${String(version)}.`,
    assumptionsOf: (model, version, fromApi) =>
      model === 'cobertura-geometrica' &&
      version === 1 &&
      fromApi.length === COVERAGE_ASSUMPTIONS.length
        ? COVERAGE_ASSUMPTIONS
        : fromApi,
    legend: {
      title: 'Què es veu al mapa',
      covered: 'Cobert per la xarxa real',
      gained: 'El que guanya l’escenari',
      lost: 'El que perd',
      boundary: 'Límit de l’àrea d’estudi',
      real: 'Estació real',
      added: 'Estació nova (hipotètica)',
      reach: 'Abast d’una de nova o moguda',
      removed: 'Estació treta',
    },
    error: 'No s’ha pogut calcular la cobertura.',
    calculating: 'Calculant la cobertura…',
    recalculating: 'Recalculant…',
    noChange: 'sense canvi',
    lessThan100: 'menys de 100 m²',
    points: (value) => `${value} punts`,
    lessThanAPoint: 'menys de 0,01 punts',
    noEffect: (n: NoEffectInput) => {
      const radius = `${String(n.radius)} m`;
      const inside = n.municipality ? `a ${n.areaName}` : 'al districte';
      const outsideOf = n.municipality ? `fora ${ofPlace(n.areaName)}` : 'fora del districte';
      if (n.moved === 0 && n.removed === 0) {
        if (n.addedOutside) {
          return n.added === 1
            ? `Aquesta estació queda ${outsideOf}: no compta per al percentatge.`
            : `Aquestes estacions queden ${outsideOf}: no compten per al percentatge.`;
        }
        return n.added === 1
          ? `Aquesta estació no afegeix superfície: ${inside}, tot el que és a menys de ${radius} d’ella ja ho cobreix la xarxa real.`
          : `Aquestes estacions no afegeixen superfície: ${inside}, tot el que és a menys de ${radius} d’elles ja ho cobreix la xarxa real.`;
      }
      if (n.added === 0 && n.moved === 0) {
        if (n.removedOutside) {
          return n.removed === 1
            ? `Aquesta estació queda ${outsideOf}: treure-la no canvia el percentatge.`
            : `Aquestes estacions queden ${outsideOf}: treure-les no canvia el percentatge.`;
        }
        return n.removed === 1
          ? `Treure-la no resta superfície: ${inside}, el que cobria ho cobreixen també altres estacions.`
          : `Treure-les no resta superfície: ${inside}, el que cobrien ho cobreixen també altres estacions.`;
      }
      if (n.added === 0 && n.removed === 0) {
        return n.moved === 1
          ? `Moure-la no canvia la superfície: ${inside}, el que deixa i el que abasta ho cobreixen també altres estacions.`
          : `Moure-les no canvia la superfície: ${inside}, el que deixen i el que abasten ho cobreixen també altres estacions.`;
      }
      return `Aquests canvis no mouen la superfície coberta ${inside}.`;
    },
    headline: (area, radius) =>
      `de la superfície ${ofPlace(area)} és a menys de ${String(radius)} m d’una estació, en línia recta.`,
    compare: (base) => `La xarxa real cobreix el ${base}.`,
    gainsLabel: 'Guanya',
    losesLabel: 'Perd',
  },
};
