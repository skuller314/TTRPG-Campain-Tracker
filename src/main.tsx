import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ensureSeeded } from './lib/db';
import { CampaignProvider } from './store';
import './styles.css';

ensureSeeded()
  .then(() => navigator.storage?.persist?.())
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <CampaignProvider>
          <App />
        </CampaignProvider>
      </StrictMode>,
    );
  });
