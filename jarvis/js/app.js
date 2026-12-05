// Oberfläche: Orb, Gesprächsverlauf, Einstellungen. Verbindet Sprache, Speicher und Gehirn.
import * as store from './store.js';
import { createClient, runTurn } from './brain.js';
import { renderMarkdown } from './md.js';
import { safeUrl } from './tools.js';
import { listen, stopListening, canListen, canSpeak, Speaker, germanVoices, speakable } from './voice.js';

const $ = (id) => document.getElementById(id);
const log = $('log');
const input = $('input');
const sendBtn = $('sendBtn');
const statusEl = $('status');

const NEW_AFTER_MS = 6 * 60 * 60 * 1000; // nach 6 Stunden Pause beginnt ein neues Gespräch

const speaker = new Speaker();
let conv = store.getConversation();
let busy = false;
let abort = null;
let listening = false;
let client = null;
let clientKey = '';

// ---------- Zustand ----------

function setState(s, status = '') {
  document.body.dataset.state = s;
  statusEl.textContent = status;
  $('orb').setAttribute('aria-label', {
    idle: 'Sprechen', listening: 'Zuhören beenden', thinking: 'Abbrechen', speaking: 'Vorlesen stoppen',
  }[s]);
}

function getClient() {
  const key = store.getKey();
  if (!key) return null;
  if (!client || clientKey !== key) {
    client = createClient(key);
    clientKey = key;
  }
  return client;
}

// ---------- Verlauf anzeigen ----------

