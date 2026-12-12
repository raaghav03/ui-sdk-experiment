import { useState } from 'react';
import type { ChromeFrame, Path } from './comparison-types.ts';

type Event = { type: string; mode?: Path; name?: string; input?: unknown; output?: unknown; error?: string; round?: number; success?: boolean; usage?: { prompt_tokens: number; completion_tokens: number } };
type Result = { mode: Path; success: boolean; error?: string; actual: Record<string, string>; elapsedMs: number };

function label(event: Event) {
  if (event.type === 'tool-call') return ({ read_page: 'Read accessibility tree', click: 'Click browser control', snapshot: 'Read SDK controls', query: 'Find SDK controls', act: 'Act on SDK controls' } as Record<string, string>)[event.name || ''] || event.name;
  if (event.type === 'tool-result') return `${event.name} returned`;
  if (event.type === 'model-request') return `Model request ${event.round}`;
  if (event.type === 'model-response') return `Model response ${event.round}`;
  if (event.type === 'path-opening') return 'Opening flight search in Chromium';
  if (event.type === 'path-start') return 'Flight search is ready';
  if (event.type === 'chrome-frame-error') return 'Chrome screenshots unavailable for this run';
  if (event.type === 'path-finish') return event.success ? 'Final state verified' : 'Final state did not match';
  return event.type;
}

function RunPanel({ mode, events, frames, result, pending, fixed }: { mode: Path; events: Event[]; frames: ChromeFrame[]; result?: Result; pending: boolean; fixed: boolean }) {
  const own = events.filter((event) => event.mode === mode);
  const frame = frames.filter((item) => item.mode === mode).at(-1);
  const calls = own.filter((event) => event.type === 'tool-call').length;
  const requests = own.filter((event) => event.type === 'model-request').length;
  const responses = own.filter((event) => event.type === 'model-response');
  const tokens = responses.length && responses.every((event) => event.usage) ? responses.reduce((total, event) => total + (event.usage?.prompt_tokens || 0) + (event.usage?.completion_tokens || 0), 0) : null;
  const status = result ? (result.success ? 'Passed' : 'Failed') : own.length && pending ? 'Running' : 'Ready';
  return <section className={`run-card run-${mode}`}>
    <div className="run-heading"><h2><span className="run-dot" />{mode === 'browser' ? 'Without UI SDK' : 'With UI SDK'}</h2><span className="run-status">{status}</span></div>
    <p className="run-description">{mode === 'browser' ? 'Chrome exposes the accessibility tree. The agent chooses controls and clicks them.' : 'The app exposes controls and actions. The agent can set values or press them through UI SDK.'}</p>
    <div className="run-screen">{frame ? <figure><img src={frame.image} alt={`Chrome: ${frame.label}`} /><figcaption>{frame.label}</figcaption></figure> : <div className="screen-empty"><span>CHROME VIEW</span><p>Run the experiment to see this path in action.</p></div>}</div>
    <div className="run-log-heading">LIVE ACTIVITY <span>·</span> EXPAND A STEP TO INSPECT</div>
    <div className="run-log">{own.length ? own.map((event, index) => <details className="run-event" key={index}><summary><span className={`event-badge event-${event.type}`}>{event.type.startsWith('model') ? 'AI' : event.type.startsWith('tool') ? 'TOOL' : 'RUN'}</span><span>{label(event)}</span></summary><pre>{JSON.stringify(event.type === 'tool-call' ? event.input : event.type === 'tool-result' ? event.output : event, null, 2)}</pre></details>) : <p className="log-empty">Steps will appear here during the run.</p>}</div>
    {result?.error && <p className="run-error">{result.error}</p>}
    <div className="run-metrics"><div><strong>{calls}</strong><span>tool calls</span></div><div><strong>{fixed ? '—' : requests}</strong><span>model requests</span></div><div><strong>{tokens === null ? '—' : tokens.toLocaleString()}</strong><span>tokens</span></div><div><strong>{result ? `${(result.elapsedMs / 1000).toFixed(1)}s` : '—'}</strong><span>elapsed</span></div></div>
  </section>;
}

