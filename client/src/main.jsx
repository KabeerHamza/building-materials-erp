import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App.jsx';
import { SessionProvider } from './lib/session.jsx';
import 'font-awesome/css/font-awesome.min.css';
import './styles.css';

const client = new QueryClient({ defaultOptions: { queries: {
  staleTime: 10000, refetchOnWindowFocus: false, retry: (n, error) => n < 2 && !(error.status >= 400 && error.status < 500),
} } });

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter><SessionProvider><App /></SessionProvider></BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
