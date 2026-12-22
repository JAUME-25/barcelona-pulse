import type { ReactNode } from 'react';

/** Iconos de trazo recto y esquina cortada, dibujados para esta interfaz. */
function Icon({ size = 20, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

interface IconProps {
  size?: number;
}

export const PlayIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M6 3.6v12.8L16.4 10z" fill="currentColor" />
  </Icon>
);
export const PauseIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M6.6 4v12M13.4 4v12" strokeWidth="3.2" strokeLinecap="butt" />
  </Icon>
);
export const PlusIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M10 4v12M4 10h12" />
  </Icon>
);
export const MinusIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M4 10h12" />
  </Icon>
);
export const CloseIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M5 5l10 10M15 5L5 15" />
  </Icon>
);
export const SearchIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <circle cx="8.8" cy="8.8" r="5.2" />
    <path d="M12.8 12.8 17 17" />
  </Icon>
);
export const LocateIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <circle cx="10" cy="10" r="5.4" />
    <circle cx="10" cy="10" r="1.4" fill="currentColor" />
    <path d="M10 1.8v2.8M10 15.4v2.8M1.8 10h2.8M15.4 10h2.8" />
  </Icon>
);
/** Encuadrar: las cuatro esquinas. */
export const FrameIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" />
  </Icon>
);
/** Vista cenital: el plano visto desde arriba. */
export const PlanIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M6.6 3h6.8L17 6.6v6.8L13.4 17H6.6L3 13.4V6.6z" />
    <path d="M10 7v6M7 10h6" />
  </Icon>
);
/** Vista en relieve: la columna. */
export const ReliefIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M4.5 5.2 8 3h4l3.5 2.2v9.6L12 17H8l-3.5-2.2zM4.5 5.2 8 7.4h4l3.5-2.2M8 7.4V17M12 7.4V17" />
  </Icon>
);
export const BackIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M12.6 4 6.4 10l6.2 6" />
  </Icon>
);
export const ForwardIcon = ({ size }: IconProps) => (
  <Icon size={size}>
    <path d="M7.4 4l6.2 6-6.2 6" />
  </Icon>
);
