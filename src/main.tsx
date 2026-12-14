import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import {ErrorBoundary} from './components/ErrorBoundary';
import './styles.css';
import {lowEndHardware} from './perf';

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>);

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

// Weak phones: live background blur is redrawn on every scrolled frame, so turn it off there (see styles.css). The frame governor in perf.ts can add this class later if a device proves slow.
if(lowEndHardware())document.documentElement.classList.add('low-end');
