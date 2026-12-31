import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { installApiFetchInterceptor } from './lib/api';
import './index.css';

// Attach the access token (when the server requires one) to every /api request.
installApiFetchInterceptor();

// Keep one-off render/runtime errors from blanking the whole workspace.
const bootRoot = createRoot(document.getElementById('root')!);
bootRoot.render(<App />);
