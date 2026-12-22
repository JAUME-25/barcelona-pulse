/** La marca: una columna sobre su manzana. */
export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 34 34"
      aria-hidden="true"
      focusable="false"
      className="brand-mark"
    >
      <path d="M9 20h16l7 4v5l-7 4H9l-7-4v-5z" fill="var(--ink)" />
      <path d="M11 6.5v18l4 2.4h4l4-2.4v-18z" fill="var(--available)" />
      <path d="M11 6.5v18l4 2.4V9z" fill="#0b1a3a" fillOpacity="0.16" />
      <path d="M19 9v17.9l4-2.4v-18z" fill="#0b1a3a" fillOpacity="0.32" />
      <path d="M15 1.6h4l4 2.4v2.6L19 9h-4l-4-2.4V4z" fill="var(--available)" />
    </svg>
  );
}
