import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';

// Restore saved theme
const savedTheme = localStorage.getItem('kalpit_news_theme');

const initialTheme =
  savedTheme === 'dark' ? 'dark' : 'light';

// Apply theme before rendering
document.documentElement.setAttribute(
  'data-theme',
  initialTheme
);

// Render application
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);