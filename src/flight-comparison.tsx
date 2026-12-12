import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { ChromeFrame, Path } from './comparison-types.ts';
import { Button, buttonVariants } from './components/ui/button.tsx';
import { Card } from './components/ui/card.tsx';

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
  const frame = frames.filter((frame) => frame.mode === mode).at(-1);
  const toolCalls = pathEvents.filter((event) => event.type === 'tool-call').length;
  const modelRequests = pathEvents.filter((event) => event.type === 'model-request').length;
  const modelResponses = pathEvents.filter((event) => event.type === 'model-response');
  const tokens = reportedTokenTotal(modelResponses);

  let status = 'Ready';
  if (result) {
    status = result.success ? 'Passed' : 'Failed';
  } else if (pending) {
    status = pathEvents.length ? 'Running' : 'Waiting';
  }

  return <Card className={`run-${mode} rounded-2xl border-[#dddcd7] bg-[#fdfcf9] p-4 shadow-none`}>
    <div className="run-heading"><h2><span className="run-dot" />{mode === 'browser' ? 'Without UI SDK' : 'With UI SDK'}</h2><span className="run-status">{status}</span></div>
    <p className="run-description">{mode === 'browser' ? 'Chrome exposes the accessibility tree. The agent chooses controls and clicks them.' : 'The app exposes controls and actions. The agent can set values or press them through UI SDK.'}</p>
    <div className="run-screen">{frame ? <figure><img src={frame.image} alt={`Chrome: ${frame.label}`} /><figcaption>{frame.label}</figcaption></figure> : <div className="screen-empty"><span>CHROME VIEW</span><p>Run the experiment to see this path in action.</p></div>}</div>
    <div className="run-log-heading">LIVE ACTIVITY <span>·</span> EXPAND A STEP TO INSPECT</div>
    <div className="run-log">{pathEvents.length ? pathEvents.map((event, index) => <details className="run-event" key={index}><summary><span className={`event-badge event-${event.type}`}>{event.type.startsWith('model') ? 'AI' : event.type.startsWith('tool') ? 'TOOL' : 'RUN'}</span><span>{label(event)}</span></summary><pre>{JSON.stringify(event.type === 'tool-call' ? event.input : event.type === 'tool-result' ? event.output : event, null, 2)}</pre></details>) : <p className="log-empty">Steps will appear here during the run.</p>}</div>
    {result?.error && <p className="run-error">{result.error}</p>}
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
    const controller = new AbortController();
    activeRun.current = controller;
    setPending(true);
    reset();
    const deadline = import.meta.env.PROD ? AbortSignal.timeout(125_000) : undefined;
    const signal = deadline ? AbortSignal.any([controller.signal, deadline]) : controller.signal;
    try {
      const response = await fetch('/api/flight-comparison?smoke=0', { method: 'POST', signal });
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
        if (completed) break;
      }
      handleLine(buffer);
      if (!completed) throw new Error('The comparison ended before returning a result.');
    } catch (failure) {
      if (controller.signal.aborted) setError('Comparison stopped.');
      else if (deadline?.aborted) setError('The hosted comparison timed out.');
      else setError(failure instanceof Error ? failure.message : 'Comparison failed.');
    } finally {
      activeRun.current = null;
      setPending(false);
    }
  }
  const latest = events.at(-1);
  const pathLabel = latest?.mode === 'sdk' ? 'UI SDK path' : 'Browser path';
  let progress = 'Opening Chromium…';
  if (latest?.type === 'model-request') progress = `${pathLabel} is waiting for model response ${latest.round}…`;
  else if (latest?.type === 'tool-call') progress = `${pathLabel} is running a tool…`;
  else if (latest?.type === 'path-finish' && latest.mode === 'browser') progress = 'Starting the UI SDK path…';
  else if (latest) progress = `${pathLabel} is running…`;
  return <main className="experiment-page">
    <header className="experiment-header">
      {pending
        ? <Button variant="ghost" onClick={() => activeRun.current?.abort()}>Stop</Button>
        : <Button variant="ghost" onClick={reset}>Reset</Button>}
    </header>
    <div className="experiment-intro"><h1>Same task. Two ways<br />an agent gets it done.</h1><p>Find the cheapest <strong>nonstop</strong> flight from <strong>Mumbai → Goa</strong> on <strong>19 Jan</strong> with a checked bag. Stop at review.</p></div>
    <div className="experiment-controls">
      <Button disabled={pending} onClick={run}>Run with AI ↗</Button>
      <Link className={buttonVariants({ variant: 'outline' })} to="/?study">Read the case study</Link>
    </div>
    <div className="experiment-feedback">
      <p>Demo data · No booking or payment</p>
      <p className="experiment-status" role="status">{error || (pending ? progress : results.length ? 'AI comparison complete' : '')}</p>
    </div>
    <div className="run-grid">{(['browser', 'sdk'] as const).map((mode) => <RunPanel key={mode} mode={mode} events={events} frames={frames} result={results.find((item) => item.mode === mode)} pending={pending} />)}</div>
  </main>;
}
