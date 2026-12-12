import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { ChromeFrame, Path } from './comparison-types.ts';
import { Alert } from './components/ui/alert.tsx';
import { Badge } from './components/ui/badge.tsx';
import { Button, buttonVariants } from './components/ui/button.tsx';
import { Card } from './components/ui/card.tsx';

type Event = { type: string; mode?: Path; name?: string; input?: unknown; output?: unknown; error?: string; round?: number; success?: boolean; usage?: { prompt_tokens: number; completion_tokens: number } };
type Result = { mode: Path; success: boolean; error?: string; actual: Record<string, string>; elapsedMs: number };

function label(event: Event) {
  if (event.type === 'tool-call') return ({ read_page: 'Read accessibility tree', click: 'Click browser control', snapshot: 'Read SDK controls', query: 'Find SDK controls', act: 'Act on SDK controls' } as Record<string, string>)[event.name || ''] || event.name;
  if (event.type === 'tool-result') return `${event.name} returned`;
  if (event.type === 'model-request') return `Model request ${event.round}`;
  if (event.type === 'model-retry') return `Retrying model request ${event.round}`;
  if (event.type === 'model-response') return `Model response ${event.round}`;
  if (event.type === 'path-opening') return 'Opening flight search in Chromium';
  if (event.type === 'path-start') return 'Flight search is ready';
  if (event.type === 'chrome-frame-error') return 'Chrome screenshots unavailable for this run';
  if (event.type === 'path-finish') return event.success ? 'Final state verified' : 'Final state did not match';
  return event.type;
}

function reportedTokenTotal(responses: Event[]) {
  if (!responses.length) return null;

  let total = 0;
  for (const { usage } of responses) {
    if (!usage) return null;
    total += (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0);
  }
  return total;
}

function RunPanel({ mode, events, frames, result, pending }: { mode: Path; events: Event[]; frames: ChromeFrame[]; result?: Result; pending: boolean }) {
  const pathEvents = events.filter((event) => event.mode === mode);
  const frame = frames.find((frame) => frame.mode === mode);
  const toolCalls = pathEvents.filter((event) => event.type === 'tool-call').length;
  const modelRequests = pathEvents.filter((event) => event.type === 'model-request' || event.type === 'model-retry').length;
  const modelResponses = pathEvents.filter((event) => event.type === 'model-response');
  const tokens = reportedTokenTotal(modelResponses);

  let status = 'Ready';
  if (result) {
    status = result.success ? 'Passed' : 'Failed';
  } else if (pending) {
    status = pathEvents.length ? 'Running' : 'Waiting';
  }

  return <Card className={`run-${mode} rounded-2xl border-[#dddcd7] bg-[#fdfcf9] p-4 shadow-none`}>
    <div className="run-heading"><h2><span className="run-dot" />{mode === 'browser' ? 'Without UI SDK' : 'With UI SDK'}</h2><Badge className="run-status">{status}</Badge></div>
    <p className="run-description">{mode === 'browser' ? 'Chrome exposes the accessibility tree. The agent chooses controls and clicks them.' : 'The app exposes controls and actions. The agent can set values or press them through UI SDK.'}</p>
    <div className="run-screen">{frame ? <figure><img src={frame.image} alt={`Chrome: ${frame.label}`} /><figcaption>{frame.label}</figcaption></figure> : <div className="screen-empty"><span>CHROME VIEW</span><p>Run the experiment to see this path in action.</p></div>}</div>
    <div className="run-log-heading">LIVE ACTIVITY <span>·</span> EXPAND A STEP TO INSPECT</div>
    <div className="run-log">{pathEvents.length ? pathEvents.map((event, index) => <details className="run-event" key={index}><summary><Badge className={`event-badge event-${event.type}`}>{event.type.startsWith('model') ? 'AI' : event.type.startsWith('tool') ? 'TOOL' : 'RUN'}</Badge><span>{label(event)}</span></summary><pre>{JSON.stringify(event.type === 'tool-call' ? event.input : event.type === 'tool-result' ? event.output : event, null, 2)}</pre></details>) : <p className="log-empty">Steps will appear here during the run.</p>}</div>
    {result?.error && <Alert variant="destructive" className="text-xs [overflow-wrap:anywhere]">{result.error}</Alert>}
    <div className="run-metrics">
      <div><strong>{toolCalls}</strong><span>tool calls</span></div>
      <div><strong>{modelRequests}</strong><span>model requests</span></div>
      <div><strong>{tokens === null ? '—' : tokens.toLocaleString()}</strong><span>tokens</span></div>
      <div><strong>{result ? `${(result.elapsedMs / 1000).toFixed(1)}s` : '—'}</strong><span>elapsed</span></div>
    </div>
  </Card>;
}

