import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const isStarkarSubpath = window.location.pathname.startsWith('/starkar');
    const swUrl = isStarkarSubpath ? '/starkar/sw.js' : './sw.js';
    const swScope = isStarkarSubpath ? '/starkar/' : './';

    navigator.serviceWorker
      .register(swUrl, { scope: swScope })
      .then((registration) => {
        registration.addEventListener('updatefound', () => {
          const newWorker = registration.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              window.dispatchEvent(new CustomEvent('starkar:update-available'));
            }
          });
        });

        window.setInterval(() => {
          if (navigator.onLine) {
            void registration.update();
          }
        }, 30 * 60 * 1000);
      })
      .catch((err) => {
        console.warn('STARKAR Service Worker registration skipped:', err);
      });
  });
}
