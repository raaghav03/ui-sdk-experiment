import { useState } from 'react';
import { createAgent } from '@ui-sdk/react/agent';
import { Button } from '@ui-sdk/react/button';
import { Select, SelectContent, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@ui-sdk/react/select';
import { FlightComparison } from './flight-comparison.tsx';

declare global {
  interface Window {
    flightAgent?: Pick<ReturnType<typeof createAgent>, 'snapshot' | 'query' | 'act'>;
  }
}

const comparisonMode = new URLSearchParams(location.search).get('comparison');
const agent = createAgent({ allow: () => comparisonMode === 'sdk' });
if (import.meta.env.DEV && comparisonMode === 'sdk') window.flightAgent = agent;
const cities = ['Delhi', 'Mumbai', 'Bengaluru', 'Goa'];
const dates = ['18 Jan 2027', '19 Jan 2027', '20 Jan 2027'];
const flights = [
  { id: 'FL 204', time: '06:30', arrival: '08:45', price: 5200, stops: 'Nonstop', bags: 'Cabin bag only' },
  { id: 'FL 618', time: '10:20', arrival: '12:35', price: 6100, stops: 'Nonstop', bags: '15 kg checked bag' },
  { id: 'FL 391', time: '14:10', arrival: '18:30', price: 4600, stops: '1 stop', bags: '15 kg checked bag' },
];

function Choice({ label, value, values, onChange }: { label: string; value: string; values: string[]; onChange: (value: string) => void }) {
  return <Select items={values} value={value} onValueChange={(next) => { if (next !== null) onChange(next); }}>
    <SelectLabel className="field-label">{label}</SelectLabel><SelectTrigger className="field-input mt-1"><SelectValue /><span>⌄</span></SelectTrigger>
    <SelectContent className="field-menu">{values.map((item) => <SelectItem className="field-option" key={item} value={item}>{item}</SelectItem>)}</SelectContent>
  </Select>;
}

export function Explainer() {
  const [from, setFrom] = useState('Delhi');
  const [to, setTo] = useState('Mumbai');
  const [date, setDate] = useState(dates[0]);
  const [searched, setSearched] = useState(false);
  const [selected, setSelected] = useState('');
  const [bag, setBag] = useState('No extra bag');
  const [review, setReview] = useState(false);
  const flight = flights.find((item) => item.id === selected);
  function search() { setSearched(true); setSelected(''); setReview(false); }
  if (!comparisonMode) return <FlightComparison />;
  return <main className="flight-page" data-flight-app data-from={from} data-to={to} data-date={date} data-selected={selected} data-bag={bag} data-review={review}>
    <header className="flight-header"><strong>✳ &nbsp; Flight lab</strong><span>AN AGENT INTERFACE EXPERIMENT</span></header>
    <div className="flight-intro"><div><p className="eyebrow">A MORE REALISTIC TASK</p><h1>Can an agent<br /><em>find the right flight?</em></h1><p>One booking flow. Two ways to navigate it.</p></div><div className="flight-brief"><span>EXAMPLE TASK</span><p>“Find the cheapest nonstop flight from Mumbai to Goa on 19 Jan with 15 kg checked baggage, then review it.”</p></div></div>
    <div className="flight-layout"><section className="flight-app" aria-label="Flight booking sandbox">
      <div className="flight-app-head"><div><span>✈ &nbsp; SKYWARD</span><h2>Find your next flight.</h2></div><span>DEMO AIRLINE DATA</span></div>
      <div className="flight-search"><Choice label="From" value={from} values={cities} onChange={setFrom} /><Choice label="To" value={to} values={cities} onChange={setTo} /><Choice label="Departure" value={date} values={dates} onChange={setDate} /><Button className="primary" disabled={from === to} onClick={search}>Search flights ↗</Button></div>
      {from === to && <p className="mt-3 text-sm text-waiting">Choose different cities.</p>}
      {searched && <div className="flight-results"><div className="flight-results-heading"><div><p className="eyebrow">AVAILABLE FLIGHTS</p><h3>{from} → {to}</h3></div><span>{date} · 1 adult</span></div>
        {flights.map((item) => <div className={`flight-option ${selected === item.id ? 'flight-selected' : ''}`} key={item.id}><div><strong>{item.time} → {item.arrival}</strong><p>{item.id} · {item.stops} · {item.bags}</p></div><div><strong>₹{item.price.toLocaleString('en-IN')}</strong><Button className="flight-select" onClick={() => { setSelected(item.id); setReview(false); }} aria-label={`Select flight ${item.id}, ${item.stops}, ${item.bags}, ₹${item.price}`}>{selected === item.id ? 'Selected' : 'Select'}</Button></div></div>)}
      </div>}
      {flight && <div className="flight-review"><Choice label="Extra baggage" value={bag} values={['No extra bag', 'Add 15 kg · ₹1,000']} onChange={setBag} /><Button className="primary" onClick={() => setReview(true)}>Review trip →</Button>{review && <p role="status"><strong>Ready to review</strong><br />{from} → {to} · {date} · {flight.id}<br />Total ₹{(flight.price + (bag === 'No extra bag' ? 0 : 1000)).toLocaleString('en-IN')} · No booking or payment made.</p>}</div>}
    </section>
    </div>
  </main>;
}
