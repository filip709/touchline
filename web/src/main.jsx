import { createRoot } from 'react-dom/client';
import { AsentumProvider } from '@asentum/connect';
import App from './App';
import { BRAND, RPC } from './config';
import './style.css';

for (const [name, value] of Object.entries(BRAND.colors)) document.documentElement.style.setProperty('--' + name, value);
document.title = BRAND.name;

createRoot(document.getElementById('root')).render(
  <AsentumProvider rpc={RPC} dappName={BRAND.name}>
    <App />
  </AsentumProvider>,
);
