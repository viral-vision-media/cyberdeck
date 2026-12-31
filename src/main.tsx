import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { installApiFetchInterceptor } from './lib/api';
import './index.css';

// Attach the access token (when the server requires one) to every /api request.
installApiFetchInterceptor();

// Keep one-off render/runtime errors from blanking the whole workspace.
const bootRoot = createRoot(document.getElementById('root')!);
bootRoot.render(<App />);

// Installable app shell (Add to Home screen / Install) in production builds only.
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
