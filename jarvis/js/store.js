// Everything Jarvis keeps on the phone lives in localStorage under "jarvis.*".
const P = 'jarvis.';

function read(name, fallback) {
  try {
    const raw = localStorage.getItem(P + name);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(name, value) {
  localStorage.setItem(P + name, JSON.stringify(value));
}

export const DEFAULT_SETTINGS = {
  speak: true,        // Antworten vorlesen
  conversation: false, // nach dem Vorlesen automatisch wieder zuhören
  effort: 'medium',   // low | medium | high
  city: '',           // Wohnort für Wetter, Öffnungszeiten usw.
  voice: '',          // Name der Stimme, leer = automatisch
  name: '',           // wie Jarvis dich nennen soll
};

export const getKey = () => read('key', '');
export const setKey = (key) => write('key', key.trim());

export const getSettings = () => ({ ...DEFAULT_SETTINGS, ...read('settings', {}) });
export const setSettings = (patch) => write('settings', { ...getSettings(), ...patch });

// Langzeitgedächtnis: kurze Fakten, die jedes neue Gespräch kennt.
export const getMemories = () => read('memories', []);

export function addMemory(text) {
  const t = text.trim();
  const list = getMemories();
  if (t && !list.some((m) => m.text.toLowerCase() === t.toLowerCase())) {
    list.push({ text: t, at: Date.now() });
    write('memories', list);
  }
  return list;
}

export function removeMemories(query) {
  const q = query.trim().toLowerCase();
  const list = getMemories();
  const keep = list.filter((m) => !m.text.toLowerCase().includes(q));
  write('memories', keep);
  return list.length - keep.length;
}

export function removeMemoryAt(index) {
  const list = getMemories();
  list.splice(index, 1);
  write('memories', list);
}

// Das laufende Gespräch: "history" geht so an Claude, "chat" ist das, was der Bildschirm zeigt.
export function getConversation() {
  return { history: read('history', []), chat: read('chat', []), at: read('at', 0) };
}

export function saveConversation(history, chat) {
  try {
    write('history', history);
    write('chat', chat);
    write('at', Date.now());
    return true;
  } catch {
    return false; // Speicher voll
  }
}

export function clearConversation() {
  for (const k of ['history', 'chat', 'at']) localStorage.removeItem(P + k);
}
