import { fakeClaude, reply, errorReply, withKey } from './fake-claude.mjs';

const lastBot = (page) => page.locator('.msg.bot').last();

export const tests = {
  'asks for the API key on first start and saves it': async ({ page, baseUrl, assert }) => {
    await page.goto(`${baseUrl}/index.html`);
    await page.locator('#settings').waitFor({ state: 'visible' });
    assert.ok(await page.locator('#keyIntro').isVisible());
    await page.fill('#keyInput', '  sk-ant-abc  ');
    await page.fill('#nameInput', 'Francesco');
    await page.fill('#cityInput', 'München');
    await page.click('#closeSettings');
    await page.locator('#settings').waitFor({ state: 'hidden' });
    const saved = await page.evaluate(() => ({
      key: JSON.parse(localStorage.getItem('jarvis.key')),
      settings: JSON.parse(localStorage.getItem('jarvis.settings')),
    }));
    assert.equal(saved.key, 'sk-ant-abc');
    assert.equal(saved.settings.city, 'München');
    assert.match(await page.textContent('#greeting'), /Francesco/);
  },

  'streams an answer from Claude with the right request': async ({ page, baseUrl, assert }) => {
    await withKey(page, baseUrl, { city: 'Berlin', effort: 'low' });
    const requests = await fakeClaude(page, [reply([{ text: 'Morgen wird es **sonnig** bei 21 Grad.' }])]);
    await page.fill('#input', 'Wie wird das Wetter?');
    await page.click('#sendBtn');
    await lastBot(page).locator('strong').waitFor();
    assert.equal(await lastBot(page).locator('.body').textContent(), 'Morgen wird es sonnig bei 21 Grad.');
    await page.waitForFunction(() => document.body.dataset.state === 'idle');

    assert.equal(requests.length, 1);
    const { body, headers } = requests[0];
    assert.equal(body.model, 'claude-opus-5-5');
    assert.equal(body.stream, true);
    assert.equal(body.fallbacks, 'default');
    assert.deepEqual(body.output_config, { effort: 'low' });
    assert.match(headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
    assert.equal(headers.authorization, 'Bearer sk-ant-test');
    assert.equal(headers['anthropic-dangerous-direct-browser-access'], 'true');
    const search = body.tools.find((t) => t.name === 'web_search');
    assert.equal(search.type, 'web_search_20260318');
    assert.equal(search.user_location.city, 'Berlin');
    assert.ok(body.tools.filter((t) => t.input_schema).every((t) => t.eager_input_streaming === true));
    assert.equal(body.messages.length, 2);
    assert.deepEqual(body.messages[0], { role: 'user', content: 'Wie wird das Wetter?' });
    assert.equal(body.messages[1].role, 'system');
    assert.match(body.messages[1].content, /Jetzt: .*\nWohnort des Nutzers: Berlin/);

    // Gespräch übersteht einen Neustart und geht mit vollem Verlauf weiter.
    await page.reload();
    assert.equal(await page.locator('.msg').count(), 2);
    await page.unroute('https://api.anthropic.com/**');
    const more = await fakeClaude(page, [reply([{ text: 'Gern.' }])]);
    await page.fill('#input', 'Danke');
    await page.click('#sendBtn');
    await page.locator('.msg.bot', { hasText: 'Gern.' }).waitFor();
    const msgs = more[0].body.messages;
    assert.deepEqual(msgs.map((m) => m.role), ['user', 'system', 'assistant', 'user', 'system']);
    assert.doesNotMatch(msgs[4].content, /Wohnort/); // Gedächtnis nur zu Beginn eines Gesprächs
  },

  'runs tools: remembers facts and offers a call button': async ({ page, baseUrl, assert }) => {
    await withKey(page, baseUrl);
    const requests = await fakeClaude(page, [
      reply([
        { text: 'Mach ich.' },
        { tool: 'merken', input: { fakt: 'Mamas Nummer ist +49 170 1234567.' } },
        { tool: 'knopf', input: { titel: 'Mama anrufen', url: 'tel:+491701234567' } },
        { tool: 'knopf', input: { titel: 'Böse', url: 'javascript:alert(1)' } },
      ], 'tool_use'),
      reply([{ text: 'Gespeichert. Tippe zum Anrufen.' }]),
    ]);
    await page.fill('#input', 'Merk dir Mamas Nummer und ruf sie an');
    await page.click('#sendBtn');
    await lastBot(page).locator('.action').waitFor();

    assert.deepEqual(await page.$$eval('.action', (as) => as.map((a) => [a.textContent, a.getAttribute('href')])),
      [['Mama anrufen', 'tel:+491701234567']]);
    assert.match(await lastBot(page).locator('.body').textContent(), /Mach ich\.\s*Gespeichert\. Tippe zum Anrufen\./);
    const memories = await page.evaluate(() => JSON.parse(localStorage.getItem('jarvis.memories')));
    assert.deepEqual(memories.map((m) => m.text), ['Mamas Nummer ist +49 170 1234567.']);

    const second = requests[1].body.messages;
    const results = second.at(-1).content;
    assert.equal(second.at(-1).role, 'user');
    assert.deepEqual(results.map((r) => [r.type, Boolean(r.is_error)]),
      [['tool_result', false], ['tool_result', false], ['tool_result', true]]);
    assert.equal(results[0].tool_use_id, second.at(-2).content[1].id);

    // Ein neues Gespräch kennt den Fakt.
    await page.click('#newBtn');
    assert.equal(await page.locator('.msg').count(), 0);
    await page.unroute('https://api.anthropic.com/**');
    const fresh = await fakeClaude(page, [reply([{ text: 'Ja.' }])]);
    await page.fill('#input', 'Weißt du Mamas Nummer?');
    await page.click('#sendBtn');
    await page.locator('.msg.bot', { hasText: 'Ja.' }).waitFor();
    assert.match(fresh[0].body.messages[1].content, /- Mamas Nummer ist \+49 170 1234567\./);

    // Im Einstellungsbildschirm löschen.
    await page.click('#settingsBtn');
    await page.click('#memoryList button');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('jarvis.memories')).length), 0);
  },

  'shows web search progress and sources': async ({ page, baseUrl, assert }) => {
    await withKey(page, baseUrl);
    await fakeClaude(page, [
      reply([{ search: 'Bundesliga Tabelle' }], 'pause_turn'),
      reply([{ text: 'Bayern führt.', citations: [{ url: 'https://kicker.de/tabelle', title: 'Kicker' }] }]),
    ]);
    await page.fill('#input', 'Wer führt die Bundesliga an?');
    await page.click('#sendBtn');
    await lastBot(page).locator('.source').waitFor();
    assert.equal(await lastBot(page).locator('.source').textContent(), 'Kicker');
    assert.equal(await lastBot(page).locator('.source').getAttribute('href'), 'https://kicker.de/tabelle');
    const history = await page.evaluate(() => JSON.parse(localStorage.getItem('jarvis.history')));
    assert.deepEqual(history.map((m) => m.role), ['user', 'system', 'assistant', 'assistant']);
  },

  'a failed request leaves the conversation untouched': async ({ page, baseUrl, assert }) => {
    await withKey(page, baseUrl);
    await fakeClaude(page, [
      errorReply(401, 'authentication_error', 'invalid x-api-key'),
      reply([{ text: 'Jetzt klappt es.' }]),
    ]);
    await page.fill('#input', 'Hallo');
    await page.click('#sendBtn');
    await page.locator('.msg.bot.error').waitFor();
    assert.match(await page.locator('.msg.bot.error').textContent(), /API-Schlüssel/);
    await page.locator('#settings').waitFor({ state: 'visible' });
    await page.click('#closeSettings');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('jarvis.history'))), []);

    await page.fill('#input', 'Hallo nochmal');
    await page.click('#sendBtn');
    await page.locator('.msg.bot', { hasText: 'Jetzt klappt es.' }).waitFor();
    const history = await page.evaluate(() => JSON.parse(localStorage.getItem('jarvis.history')));
    assert.deepEqual(history.map((m) => m.role), ['user', 'system', 'assistant']);
    assert.equal(history[0].content, 'Hallo nochmal');
  },

  'refusals are shown politely': async ({ page, baseUrl, assert }) => {
    await withKey(page, baseUrl);
    await fakeClaude(page, [reply([], 'refusal')]);
    await page.fill('#input', 'Etwas Verbotenes');
    await page.click('#sendBtn');
    await page.locator('.msg.bot.error').waitFor();
    assert.match(await page.locator('.msg.bot.error').textContent(), /nicht helfen/);
  },

  'URL parameter q asks right away (for the Siri shortcut)': async ({ page, baseUrl, assert }) => {
    await withKey(page, baseUrl);
    const requests = await fakeClaude(page, [reply([{ text: 'Es ist 12 Uhr.' }])]);
    await page.goto(`${baseUrl}/index.html?q=${encodeURIComponent('Wie spät ist es?')}`);
    await page.locator('.msg.bot', { hasText: 'Es ist 12 Uhr.' }).waitFor();
    assert.equal(requests[0].body.messages[0].content, 'Wie spät ist es?');
    assert.equal(new URL(page.url()).search, '');
  },

  'markdown is rendered safely': async ({ page, baseUrl, assert }) => {
    await page.goto(`${baseUrl}/index.html`);
    const html = await page.evaluate(async () => {
      const { renderMarkdown } = await import('./js/md.js');
      return renderMarkdown('<img src=x onerror=alert(1)> **fett**\n- eins\n- zwei\n[Link](javascript:alert(1)) [ok](https://a.de)');
    });
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&lt;img/);
    assert.match(html, /<strong>fett<\/strong>/);
    assert.match(html, /<ul><li>eins<\/li><li>zwei<\/li><\/ul>/);
    assert.doesNotMatch(html, /href="javascript/);
    assert.match(html, /<a href="https:\/\/a.de"/);
  },
};
