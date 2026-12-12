export function modelConfig(env) {
  return {
    model: env.AGENT_MODEL || 'gpt-6-luna',
    apiKey: env.AGENT_API_KEY || env.OPENAI_API_KEY,
    baseUrl: (env.AGENT_API_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
  };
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
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, tools, max_completion_tokens: 1024, store: false, ...(model === 'gpt-6-luna' ? { reasoning_effort: 'none' } : {}) }),
      signal: AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]),
    });
    request.httpStatus = response.status;
    if (!response.ok) {
      log({ ...request, type: 'model-response' });
      const error = await response.json().catch(() => ({}));
      throw new Error(`Model request rejected (HTTP ${response.status}, ${error.error?.code ?? 'unknown error'}).`);
    }
    const data = await response.json();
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
