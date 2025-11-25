import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// import 'leaflet/dist/leaflet.css'; // REMOVIDO: Causava erro. Agora carregado no index.html
import './App.css'; // Global Styles
import './Map.css'; // Map specific styles

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// Service Worker Registration for Offline Maps
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(registration => {
        console.log('ServiceWorker registration successful with scope: ', registration.scope);
      })
      .catch(err => {
        console.log('ServiceWorker registration failed: ', err);
      });
  });
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);