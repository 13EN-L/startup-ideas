import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { FocusGardenBridge } from '../shared/bridge';
import { App } from './App';
import { installSceneryArt } from './assets';
// The pixel font for headings, buttons and labels, bundled so it works offline.
import '@fontsource/pixelify-sans/latin-500.css';
import '@fontsource/pixelify-sans/latin-700.css';
import './styles.css';

declare global {
  interface Window {
    focusGarden: FocusGardenBridge;
  }
}

installSceneryArt();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App bridge={window.focusGarden} />
  </StrictMode>,
);