export function FlightComparison() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [events, setEvents] = useState<Event[]>([]);
  const [frames, setFrames] = useState<ChromeFrame[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [fixed, setFixed] = useState(true);
  const [runCode, setRunCode] = useState('');

  function reset() {
    setError('');
    setEvents([]);
    setFrames([]);
    setResults([]);
  }

  async function run(smoke: boolean) {
    setPending(true);
    reset();
    setFixed(smoke);

    const deadline = import.meta.env.PROD ? AbortSignal.timeout(smoke ? 55_000 : 125_000) : undefined;
    try {
      const headers = !smoke && runCode ? { Authorization: `Bearer ${runCode}` } : undefined;
      const response = await fetch(`/api/flight-comparison?smoke=${smoke ? '1' : '0'}`, { method: 'POST', headers, signal: deadline });
      if (!response.ok || !response.body) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(detail.error || `Could not start comparison (HTTP ${response.status}).`);
      }
      let buffer = '';
      let completed = false;

      function handleLine(line: string) {
        if (!line.trim()) return;
        const event = JSON.parse(line);
        if (event.type === 'chrome-frame') {
          setFrames((previous) => [...previous, event]);
        } else if (event.type === 'error') {
          throw new Error(event.error);
        } else if (event.type === 'done') {
          setResults(event.data.results);
          completed = true;
        } else {
          if (event.type === 'path-finish') setResults((previous) => [...previous, event]);
          setEvents((previous) => [...previous, event]);
        }
      }

      for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
        const lines = (buffer + chunk).split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) handleLine(line);
      }
      handleLine(buffer);
      if (!completed) throw new Error('The comparison ended before returning a result.');
    } catch (failure) {
      setError(deadline?.aborted ? 'The hosted comparison timed out.' : failure instanceof Error ? failure.message : 'Comparison failed.');
    } finally {
      setPending(false);
    }
  }
  return <main className="experiment-page">
    <header className="experiment-header"><span>AI AGENTS × THE BROWSER</span><div><button type="button" disabled={pending} onClick={reset}>Reset</button><button className="experiment-run" type="button" disabled={pending} onClick={() => run(true)}>{pending ? 'Running…' : 'Run fixed steps →'}</button></div></header>
    <div className="experiment-intro"><h1>Same task. Two ways<br />an agent gets it done.</h1><p>Find the cheapest <strong>nonstop</strong> flight from <strong>Mumbai → Goa</strong> on <strong>19 Jan</strong> with a checked bag. Stop at review.</p></div>
    <div className="experiment-controls"><div>
      <button type="button" disabled={pending} onClick={() => run(false)}>Run with AI ↗</button>
      {import.meta.env.PROD && <label>AI run code <input className="rounded border border-stroke px-2 py-1" type="password" autoComplete="off" value={runCode} onChange={(event) => setRunCode(event.target.value)} /></label>}
      <span>API charges apply</span>
    </div><p>Fictional flights · No booking or payment</p></div>
    <p className="experiment-status" role="status">{error || (pending ? 'Running the browser path first, then UI SDK…' : results.length ? (fixed ? 'Fixed-step driver check complete · no model used' : 'AI comparison complete') : 'Start a fixed-step demo, or let a model choose the actions.')}</p>
    <div className="run-grid">{(['browser', 'sdk'] as const).map((mode) => <RunPanel key={mode} mode={mode} events={events} frames={frames} result={results.find((item) => item.mode === mode)} pending={pending} fixed={fixed} />)}</div>
    <footer className="experiment-footer"><p>WHAT CHANGES</p><div><section><h3>Browser path</h3><p>Reads page semantics and uses Chrome to click controls.</p></section><section><h3>UI SDK path</h3><p>Reads registered components and calls their exposed actions.</p></section><section><h3>Same starting point</h3><p>Each run starts in a fresh tab and is checked against the requested itinerary.</p></section><section><h3>Measured, not assumed</h3><p>Calls and timing reflect this run. Tokens appear only when the provider reports usage.</p></section></div><p>Fixed steps demonstrate the drivers; they are not an AI benchmark. Runs execute sequentially.</p></footer>
  </main>;
}
