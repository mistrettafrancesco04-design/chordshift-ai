// Werkzeuge, die Jarvis auf dem Handy selbst ausführt (die Websuche läuft bei Anthropic).
import { addMemory, removeMemories } from './store.js';

const SAFE_SCHEMES = ['https:', 'tel:', 'sms:', 'mailto:', 'facetime:', 'facetime-audio:', 'shortcuts:'];

export const TOOLS = [
  {
    name: 'merken',
    description:
      'Speichert einen dauerhaften Fakt über den Nutzer (Vorlieben, Namen, Termine, Wohnort …), damit du ihn in künftigen Gesprächen kennst. Nutze es, wenn der Nutzer dich bittet, dir etwas zu merken, oder wenn er etwas Wichtiges über sich erzählt. Ein kurzer, eigenständiger Satz.',
    eager_input_streaming: true,
    input_schema: {
      type: 'object',
      properties: { fakt: { type: 'string', description: 'z. B. "Fährt einen blauen VW Golf."' } },
      required: ['fakt'],
    },
  },
  {
    name: 'vergessen',
    description: 'Löscht gespeicherte Fakten, die den Suchtext enthalten.',
    eager_input_streaming: true,
    input_schema: {
      type: 'object',
      properties: { suchtext: { type: 'string' } },
      required: ['suchtext'],
    },
  },
  {
    name: 'knopf',
    description:
      'Zeigt unter deiner Antwort einen Knopf, mit dem der Nutzer etwas auf dem iPhone öffnet: anrufen (tel:+49…), SMS (sms:+49…&body=…), E-Mail (mailto:…?subject=…&body=…), Navigation (https://maps.apple.com/?daddr=Adresse), Webseite (https://…), FaceTime (facetime:…) oder einen Kurzbefehl starten (shortcuts://run-shortcut?name=Name&input=text&text=…). Erlaubt sind nur diese Adressarten. Der Nutzer muss selbst tippen.',
    eager_input_streaming: true,
    input_schema: {
      type: 'object',
      properties: {
        titel: { type: 'string', description: 'Kurze Beschriftung, z. B. "Mama anrufen"' },
        url: { type: 'string' },
      },
      required: ['titel', 'url'],
    },
  },
];

export function safeUrl(url) {
  try {
    const u = new URL(url);
    return SAFE_SCHEMES.includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

function isText(v, max = 2000) {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
}

// Prüft die Eingabe (der Stream liefert sie ungeprüft) und führt das Werkzeug aus.
// Rückgabe: { content, isError, button? }
export function runTool(name, input) {
  const bad = { content: JSON.stringify({ INVALID_JSON: JSON.stringify(input) }), isError: true };
  if (!input || typeof input !== 'object') return bad;
  switch (name) {
    case 'merken':
      if (!isText(input.fakt, 500)) return bad;
      addMemory(input.fakt);
      return { content: 'Gespeichert.' };
    case 'vergessen': {
      if (!isText(input.suchtext, 200)) return bad;
      const n = removeMemories(input.suchtext);
      return { content: n ? `${n} Eintrag/Einträge gelöscht.` : 'Nichts Passendes gefunden.' };
    }
    case 'knopf': {
      if (!isText(input.titel, 60) || !isText(input.url)) return bad;
      const url = safeUrl(input.url);
      if (!url) return { content: 'Diese Adressart ist nicht erlaubt.', isError: true };
      return { content: 'Knopf wird angezeigt. Der Nutzer muss ihn antippen.', button: { title: input.titel.trim(), url } };
    }
    default:
      return { content: `Unbekanntes Werkzeug: ${name}`, isError: true };
  }
}
