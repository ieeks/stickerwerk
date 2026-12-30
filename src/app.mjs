import { loadMedia, demoMedia, postMedia, makeCanvas } from './media.mjs';
import { render, rawLayer } from './render.mjs';
import { canvasBlob, encodeWebP, gifRates, gifWriter, finishWebP, tick } from './codec.mjs';
import { postId, serviceOrigin } from './xlink.mjs';

const $ = id => document.getElementById(id);
const DEFAULT_IMPORT_API = 'https://stickerwerk-import.gxnpny5jhn.workers.dev';
const defaults = () => ({ zoom: 1, x: 0, y: 0, mirror: false, fit: 'contain', shape: 'original', border: 8, background: 'transparent', text: '', textSize: 48, textPosition: 'bottom', textColor: '#ffffff', font: 'round', motion: 'none', speed: 1, keyEnabled: false, keyColor: '#ffffff', tolerance: 35, clipStart: 0, clipLength: 3 });
let state = defaults(), media = demoMedia(), playing = false, playTime = 0, clock = 0, painting = false, busy = false, picking = false;
let resultUrl, resultFile, importApi = DEFAULT_IMPORT_API, loadVersion = 0;
const canvas = $('preview');
try { const saved = localStorage.getItem('stickerwerk:import-api'); if (saved !== null) importApi = serviceOrigin(saved); } catch {}

function message(text, error = false) { $('status').textContent = text; $('status').classList.toggle('error', error); $('status').hidden = !text; }
$('status').addEventListener('click', () => message(''));
function showView(name, push = true) {
  if (document.body.dataset.view === name) return;
  document.body.dataset.view = name;
  document.querySelector('meta[name=theme-color]').content = name === 'editor' ? '#0f0f0f' : '#f3f2ee';
  if (name === 'editor' && push) history.pushState({ view: 'editor' }, '');
  window.scrollTo(0, 0);
}
addEventListener('popstate', () => { stop(); showView(history.state?.view === 'editor' ? 'editor' : 'start', false); });
function leaveEditor() { stop(); if (history.state?.view === 'editor') history.back(); else showView('start', false); }
function animated() { return media.duration > 0 || state.motion !== 'none'; }
function duration() { return Math.min(10, (media.duration ? Math.min(state.clipLength, media.duration - state.clipStart) : 2.6) / state.speed); }
function mediaTime(t) { return media.duration ? Math.min(media.duration - 0.001, state.clipStart + t * state.speed) : 0; }
function effectiveTime() { return playing ? (performance.now() - clock) / 1000 % duration() : playTime; }
function setBusy(value) {
  busy = value;
  document.querySelectorAll('.studio button,.studio input,.studio textarea,.studio select,.import-card button,.import-card input,#exportDialog button,#exportDialog select,#exportDialog input').forEach(el => { el.disabled = value; });
  if (!value) updatePlay();
}
function updatePlay() { $('play').disabled = !animated() || busy; $('play').textContent = !animated() ? 'Stillbild' : playing ? 'Ⅱ Pause' : '▶ Abspielen'; $('play').setAttribute('aria-pressed', String(playing)); }
function stop() { if (playing) playTime = effectiveTime(); playing = false; updatePlay(); }
async function draw(t = effectiveTime()) {
  if (painting) return;
  painting = true;
  try { const current = media; await current.prepare(mediaTime(t)); if (current === media) render(canvas, current, state, t * state.speed); }
  catch (error) { stop(); message(error.message, true); }
  finally { painting = false; }
}
let previousPaint = 0;
function loop(now) { if (playing && !busy && now - previousPaint > 80) { previousPaint = now; void draw(); } requestAnimationFrame(loop); }
requestAnimationFrame(loop);
function start() { if (!animated()) return; playing = true; clock = performance.now() - playTime * 1000; updatePlay(); }
$('play').addEventListener('click', () => playing ? stop() : start());
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

