import { NextResponse } from 'next/server';
import { query } from '../../../lib/db';
import { emailFromToken } from '../../../lib/unsubscribe';
import { logActivity } from '../../../lib/log';

// Public unsubscribe endpoint (no login), linked from every mail's List-Unsubscribe header.
//  - POST: Gmail/Yahoo "Unsubscribe" button (RFC 8058 one-click) or the confirm button below -> suppress.
//  - GET:  someone opened the link in a browser -> show a confirm button. GET never unsubscribes by
//          itself, because mail scanners open links automatically.

export const dynamic = 'force-dynamic';

const page = (title, text, form = '') => new NextResponse(
  `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style>body{font-family:system-ui,sans-serif;background:#f6f6f6;color:#222;display:flex;min-height:100vh;
align-items:center;justify-content:center;margin:0;padding:16px}.c{background:#fff;padding:32px;border-radius:12px;max-width:420px;
box-shadow:0 2px 12px rgba(0,0,0,.08);text-align:center}button{background:#222;color:#fff;border:0;border-radius:8px;
padding:12px 22px;font-size:15px;cursor:pointer}</style></head><body><div class="c"><h2>${title}</h2><p>${text}</p>${form}</div></body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8' } });

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function suppress(email) {
  await query(`INSERT INTO suppressions (email, reason, source) VALUES ($1,'unsubscribe','link') ON CONFLICT DO NOTHING`, [email]);
  await query(`UPDATE campaign_recipients SET status='unsubscribed' WHERE lower(email)=$1 AND status IN ('pending','active')`, [email]);
  await query(`UPDATE outbound_messages SET status='cancelled', error='Unsubscribed'
               WHERE lower(to_email)=$1 AND status='queued'`, [email]);
  await logActivity({ level: 'warn', action: 'recipient.unsubscribed', message: `Unsubscribed via link: ${email} (added to Suppression List)` });
}

export async function GET(req) {
  const t = req.nextUrl.searchParams.get('t') || '';
  const email = emailFromToken(t);
  if (!email) return page('Link not valid', 'This unsubscribe link is broken or incomplete.');
  return page('Unsubscribe', `Stop all emails to <b>${esc(email)}</b>?`,
    `<form method="post" action="/api/unsubscribe?t=${encodeURIComponent(t)}"><button type="submit">Unsubscribe</button></form>`);
}

export async function POST(req) {
  const email = emailFromToken(req.nextUrl.searchParams.get('t'));
  if (!email) return NextResponse.json({ error: 'Invalid link' }, { status: 400 });
  try {
    await suppress(email);
  } catch (e) {
    console.error('[unsubscribe]', e.message);
    return NextResponse.json({ error: 'Could not unsubscribe, try again' }, { status: 500 });
  }
  // One-click clients (Gmail) only need a 2xx; a browser form post gets a readable page.
  const isForm = (req.headers.get('content-type') || '').includes('form') &&
                 !(await req.text().catch(() => '')).includes('List-Unsubscribe=One-Click');
  return isForm ? page('Unsubscribed', `<b>${esc(email)}</b> will not get any more emails from us.`)
                : NextResponse.json({ ok: true });
}
