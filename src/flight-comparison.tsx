import { useState } from 'react';
import type { ChromeFrame, Path } from './comparison-types.ts';

type Event = { type: string; mode?: Path; name?: string; input?: unknown; output?: unknown; error?: string; round?: number; success?: boolean; usage?: { prompt_tokens: number; completion_tokens: number } };
type Result = { mode: Path; success: boolean; error?: string; actual: Record<string, string>; elapsedMs: number; traceSaved?: boolean };

function label(event: Event) {
  if (event.type === 'tool-call') return ({ read_page: 'Read accessibility tree', click: 'Click browser control', snapshot: 'Read SDK controls', query: 'Find SDK controls', act: 'Act on SDK controls' } as Record<string, string>)[event.name || ''] || event.name;
  if (event.type === 'tool-result') return `${event.name} returned`;
  if (event.type === 'model-request') return `Model request ${event.round}`;
  if (event.type === 'model-response') return `Model response ${event.round}`;
  if (event.type === 'path-start') return 'Opened a fresh Chrome tab';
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
  const [batch, setBatch] = useState<Result[][]>([]);
  const [progress, setProgress] = useState('');
  function reset() { setError(''); setEvents([]); setFrames([]); setResults([]); setBatch([]); setProgress(''); }
  async function run(smoke: boolean, repetitions = 1, sdkFirst = false) {
    setPending(true); reset(); setFixed(smoke);
    const completedRuns: Result[][] = [];
    try {
      for (let runIndex = 0; runIndex < repetitions; runIndex++) {
        if (runIndex > 0) { setEvents([]); setFrames([]); setResults([]); }
        setProgress(repetitions > 1 ? `Pair ${runIndex + 1} of ${repetitions} · ${sdkFirst ? 'SDK then browser' : 'browser then SDK'}` : '');
        const response = await fetch(`/api/flight-comparison?smoke=${smoke ? '1' : '0'}&order=${sdkFirst ? 'sdk-first' : 'browser-first'}`, { method: 'POST' });
        if (!response.ok || !response.body) throw new Error(`Could not start comparison (HTTP ${response.status}).`);
        let buffer = ''; let completed = false;
        for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
          const lines = (buffer + chunk).split('\n'); buffer = lines.pop() || '';
          for (const line of lines) {
            const event = JSON.parse(line);
            if (event.type === 'chrome-frame') setFrames((previous) => [...previous, event]);
            else if (event.type === 'error') { throw new Error(event.error); }
            else if (event.type === 'done') { setResults(event.data.results); completedRuns.push(event.data.results); setBatch([...completedRuns]); completed = true; }
            else { if (event.type === 'path-finish') setResults((previous) => [...previous, event]); setEvents((previous) => [...previous, event]); }
          }
        }
        if (!completed) throw new Error('The comparison ended before returning a result.');
      }
      setProgress(repetitions > 1 ? `${completedRuns.length} of ${repetitions} pairs complete · ${completedRuns.every((pair) => pair.every((result) => result.traceSaved) ) ? 'traces saved locally' : 'some traces could not be saved; check server logs'}` : '');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Comparison failed.'); }
    finally { setPending(false); }
  }
  return <main className="experiment-page">
    <header className="experiment-header"><span>AI AGENTS × THE BROWSER</span><div><button type="button" disabled={pending} onClick={reset}>Reset</button><button className="experiment-run" type="button" disabled={pending} onClick={() => run(true)}>{pending ? 'Running…' : 'Run fixed steps →'}</button></div></header>
    <div className="experiment-intro"><h1>Same task. Two ways<br />an agent gets it done.</h1><p>Find the cheapest <strong>nonstop</strong> flight from <strong>Mumbai → Goa</strong> on <strong>19 Jan</strong> with a checked bag. Stop at review.</p></div>
    <div className="experiment-controls"><div><button type="button" disabled={pending} onClick={() => run(false)}>Run with AI ↗</button><button type="button" disabled={pending} onClick={() => run(false, 5)}>5 pairs · browser first ↗</button><button type="button" disabled={pending} onClick={() => run(false, 5, true)}>5 pairs · SDK first ↗</button><span>Uses GPT-6 Luna · API charges apply</span></div><p>Fictional flights · No booking or payment</p></div>
    <p className="experiment-status" role="status">{error ? `${error}${batch.length ? ` · ${batch.length} pairs completed` : ''}` : progress || (pending ? 'Running the browser path first, then UI SDK…' : results.length ? (fixed ? 'Fixed-step driver check complete · no model used' : 'AI comparison complete') : 'Start a fixed-step demo, or let a model choose the actions.')}</p>
    {batch.length > 1 && <p className="experiment-status">Results so far: Browser {batch.filter((pair) => pair.find((r) => r.mode === 'browser')?.success).length}/{batch.length} passed · UI SDK {batch.filter((pair) => pair.find((r) => r.mode === 'sdk')?.success).length}/{batch.length} passed. Panels show the latest pair.</p>}
    <div className="run-grid">{(['browser', 'sdk'] as const).map((mode) => <RunPanel key={mode} mode={mode} events={events} frames={frames} result={results.find((item) => item.mode === mode)} pending={pending} fixed={fixed} />)}</div>
    <footer className="experiment-footer"><p>WHAT CHANGES</p><div><section><h3>Browser path</h3><p>Reads page semantics and uses Chrome to click controls.</p></section><section><h3>UI SDK path</h3><p>Reads registered components and calls their exposed actions.</p></section><section><h3>Same starting point</h3><p>Each run starts in a fresh tab and is checked against the requested itinerary.</p></section><section><h3>Measured, not assumed</h3><p>Calls and timing reflect this run. Tokens appear only when the provider reports usage.</p></section></div><p>Fixed steps demonstrate the drivers; they are not an AI benchmark. Runs execute sequentially.</p></footer>
  </main>;
}
