import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router';
import { inject } from '@vercel/analytics';
import './flight-lab.css';

inject();

const PublicStudy = lazy(async () => ({
  default: (await import('./public-study.tsx')).PublicStudy,
}));
const FlightComparison = lazy(async () => ({
  default: (await import('./flight-comparison.tsx')).FlightComparison,
}));
function FlightLab() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const showStudy = (import.meta.env.PROD || params.has('study')) && params.get('app') !== 'flight';

  return showStudy ? <PublicStudy /> : <FlightComparison />;
}

const container = document.getElementById('root');
if (!container) throw new Error('App root was not found.');
const root = createRoot(container);
const params = new URLSearchParams(window.location.search);
const comparison = params.get('comparison');

if (params.get('app') === 'flight' && (comparison === 'browser' || comparison === 'sdk')) {
  try {
    const { Explainer } = await import('./explainer.tsx');
    root.render(<Explainer />);
  } catch (error) {
    console.error('Failed to load the flight form.', error);
    root.render(<p data-flight-load-error role="alert">The flight form failed to load in Chromium.</p>);
  }
} else {
  root.render(
    <BrowserRouter>
      <Suspense fallback={<p className="p-6 text-sm text-muted" role="status">Loading Flight Lab…</p>}>
        <FlightLab />
      </Suspense>
    </BrowserRouter>,
  );
}
