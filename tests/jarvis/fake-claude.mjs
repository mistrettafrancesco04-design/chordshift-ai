// Fake Claude API for browser tests: builds streaming (SSE) responses and records requests.
let n = 0;

function sse(events) {
  return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

/**
 * blocks: [{ text, citations? } | { tool: name, input } | { search: query }]
 */
export function reply(blocks, stopReason = 'end_turn') {
  const events = [{
    type: 'message_start',
    message: {
      id: `msg_${++n}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 },
    },
  }];
  blocks.forEach((b, index) => {
    if (b.text != null) {
      events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '', ...(b.citations ? { citations: [] } : {}) } });
      for (const c of b.citations || []) {
        events.push({ type: 'content_block_delta', index, delta: { type: 'citations_delta', citation: { type: 'web_search_result_location', cited_text: 'x', encrypted_index: 'e', ...c } } });
      }
      for (const piece of b.text.match(/[\s\S]{1,12}/g) || []) {
        events.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: piece } });
      }
    } else if (b.tool) {
      events.push({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: `toolu_${n}_${index}`, name: b.tool, input: {} } });
      events.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } });
    } else if (b.search) {
      events.push({ type: 'content_block_start', index, content_block: { type: 'server_tool_use', id: `srvtoolu_${n}_${index}`, name: 'web_search', input: {} } });
      events.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ query: b.search }) } });
    }
    events.push({ type: 'content_block_stop', index });
  });
  events.push({ type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } });
  events.push({ type: 'message_stop' });
  return { status: 200, contentType: 'text/event-stream', body: sse(events) };
}

export function errorReply(status, type, message) {
  return { status, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type, message } }) };
}

/** Routes api.anthropic.com; `answers` is consumed in order. Returns the recorded requests. */
export async function fakeClaude(page, answers) {
  const requests = [];
  await page.route('https://api.anthropic.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders() });
    }
    requests.push({ url: req.url(), headers: req.headers(), body: JSON.parse(req.postData() || '{}') });
    const a = answers.shift() || errorReply(500, 'api_error', 'no more fake answers');
    return route.fulfill({ status: a.status, headers: { ...corsHeaders(), 'content-type': a.contentType }, body: a.body });
  });
  return requests;
}

function corsHeaders() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'POST, GET, OPTIONS',
    'access-control-expose-headers': '*',
  };
}

export async function withKey(page, baseUrl, settings = {}) {
  await page.goto(`${baseUrl}/index.html`);
  await page.evaluate((s) => {
    localStorage.setItem('jarvis.key', JSON.stringify('sk-ant-test'));
    localStorage.setItem('jarvis.settings', JSON.stringify({ speak: false, ...s }));
  }, settings);
  await page.reload();
}
