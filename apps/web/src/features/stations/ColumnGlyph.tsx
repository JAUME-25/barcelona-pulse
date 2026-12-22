import type { Availability } from './availability';

/**
 * Los mismos dibujos que en el mapa, en pequeño: la forma dice el estado y el color lo repite. Los
 * colores llegan de los tokens, así que cambian solos con la luz.
 */

const TOP = 'M7 0.8h6l4.2 2.5v3.6L13 9.4H7L2.8 6.9V3.3z';

function Prism({ height, color }: { height: number; color: string }) {
  // Cara de arriba, lado claro y lado oscuro de un prisma octogonal visto desde arriba.
  const y = 26 - height;
  return (
    <>
      <path
        d={`M2.8 ${String(y - 3.1)}V26l4.2 2.5h6L17.2 26V${String(y - 3.1)}z`}
        fill={color}
        style={{ filter: 'brightness(0.72)' }}
      />
      <path
        d={`M2.8 ${String(y - 3.1)}V26l4.2 2.5V${String(y)}z`}
        fill={color}
        style={{ filter: 'brightness(0.86)' }}
      />
      <path d={TOP} transform={`translate(0 ${String(y - 9.4)})`} fill={color} />
    </>
  );
}

const RING = 'M7 17.2h6l4.2 2.7v5.4L13 28H7l-4.2-2.7v-5.4z';

export function ColumnGlyph({ category, size = 26 }: { category: Availability; size?: number }) {
  return (
    <svg
      className="column-glyph"
      width={(size * 20) / 30}
      height={size}
      viewBox="0 0 20 30"
      aria-hidden="true"
      focusable="false"
    >
      {category === 'available' && <Prism height={14} color="var(--available)" />}
      {category === 'few' && <Prism height={4} color="var(--few)" />}
      {category === 'full' && (
        <>
          <Prism height={16} color="var(--full)" />
          <path
            d="M6.2 0.4h7.6l5.2 3v2.2l-5.2 3H6.2L1 5.6V3.4z"
            fill="var(--full)"
            style={{ filter: 'brightness(1.12)' }}
            stroke="var(--paper)"
            strokeWidth="0.8"
          />
        </>
      )}
      {category === 'empty' && (
        <path d={RING} fill="none" stroke="var(--empty)" strokeWidth="3" strokeLinejoin="round" />
      )}
      {category === 'unknown' && (
        <path
          d={RING}
          fill="none"
          stroke="var(--unknown)"
          strokeWidth="2.4"
          strokeDasharray="3 2.2"
        />
      )}
      {category === 'outOfService' && (
        <>
          <path d={RING} fill="var(--out)" />
          <path d="M4.5 27 15.5 18" stroke="var(--paper)" strokeWidth="2.4" />
        </>
      )}
    </svg>
  );
}

/** Balance entre dos horas: maciza la que gana, hueca la que pierde. */
export function ChangeGlyph({
  kind,
  size = 26,
}: {
  kind: 'gain' | 'loss' | 'same' | 'nodata';
  size?: number;
}) {
  if (kind === 'nodata') return <ColumnGlyph category="unknown" size={size} />;
  return (
    <svg
      className="column-glyph"
      width={(size * 20) / 30}
      height={size}
      viewBox="0 0 20 30"
      aria-hidden="true"
      focusable="false"
    >
      {kind === 'gain' && <Prism height={14} color="var(--full)" />}
      {kind === 'loss' && (
        <path
          d="M2.8 8.9 7 6.4h6l4.2 2.5V26L13 28.5H7L2.8 26zM2.8 8.9 7 11.4h6l4.2-2.5M7 11.4v17.1M13 11.4v17.1"
          fill="none"
          stroke="var(--empty)"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      )}
      {kind === 'same' && <circle cx="10" cy="22.6" r="3.6" fill="var(--ink-3)" />}
    </svg>
  );
}