function scrollDown() {
  requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function addUser(text) {
  $('welcome').hidden = true;
  log.append(el('div', 'msg user', text));
  scrollDown();
}

function addNotice(text) {
  log.append(el('p', 'notice', text));
  scrollDown();
}

function addBot() {
  $('welcome').hidden = true;
  const box = el('div', 'msg bot pending');
  const body = el('div', 'body');
  const searching = el('div', 'searching');
  box.append(body, searching);
  log.append(box);
  scrollDown();
  let text = '';
  let raf = 0;
  const paint = () => {
    raf = 0;
    body.innerHTML = renderMarkdown(text);
    scrollDown();
  };
  return {
    box,
    append(d) {
      text += d;
      if (!raf) raf = requestAnimationFrame(paint);
    },
    drop(n) {
      text = text.slice(0, Math.max(0, text.length - n));
      if (!raf) raf = requestAnimationFrame(paint);
    },
    searching(q) { searching.textContent = q ? `Suche im Web: „${q}“ …` : 'Suche im Web …'; },
    finish(item) {
      if (raf) cancelAnimationFrame(raf);
      box.classList.remove('pending');
      searching.textContent = '';
      fillBot(box, body, item);
      scrollDown();
    },
  };
}

function fillBot(box, body, item) {
  body.innerHTML = renderMarkdown(item.text || '');
  if (item.error) box.classList.add('error');
  if (item.buttons?.length) {
    const row = el('div', 'actions');
    for (const b of item.buttons) {
      const url = safeUrl(b.url);
      if (!url) continue;
      const a = el('a', 'action', b.title);
      a.href = url;
      if (url.startsWith('https:')) { a.target = '_blank'; a.rel = 'noopener'; }
      row.append(a);
    }
    box.append(row);
  }
  if (item.sources?.length) {
    const row = el('div', 'sources');
    for (const s of item.sources.slice(0, 6)) {
      if (!/^https?:/.test(s.url)) continue;
      const a = el('a', 'source', s.title);
      a.href = s.url;
      a.target = '_blank';
      a.rel = 'noopener';
      row.append(a);
    }
    box.append(row);
  }
  if (!item.error && item.text && canSpeak()) {
    const r = el('button', 'replay');
    r.innerHTML = '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>Vorlesen';
    r.addEventListener('click', () => {
      stopAll();
      speaker.unlock();
      speaker.onDone = () => setState('idle');
      speaker.start(store.getSettings().voice);
      setState('speaking');
      speaker.push(item.text);
      speaker.finish();
    });
    box.append(r);
  }
}

function renderChat() {
  for (const n of [...log.children]) if (n.id !== 'welcome') n.remove();
  $('welcome').hidden = conv.chat.length > 0;
  for (const item of conv.chat) {
    if (item.role === 'user') {
      log.append(el('div', 'msg user', item.text));
    } else if (item.role === 'notice') {
      log.append(el('p', 'notice', item.text));
    } else {
      const box = el('div', 'msg bot');
      const body = el('div', 'body');
      box.append(body);
      fillBot(box, body, item);
      log.append(box);
    }
  }
  scrollDown();
}

function greet() {
  const h = new Date().getHours();
  const name = store.getSettings().name;
  const g = h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 18 ? 'Guten Tag' : 'Guten Abend';
  $('greeting').textContent = `${g}${name ? `, ${name}` : ''}. Wie kann ich helfen?`;
}

function newConversation() {
  stopAll();
  store.clearConversation();
  conv = store.getConversation();
  renderChat();
  greet();
}

// ---------- Fragen stellen ----------

async function ask(text) {
  text = text.trim();
  if (!text || busy) return;
  const c = getClient();
  if (!c) {
    openSettings();
    return;
  }
  stopListening();
  speaker.stop();
  input.value = '';
  autosize();

  if (conv.chat.length && Date.now() - conv.at > NEW_AFTER_MS) newConversation();

  const settings = store.getSettings();
  busy = true;
  abort = new AbortController();
  addUser(text);
  conv.chat.push({ role: 'user', text });
  const bot = addBot();
  setState('thinking', 'Denke nach …');

  const speak = settings.speak && canSpeak();
  if (speak) {
    speaker.start(settings.voice);
    speaker.onDone = () => {
      if (busy) return;
      setState('idle');
      if (store.getSettings().conversation) startListening();
    };
  }

  let item;
  try {
    const result = await runTurn({
      client: c,
      history: conv.history,
      userText: text,
      memories: store.getMemories(),
      settings,
      signal: abort.signal,
      on: {
        onText: (d) => {
          bot.append(d);
          if (speak) {
            speaker.push(d);
            setState('speaking', '');
          } else {
            setState('thinking', '');
          }
        },
        onRestart: (partial) => { bot.drop(partial.length); speaker.stop(); },
        onSearch: (q) => { bot.searching(q); setState('thinking', 'Suche im Web …'); },
      },
    });
    item = { role: 'assistant', text: result.text || '(Keine Antwort)', sources: result.sources, buttons: result.buttons };
  } catch (err) {
    speaker.stop();
    if (err.kind === 'aborted') {
      item = { role: 'assistant', text: 'Abgebrochen.', error: true };
    } else {
      item = { role: 'assistant', text: err.message || 'Etwas ist schiefgelaufen.', error: true };
      if (err.kind === 'auth') setTimeout(openSettings, 600);
    }
  }

  busy = false;
  abort = null;
  bot.finish(item);
  conv.chat.push(item);
  if (!store.saveConversation(conv.history, conv.chat)) {
    // Speicher voll: Gedächtnis bleibt, das Gespräch beginnt neu.
    store.clearConversation();
    conv = store.getConversation();
    addNotice('Das Gespräch war sehr lang. Ich beginne ein neues. Was ich mir gemerkt habe, bleibt.');
  } else {
    conv.at = Date.now();
  }

  if (speak && !item.error) {
    speaker.finish(); // onDone setzt danach "idle" und hört im Gesprächsmodus wieder zu
  } else {
    setState('idle');
    if (!item.error && settings.conversation) startListening();
  }
}

// ---------- Zuhören ----------

function startListening() {
  if (busy || listening) return;
  if (!canListen()) {
    input.focus();
    statusEl.textContent = 'Tippe auf das Mikrofon der Tastatur, um zu diktieren.';
    return;
  }
  speaker.stop();
  listening = true;
  setState('listening', 'Ich höre …');
  listen({
    onInterim: (t) => { input.value = t; autosize(); },
    onFinal: (t) => { listening = false; ask(t); },
    onEnd: (t) => {
      listening = false;
      if (!t && !busy) setState('idle');
    },
    onError: (e) => {
      listening = false;
      if (busy) return;
      const msg = {
        'not-allowed': 'Spracherkennung nicht erlaubt. Einstellungen → Safari → Mikrofon und Siri & Diktieren erlauben.',
        'service-not-allowed': 'Spracherkennung nicht verfügbar. Ist „Diktieren“ in den iPhone-Einstellungen an?',
        'no-speech': '',
        'aborted': '',
        unsupported: 'Dieser Browser kann nicht zuhören. Nutze das Mikrofon der Tastatur.',
      }[e] ?? 'Ich habe dich nicht verstanden.';
      setState('idle', msg);
    },
  });
}

function stopAll() {
  if (abort) abort.abort();
  stopListening();
  listening = false;
  speaker.stop();
  if (!busy) setState('idle');
}

$('orb').addEventListener('click', () => {
  speaker.unlock();
  const s = document.body.dataset.state;
  if (s === 'idle') startListening();
  else if (s === 'listening') stopListening();
  else stopAll();
});

// ---------- Tippen ----------

function autosize() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  sendBtn.disabled = !input.value.trim();
}
input.addEventListener('input', autosize);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('form').requestSubmit();
  }
});
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  speaker.unlock();
  ask(input.value);
});
for (const chip of document.querySelectorAll('.chip')) {
  chip.addEventListener('click', () => { speaker.unlock(); ask(chip.textContent); });
}
$('newBtn').addEventListener('click', newConversation);