export function FlightComparison() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [events, setEvents] = useState<Event[]>([]);
  const [frames, setFrames] = useState<ChromeFrame[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const activeRun = useRef<AbortController | null>(null);

  useEffect(() => () => activeRun.current?.abort(), []);

  function reset() {
    setError('');
    setEvents([]);
    setFrames([]);
    setResults([]);
  }

  async function run() {
    if (activeRun.current) return;
    const controller = new AbortController();
    activeRun.current = controller;
    setPending(true);
    reset();
    let timedOut = false;
    const deadline = import.meta.env.PROD ? window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 125_000) : undefined;
    try {
      const response = await fetch('/api/flight-comparison?smoke=0', { method: 'POST', signal: controller.signal });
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
          setFrames((previous) => [...previous.filter((frame) => frame.mode !== event.mode), event]);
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

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      try {
        while (!completed) {
          const { value, done } = await reader.read();
          if (done) break;
          const lines = (buffer + decoder.decode(value, { stream: true })).split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) handleLine(line);
        }
        if (!completed) handleLine(buffer + decoder.decode());
      } finally {
        reader.releaseLock();
      }
      if (!completed) throw new Error('The comparison ended before returning a result.');
    } catch (failure) {
      if (timedOut) setError('The hosted comparison timed out.');
      else if (controller.signal.aborted) setError('Comparison stopped.');
      else setError(failure instanceof Error ? failure.message : 'Comparison failed.');
    } finally {
      window.clearTimeout(deadline);
      controller.abort();
      activeRun.current = null;
      setPending(false);
    }
  }
  return <main className="experiment-page">
    <header className="experiment-header">
      {pending
        ? <Button variant="ghost" onClick={() => activeRun.current?.abort()}>Stop</Button>
        : <Button variant="ghost" onClick={reset}>Reset</Button>}
    </header>
    <div className="experiment-intro"><h1>Same task. Two ways<br />an agent gets it done.</h1><p>Find the cheapest <strong>nonstop</strong> flight from <strong>Mumbai → Goa</strong> on <strong>19 Jan</strong> with a checked bag. Stop at review.</p></div>
    <div className="experiment-controls">
      <Button aria-describedby="run-cost-note" disabled={pending} onClick={run}>Run with AI ↗</Button>
      <Link className={buttonVariants({ variant: 'outline' })} to="/?study">Read the case study</Link>
    </div>
    <div className="experiment-feedback">
      <div className="experiment-notes">
        <p id="run-cost-note">Run it. My API bill loves attention.</p>
        <p>Demo data · No booking or payment</p>
      </div>
      <p className={error ? 'experiment-status' : 'sr-only'} role="status">{error || (pending ? 'AI comparison running.' : results.length ? 'AI comparison complete.' : '')}</p>
    </div>
    <div className="run-grid">{(['browser', 'sdk'] as const).map((mode) => <RunPanel key={mode} mode={mode} events={events} frames={frames} result={results.find((item) => item.mode === mode)} pending={pending} />)}</div>
  </main>;
}