const ranges = {
  zoom: ['zoom', 'zoomOut', v => v / 100, v => `${Math.round(v * 100)} %`],
  posX: ['x', 'posXOut', Number, v => Math.round(v)], posY: ['y', 'posYOut', Number, v => Math.round(v)],
  textSize: ['textSize', 'textSizeOut', Number, v => `${v} px`], border: ['border', 'borderOut', Number, v => `${v} px`],
  tolerance: ['tolerance', 'toleranceOut', Number, v => v],
  clipStart: ['clipStart', 'clipStartOut', Number, v => `${v.toFixed(1).replace('.', ',')} s`],
  clipLength: ['clipLength', 'clipLengthOut', Number, v => `${v.toFixed(1).replace('.', ',')} s`],
};
function trim() {
  if (!media.duration) return;
  const min = Math.min(0.2, media.duration);
  state.clipStart = Math.max(0, Math.min(state.clipStart, media.duration - min));
  const maxLength = Math.min(5, media.duration - state.clipStart);
  state.clipLength = Math.max(min, Math.min(state.clipLength, maxLength));
  $('clipStart').max = Math.max(0, media.duration - min); $('clipStart').step = media.duration < 0.3 ? '0.01' : '0.1';
  $('clipLength').min = min; $('clipLength').max = maxLength; $('clipLength').step = maxLength < 0.3 ? '0.01' : '0.1';
}
function sync() {
  trim();
  for (const [id, [key, output, , format]] of Object.entries(ranges)) { $(id).value = id === 'zoom' ? state[key] * 100 : state[key]; $(output).textContent = format(state[key]); }
  $('caption').value = state.text; $('textColor').value = state.textColor; $('keyColor').value = state.keyColor; $('keyEnabled').checked = state.keyEnabled;
  $('mirror').setAttribute('aria-pressed', String(state.mirror));
  document.querySelectorAll('[data-group] button[data-value]').forEach(button => { button.setAttribute('aria-pressed', String(String(state[button.closest('[data-group]').dataset.group]) === button.dataset.value)); });
  $('trimControls').hidden = !media.duration; updatePlay();
}
function changed() { playTime = 0; if (playing) clock = performance.now(); sync(); void draw(); }
for (const [id, [key, , convert]] of Object.entries(ranges)) $(id).addEventListener('input', event => { state[key] = convert(event.target.value); changed(); });
$('caption').addEventListener('input', e => { state.text = e.target.value; void draw(); });
$('textColor').addEventListener('input', e => { state.textColor = e.target.value; void draw(); });
$('keyColor').addEventListener('input', e => { state.keyColor = e.target.value; state.keyEnabled = true; changed(); });
$('keyEnabled').addEventListener('change', e => { state.keyEnabled = e.target.checked; void draw(); });
$('mirror').addEventListener('click', () => { state.mirror = !state.mirror; changed(); });
document.querySelectorAll('[data-group] button[data-value]').forEach(button => button.addEventListener('click', () => {
  const key = button.closest('[data-group]').dataset.group; state[key] = key === 'speed' ? Number(button.dataset.value) : button.dataset.value;
  changed(); if (key === 'motion' && state.motion !== 'none' && !matchMedia('(prefers-reduced-motion: reduce)').matches) start();
}));
$('presets').querySelectorAll('button').forEach(button => button.addEventListener('click', () => { state.text = button.textContent; changed(); }));
function selectTab(name, focus = false) {
  $('canvasHint').hidden = name !== 'image' && !picking;
  document.querySelectorAll('[data-tab]').forEach(button => { const selected = button.dataset.tab === name; button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1; if (selected && focus) button.focus(); });
  document.querySelectorAll('.tab-panel').forEach(panel => { panel.hidden = panel.id !== `panel-${name}`; });
}
const tabs = [...document.querySelectorAll('[data-tab]')];
tabs.forEach((button, index) => {
  button.addEventListener('click', () => selectTab(button.dataset.tab));
  button.addEventListener('keydown', e => { let i; if (e.key === 'ArrowRight') i = (index + 1) % tabs.length; if (e.key === 'ArrowLeft') i = (index + tabs.length - 1) % tabs.length; if (e.key === 'Home') i = 0; if (e.key === 'End') i = tabs.length - 1; if (i !== undefined) { e.preventDefault(); selectTab(tabs[i].dataset.tab, true); } });
});
document.querySelectorAll('[data-preview]').forEach(button => button.addEventListener('click', () => { $('stage').classList.toggle('chat', button.dataset.preview === 'chat'); document.querySelectorAll('[data-preview]').forEach(b => b.setAttribute('aria-pressed', String(b === button))); }));
function togglePicker(value) { picking = value; $('canvasHint').hidden = !value && $('tab-image').getAttribute('aria-selected') !== 'true'; $('stage').classList.toggle('picking', value); $('eyedropper').setAttribute('aria-pressed', String(value)); $('canvasHint').textContent = value ? 'Tippe die Hintergrundfarbe im Bild an.' : 'Ziehen zum Verschieben · Dateien auch per Drag & Drop oder Einfügen'; }
$('eyedropper').addEventListener('click', () => { stop(); togglePicker(!picking); void draw(); });
let drag;
canvas.addEventListener('pointerdown', e => {
  if (busy) return;
  const r = canvas.getBoundingClientRect();
  if (picking) {
    const [red, green, blue, alpha] = rawLayer.getContext('2d').getImageData(Math.max(0, Math.min(511, Math.floor((e.clientX - r.left) / r.width * 512))), Math.max(0, Math.min(511, Math.floor((e.clientY - r.top) / r.height * 512))), 1, 1).data;
    if (!alpha) { message('Bitte eine sichtbare Farbe im Bild wählen.'); return; }
    state.keyColor = '#' + [red, green, blue].map(v => v.toString(16).padStart(2, '0')).join(''); state.keyEnabled = true; togglePicker(false); changed(); return;
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, baseX: state.x, baseY: state.y, width: r.width }; canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => { if (!drag || drag.id !== e.pointerId || busy) return; state.x = Math.max(-200, Math.min(200, Math.round(drag.baseX + (e.clientX - drag.x) / drag.width * 512))); state.y = Math.max(-200, Math.min(200, Math.round(drag.baseY + (e.clientY - drag.y) / drag.width * 512))); sync(); void draw(); });
canvas.addEventListener('pointerup', () => { drag = null; }); canvas.addEventListener('pointercancel', () => { drag = null; });
canvas.addEventListener('wheel', e => { if (busy) return; e.preventDefault(); state.zoom = Math.max(0.5, Math.min(2.5, state.zoom - Math.sign(e.deltaY) * 0.05)); sync(); void draw(); }, { passive: false });

async function useFile(file, fromX = false) {
  if (!file || busy) return;
  const version = ++loadVersion; stop(); setBusy(true); message('Datei wird lokal geöffnet …');
  try {
    const next = await loadMedia(file); await next.prepare(0);
    if (version !== loadVersion) { next.dispose(); return; }
    if (fromX && file.type === 'video/mp4') next.originalName = file.name;
    $('nativeSize').checked = false;
    media.dispose(); media = next; state = defaults(); state.clipLength = Math.min(3, media.duration || 3); playTime = 0; togglePicker(false);
    $('demoLabel').hidden = true; $('mediaInfo').textContent = `${file.name} · ${media.width} × ${media.height}${media.duration ? ` · ${media.duration.toFixed(1).replace('.', ',')} s` : ''}`;
    sync(); message(''); showView('editor'); await draw(0);
  } catch (error) { message(error.message, true); }
  finally { setBusy(false); }
}
$('upload').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', e => { void useFile(e.target.files[0]); e.target.value = ''; });
document.addEventListener('paste', e => { if (busy || ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return; const file = [...(e.clipboardData?.items || [])].find(item => item.kind === 'file')?.getAsFile(); if (file) { e.preventDefault(); void useFile(file); } });
document.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); document.body.classList.add('drag-over'); } });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag-over'); });
document.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag-over'); void useFile(e.dataTransfer.files[0]); });
$('reset').addEventListener('click', () => { stop(); state = defaults(); state.clipLength = Math.min(3, media.duration || 3); togglePicker(false); changed(); message(''); });
$('demo').addEventListener('click', () => { if (busy) return; stop(); media.dispose(); media = demoMedia(); state = defaults(); $('demoLabel').hidden = false; $('mediaInfo').textContent = 'Eigene Demo · 512 × 512'; togglePicker(false); changed(); message(''); showView('editor'); });
$('back').addEventListener('click', leaveEditor);
$('newSticker').addEventListener('click', () => { $('resultDialog').close(); leaveEditor(); });
if (navigator.clipboard?.readText) {
  $('pasteLink').hidden = false;
  $('pasteLink').addEventListener('click', async () => {
    if (busy) return;
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) { message('In der Zwischenablage ist kein Link.'); return; }
      $('xLink').value = text; $('linkForm').requestSubmit();
    } catch { message('Kein Zugriff auf die Zwischenablage. Bitte den Link ins Feld einfügen.', true); }
  });
}

