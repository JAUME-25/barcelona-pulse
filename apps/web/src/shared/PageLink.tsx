import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { navigate } from './url';

/**
 * Un enlace a otra página de la aplicación: se abre sin recargar y, con Ctrl o el botón central, en
 * otra pestaña, como cualquier enlace.
 */
export function PageLink({
  href,
  onClick,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      {...rest}
      href={href}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(href);
      }}
    />
  );
}
