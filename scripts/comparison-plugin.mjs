import { loadEnv } from 'vite';
import { modelConfig } from './model.mjs';
import { runFlightComparison } from './flight-comparison.mjs';

export function comparisonPlugin() {
  let running = false;
  return {
    name: 'flight-comparison',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/flight-comparison', async (request, response) => {
        function reply(status, data) {
          response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          response.end(JSON.stringify(data));
        }
        if (request.method !== 'POST') return reply(405, { error: 'Use POST to run a comparison.' });
        const origin = `http://${request.headers.host}`;
        const { port } = server.httpServer.address();
        if (![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin)
          || request.headers.origin !== origin) {
          return reply(403, { error: 'Open the editor on localhost to start a comparison.' });
        }
        if (running) return reply(409, { error: 'A comparison is already running.' });
        running = true;
        const abort = new AbortController();
        response.on('close', () => abort.abort());
        response.writeHead(200, {
          'Content-Type': 'application/x-ndjson',
          'Cache-Control': 'no-store',
        });
        response.flushHeaders();
        const send = (event) => {
          if (!response.destroyed) response.write(JSON.stringify(event) + '\n');
        };
        try {
          const params = new URL(request.url, origin).searchParams;
          const data = await runFlightComparison(`http://127.0.0.1:${port}/`, {
            smoke: params.get('smoke') === '1',
            sdkFirst: params.get('order') === 'sdk-first',
            config: modelConfig(loadEnv(server.config.mode, server.config.envDir, '')),
            onEvent: send,
            signal: abort.signal,
          });
          send({ type: 'done', data });
        } catch (error) {
          send({ type: 'error', error: error.message });
        } finally {
          if (!response.destroyed) response.end();
          running = false;
        }
      });
    },
  };
}