document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(button.dataset.close).close()));
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', e => { if (e.target === dialog && !busy) { const r = dialog.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close(); } }));
function settings() { $('apiUrl').value = importApi; $('settingsDialog').showModal(); }
$('settingsOpen').addEventListener('click', settings); $('settingsFooter').addEventListener('click', settings); $('about').addEventListener('click', () => $('aboutDialog').showModal());
$('settingsForm').addEventListener('submit', e => { e.preventDefault(); try { importApi = serviceOrigin($('apiUrl').value); let saved = true; try { localStorage.setItem('stickerwerk:import-api', importApi); } catch { saved = false; } $('settingsDialog').close(); message(importApi ? saved ? 'X-Importdienst verbunden. Du kannst jetzt einen Post-Link laden.' : 'X-Importdienst für diese Sitzung verbunden. Dein Browser erlaubt kein dauerhaftes Speichern.' : 'X-Importdienst getrennt.'); } catch (error) { $('apiUrl').setCustomValidity(error.message); $('apiUrl').reportValidity(); } });
$('apiUrl').addEventListener('input', () => $('apiUrl').setCustomValidity(''));
function mediaTile(kind, meta, icon, extra = '') {
  const button = document.createElement('button'); button.type = 'button'; button.className = `media-tile ${extra}`.trim();
  const parts = [['icon', icon], ['kind', kind], ['meta', meta]].map(([name, text]) => { const span = document.createElement('span'); span.className = name; span.textContent = text; return span; });
  parts[0].setAttribute('aria-hidden', 'true'); button.append(...parts); return button;
}
async function readError(response) { try { return (await response.json()).error || 'Import fehlgeschlagen.'; } catch { return `Import fehlgeschlagen (HTTP ${response.status}).`; } }
async function downloadX(id, index, info) {
  $('chooseDialog').close(); message('Medium wird über deinen Importdienst geladen …'); setBusy(true);
  try {
    const response = await fetch(`${importApi}/media?id=${encodeURIComponent(id)}&index=${index}`, { credentials: 'omit', signal: AbortSignal.timeout(60000), cache: 'no-store' });
    if (!response.ok) throw new Error(await readError(response));
    const blob = await response.blob();
    if (blob.size > 40 * 1024 * 1024) throw new Error('Das Medium ist größer als 40 MB. Bitte als kürzere Datei importieren.');
    const extension = blob.type.startsWith('video/') ? 'mp4' : blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
    setBusy(false); await useFile(new File([blob], `x-${id}-${index + 1}.${extension}`, { type: blob.type }), true);
  } catch (error) { message(error.message === 'Failed to fetch' ? 'Der Importdienst ist nicht erreichbar. Bitte Adresse und erlaubte Website im Dienst prüfen.' : error.message, true); }
  finally { setBusy(false); }
}
$('linkForm').addEventListener('submit', async e => {
  e.preventDefault(); if (busy) return;
  try {
    const id = postId($('xLink').value);
    if (!importApi) { settings(); message('Für X-Links zuerst deinen mitgelieferten Importdienst verbinden. Datei-Import und Editor sind bereits nutzbar.'); return; }
    stop(); setBusy(true); message('Öffentlicher X-Post wird geladen …');
    const response = await fetch(`${importApi}/post?id=${encodeURIComponent(id)}`, { credentials: 'omit', signal: AbortSignal.timeout(25000), cache: 'no-store' });
    if (!response.ok) throw new Error(await readError(response));
    const post = await response.json();
    if (!Array.isArray(post.media)) throw new Error('Der Importdienst hat keine gültigen Post-Daten geliefert.');
    setBusy(false);
    $('postText').textContent = post.text || ''; $('mediaChoices').replaceChildren();
    post.media.forEach((item, index) => {
      const kind = item.type === 'photo' ? ['Bild', '▢'] : item.type === 'animated_gif' ? ['GIF', 'GIF'] : ['Video', '▶'];
      const button = mediaTile(kind[0], `${index + 1}. Anhang${item.width ? ` · ${item.width} × ${item.height}` : ''}`, kind[1]);
      button.addEventListener('click', () => void downloadX(id, index, item)); $('mediaChoices').append(button);
    });
    const postButton = mediaTile('Den Post selbst', 'als Textkarte', '𝕏', 'post');
    postButton.addEventListener('click', () => { $('chooseDialog').close(); stop(); media.dispose(); media = postMedia(post); state = defaults(); $('demoLabel').hidden = true; $('mediaInfo').textContent = `X-Post · @${post.handle || 'x'} · 512 × 512`; togglePicker(false); changed(); message(''); showView('editor'); }); $('mediaChoices').append(postButton);
    message(''); $('chooseDialog').showModal();
  } catch (error) { message(error.message === 'Failed to fetch' ? 'Der Importdienst ist nicht erreichbar. Bitte Adresse und erlaubte Website im Dienst prüfen.' : error.message, true); }
  finally { setBusy(false); }
});

