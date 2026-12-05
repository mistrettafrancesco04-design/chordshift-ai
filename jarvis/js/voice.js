// Sprache: zuhören (Spracherkennung von Safari) und vorlesen (Sprachausgabe von iOS).
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const canListen = () => Boolean(Recognition);
export const canSpeak = () => 'speechSynthesis' in window;

let rec = null;

/** Startet einmaliges Zuhören. Rückgabe: Funktion zum Abbrechen. */
export function listen({ lang = 'de-DE', onInterim, onFinal, onEnd, onError }) {
  stopListening();
  if (!Recognition) {
    onError?.('unsupported');
    return () => {};
  }
  const r = new Recognition();
  rec = r;
  r.lang = lang;
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  let finalText = '';
  r.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) finalText += res[0].transcript;
      else interim += res[0].transcript;
    }
    onInterim?.((finalText + interim).trim());
  };
  r.onerror = (e) => onError?.(e.error || 'error');
  r.onend = () => {
    if (rec === r) rec = null;
    const t = finalText.trim();
    if (t) onFinal?.(t);
    onEnd?.(t);
  };
  try {
    r.start();
  } catch {
    onError?.('start');
  }
  return () => { try { r.abort(); } catch { /* schon beendet */ } };
}

export function stopListening() {
  if (rec) {
    try { rec.abort(); } catch { /* schon beendet */ }
    rec = null;
  }
}

// ---------- Vorlesen ----------

export function germanVoices() {
  if (!canSpeak()) return [];
  return speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('de'));
}

function pickVoice(name) {
  const list = germanVoices();
  if (name) {
    const v = list.find((x) => x.name === name);
    if (v) return v;
  }
  // Bessere iOS-Stimmen bevorzugen ("Erweitert"/"Premium"), sonst die Standardstimme.
  return list.find((v) => /premium|enhanced|erweitert/i.test(v.name + v.voiceURI))
    || list.find((v) => v.localService) || list[0] || null;
}

// Markdown und Links so umbauen, dass es vorgelesen natürlich klingt.
export function speakable(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#`>|]/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Liest Text vor, der stückweise ankommt: ganze Sätze werden sofort gesprochen,
 * damit Jarvis schon redet, während Claude noch schreibt.
 */
export class Speaker {
  constructor() {
    this.buffer = '';
    this.pending = 0;
    this.voiceName = '';
    this.onDone = null;
    this.active = false;
    this.gen = 0;
  }

  // iOS erlaubt Sprachausgabe erst nach einer Berührung: einmal leise "anstoßen".
  unlock() {
    if (!canSpeak() || this.unlocked) return;
    this.unlocked = true;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }

  start(voiceName) {
    this.stop();
    this.voiceName = voiceName;
    this.active = true;
  }

  push(delta) {
    if (!this.active) return;
    this.buffer += delta;
    // Bis zum letzten Satzende sprechen, den Rest aufheben.
    const m = this.buffer.match(/^[\s\S]*[.!?:;\n](?=\s)/);
    if (m && m[0].trim().length >= 2) {
      this.say(m[0]);
      this.buffer = this.buffer.slice(m[0].length);
    }
  }

  finish() {
    if (!this.active) return;
    if (this.buffer.trim()) this.say(this.buffer);
    this.buffer = '';
    this.active = false;
    if (this.pending === 0) this.onDone?.();
  }

  say(text) {
    const t = speakable(text);
    if (!t || !canSpeak()) return;
    const u = new SpeechSynthesisUtterance(t);
    const v = pickVoice(this.voiceName);
    if (v) u.voice = v;
    u.lang = v?.lang || 'de-DE';
    u.rate = 1.05;
    this.pending++;
    const gen = this.gen;
    const done = () => {
      if (gen !== this.gen) return; // gehört zu abgebrochenem Vorlesen
      this.pending = Math.max(0, this.pending - 1);
      if (this.pending === 0 && !this.active) this.onDone?.();
    };
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  }

  /** Wirft gesprochenen und wartenden Text weg (z. B. wenn der Nutzer dazwischenredet). */
  stop() {
    this.gen++;
    this.buffer = '';
    this.active = false;
    this.pending = 0;
    if (canSpeak()) speechSynthesis.cancel();
  }

  get speaking() {
    return this.pending > 0 || this.active;
  }
}
