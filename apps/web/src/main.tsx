import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { registerOffline } from './offline';
import { installTapFeedback } from './tapFeedback';
import './styles.css';

registerOffline();

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

installTapFeedback();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
