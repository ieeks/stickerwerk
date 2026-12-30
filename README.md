# stickerwerk.

Eigenständiges Sticker-Studio für Manuel. Die fertige `index.html` läuft auf GitHub Pages und enthält alle benötigten Bild-Codecs. Bilder, GIFs und Videos werden im Browser bearbeitet. Kein CDN, kein Konto im Editor, keine Datei-Uploads und keine Analyse-Tracker.

## Enthalten

- Datei-Import: PNG, JPG, GIF, WebP, browserlesbare AVIF/BMP-Dateien und MP4/MOV/WebM-Videos. Maximal 40 MB je Datei.
- Import öffentlicher X-Posts mit eigenem Worker. Auswahl von Anhängen oder Erzeugen einer Textkarte des Posts.
- Ziehen, Zoom, Spiegeln, Ausschnitt, Text mit Kontur, Formen, weißer Rand, Hintergrundfarben.
- Farbe aus dem Bild entfernen. Das ist Color-Keying für einfarbige Hintergründe; keine KI-Erkennung von Personen oder Objekten.
- Bewegung: Wackeln, Hüpfen, Pulsieren, Panik; Tempo und Ausschnittwahl für GIFs/Videos.
- Export: PNG (Einzelbild), GIF, statisches und animiertes WebP. Standardmäßig 512 × 512 px, maximal 10 Sekunden Animation.
- Chat-Vorschau, lokale Downloads, Teilen auf unterstützten Geräten.

Bei GIF stehen Kompakt (12 Bilder/s), Hoch (Standard, 20 Bilder/s) und Maximum (25 Bilder/s) zur Auswahl. Hoch und Maximum verwenden eine RGB565-Palette mit Floyd-Steinberg-Dithering. Kleinere quadratische GIFs können in Quellgröße exportiert werden. Bei importierten X-MP4s lässt sich unter „Fertig“ der vollständige geladene Clip unverändert speichern. WebP verwendet bis zu 12 Bilder/s. Bei großen WebP-Dateien werden Qualität und zuletzt Bildrate reduziert. Ausschnitte sind auf 5 Sekunden Quellmaterial begrenzt; bei halbem Tempo sind das bis zu 10 Sekunden Export.

## Veröffentlichte Version

- Website: https://manuel.tools/stickerwerk/
- Repository: https://github.com/ieeks/stickerwerk
- X-Importdienst: https://stickerwerk-import.gxnpny5jhn.workers.dev

Der Importdienst ist bereits voreingestellt. Auf dem iPhone und in anderen Browsern genügt es, die Website zu öffnen und einen X-Link einzufügen oder eine Datei auszuwählen. Eine abweichende Dienstadresse kann weiterhin lokal in den Einstellungen gespeichert werden.

## Sofort ausprobieren

`index.html` in einem Desktop-Browser öffnen und **Demo testen** verwenden. Der Datei-Editor benötigt keinen Server. Auf dem iPhone ist die Verwendung über die veröffentlichte HTTPS-Seite vorgesehen; die iOS-Dateivorschau führt HTML-Anwendungen nicht zuverlässig aus.

Animierte GIFs werden auch ohne die neuere ImageDecoder-API gelesen. Für animiertes WebP als Eingabe ist ImageDecoder nötig; andernfalls zeigt der Editor eine Meldung und bittet um GIF oder Video. Für den WebP-Export ist ein WASM-Encoder direkt eingebettet, falls der Browser selbst kein WebP schreiben kann.

## GitHub Pages

1. Neues öffentliches Repository `stickerwerk` im eigenen GitHub-Konto anlegen.
2. Den Inhalt dieses Ordners hochladen. `node_modules` und `test-output` gehören nicht ins Repository.
3. In **Settings → Pages → Build and deployment** die Quelle **Deploy from a branch**, Branch `main`, Ordner `/(root)` wählen.
4. Die von GitHub angezeigte Website-Adresse öffnen. Bei derselben Pages-Konfiguration wie den anderen Tools ist die Zieladresse `https://manuel.tools/stickerwerk/`.

