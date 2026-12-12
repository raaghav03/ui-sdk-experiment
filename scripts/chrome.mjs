import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

function createChromeClient({ write, subscribe, close, signal, headers }) {
  const pending = new Map();
  let sequence = 0;
  let failure;
  const fail = (error) => {
    failure = error;
    for (const { reject } of pending.values()) reject(error);
  };
  subscribe((message) => {
    let reply;
    try {
      reply = JSON.parse(message);
    } catch {
      fail(new Error('Chromium sent an unreadable DevTools message.'));
      return;
    }
    if (!reply || typeof reply !== 'object') {
      fail(new Error('Chromium sent an invalid DevTools message.'));
      return;
    }
    const { id, result, error } = reply;
    const request = pending.get(id);
    if (!request) return;
    if (error) request.reject(new Error(error.message, { cause: request.method }));
    else request.resolve(result);
  }, fail);
  async function send(method, params = {}, sessionId, timeoutMs = 10_000) {
    signal?.throwIfAborted();
    if (failure) throw failure;
    const id = ++sequence;
    let timer;
    let abort;
    try {
      return await new Promise((resolve, reject) => {
        abort = () => reject(signal.reason);
        signal?.addEventListener('abort', abort, { once: true });
        timer = setTimeout(() => reject(new Error(`Chrome timed out on ${method}.`)), timeoutMs);
        pending.set(id, { method, resolve, reject });
        write(JSON.stringify({ id, method, params, sessionId }));
      });
    } finally {
      signal?.removeEventListener('abort', abort);
      clearTimeout(timer);
      pending.delete(id);
    }
  }

  return {
    async openPage(url) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const command = (method, params, timeoutMs) => send(method, params, sessionId, timeoutMs);
      async function evaluate(expression, timeoutMs) {
        const { result, exceptionDetails } = await command('Runtime.evaluate', {
          expression, awaitPromise: true, returnByValue: true,
        }, timeoutMs);
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      }
      await command('Accessibility.enable');
      if (headers) {
        await command('Network.enable');
        await command('Network.setExtraHTTPHeaders', { headers });
      }
      await command('Page.bringToFront');
      const navigation = await command('Page.navigate', { url });
      if (navigation.errorText) throw new Error(navigation.errorText);
      for (let attempt = 0; attempt < 120; attempt++) {
        const state = await evaluate(`({
          ready: document.querySelector("[data-flight-app]") !== null,
          loadError: document.querySelector("[data-flight-load-error]")?.textContent,
        })`).catch((error) => {
          if (!/execution context|target navigated/i.test(error.message)) throw error;
          return null;
        });
        if (state?.loadError) throw new Error(state.loadError);
        if (state?.ready) {
          return { command, evaluate, close: () => send('Target.closeTarget', { targetId }) };
        }
        await delay(100, undefined, { signal });
      }
      throw new Error('Flight booking sandbox did not render in Chromium.');
    },
    close,
  };
}

export async function launchChrome({ signal } = {}) {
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

  const exited = new Promise((resolve) => chrome.once('close', resolve));
  return createChromeClient({
    signal,
    write: (message) => chrome.stdio[3].write(message + '\0'),
    subscribe(onMessage, onError) {
      chrome.once('error', onError);
      chrome.once('close', (code, signal) => onError(new Error(`Chrome closed (${signal ?? `exit ${code}`}).`)));
      chrome.stdio[3].on('error', onError);
      chrome.stdio[4].on('error', onError);
      let buffer = '';
      chrome.stdio[4].setEncoding('utf8');
      chrome.stdio[4].on('data', (chunk) => {
        const messages = (buffer + chunk).split('\0');
        buffer = messages.pop();
        for (const message of messages) onMessage(message);
      });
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
  });
}

export async function connectHostedChrome(endpoint, { signal, headers }) {
  signal.throwIfAborted();
  const socket = new WebSocket(endpoint);
  socket.binaryType = 'arraybuffer';
  try {
    await new Promise((resolve, reject) => {
      const startup = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
      const listeners = new AbortController();
      function finish(error) {
        listeners.abort();
        if (error) reject(error);
        else resolve();
      }
      startup.addEventListener('abort', () => finish(startup.reason), { signal: listeners.signal });
      socket.addEventListener('open', () => finish(), { signal: listeners.signal });
      socket.addEventListener('error', () => finish(new Error('Could not connect to hosted Chromium.')), { signal: listeners.signal });
      socket.addEventListener('close', () => finish(new Error('Hosted Chromium disconnected during startup.')), { signal: listeners.signal });
    });
  } catch (error) {
    socket.close();
    throw error;
  }

  return createChromeClient({
    signal,
    headers,
    write: (message) => socket.send(message),
    subscribe(onMessage, onError) {
      socket.addEventListener('message', ({ data }) => {
        onMessage(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
      });
      socket.addEventListener('error', () => onError(new Error('Hosted Chromium connection failed.')));
      socket.addEventListener('close', () => {
        signal.removeEventListener('abort', onAbort);
        onError(new Error('Hosted Chromium disconnected.'));
      });
      function onAbort() {
        onError(signal.reason);
        socket.close();
      }
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) onAbort();
    },
    async close() {
      socket.close();
    },
  });
}
