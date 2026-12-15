import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { sound } from './audio';
import { registerOffline } from './offline';
import { installTapFeedback } from './tapFeedback';
import './styles.css';

registerOffline();

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

installTapFeedback();
// 瀏覽器規定要使用者點過才能出聲：第一次點擊就解鎖音效
window.addEventListener('pointerdown', () => sound.unlock(), { once: true });

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
