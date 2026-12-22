import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { BackIcon, CloseIcon, ForwardIcon, PauseIcon, PlayIcon } from '../../shared/icons';
import { BigClock } from '../../app/Headline';
import type { Clock } from '../day/clock';
import type { Day } from '../day/day';
import type { CityMapHandle } from '../scene/CityMap';
import type { SceneInput } from '../../i18n/types';
import { formatWhole, percentText } from '../../shared/format';
import { useMediaQuery } from '../../shared/useMediaQuery';
import { stationName } from '../stations/names';
import type { Scene, SceneFacts } from './story';
import './story.css';

const TRAVEL_MS = 3200;
const READ_MS = 5600;

function sceneInput(facts: SceneFacts): SceneInput {
  switch (facts.kind) {
    case 'night':
      return { ...facts, bikes: formatWhole(facts.bikes) };
    case 'uphill':
      return { ...facts, above: percentText(facts.above), altitude: Math.round(facts.altitude) };
    case 'downhill':
      return { ...facts, below: percentText(facts.below), altitude: Math.round(facts.altitude) };
    case 'swing':
      return { ...facts, name: stationName(facts.station) };
    case 'street':
      return { ...facts, missing: formatWhole(facts.missing), bikes: formatWhole(facts.bikes) };
    case 'balance':
      return { ...facts, altitude: Math.round(facts.altitude) };
  }
}

/** Va contando el día escena a escena; se para, se avanza y se cierra cuando se quiera. */
export function StoryPlayer({
  story,
  day,
  clock,
  handle,
  onStation,
  onClose,
  onWholeCity,
}: {
  story: readonly Scene[];
  day: Day;
  clock: Clock;
  handle: CityMapHandle | null;
  /** La estación que hay que señalar en el mapa; null, ninguna. */
  onStation: (id: number | null) => void;
  onClose: () => void;
  onWholeCity: () => void;
}) {
  const m = t().story;
  const [index, setIndex] = useState(0);
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [auto, setAuto] = useState(!still);
  const card = useRef<HTMLElement>(null);
  const scene = story[index];
  const last = index === story.length - 1;
  const wholeCity = useRef(onWholeCity);
  useEffect(() => {
    wholeCity.current = onWholeCity;
  });

  useEffect(() => {
    card.current?.focus();
  }, []);

  // Otro día: el relato vuelve a empezar con lo suyo.
  const [shownDay, setShownDay] = useState(day.day);
  if (shownDay !== day.day) {
    setShownDay(day.day);
    setIndex(0);
  }

  useEffect(() => {
    if (scene === undefined) return;
    onStation(scene.facts.kind === 'swing' ? scene.facts.station.id : null);
    clock.glide(scene.ms, still ? 0 : TRAVEL_MS);
    if (scene.camera === null) wholeCity.current();
    else handle?.flyTo(scene.camera, TRAVEL_MS);
  }, [scene, clock, handle, still, onStation]);

  useEffect(() => {
    if (!auto || last) return;
    const timer = window.setTimeout(() => {
      setIndex((i) => i + 1);
    }, TRAVEL_MS + READ_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [auto, last, index]);

  const close = () => {
    wholeCity.current();
    onClose();
  };
  if (scene === undefined) return null;
  const text = m.scene(sceneInput(scene.facts));
  return (
    <section
      ref={card}
      className="story"
      tabIndex={-1}
      aria-label={m.open}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        e.preventDefault();
        close();
      }}
    >
      <div className="headline__big">
        <BigClock clock={clock} />
      </div>
      <div className="story__card surface chamfer">
        {/* Solo el texto cambia de escena: los botones siguen siendo los mismos y no pierden el foco. */}
        <div aria-live="polite">
          <div className="story__text" key={index}>
            <h2>{text.title}</h2>
            <p>{text.body}</p>
          </div>
        </div>
        <div className="story__controls">
          <button
            type="button"
            className="icon-button"
            aria-label={m.previous}
            disabled={index === 0}
            onClick={() => {
              setAuto(false);
              setIndex((i) => i - 1);
            }}
          >
            <BackIcon />
          </button>
          {!last && (
            <button
              type="button"
              className="icon-button"
              aria-label={auto ? m.pause : m.resume}
              onClick={() => {
                setAuto((a) => !a);
              }}
            >
              {auto ? <PauseIcon /> : <PlayIcon />}
            </button>
          )}
          <span className="story__progress" aria-label={m.progress(index + 1, story.length)}>
            {story.map((s, i) => (
              <span
                key={s.facts.kind}
                data-state={i < index ? 'done' : i === index ? 'now' : undefined}
              />
            ))}
          </span>
          {last ? (
            <button type="button" className="button button--strong" onClick={close}>
              {m.explore}
            </button>
          ) : (
            <button
              type="button"
              className="icon-button"
              aria-label={m.next}
              onClick={() => {
                setAuto(false);
                setIndex((i) => i + 1);
              }}
            >
              <ForwardIcon />
            </button>
          )}
          <button type="button" className="icon-button" aria-label={m.close} onClick={close}>
            <CloseIcon />
          </button>
        </div>
      </div>
    </section>
  );
}
