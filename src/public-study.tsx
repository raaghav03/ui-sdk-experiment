import { Card, CardContent } from "./components/ui/card.tsx";
import { Link } from 'react-router';
import { buttonVariants } from './components/ui/button.tsx';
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
  return <main className="study-page">
    <header className="study-header"><span>FLIGHT LAB <b>✳</b> AN INTERFACE EXPERIMENT</span></header>
    <div className="study-hero">
      <h1>We build interfaces<br />for humans.<br /><em>What about AI agents?</em></h1>
      <p>One flight task. One AI model. Two ways to interact with the same app.</p>
      <div className="study-actions">
        <Link className={buttonVariants()} to="/?app=flight">Try the live experiment →</Link>
        <a className={buttonVariants({ variant: 'ghost' })} href="#results">Explore the results ↓</a>
      </div>
    </div>
    <section className="study-task"><span>THE TASK</span><p>Find the cheapest nonstop flight from <strong>Mumbai → Goa</strong> with a checked bag. Stop at review.</p><small>Fictional flight data · No booking or payment</small></section>
    <div className="study-paths">
      <Card className="max-sm:py-4">
        <CardContent className="flex flex-1 flex-col max-sm:px-4">
        <div className="study-path-label"><span>01</span> BROWSER</div>
        <h2>Read the tree.<br />Click by node ID.</h2>
        <p>The agent reads Chrome’s accessibility tree. It clicks the From field, then finds and clicks Mumbai in the open menu.</p>
        <div className="study-flow">read_page() <b>→</b> click <b>→</b> read_page()</div>
        </CardContent>
      </Card>
      <Card className="max-sm:py-4">
        <CardContent className="flex flex-1 flex-col max-sm:px-4">
        <div className="study-path-label"><span>02</span> UI SDK BY VERCEL</div>
        <h2>Query components.<br />Batch their actions.</h2>
        <p>In the first pair, the agent used one <code>agent.act()</code> call to set both cities and the date, then press Search flights.</p>
        <div className="study-flow">query() <b>→</b> act() · 4 steps</div>
        </CardContent>
      </Card>
    </div>
    <section id="results" className="study-results"><div className="study-section-heading"><div><p className="eyebrow">THE RESULTS / 10 PAIRED RUNS</p><h2>Same destination.<br /><em>Different journeys.</em></h2></div><p>Both paths passed 10/10. These are averages for this app, task, model and two batches.</p></div>
      <div className="study-stat-grid">
        <Card className="max-sm:py-3">
          <CardContent className="study-stat max-sm:px-4">
            <strong>{percent(avgSdkTime, avgBrowserTime)} less</strong>
            <span>elapsed time</span>
            <small>{(avgBrowserTime / 1000).toFixed(1)}s → {(avgSdkTime / 1000).toFixed(1)}s</small>
          </CardContent>
        </Card>
        <Card className="max-sm:py-3">
          <CardContent className="study-stat max-sm:px-4">
            <strong>{percent(avgSdkTokens, avgBrowserTokens)} fewer</strong>
            <span>tokens</span>
            <small>{Math.round(avgBrowserTokens).toLocaleString()} → {Math.round(avgSdkTokens).toLocaleString()}</small>
          </CardContent>
        </Card>
        <Card className="max-sm:py-3">
          <CardContent className="study-stat max-sm:px-4">
            <strong>{percent(avgSdkCost, avgBrowserCost)} lower</strong>
            <span>estimated cost per run</span>
            <small>{money(avgBrowserCost)} → {money(avgSdkCost)}</small>
          </CardContent>
        </Card>
      </div>
    </section>
    <footer className="study-footer">
      <span>FLIGHT LAB ✳</span>
      <span><a className="underline" href="https://ui-sdk.dev/">UI SDK</a> was built by shadcn and the Vercel team {'<3'}</span>
    </footer>
  </main>;
}
