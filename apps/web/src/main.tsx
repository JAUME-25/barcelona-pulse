import '@fontsource-variable/archivo/wdth.css';
// La base, antes que los estilos de cada pieza: a igual peso, mandan los de la pieza.
import './styles/tokens.css';
import './styles/global.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './app/ErrorBoundary';
import { Root } from './app/Root';
import { detectLang, LANG_PARAM, setLang } from './i18n';
import { LanguageRoot } from './i18n/LanguageRoot';
import { readParam } from './shared/url';

// El idioma, antes de pintar nada: el de la URL o, si no, el del navegador.
const lang = detectLang(readParam(LANG_PARAM), navigator.languages);
setLang(lang);
document.documentElement.lang = lang;

const root = document.getElementById('root');
if (root === null) throw new Error('Falta el elemento #root');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <LanguageRoot>{(current) => <Root key={current} />}</LanguageRoot>
    </ErrorBoundary>
  </StrictMode>,
);