Die oben verlinkte Veröffentlichung wurde am 11.12.2026 aktiviert. Für weitere eigene Kopien gilt die von GitHub angezeigte Adresse. Ein geplanter Action-Job oder Keepalive ist für diese Anwendung nicht nötig. Für eine Veröffentlichung reicht die bereits gebaute `index.html`; Änderungen an den Quellen werden vor dem Commit neu gebaut.

## X-Importdienst

GitHub Pages stellt die Oberfläche bereit. Der Worker liest den öffentlichen X-Post und lädt die zugehörigen Medien von X. Er nimmt keine lokalen Dateien an. Es gibt keinen beliebigen URL-Proxy: akzeptiert werden nur eine Post-ID und der Index eines daraus ermittelten Anhangs. Medienhosts und Redirects sind auf `pbs.twimg.com` und `video.twimg.com` beschränkt.

Die öffentliche Syndication-Schnittstelle wird ohne X-Konto, Cookies oder API-Schlüssel verwendet. Sie ist nicht als dauerhafte Entwickler-API zugesichert. Gelöschte, geschützte oder von X eingeschränkte Posts können nicht importiert werden. Bei HTTP 403 erhält [FxTwitter](https://github.com/FxEmbed/FxEmbed/wiki/Status-Fetch-API) die öffentliche Post-ID vom Worker. Das kann sowohl bei der Vorschau als auch beim Medienabruf passieren. Der Worker leitet keine Browser-Header oder Cookies weiter. Er lädt die Medien weiterhin ausschließlich von den beiden X-Medienhosts. Bei HTTP 429, 404 oder einer Sperrmeldung im Post gibt es keinen zweiten Versuch. Zum Deaktivieren in `worker/wrangler.jsonc` unter `vars` den Wert `FX_FALLBACK` auf `"false"` setzen und den Worker neu deployen. Der Datei-Import funktioniert unabhängig davon.

### Einmalig mit Cloudflare verbinden

Voraussetzung ist ein eigenes Cloudflare-Konto mit Zugriff auf Workers. Es wird kein Konto automatisch angelegt und kein Tarif gebucht.

```bash
npx wrangler@4.36.0 login
npm run worker:deploy
```

Die Konfiguration liegt in `worker/wrangler.jsonc`. Vor dem Deploy `ALLOWED_ORIGINS` auf die tatsächliche Website-Origin prüfen. Voreingestellt sind `https://manuel.tools` und `https://ieeks.github.io`. Eine Origin enthält keinen Unterpfad. Die Ratelimit-Namespace `23181` muss innerhalb des eigenen Cloudflare-Kontos für diesen Dienst frei sein.

Wrangler zeigt nach erfolgreichem Deploy die echte Worker-Adresse an. Für eine eigene Kopie diese in **X-Import-Einstellungen** eintragen oder `DEFAULT_IMPORT_API` in `src/app.mjs` anpassen und neu bauen. Danach einen X-Post-Link laden und ein Medium auswählen. Die Adresse wird lokal im Browser gespeichert. Sie ist kein Geheimnis und enthält keine Zugangsdaten.

Die mitgelieferte Konfiguration begrenzt die Anfragen ungefähr auf 15 je IP und Minute pro Cloudflare-Standort. Cloudflare beschreibt diese Begrenzung als näherungsweise. Der Dienst speichert keine hochgeladenen Dateien; bei Abrufen entstehen die üblichen Verbindungsdaten bei Cloudflare und X.

Zum lokalen Entwickeln kann `http://localhost:8000` zusätzlich bei `ALLOWED_ORIGINS` eingetragen werden. Die lokale Webadresse muss genau mit der tatsächlich verwendeten Origin übereinstimmen.

## WhatsApp

WebP ist der Sticker-Export. Der Editor prüft die Dateigröße gegen 100 KB für ein statisches und 500 KB für ein animiertes WebP und zeigt Überschreitungen ausdrücklich an. Er garantiert keine automatische Installation in WhatsApp. Die verfügbaren Importwege hängen von WhatsApp und dem Betriebssystem ab; gegebenenfalls wird eine Sticker-Import-App benötigt. PNG und GIF können je nach Version über WhatsApps eigenen Sticker-Ersteller verwendet werden.

## Entwicklung

Node.js 24 wurde verwendet. Abhängigkeiten sind in `package-lock.json` festgehalten.

```bash
npm ci
npm run build
npm test
```

`src/` enthält den lesbaren Editor-Quellcode. `build.mjs` bündelt den Editor und bettet den WebP-Encoder sowie die Lizenztexte in `index.html` ein. Die fertige Datei braucht zur Laufzeit keine npm-Pakete.

## Prüfung am 11.12.2026

- 14 automatisierte Prüfungen bestanden: Link-Verarbeitung, Origins, Weiterleitungen, Dateigrößen, Fehlerfälle, GIF-Komposition, Renderer und WASM-WebP-Export.
- Animiertes WebP zusätzlich unabhängig mit Pillow dekodiert: 512 × 512, beide Einzelbilder vorhanden, transparente Flächen ohne Nachziehen.
- Der öffentliche Post `2131257830502219906` wurde über den Import-Code ohne X-Login erfolgreich aufgelöst. Die Live-Verfügbarkeit kann sich ändern.
- GitHub Pages und Cloudflare-Worker veröffentlicht; Abrufbegrenzung auf 15 Anfragen pro IP und Minute pro Cloudflare-Standort eingerichtet, Worker-Logs deaktiviert.
- Im Live-Browser geprüft: Text und Bewegung, animierter WebP-Export aus der Demo sowie vollständiger Ablauf X-Link → Videoauswahl → Download vom eigenen Worker → Videoverarbeitung → WebP-Export. Der getestete X-Sticker hatte 512 × 512 px, 2,6 Sekunden und 174 KB.
- Cloudflare-spezifische Korrektur: Für Metadaten `redirect: 'manual'` statt des dort ohne zusätzliches Flag unzulässigen Werts `'error'`; eigene Client-Kennung für den X-Abruf. Keine Umleitungen der Metadatenanfrage werden automatisch verfolgt.
- Cloudflare-Produktionsversion nach diesen Korrekturen: `b2e3c279` (11.12.2026). Der Worker-Quellcode entspricht `worker/index.mjs`.
- Noch ausstehend: Bedienung auf einem echten iPhone/Safari. Die Website ist responsiv gestaltet; ein Gerätestest wird nicht durch den Desktop-Test ersetzt.

## Korrektur v0.1.1

Der Safari-WebP-Fallback hatte im gebündelten Inline-Script keinen gültigen Modulpfad. Emscripten wollte deshalb vor dem Verwenden der bereits eingebetteten WASM-Daten eine URL auflösen. Ein expliziter `locateFile`-Hook verhindert diese unnötige Auflösung. Der neue Regressionstest bündelt den Codec wie in Produktion und führt ihn mit Browser-Globals, ohne Modul-URL und ohne nativen WebP-Encoder aus. Er prüft statisches und animiertes WebP ohne Netzwerkabrufe.

Die Exportaktionen heißen jetzt **Datei laden** und **Teilen / Fotos** (GIF/PNG). Auf iPhone und iPad wird die Foto-Aktion hervorgehoben, wenn die native Dateifreigabe verfügbar ist. Sie öffnet das iOS-Teilen-Menü; dort wählt der Nutzer **Bild sichern**. Ein Website-Download schreibt weiterhin in Dateien/Downloads. Direkter Zugriff der Website auf die Foto-Mediathek wird nicht vorausgesetzt.

## Neue Oberfläche v0.2.0

Aufbau nach dem Design „1a · Kamera-App“, mobil zuerst:

- **Start** (hell): X-Link steht ganz oben, weil die meisten GIFs von X kommen. Darunter die Schaltfläche „Link aus der Zwischenablage“ (liest die Zwischenablage erst nach Antippen), die Galerie-Fläche für Bild, GIF oder Video und „Demo ausprobieren“.
- **Editor** (dunkel): Vorschau füllt den Bildschirm, darunter das Werkzeug-Panel, unten die Leiste Bild · Text · Form · Farbe · Bewegung. Farbe-Entfernen hat einen eigenen Reiter. ✕ und die Zurück-Geste führen zum Start, ohne die Bearbeitung zu verlieren.
- **Fertig** öffnet ein Export-Sheet mit WebP, GIF oder PNG. Danach zeigt „Bereit für den Chat.“ Datei laden, Teilen, Weiter bearbeiten und Neuer Sticker.
- X-Posts mit mehreren Medien erscheinen als Kacheln. Vorschaubilder werden bewusst nicht direkt von X geladen.
- Auf dem Desktop stehen Vorschau und Werkzeuge nebeneinander.

Funktionen, Exportlogik und Importdienst sind unverändert. Weiterhin keine Web-Schriften oder CDN-Abrufe.

## X-Import-Prüfung am 21.12.2026

Die beiden Posts `2134675940009734202` und `2131257830502219906` werden vom aktuellen Abrufweg mit HTTP 403 abgelehnt, sowohl über den veröffentlichten Worker als auch mit demselben Importcode direkt außerhalb von Cloudflare. Der Healthcheck des Workers antwortet erfolgreich. Die öffentliche oEmbed-Abfrage des ersten Posts funktioniert weiterhin. Damit ist der Fehler auf den Abruf über die verwendete Syndication-Schnittstelle eingegrenzt; die genaue Ursache ihrer Ablehnung ist damit nicht bewiesen.

Zusätzlich wurde ein eigener Verarbeitungsfehler behoben: Die Medienliste der Syndication-Antwort heißt `mediaDetails`. Bisher wurde nur `media_details` berücksichtigt und auf die vereinfachten Felder `photos`/`video` zurückgegriffen. Dadurch konnten Anhänge fehlen. Die Tests verwenden jetzt die eigentliche Antwortform und prüfen die bisherigen Ausweichfelder weiterhin.

Der Worker meldet bei einer Ablehnung den erhaltenen HTTP-Status, statt daraus eine Aussage über die Verfügbarkeit des einzelnen Posts abzuleiten. Seine Health-Version ist dafür `0.1.1`. Diese Korrekturen heben eine Ablehnung durch X nicht auf und sind kein Nachweis eines wieder funktionierenden Live-Imports. Die automatisierten Importtests verwenden kontrollierte Antworten; ein vollständiger Live-Test erfordert einen erfolgreichen echten Medienabruf.

## Grundlagen und Lizenzen

Eigenständige Umsetzung, keine Verbindung zu XGrind, X oder WhatsApp. Die Bild-Codecs sind Open Source; vollständige Texte stehen in `THIRD_PARTY_LICENSES.txt` und in der gebauten HTML-Datei.

- [WebP-Containerspezifikation](https://developers.google.com/speed/webp/docs/riff_container)
- [WhatsApp-Stickeranforderungen](https://github.com/WhatsApp/stickers/tree/main/Android)
- [Öffentlicher Syndication-Abruf als Referenz](https://github.com/vercel/react-tweet/blob/main/packages/react-tweet/src/api/fetch-tweet.ts)
- [Cloudflare Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
- [gifuct-js](https://github.com/matt-way/gifuct-js), [gifenc](https://github.com/mattdesl/gifenc), [jSquash](https://github.com/jamsinclair/jSquash)