function progress(n) { $('progress').hidden = false; $('progress').setAttribute('aria-valuenow', String(n)); $('progressFill').style.width = `${n}%`; }
async function exportSticker() {
  if (busy) return;
  const frozenTime = effectiveTime(); stop();
  while (painting) await tick();
  setBusy(true); progress(0); $('export').textContent = 'Wird erstellt …'; message('');
  const format = $('format').value, output = makeCanvas(exportSize());
  const level = $('gifQuality').value;
  let blob;
  try {
    const moving = animated() && format !== 'png';
    const seconds = duration();
    let quality = 0.83, budget = moving ? 500 * 1024 : 100 * 1024;
    let limitMet = true;
    for (let attempt = 0; attempt < (format === 'webp' ? 3 : 1); attempt++) {
      const fps = format === 'gif' ? gifRates[level] : attempt === 2 ? 8 : 12;
      const count = moving ? Math.max(1, Math.ceil(seconds * fps)) : 1;
      const centiseconds = Math.round(seconds * 100);
      const frames = [], gif = format === 'gif' ? gifWriter(level) : null;
      for (let i = 0; i < count; i++) {
        const time = moving ? i / count * seconds : frozenTime;
        await media.prepare(mediaTime(time)); render(output, media, state, time * state.speed);
        if (format === 'png') blob = await canvasBlob(output, 'image/png');
        else if (format === 'gif') gif.add(output, moving ? 10 * (Math.round((i + 1) * centiseconds / count) - Math.round(i * centiseconds / count)) : 1000);
        else {
          const bytes = await encodeWebP(output, quality);
          if (moving) frames.push({ bytes, duration: Math.round((i + 1) * seconds * 1000 / count) - Math.round(i * seconds * 1000 / count) });
          else blob = new Blob([bytes], { type: 'image/webp' });
        }
        progress(Math.round((i + 1) / count * 100)); if (i % 2 === 0) await tick();
      }
      if (format === 'webp' && moving) blob = finishWebP(frames, 512);
      if (format === 'gif') blob = gif.finish();
      if (blob.size <= budget || format !== 'webp') break;
      quality = attempt === 0 ? 0.55 : 0.32;
    }
    limitMet = blob.size <= budget;
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = URL.createObjectURL(blob);
    resultFile = new File([blob], `stickerwerk-${new Date().toISOString().replace(/[:.]/g, '-')}.${format}`, { type: blob.type });
    $('resultImage').src = resultUrl; $('download').href = resultUrl; $('download').download = resultFile.name;
    $('resultMeta').textContent = `${format.toUpperCase()} · ${output.width} × ${output.height} px · ${(blob.size / 1024).toFixed(0)} KB${moving ? ` · ${seconds.toFixed(1).replace('.', ',')} s` : ''}`;
    $('sizeNote').textContent = format === 'webp' ? limitMet ? 'Dateigröße innerhalb der WhatsApp-Vorgabe für diesen Stickertyp.' : `Dieser Sticker ist noch größer als ${moving ? 500 : 100} KB. Für WhatsApp bitte einen kürzeren Ausschnitt oder ein ruhigeres Motiv wählen.` : format === 'gif' ? 'GIF ist gut zum Teilen. Für einen WhatsApp-Sticker empfiehlt sich der WebP-Export.' : 'PNG ist ein einzelnes Bild mit transparenter Fläche. Für Bewegung WebP oder GIF wählen.';
    const canShare = Boolean(navigator.canShare?.({ files: [resultFile] }));
    const appleTouch = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const photoFormat = format === 'gif' || format === 'png';
    const photoSave = appleTouch && photoFormat && canShare;
    $('share').hidden = !canShare;
    $('share').textContent = photoFormat ? 'Teilen / Fotos ↗' : 'Teilen ↗';
    $('share').classList.toggle('primary', photoSave);
    $('saveActions').classList.toggle('photo-save', photoSave);
    $('saveHint').hidden = !appleTouch;
    $('saveHint').textContent = photoSave
      ? 'Für die Foto-Mediathek: „Teilen / Fotos“ → „Bild sichern“. „Datei laden“ speichert in Dateien/Downloads.'
      : '„Datei laden“ speichert in Dateien/Downloads. Für die Foto-Mediathek GIF oder PNG exportieren und über „Teilen / Fotos“ sichern.';
    $('exportDialog').close(); $('resultDialog').showModal();
  } catch (error) { $('exportDialog').close(); message(`Export fehlgeschlagen: ${error.message}`, true); }
  finally { $('progress').hidden = true; $('export').textContent = 'Sticker erstellen ↗'; setBusy(false); playTime = frozenTime; await draw(frozenTime); }
}
$('export').addEventListener('click', () => void exportSticker());
function nativeAvailable() {
  return media.width === media.height && media.width < 512;
}
function exportSize() {
  return $('format').value === 'gif' && nativeAvailable() && $('nativeSize').checked ? media.width : 512;
}
function updateExportOptions() {
  $('gifOptions').hidden = $('format').value !== 'gif';
  $('gifHint').textContent = {
    compact: 'Kleinere Datei, ohne Dithering.',
    high: 'Feinere Farbverläufe mit leichtem Dithering.',
    maximum: 'Volles Dithering. Größere Datei und längere Verarbeitung.'
  }[$('gifQuality').value];
  $('nativeLabel').hidden = !nativeAvailable();
  $('nativeText').textContent = `Originalgröße verwenden (${media.width} × ${media.height} px)`;
  $('exportDimensions').textContent = `${exportSize()} × ${exportSize()} px · lokal auf deinem Gerät`;
}
$('gifQuality').addEventListener('change', updateExportOptions);
$('nativeSize').addEventListener('change', updateExportOptions);
$('exportOpen').addEventListener('click', () => {
  if (busy) return;
  updateExportOptions();
  $('mp4Source').hidden = !media.originalName;
  if (media.originalName) {
    $('mp4Download').href = media.video.src;
    $('mp4Download').download = media.originalName;
  } else $('mp4Download').removeAttribute('href');
  $('exportThumb').src = canvas.toDataURL('image/png'); $('exportDialog').showModal(); });
document.querySelectorAll('[data-format]').forEach(button => button.addEventListener('click', () => {
  $('format').value = button.dataset.format; updateExportOptions();
  document.querySelectorAll('[data-format]').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
}));
$('exportDialog').addEventListener('cancel', e => { if (busy) e.preventDefault(); });
$('share').addEventListener('click', async () => { if (!resultFile) return; try { await navigator.share({ files: [resultFile], title: 'Mein Sticker' }); } catch (error) { if (error.name !== 'AbortError') message('Teilen ist hier nicht verfügbar. Bitte den Sticker speichern.', true); } });
sync(); void draw(0);
