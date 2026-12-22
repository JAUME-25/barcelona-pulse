import { lazy, Suspense, useEffect, useState } from 'react';
import { TripPage } from '../features/trip/TripPage';
import { pageOf, type Page } from './page';

// La portada no espera a la maqueta de la ciudad, que es mucho más grande.
const App = lazy(() => import('./App').then((m) => ({ default: m.App })));

const pageNow = () => pageOf(window.location.search, window.location.hash);

/** Dos páginas: la portada, con el trayecto de cada cual, y la ciudad entera en la maqueta. */
export function Root() {
  const [page, setPage] = useState<Page>(pageNow);
  useEffect(() => {
    const onPopState = () => {
      setPage(pageNow());
    };
    // En la captura: la página que se va no debe llegar a leer la dirección de la otra.
    window.addEventListener('popstate', onPopState, { capture: true });
    return () => {
      window.removeEventListener('popstate', onPopState, { capture: true });
    };
  }, []);
  return page === 'trip' ? (
    <TripPage />
  ) : (
    <Suspense fallback={null}>
      <App />
    </Suspense>
  );
}
