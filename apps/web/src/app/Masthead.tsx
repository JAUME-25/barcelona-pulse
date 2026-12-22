import { BrandMark } from './BrandMark';
import { t } from '../i18n';
import { BackIcon } from '../shared/icons';
import { ShareLink } from '../features/stations/ShareLink';
import { PageLink } from '../shared/PageLink';
import { pageUrl } from '../shared/url';
import { LanguageSwitch } from './LanguageSwitch';
import { LENSES, type Lens } from './useView';

export function LensTabs({ lens, onLens }: { lens: Lens; onLens: (lens: Lens) => void }) {
  const m = t().lens;
  return (
    <nav className="lens-tabs" aria-label={m.label}>
      {LENSES.map((value) => (
        <button
          key={value}
          type="button"
          aria-current={lens === value ? 'page' : undefined}
          title={m[value].hint}
          onClick={() => {
            if (value !== lens) onLens(value);
          }}
        >
          {m[value].name}
        </button>
      ))}
    </nav>
  );
}

export function Masthead({
  onAbout,
  shareWithoutCamera,
}: {
  onAbout: (() => void) | null;
  /** Con «Cerca de mí», el enlace va sin la cámara del mapa, que apunta a la persona. */
  shareWithoutCamera: boolean;
}) {
  return (
    <header className="masthead">
      <h1>
        <BrandMark />
        <span>Barcelona Pulse</span>
      </h1>
      <PageLink className="masthead__trip" href={pageUrl({})}>
        <BackIcon size={18} />
        <span>{t().trip.name}</span>
      </PageLink>
      <div className="masthead__tools">
        {onAbout !== null && (
          <button type="button" className="masthead__about" onClick={onAbout}>
            {t().source.limits}
          </button>
        )}
        <ShareLink withoutCamera={shareWithoutCamera} />
        <LanguageSwitch />
      </div>
    </header>
  );
}
