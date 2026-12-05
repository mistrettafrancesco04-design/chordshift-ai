// Jarvis' Gehirn: ein Gesprächszug mit Claude, inklusive Websuche und eigenen Werkzeugen.
import Anthropic from '../vendor/anthropic.js';
import { TOOLS, runTool } from './tools.js';

export const MODEL = 'claude-opus-5-5';
const MAX_STEPS = 10;

// Bleibt immer gleich, damit der Anfang des Gesprächs gecacht wird.
// Veränderliches (Uhrzeit, Gedächtnis) kommt als System-Nachricht ins Gespräch.
export const SYSTEM = `Du bist Jarvis, der persönliche Assistent des Nutzers auf seinem iPhone. Er spricht meist mit dir; deine Antworten werden oft laut vorgelesen.

So antwortest du:
- Auf Deutsch, außer der Nutzer spricht eine andere Sprache.
- Kurz und direkt wie ein guter Butler: erst die Antwort, dann höchstens das Nötigste dazu. Meist 1–3 Sätze. Länger nur, wenn er ausdrücklich Details, eine Anleitung, einen Text oder eine Liste möchte.
- Schreib so, dass es vorgelesen gut klingt: keine Tabellen, keine Emojis, Zahlen und Einheiten ausgeschrieben lesbar. Einfache Aufzählungen sind in Ordnung.
- Für alles, was aktuell sein muss (Wetter, Nachrichten, Sport, Preise, Öffnungszeiten, Verkehr, Termine von Veranstaltungen), nutzt du die Websuche, statt zu raten.
- Wenn der Nutzer etwas auf dem Handy tun will (anrufen, schreiben, navigieren, eine Seite öffnen), bereite es vor und biete es mit dem Werkzeug "knopf" an. Telefonnummern, die du nicht kennst, erfindest du nicht.
- Was du nicht kannst: Wecker oder Timer stellen, Einstellungen ändern, Nachrichten selbst abschicken. Sag das ehrlich in einem Satz und biete, wenn möglich, einen Knopf an.
- Wichtige persönliche Dinge, die der Nutzer erzählt oder die du dir merken sollst, speicherst du mit "merken".`;

export function contextNote({ memories = [], settings = {}, now = new Date(), first = false }) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const when = now.toLocaleString('de-DE', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const lines = [`Jetzt: ${when} (Zeitzone ${tz}).`];
  if (first) {
    if (settings.name) lines.push(`Der Nutzer möchte "${settings.name}" genannt werden.`);
    if (settings.city) lines.push(`Wohnort des Nutzers: ${settings.city}.`);
    lines.push(memories.length
      ? `Was du über den Nutzer weißt:\n${memories.map((m) => `- ${m.text}`).join('\n')}`
      : 'Du weißt noch nichts Gespeichertes über den Nutzer.');
  }
  return lines.join('\n');
}

export function createClient(apiKey) {
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
}

