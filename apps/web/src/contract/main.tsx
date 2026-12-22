import '@fontsource-variable/archivo/wdth.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '../app/ErrorBoundary';
import { detectLang, LANG_PARAM, setLang } from '../i18n';
import { LanguageRoot } from '../i18n/LanguageRoot';
import { readParam } from '../shared/url';
import '../styles/tokens.css';
import '../styles/global.css';
import { ContractPage } from './ContractPage';

// La página del contrato de la API (/contrato.html): el mismo tema, fuentes e idiomas que la
// aplicación, sin el mapa.
const lang = detectLang(readParam(LANG_PARAM), navigator.languages);
setLang(lang);
document.documentElement.lang = lang;

const root = document.getElementById('root');
if (root === null) throw new Error('Falta el elemento #root');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <LanguageRoot>{(current) => <ContractPage key={current} />}</LanguageRoot>
    </ErrorBoundary>
  </StrictMode>,
);
