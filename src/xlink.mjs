export function postId(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error('Bitte einen vollständigen X-Link einfügen.'); }
  if (url.protocol !== 'https:' || !['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'].includes(url.hostname) || url.username || url.password) {
    throw new Error('Bitte einen Link von x.com oder twitter.com verwenden.');
  }
  const match = url.pathname.match(/^\/(?:[A-Za-z0-9_]+|i\/web)\/status\/(\d{1,25})(?:\/(?:photo|video)\/\d+)?\/?$/);
  if (!match) throw new Error('Dieser Link führt nicht zu einem einzelnen X-Post.');
  return match[1];
}
export function serviceOrigin(input) {
  if (!input.trim()) return '';
  const url = new URL(input.trim());
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) {
    throw new Error('Bitte eine HTTPS-Adresse ohne Unterpfad, Benutzername oder Parameter eingeben.');
  }
  return url.origin;
}
