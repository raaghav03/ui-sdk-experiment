import { createRoot } from 'react-dom/client';
import './flight-lab.css';

const params = new URLSearchParams(location.search);
const showStudy = (import.meta.env.PROD || params.has('study')) && params.get('app') !== 'flight';
const container = document.getElementById('root');
if (!container) throw new Error('App root was not found.');
const root = createRoot(container);

if (showStudy) {
  const { PublicStudy } = await import('./public-study.tsx');
  root.render(<PublicStudy />);
} else {
  const { Explainer } = await import('./explainer.tsx');
  root.render(<Explainer />);
}