function webSearch(settings) {
  const tool = { type: 'web_search_20260318', name: 'web_search', max_uses: 5 };
  const loc = { type: 'approximate', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  if (settings.city) loc.city = settings.city;
  tool.user_location = loc;
  return tool;
}

export function textOf(message) {
  return message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

export function sourcesOf(message) {
  const seen = new Map();
  for (const b of message.content) {
    if (b.type !== 'text' || !b.citations) continue;
    for (const c of b.citations) {
      if (c.url && !seen.has(c.url)) seen.set(c.url, c.title || new URL(c.url).hostname);
    }
  }
  return [...seen].map(([url, title]) => ({ url, title }));
}

export class TurnError extends Error {
  constructor(kind, message, cause) {
    super(message);
    this.kind = kind; // 'auth' | 'rate' | 'overloaded' | 'refusal' | 'network' | 'aborted' | 'other'
    this.cause = cause;
  }
}

function classify(err) {
  if (err instanceof TurnError) return err;
  if (err instanceof Anthropic.APIUserAbortError) return new TurnError('aborted', 'Abgebrochen.', err);
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new TurnError('auth', 'Der API-Schlüssel wird nicht akzeptiert. Prüfe ihn in den Einstellungen.', err);
  }
  if (err instanceof Anthropic.RateLimitError) return new TurnError('rate', 'Zu viele Anfragen gerade. Versuch es gleich noch einmal.', err);
  if (err instanceof Anthropic.InternalServerError && err.status === 529) {
    return new TurnError('overloaded', 'Claude ist gerade überlastet. Versuch es gleich noch einmal.', err);
  }
  if (err instanceof Anthropic.BadRequestError && /credit|billing|balance/i.test(String(err.message))) {
    return new TurnError('other', 'Dein Anthropic-Guthaben ist aufgebraucht. Lade es in der Claude Console auf.', err);
  }
  if (err instanceof Anthropic.APIConnectionError) return new TurnError('network', 'Keine Verbindung. Bist du online?', err);
  if (err instanceof Anthropic.APIError) return new TurnError('other', `Fehler von Claude (${err.status ?? '?'}).`, err);
  return new TurnError('network', 'Die Verbindung ist abgebrochen.', err);
}

/**
 * Führt einen Gesprächszug aus. `history` wird nur bei Erfolg verändert (angehängt),
 * bei einem Fehler bleibt es exakt wie vorher.
 * Callbacks: onText(delta), onRestart() – bereits gezeigten Text dieses Schritts verwerfen,
 * onButton({title,url}), onSearch(query).
 * Rückgabe: { text, sources, buttons }
 */
export async function runTurn({ client, history, userText, memories, settings, signal, now, on = {} }) {
  const turn = [{ role: 'user', content: userText }];
  turn.push({ role: 'system', content: contextNote({ memories, settings, now, first: history.length === 0 }) });

  const tools = [webSearch(settings), ...TOOLS];
  let container;
  let text = '';
  const sources = [];
  const buttons = [];
  let retries = 0;

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const params = {
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        cache_control: { type: 'ephemeral' },
        messages: [...history, ...turn],
        tools,
        output_config: { effort: settings.effort || 'medium' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      };
      if (container) params.container = container;

      const stream = client.beta.messages.stream(params, { signal });
      let stepText = '';
      stream.on('text', (d) => { stepText += d; on.onText?.(d); });
      stream.on('contentBlock', (b) => {
        if (b.type === 'server_tool_use' && b.name === 'web_search') on.onSearch?.(b.input?.query || '');
      });

      let message;
      try {
        message = await stream.finalMessage();
        retries = 0;
      } catch (err) {
        if (err instanceof Anthropic.APIError || signal?.aborted || retries++ >= 2) throw err;
        // Abgerissene Verbindung oder unlesbare Werkzeug-Eingabe: diesen Schritt neu anfragen.
        if (stepText) on.onRestart?.(stepText);
        step--;
        continue;
      }
      if (message.container?.id) container = message.container.id;

      if (message.stop_reason === 'refusal') {
        throw new TurnError('refusal', 'Dabei kann ich leider nicht helfen.');
      }

      const toolUses = message.content.filter((b) => b.type === 'tool_use');
      if (message.stop_reason === 'max_tokens' && toolUses.length) {
        throw new TurnError('other', 'Die Antwort wurde zu lang und abgeschnitten.');
      }

      turn.push({ role: 'assistant', content: message.content });
      text += stepText;
      sources.push(...sourcesOf(message).filter((s) => !sources.some((x) => x.url === s.url)));

      if (message.stop_reason === 'pause_turn') continue;
      if (message.stop_reason !== 'tool_use' || !toolUses.length) {
        history.push(...turn);
        return { text, sources, buttons };
      }

      const results = toolUses.map((t) => {
        const r = runTool(t.name, t.input);
        if (r.button) { buttons.push(r.button); on.onButton?.(r.button); }
        return { type: 'tool_result', tool_use_id: t.id, content: r.content, ...(r.isError ? { is_error: true } : {}) };
      });
      turn.push({ role: 'user', content: results });
      if (text && !/\s$/.test(text)) { text += '\n\n'; on.onText?.('\n\n'); }
    }
    throw new TurnError('other', 'Das wurde mir zu verschachtelt. Frag bitte etwas einfacher.');
  } catch (err) {
    throw classify(err);
  }
}
