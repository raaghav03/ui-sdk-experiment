import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function launchChrome() {
  const profile = await mkdtemp(join(tmpdir(), 'flight-lab-chrome-'));
  const executable = process.env.CHROME_BIN || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'google-chrome');
  const { OPENAI_API_KEY, AGENT_API_KEY, ...browserEnv } = process.env;
  const chrome = spawn(executable, [
    ...(process.env.CHROME_HEADED === '1' ? [] : ['--headless']),
    '--no-first-run', '--disable-background-networking', '--window-size=1100,780',
    '--remote-debugging-pipe', `--user-data-dir=${profile}`, 'about:blank',
  ], { env: browserEnv, stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'] });

  const pending = new Map();
  let sequence = 0;
  let failure;
  const fail = (error) => {
    failure = error;
    for (const { reject } of pending.values()) reject(error);
  };
  const exited = new Promise((resolve) => chrome.once('close', resolve));
  chrome.once('error', fail);
  chrome.once('close', (code, signal) => fail(new Error(`Chrome closed (${signal ?? `exit ${code}`}).`)));
  chrome.stdio[3].on('error', fail);
  chrome.stdio[4].on('error', fail);

  let buffer = '';
  chrome.stdio[4].setEncoding('utf8');
  chrome.stdio[4].on('data', (chunk) => {
    const messages = (buffer + chunk).split('\0');
    buffer = messages.pop();
    for (const message of messages) {
      const { id, result, error } = JSON.parse(message);
      const request = pending.get(id);
      if (!request) continue;
      if (error) request.reject(new Error(error.message));
      else request.resolve(result);
    }
  });

  async function send(method, params = {}, sessionId) {
    if (failure) throw failure;
    const id = ++sequence;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Chrome timed out on ${method}.`)), 10_000);
        pending.set(id, { resolve, reject });
        chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
      });
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  }

  return {
    async openPage(url) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const command = (method, params) => send(method, params, sessionId);
      async function evaluate(expression) {
        const { result, exceptionDetails } = await command('Runtime.evaluate', {
          expression, awaitPromise: true, returnByValue: true,
        });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      }
      await command('Accessibility.enable');
      const navigation = await command('Page.navigate', { url });
      if (navigation.errorText) throw new Error(navigation.errorText);
      for (let attempt = 0; attempt < 80; attempt++) {
        const ready = await evaluate('document.querySelector("[data-flight-app]") !== null').catch((error) => {
          if (!/execution context|target navigated/i.test(error.message)) throw error;
          return false;
        });
        if (ready) {
          return { command, evaluate, close: () => send('Target.closeTarget', { targetId }) };
        }
        await delay(100);
      }
      throw new Error('Flight booking sandbox did not render in Chrome.');
    },
    async close() {
      chrome.kill();
      const closed = await Promise.race([exited.then(() => true), delay(1000, false, { ref: false })]);
      if (!closed) {
        chrome.kill('SIGKILL');
        await exited;
      }
      try {
        await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
      } catch (error) {
        console.warn(`Could not remove temporary Chrome profile ${profile}: ${error.message}`);
      }
    },
  };
}
