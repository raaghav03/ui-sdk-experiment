import { Card, CardContent } from "./components/ui/card.tsx";
import { useState } from 'react';
import results from './study-results.json';

const average = (values: number[]) => values.reduce((sum, item) => sum + item, 0) / values.length;
const browser = results.map((pair) => pair.runs.browser);
const sdk = results.map((pair) => pair.runs.sdk);
const avgBrowserTime = average(browser.map((run) => run.ms));
const avgSdkTime = average(sdk.map((run) => run.ms));
const avgBrowserTokens = average(browser.map((run) => run.tokens));
const avgSdkTokens = average(sdk.map((run) => run.tokens));
const avgBrowserCost = average(browser.map((run) => run.cost));
const avgSdkCost = average(sdk.map((run) => run.cost));
const percent = (a: number, b: number) => `${Math.round((1 - a / b) * 100)}%`;
const money = (value: number) => `$${value.toFixed(5)}`;

export function PublicStudy() {
  const [selected, setSelected] = useState(0);
  const pair = results[selected];
  return <main className="study-page">
    <header className="study-header"><span>FLIGHT LAB <b>✳</b> AN INTERFACE EXPERIMENT</span><a href="#method">Methodology ↗</a></header>
    <div className="study-hero"><h1>We build interfaces<br />for humans.<br /><em>What about AI agents?</em></h1><p>One flight task. One AI model. Two ways to interact with the same app.</p><a className="study-jump" href="#results">Explore the results ↓</a></div>
    <section className="study-task"><span>THE TASK</span><p>Find the cheapest nonstop flight from <strong>Mumbai → Goa</strong> with a checked bag. Stop at review.</p><small>Fictional flight data · No booking or payment</small></section>
    <div className="study-paths">
      <Card>
        <CardContent className="flex flex-1 flex-col">
        <div className="study-path-label"><span>01</span> BROWSER</div>
        <h2>Read the tree.<br />Click by node ID.</h2>
        <p>The agent reads Chrome’s accessibility tree. It clicks the From field, then finds and clicks Mumbai in the open menu.</p>
        <div className="study-flow">read_page() <b>→</b> click <b>→</b> read_page()</div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="flex flex-1 flex-col">
        <div className="study-path-label"><span>02</span> UI SDK BY VERCEL</div>
        <h2>Query components.<br />Batch their actions.</h2>
        <p>In the first pair, the agent used one <code>agent.act()</code> call to set both cities and the date, then press Search flights.</p>
        <div className="study-flow">query() <b>→</b> act() · 4 steps</div>
        </CardContent>
      </Card>
    </div>
    <section id="results" className="study-results"><div className="study-section-heading"><div><p className="eyebrow">THE RESULTS / 10 PAIRED RUNS</p><h2>Same destination.<br /><em>Different journeys.</em></h2></div><p>Both paths passed 10/10. These are averages for this app, task, model and two batches.</p></div>
      <div className="study-stat-grid"><Card><CardContent><strong>{percent(avgSdkTime, avgBrowserTime)} less</strong><span>elapsed time</span><small>{(avgBrowserTime / 1000).toFixed(1)}s → {(avgSdkTime / 1000).toFixed(1)}s</small></CardContent></Card><Card><CardContent><strong>{percent(avgSdkTokens, avgBrowserTokens)} fewer</strong><span>tokens</span><small>{Math.round(avgBrowserTokens).toLocaleString()} → {Math.round(avgSdkTokens).toLocaleString()}</small></CardContent></Card><Card><CardContent><strong>{percent(avgSdkCost, avgBrowserCost)} lower</strong><span>estimated cost per run</span><small>{money(avgBrowserCost)} → {money(avgSdkCost)}</small></CardContent></Card></div>
      <div className="study-picker"><div><h3>Explore a pair</h3><p>Actual recorded results · select any of the ten runs</p></div><label>Run <select value={selected} onChange={(event) => setSelected(Number(event.target.value))}>{results.map((item, index) => <option key={index} value={index}>{index + 1} · {item.order === 'browser-first' ? 'Browser first' : 'SDK first'}</option>)}</select></label></div>
      <div className="study-table-wrap"><table className="study-table"><thead><tr><th>PATH</th><th>RESULT</th><th>TIME</th><th>TOKENS</th><th>TOOL CALLS</th><th>EST. COST</th></tr></thead><tbody>{(['browser', 'sdk'] as const).map((mode) => { const run = pair.runs[mode]; return <tr key={mode}><th>{mode === 'browser' ? 'Browser' : 'UI SDK'}</th><td>{run.success ? 'Passed' : 'Failed'}</td><td>{(run.ms / 1000).toFixed(1)}s</td><td>{run.tokens.toLocaleString()}</td><td>{run.calls}</td><td>{money(run.cost)}</td></tr>; })}</tbody></table></div>
    </section>
    <section id="method" className="study-method"><p className="eyebrow">HOW TO READ THIS</p><h2>A small experiment,<br />not a universal benchmark.</h2><div><p>We ran five pairs with the browser first, then five with UI SDK first. Each path started in a fresh Chrome tab using GPT-6 Luna. We checked the final itinerary; timings exclude screenshot capture.</p><p>Order was grouped rather than randomized, and caches can persist across runs. The browser received a full accessibility tree; the SDK received registered components and actions. Results depend on these tools, the model and the app.</p><p>Before these batches, two exploratory browser attempts hit the round limit while the SDK passed. Those attempts are not included in the 10/10 results.</p><p>Cost is an estimate from reported input, cached input, cache-write and output tokens using model rates. Your actual bill may differ. This page presents recorded results; the live runner requires the local development server.</p></div><a href="https://ui-sdk.dev/docs/agents" target="_blank" rel="noreferrer">Learn about UI SDK ↗</a></section>
    <footer className="study-footer"><span>FLIGHT LAB ✳</span><span>A full-stack experiment in agent-friendly interfaces.</span></footer>
  </main>;
}