// ---------- Einstellungen ----------

function fillVoices() {
  const sel = $('voiceSelect');
  const current = store.getSettings().voice;
  sel.length = 1;
  for (const v of germanVoices()) {
    const o = new Option(`${v.name} (${v.lang})`, v.name);
    sel.add(o);
  }
  sel.value = current;
  if (sel.value !== current) sel.value = '';
}

function renderMemories() {
  const ul = $('memoryList');
  ul.textContent = '';
  const list = store.getMemories();
  if (!list.length) ul.append(el('li', 'empty', 'Noch nichts gespeichert.'));
  list.forEach((m, i) => {
    const li = el('li');
    li.append(el('span', '', m.text));
    const del = el('button', '', '×');
    del.setAttribute('aria-label', 'Vergessen');
    del.addEventListener('click', () => { store.removeMemoryAt(i); renderMemories(); });
    li.append(del);
    ul.append(li);
  });
}

function openSettings() {
  const s = store.getSettings();
  $('keyIntro').hidden = Boolean(store.getKey());
  $('keyInput').value = store.getKey();
  $('nameInput').value = s.name;
  $('cityInput').value = s.city;
  $('speakToggle').checked = s.speak;
  $('convToggle').checked = s.conversation;
  $('effortSelect').value = s.effort;
  fillVoices();
  renderMemories();
  $('settings').hidden = false;
}

function closeSettings() {
  store.setKey($('keyInput').value);
  store.setSettings({
    name: $('nameInput').value.trim(),
    city: $('cityInput').value.trim(),
    speak: $('speakToggle').checked,
    conversation: $('convToggle').checked,
    effort: $('effortSelect').value,
    voice: $('voiceSelect').value,
  });
  $('settings').hidden = true;
  greet();
}

$('settingsBtn').addEventListener('click', openSettings);
$('closeSettings').addEventListener('click', closeSettings);
$('voiceSelect').addEventListener('change', () => {
  // Kurze Hörprobe der gewählten Stimme.
  store.setSettings({ voice: $('voiceSelect').value });
  speaker.unlock();
  speaker.start($('voiceSelect').value);
  speaker.push(speakable('Hallo, ich bin Jarvis.'));
  speaker.finish();
});
$('wipeBtn').addEventListener('click', () => {
  if (!confirm('Wirklich alles löschen? Gespräch, Gedächtnis und API-Schlüssel sind dann weg.')) return;
  for (const k of Object.keys(localStorage)) if (k.startsWith('jarvis.')) localStorage.removeItem(k);
  client = null;
  conv = store.getConversation();
  renderChat();
  openSettings();
});
if (canSpeak()) speechSynthesis.addEventListener?.('voiceschanged', () => { if (!$('settings').hidden) fillVoices(); });

// ---------- Start ----------

greet();
renderChat();
setState('idle');

const params = new URLSearchParams(location.search);
const q = params.get('q');
const wantsListen = params.has('listen');
if (q || wantsListen) history.replaceState(null, '', location.pathname);

if (!store.getKey()) {
  openSettings();
} else if (q) {
  ask(q);
} else if (wantsListen) {
  startListening();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Für Tests
window.__jarvis = { ask, newConversation, get conv() { return conv; } };
