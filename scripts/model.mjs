import { setTimeout as delay } from 'node:timers/promises';

export function modelConfig(env) {
  return {
    model: env.AGENT_MODEL || 'gpt-6-luna',
    apiKey: env.AGENT_API_KEY || env.OPENAI_API_KEY,
    baseUrl: (env.AGENT_API_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
  };
}

async function requestCompletion(url, options, signal, onRetry) {
  const send = async () => {
    const timeout = AbortSignal.timeout(15_000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetch(url, { ...options, signal: requestSignal });
    const data = await response.json().catch((error) => {
      requestSignal.throwIfAborted();
      if (response.ok) throw error;
      return {};
    });
    return { response, data };
  };

  let first;
  try {
    first = await send();
  } catch (error) {
    signal?.throwIfAborted();
    if (error.name !== 'TimeoutError' && !(error instanceof TypeError)) throw error;
  }
  let waitMs = 750;
  if (first) {
    const { status } = first.response;
    const retryable = (status === 429 && first.data?.error?.code !== 'insufficient_quota')
      || [500, 502, 503, 504].includes(status);
    if (!retryable) return first;
    const retryAfter = first.response.headers.get('Retry-After');
    if (retryAfter !== null) {
      waitMs = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1_000 : Date.parse(retryAfter) - Date.now();
      if (!Number.isFinite(waitMs) || waitMs > 5_000) return first;
    }
  }
  await delay(Math.max(0, waitMs), undefined, { signal });
  onRetry();
  return send();
}

export async function runModel(path, trace, { model, apiKey, baseUrl }, log, signal, system) {
  const tools = path.tools.map(({ name, description, inputSchema }) => ({
    type: 'function', function: { name, description, parameters: inputSchema },
  }));
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: trace.task },
  ];

  for (let round = 1; round <= 24; round++) {
    signal?.throwIfAborted();
    log({ type: 'model-request', round, model });
    const request = { round };
    trace.rounds.push(request);
    const { response, data } = await requestCompletion(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, tools, max_completion_tokens: 1024, store: false, ...(model === 'gpt-6-luna' ? { reasoning_effort: 'none' } : {}) }),
    }, signal, () => log({ type: 'model-retry', round, model }));
    request.httpStatus = response.status;
    if (!response.ok) {
      log({ ...request, type: 'model-response' });
      throw new Error(`Model request rejected (HTTP ${response.status}, ${data?.error?.code ?? 'unknown error'}).`);
    }
    const choice = data.choices?.[0];
    Object.assign(request, { model: data.model, finishReason: choice?.finish_reason, usage: data.usage });
    log({ ...request, type: 'model-response' });
    if (!choice?.message) throw new Error('Model response did not include a message.');
    const { content, tool_calls: calls } = choice.message;
    if (!calls?.length) {
      if (choice.finish_reason !== 'stop') throw new Error(`Model stopped with status ${choice.finish_reason}.`);
      return content;
    }
    messages.push({ role: 'assistant', content, tool_calls: calls });
    for (const call of calls) {
      signal?.throwIfAborted();
      const { name, arguments: raw } = call.function;
      let input;
      let output;
      let dispatched = false;
      try {
        input = JSON.parse(raw);
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected a JSON object.');
        if (!path.tools.some((tool) => tool.name === name)) throw new Error('Unknown tool.');
        dispatched = true;
        output = await path.run(name, input);
      } catch (error) {
        output = { error: error.message };
        if (!dispatched) {
          log({ type: 'tool-call', name, input: input ?? raw });
          log({ type: 'tool-result', name, output });
        }
      }
      const result = JSON.stringify(output ?? null);
      trace.calls.push({ round, name, input: input ?? raw, output: output ?? null, outputBytes: Buffer.byteLength(result) });
      messages.push({ role: 'tool', tool_call_id: call.id, content: result });
    }
  }
  throw new Error('Model reached the 24-round limit.');
}
