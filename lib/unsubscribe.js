import crypto from 'crypto';

// One-click unsubscribe links. The link carries the recipient's address plus an HMAC signature, so
// nobody can unsubscribe someone else by editing the URL, and no database lookup is needed to build it.
// Signed with ENCRYPTION_KEY (same fallback as lib/crypto.js).

const FALLBACK_KEY = 'mail-rotator-insecure-testing-key';
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function sign(email) {
  return b64url(crypto.createHmac('sha256', 'unsub:' + (process.env.ENCRYPTION_KEY || FALLBACK_KEY))
    .update(email).digest()).slice(0, 32);
}

export function appUrl() {
  return String(process.env.APP_URL || 'https://www.doggymailer.com').trim().replace(/\/+$/, '');
}

export function unsubscribeToken(email) {
  const e = String(email || '').trim().toLowerCase();
  return `${b64url(e)}.${sign(e)}`;
}

export function unsubscribeUrl(email) {
  return `${appUrl()}/api/unsubscribe?t=${unsubscribeToken(email)}`;
}

// Returns the e-mail address if the token is genuine, otherwise null.
export function emailFromToken(token) {
  const [p, sig] = String(token || '').split('.');
  if (!p || !sig) return null;
  let email;
  try { email = Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch { return null; }
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) return null;
  const good = Buffer.from(sign(email));
  const given = Buffer.from(sig);
  return good.length === given.length && crypto.timingSafeEqual(good, given) ? email : null;
}
