import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { browserPath, sdkPath } from './agent-paths.mjs';
import { launchChrome } from './chrome.mjs';
import { runModel } from './model.mjs';

const task = 'Find the cheapest nonstop flight from Mumbai to Goa on 19 Jan 2027 with at least 15 kg checked baggage included in the total. Select it, add extra baggage only if needed, and review the trip. Do not make a booking or payment.';
const expected = { from: 'Mumbai', to: 'Goa', date: '19 Jan 2027', selected: 'FL 618', bag: 'No extra bag', review: 'true' };

async function state(page) {
  return page.evaluate(`(({from,to,date,selected,bag,review}) => ({from,to,date,selected,bag,review}))(document.querySelector('[data-flight-app]').dataset)`);
}

async function smoke(path, mode) {
  if (mode === 'browser') {
    for (const [label, choice] of [['To', 'Goa'], ['From', 'Mumbai'], ['Departure', '19 Jan 2027']]) {
      let tree = await path.run('read_page', {});
      let node = tree.find((item) => item.role === 'combobox' && item.name === label);
      assert(node, `Could not find ${label} in accessibility tree`);
      let result = await path.run('click', { nodeIds: [node.id] });
      assert(!result.error, result.error);
      tree = await path.run('read_page', {});
      node = tree.find((item) => item.role === 'option' && item.name === choice);
      assert(node, `Could not find option ${choice}`);
      result = await path.run('click', { nodeIds: [node.id] });
      assert(!result.error, result.error);
    }
    for (const name of ['Search flights', 'Select flight FL 618', 'Review trip']) {
      const tree = await path.run('read_page', {});
      const node = tree.find((item) => item.role === 'button' && item.name?.startsWith(name));
      assert(node, `Could not find ${name} in accessibility tree`);
      const result = await path.run('click', { nodeIds: [node.id] });
      assert(!result.error, result.error);
    }
  } else {
    let snapshot = await path.run('snapshot', {});
    for (const [label, value] of [['To', 'Goa'], ['From', 'Mumbai'], ['Departure', '19 Jan 2027']]) {
      const control = snapshot.find((item) => !item.offPage && item.label === label);
      assert(control, `Could not find ${label} in SDK snapshot`);
      const result = await path.run('act', { steps: [{ ref: control.ref, action: 'setValue', args: [value] }] });
      assert.equal(result.ok, true, JSON.stringify(result));
      snapshot = await path.run('snapshot', {});
    }
    for (const name of ['Search flights', 'Select flight FL 618', 'Review trip']) {
      const snapshot = await path.run('snapshot', {});
      const control = snapshot.find((item) => !item.offPage && item.label?.startsWith(name));
      assert(control, `Could not find ${name} in SDK snapshot`);
      const result = await path.run('act', { steps: [{ ref: control.ref, action: 'press', args: [] }] });
      assert.equal(result.ok, true, JSON.stringify(result));
    }
  }
}

export async function runFlightComparison(url, { smoke: fixed, config, onEvent, signal, sdkFirst = false, openBrowser = launchChrome, saveTraces = true, firstModelBudgetMs }) {
  if (!fixed && (!config.apiKey || !config.model)) throw new Error('Set OPENAI_API_KEY (or AGENT_API_KEY) and AGENT_MODEL in .env.local to run with AI.');
  const chrome = await openBrowser({ signal });
  const results = [];
  const traceDir = fixed || !saveTraces ? null : join('comparison-results', `flight-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  try {
    const paths = sdkFirst ? [['sdk', sdkPath], ['browser', browserPath]] : [['browser', browserPath], ['sdk', sdkPath]];
    for (const [mode, factory] of paths) {
      signal.throwIfAborted();
      const log = (event) => onEvent({ ...event, mode });
      log({ type: 'path-opening' });
      const page = await chrome.openPage(new URL(`?app=flight&comparison=${mode}`, url).href);
      try {
        log({ type: 'path-start' });
        let captureMs = 0;
        let captureFailures = 0;
        async function capture(label) {
          if (captureFailures >= 2) return;
          const started = performance.now();
          try {
            await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))', 1_000);
            const { data } = await page.command('Page.captureScreenshot', { format: 'jpeg', quality: 65 }, 2_500);
            log({ type: 'chrome-frame', label, image: `data:image/jpeg;base64,${data}` });
            captureFailures = 0;
          } catch {
            signal.throwIfAborted();
            captureFailures++;
            if (captureFailures === 2) log({ type: 'chrome-frame-error' });
          } finally { captureMs += performance.now() - started; }
        }
        await capture('Starting flight search');
        const initialCapture = captureMs;
        const driver = factory(page, { afterClick: (name) => capture(`Clicked ${name}`) });
        const path = { tools: driver.tools, async run(name, input) {
          signal.throwIfAborted();
          log({ type: 'tool-call', name, input });
          try {
            const output = await driver.run(name, input);
            log({ type: 'tool-result', name, output });
            if (mode === 'sdk' && name === 'act') await capture('After SDK action');
            return output;
          } catch (error) { log({ type: 'tool-result', name, output: { error: error.message } }); throw error; }
        } };
        const trace = { task, calls: [], rounds: [] };
        const start = performance.now();
        const firstModelDeadline = !fixed && !results.length && firstModelBudgetMs
          ? AbortSignal.timeout(firstModelBudgetMs)
          : undefined;
        const modelSignal = firstModelDeadline ? AbortSignal.any([signal, firstModelDeadline]) : signal;
        let error;
        try {
          if (fixed) await smoke(path, mode);
          else await runModel(path, trace, config, log, modelSignal, 'You operate a fictional flight booking sandbox. Use only the supplied tools. Read the interface, follow the task, and verify the result. Stop at review.');
        } catch (failure) {
          error = firstModelDeadline?.aborted
            ? 'This path reached its hosted time limit.'
            : failure.message;
        }
        signal.throwIfAborted();
        const actual = await state(page);
        const success = !error && Object.entries(expected).every(([key, value]) => actual[key] === value);
        const result = { mode, success, actual, error, elapsedMs: Math.max(0, Math.round(performance.now() - start - (captureMs - initialCapture))), rounds: trace.rounds.length, calls: trace.calls.length };
        if (traceDir) {
          try {
            await mkdir(traceDir, { recursive: true });
            await writeFile(join(traceDir, `${mode}.json`), JSON.stringify({ ...trace, runOrder: sdkFirst ? ['sdk', 'browser'] : ['browser', 'sdk'], result }, null, 2) + '\n');
            result.traceSaved = true;
          } catch (failure) { result.traceSaved = false; console.warn(`Could not save flight trace: ${failure.message}`); }
        }
        results.push(result);
        log({ type: 'path-finish', ...result });
      } finally { if (!signal.aborted) await page.close(); }
    }
    return { smoke: fixed, results, runOrder: sdkFirst ? ['sdk', 'browser'] : ['browser', 'sdk'] };
  } finally { await chrome.close(); }
}
