# Jarvis – dein KI-Assistent auf dem iPhone

Jarvis ist ein Sprachassistent mit Claude (Anthropic) als Gehirn. Er soll schlauer sein als Siri:

- **Echte Gespräche**: Er versteht Rückfragen und den Zusammenhang („und morgen?“), erklärt, schreibt Texte und übersetzt.
- **Aktuelles Wissen**: Wetter, Nachrichten, Sport, Öffnungszeiten usw. sucht er im Web und zeigt die Quellen an.
- **Gedächtnis**: „Merk dir, dass …“ speichert er dauerhaft, und jedes neue Gespräch kennt es. „Vergiss …“ löscht es wieder.
- **Sprache rein und raus**: Orb antippen und sprechen. Jarvis antwortet laut und beginnt schon zu reden, während er noch schreibt.
- **Gesprächsmodus** (in den Einstellungen): Nach jeder Antwort hört er sofort wieder zu.
- **Aktionen**: Er bereitet Anrufe, SMS, E-Mails, Navigation (Apple Karten), Webseiten und Kurzbefehle vor. Du tippst nur noch auf den Knopf.

Was eine Web-App auf dem iPhone **nicht** darf: im Hintergrund auf „Hey …“ hören, selbst
Wecker oder Timer stellen, Nachrichten ohne dein Tippen abschicken. Dafür gibt es unten den Siri-Kurzbefehl.

## 1. API-Schlüssel besorgen (einmalig)

1. Auf <https://platform.claude.com> ein Konto anlegen (unabhängig von claude.ai).
2. Unter *Billing* Guthaben aufladen, z. B. 5 €, und unter *Limits* ein Monatslimit setzen.
3. Unter *API Keys* auf **Create Key** tippen und den Schlüssel (`sk-ant-…`) kopieren.

**Kosten:** Jarvis nutzt Claude Opus 5.5 (4 $ pro Million Eingabe-Token, 20 $ pro Million Ausgabe-Token).
Eine normale Frage kostet grob 1 bis 3 Cent, eine mit Websuche eher 5 bis 10 Cent. Lange Gespräche werden teurer,
weil der ganze Verlauf mitgeschickt wird. Deshalb fängt Jarvis nach 6 Stunden Pause von selbst ein neues
Gespräch an (Gedächtnis bleibt), und mit **+** oben links geht das jederzeit.

Der Schlüssel bleibt nur auf deinem Handy und geht nur an Anthropic. Setz trotzdem ein Ausgabenlimit:
Wer dein entsperrtes Handy hat, kann ihn auslesen.

## 2. Auf das iPhone bringen

Wie beim Scanner über GitHub Pages (Repo → **Settings → Pages** → Branch wählen, Ordner `/ (root)`).
Danach ist Jarvis erreichbar unter

`https://<dein-github-name>.github.io/chordshift-ai/jarvis/`

In **Safari** öffnen, Schlüssel einfügen, Namen und Wohnort eintragen und **Fertig** tippen.
Beim ersten Antippen des Orbs fragt Safari nach Mikrofon und Spracherkennung. Beides erlauben.

## 3. Mit Siri starten: „Hey Siri, Jarvis“

Wichtig: Kurzbefehle öffnen Links in **Safari**. Safari und eine „Zum Home-Bildschirm“-App speichern
getrennt, also mit getrenntem Schlüssel und Gedächtnis. Nimm deshalb am besten **nur** den Kurzbefehl,
und leg ihn statt der Web-App auf den Home-Bildschirm.

**Variante A: Jarvis öffnen und zuhören**

1. App **Kurzbefehle** → **+** → *Aktion hinzufügen* → **URL öffnen**.
2. Als URL eintragen: `https://<dein-github-name>.github.io/chordshift-ai/jarvis/?listen=1`
3. Oben den Namen **Jarvis** geben und fertig.
4. Optional: Teilen-Knopf → **Zum Home-Bildschirm**. Als Symbol `jarvis/icons/icon-512.png` nehmen.

Jetzt reicht „Hey Siri, Jarvis“. Falls iOS das Mikrofon nicht sofort freigibt, einmal den Orb antippen.

**Variante B: Frage direkt per Siri diktieren (freihändig)**

1. Neuer Kurzbefehl → Aktion **Text diktieren** (Sprache: Deutsch).
2. Aktion **URL**: `https://<dein-github-name>.github.io/chordshift-ai/jarvis/?q=` und dahinter die
   Variable *Diktierter Text* einsetzen.
3. Aktion **URL öffnen**. Name: **Frag Jarvis**.

„Hey Siri, frag Jarvis“, dann deine Frage sprechen. Jarvis öffnet sich und antwortet sofort.
Vorlesen klappt manchmal erst nach einem Tipp auf *Vorlesen*, weil iOS Ton ohne Berührung blockieren kann.

## Tipps

- **Bessere Stimme:** iPhone-Einstellungen → Bedienungshilfen → Gesprochene Inhalte → Stimmen → Deutsch →
  z. B. „Anna (Erweitert)“ laden. Danach in Jarvis unter *Stimme* auswählen.
- **Denken:** *Schnell* antwortet am flinksten, *Gründlich* bei kniffligen Fragen.
- **Unterbrechen:** Den Orb antippen, während Jarvis denkt oder spricht.
- Wenn das Mikrofon nicht geht: Einstellungen → Allgemein → Tastatur → *Diktierfunktion* einschalten.

## Entwicklung

```bash
npm install
npm run vendor               # bündelt @anthropic-ai/sdk nach jarvis/vendor/anthropic.js
npm run test:jarvis          # Browser-Tests mit simulierter Claude-API (keine echten Kosten)
node scripts/make-jarvis-icons.mjs
```

Aufbau: `js/brain.js` (Gesprächszug mit Claude: Streaming, Websuche, Werkzeuge, Fehler),
`js/tools.js` (merken, vergessen, Knopf), `js/voice.js` (Zuhören und Vorlesen), `js/store.js` (localStorage),
`js/app.js` (Oberfläche). Nach Änderungen `CACHE` in `sw.js` hochzählen.
