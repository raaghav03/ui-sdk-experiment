import { createHash, timingSafeEqual } from 'node:crypto';
import { connectHostedChrome } from '../scripts/chrome.mjs';
import { runFlightComparison } from '../scripts/flight-comparison.mjs';
import { modelConfig } from '../scripts/model.mjs';

const cacheHeaders = { 'Cache-Control': 'no-store' };

function errorResponse(status, error, headers = {}) {
  return Response.json({ error }, { status, headers: { ...cacheHeaders, ...headers } });
}

function authorized(request, code) {
  const hash = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(request.headers.get('Authorization') ?? ''), hash(`Bearer ${code}`));
}

export default {
  fetch(request) {
    if (request.method !== 'POST') {
      return errorResponse(405, 'Use POST to run a comparison.', { Allow: 'POST' });
    }

    const requestUrl = new URL(request.url);
    if (request.headers.get('Origin') !== requestUrl.origin) {
      return errorResponse(403, 'Start the comparison from the Flight Lab page.');
    }

    const mode = requestUrl.searchParams.get('smoke');
    if (mode !== '0' && mode !== '1') return errorResponse(400, 'Choose fixed steps or an AI run.');
    const fixed = mode === '1';

    const env = process.env;
    const config = modelConfig(env);
    if (!fixed && (!config.apiKey || !env.FLIGHT_COMPARISON_RUN_CODE)) {
      return errorResponse(503, 'Hosted AI runs have not been configured.');
    }
    if (!fixed && !authorized(request, env.FLIGHT_COMPARISON_RUN_CODE)) {
      return errorResponse(401, 'Enter the AI run code and try again.');
    }
    if (!env.BROWSERLESS_TOKEN || !env.VERCEL_URL) {
      return errorResponse(503, 'Hosted Chromium has not been configured.');
    }

    const deadlineMs = fixed ? 45_000 : 110_000;
    const endpoint = new URL('wss://production-sfo.browserless.io/chromium');
    endpoint.searchParams.set('token', env.BROWSERLESS_TOKEN);
    endpoint.searchParams.set('timeout', String(deadlineMs));
    endpoint.searchParams.set('launch', JSON.stringify({ args: ['--window-size=1100,780'] }));

    const host = env.VERCEL_ENV === 'production'
      ? env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL
      : env.VERCEL_URL;
    const target = new URL(`https://${host}`);
    const headers = env.VERCEL_AUTOMATION_BYPASS_SECRET
      ? { 'x-vercel-protection-bypass': env.VERCEL_AUTOMATION_BYPASS_SECRET }
      : undefined;
    const canceled = new AbortController();
    const clientSignal = AbortSignal.any([canceled.signal, request.signal]);
    const deadline = AbortSignal.timeout(deadlineMs);
    const signal = AbortSignal.any([clientSignal, deadline]);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event) => {
          if (!clientSignal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
        };
        try {
          const data = await runFlightComparison(target, {
            smoke: fixed,
            config,
            onEvent: send,
            signal,
            openBrowser: () => connectHostedChrome(endpoint, { signal, headers }),
            saveTraces: false,
          });
          send({ type: 'done', data });
        } catch (error) {
          if (!clientSignal.aborted) {
            console.error('Hosted flight comparison failed:', error.name, error.cause ?? '');
            send({
              type: 'error',
              error: deadline.aborted
                ? 'The hosted comparison timed out.'
                : error.message === 'Flight booking sandbox did not render in Chromium.'
                  ? 'Hosted Chromium could not open the demo. Check Vercel Deployment Protection.'
                  : 'Hosted Chromium could not complete the comparison.',
            });
          }
        } finally {
          if (!clientSignal.aborted) controller.close();
        }
      },
      cancel() {
        canceled.abort();
      },
    });
    return new Response(stream, {
      headers: { ...cacheHeaders, 'Content-Type': 'application/x-ndjson; charset=utf-8' },
    });
  },
};
