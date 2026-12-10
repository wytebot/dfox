import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || !navigator.serviceWorker.controller) return;
    reloaded = true;
    // A new deploy must not wipe an unsaved take or interrupt a render/export: wait until the app is idle.
    const reloadWhenIdle = () => { if (window.__dfoxBusy) { window.setTimeout(reloadWhenIdle, 1500); return; } window.location.reload(); };
    reloadWhenIdle();
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
    reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {}));
}

// Weak phones: live background blur is redrawn on every scrolled frame, so turn it off there (see styles.css).
{const nav=navigator as Navigator&{deviceMemory?:number};if((nav.deviceMemory??8)<=3||(nav.hardwareConcurrency||8)<=4)document.documentElement.classList.add('low-end')}
