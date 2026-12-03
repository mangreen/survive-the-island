import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installTapFeedback } from './tapFeedback';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

installTapFeedback();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
