import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import {
  notifyContactMessage,
  notifyContactLimit,
  notifyEmailError,
} from '../site-log.js';

// Regex strict: fără spații și fără ? & = , ; < > " ' (care ar putea
// schimba parametri în linkul mailto: din emailul primit de noi).
const EMAIL_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const MAX_EMAIL_LENGTH = 254;

// 1. CONFIGURARE CĂI
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STORE_PATH = path.join(__dirname, 'contact_store.json');
const DAILY_LIMIT = Number(process.env.CONTACT_DAILY_LIMIT || 20);
const MS_DAY = 24 * 60 * 60 * 1000;

// Adresa publică a site-ului (Cloudflare) și adresa backend-ului Express
// (Render) unde rulează efectiv pagina `/admin/reply`.
const SITE_URL = (process.env.SITE_URL || 'https://artorias-kingdom.com').replace(/\/+$/, '');
const REPLY_BASE_URL = (
  process.env.ADMIN_REPLY_URL ||
  process.env.BACKEND_URL ||
  process.env.RENDER_EXTERNAL_URL ||
  (/artorias-kingdom\.com$/i.test(SITE_URL) ? 'https://artorias-kingdom.onrender.com' : SITE_URL)
).replace(/\/+$/, '');

// Logo-ul pentru emailuri are litera A închisă la culoare, ca să se vadă
// pe fundal alb. Îl atașăm direct în email (CID), deci nu depinde de
// încărcarea imaginilor de pe site și nici de „show images” din client.
const LOGO_PATH = path.join(__dirname, '..', 'images', 'logo-email.png');
const LOGO_CID = 'ak-logo';

let logoAttachmentPromise = null;
function getLogoAttachment() {
  if (!logoAttachmentPromise) {
    logoAttachmentPromise = fs
      .readFile(LOGO_PATH)
      .then((buf) => ({
        filename: 'ak-craciun.png',
        content: buf.toString('base64'),
        content_type: 'image/png',
        content_id: LOGO_CID,
      }))
      .catch((err) => {
        console.error('❌ Logo email indisponibil:', err);
        return null;
      });
  }
  return logoAttachmentPromise;
}

// Secretul cu care semnăm linkurile de răspuns. Fără el, butonul
// "Răspunde din site" nu apare, iar pagina de răspuns e dezactivată.
const REPLY_SECRET = process.env.REPLY_SECRET || process.env.RESEND_API_KEY || '';
const REPLY_TTL_MS = 30 * MS_DAY;

// O singură operație cu contorul la un moment dat. Fără această coadă,
// două cereri sosite în același timp ar citi ambele `count: 0` și ar
// depăși limita zilnică (race condition).
let storeQueue = Promise.resolve();
function withStoreLock(fn) {
  const result = storeQueue.then(fn, fn);
  storeQueue = result.catch(() => {});
  return result;
}

// 2. FUNCȚII UTILITARE
async function readStore() {
  try {
    const txt = await fs.readFile(STORE_PATH, 'utf8');
    return JSON.parse(txt);
  } catch (e) {
    return { count: 0, resetAt: 0 };
  }
}

async function writeStore(store) {
  try {
    await fs.writeFile(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (e) {
    console.error("❌ Eroare scriere store:", e);
  }
}

// Toate câmpurile care ajung în HTML trebuie escape-uite,
// altfel numele/porecla pot injecta HTML în emailul primit.
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 3. TEMPLATE EMAIL (comun pentru notificare și răspuns)
// Design deschis, pe fundal alb: fără card întunecat și fără dreptunghi.
function buildEmailShell(kicker, bodyHtml) {
  return `<!DOCTYPE html>
<html lang="ro">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light">
  <title>Artoria's Kingdom</title>
  <style>
    :root { color-scheme: light only; supported-color-schemes: light; }
    body { margin:0 !important; padding:0 !important; background:#ffffff !important; color:#333333 !important; }
    a { color:#9a7b2f; }
    @media (prefers-color-scheme: dark) {
      body, table, td { background-color:#ffffff !important; }
      .ak-text, .ak-text * { color:#333333 !important; }
      .ak-text a { color:#9a7b2f !important; }
    }
  </style>
</head>
<body style="margin:0; padding:0; background:#ffffff;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%; background:#ffffff;">
    <tr>
      <td align="center" style="padding:34px 18px 30px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:600px; font-family:Georgia, 'Times New Roman', serif;">

          <tr>
            <td align="center" style="padding:0 0 26px;">
              <img src="cid:${LOGO_CID}" width="58" height="58" alt="AK" style="display:block; width:58px; height:58px; border:0; margin:0 auto 12px;"/>
              <div style="font-family:Georgia, 'Times New Roman', serif; font-size:16px; line-height:1.2; letter-spacing:3px; text-transform:uppercase; color:#1f1f1f; font-weight:bold;">Artoria's Kingdom</div>
              <div style="width:46px; height:2px; background:#c9a84c; margin:15px auto 0; line-height:2px; font-size:0;">&nbsp;</div>
              <div style="margin-top:12px; font-size:11px; line-height:1.4; letter-spacing:2px; text-transform:uppercase; color:#8c8c8c;">${kicker}</div>
            </td>
          </tr>

          <tr>
            <td class="ak-text" style="padding:0 2px; font-size:15px; line-height:1.75; color:#333333;">
              ${bodyHtml}
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:32px 2px 0;">
              <div style="height:1px; background:#ece7dc; line-height:1px; font-size:0;">&nbsp;</div>
              <p style="margin:16px 0 0; font-size:11px; line-height:1.5; letter-spacing:1px; color:#9a9a9a;">
                <a href="https://artorias-kingdom.com" style="color:#9a9a9a; text-decoration:none;">artorias-kingdom.com</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildNotificationHtml({ safeName, safeEmail, mailtoHref, safeMessage, replyUrl }) {
  const replyActions = replyUrl
    ? `<div style="text-align:center; margin-top:30px;">
        <a href="${replyUrl}" style="display:inline-block; background:#c9a84c; color:#1a1a1a; font-family:Georgia, 'Times New Roman', serif; font-size:13px; font-weight:bold; letter-spacing:1px; padding:13px 32px; border-radius:4px; text-decoration:none; text-transform:uppercase;">Răspunde din site</a>
        <p style="color:#8c8c8c; font-size:12px; line-height:1.6; margin:14px 0 0;">sau <a href="${mailtoHref}" style="color:#8c8c8c; text-decoration:underline;">răspunde direct pe email</a></p>
      </div>`
    : `<div style="text-align:center; margin-top:30px;">
        <a href="${mailtoHref}" style="display:inline-block; background:#c9a84c; color:#1a1a1a; font-family:Georgia, 'Times New Roman', serif; font-size:13px; font-weight:bold; letter-spacing:1px; padding:13px 32px; border-radius:4px; text-decoration:none; text-transform:uppercase;">Răspunde</a>
      </div>`;

  return buildEmailShell(
    'MESAJ NOU DE PE SITE',
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%; border-collapse:collapse; margin:0 0 24px;">
      <tr>
        <td style="color:#8c8c8c; font-size:11px; letter-spacing:1px; text-transform:uppercase; padding:0 0 10px; border-bottom:1px solid #ece7dc; width:120px;">Nume / poreclă</td>
        <td style="color:#222222; font-size:15px; padding:0 0 10px; border-bottom:1px solid #ece7dc;">${safeName}</td>
      </tr>
      <tr>
        <td style="color:#8c8c8c; font-size:11px; letter-spacing:1px; text-transform:uppercase; padding:12px 0 0;">Email</td>
        <td style="padding:12px 0 0;">
          <a href="${mailtoHref}" style="color:#9a7b2f; font-size:15px; text-decoration:none;">${safeEmail}</a>
        </td>
      </tr>
    </table>

    <p style="color:#8c8c8c; font-size:11px; letter-spacing:1.5px; text-transform:uppercase; margin:0 0 10px;">Mesaj</p>
    <p style="color:#333333; font-size:15px; line-height:1.8; margin:0; white-space:pre-wrap;">${safeMessage}</p>

    ${replyActions}`
  );
}

function buildReplyHtml({ safeName, safeMessage }) {
  return buildEmailShell(
    'RĂSPUNS DE LA ARTORIA\'S KINGDOM',
    `<p style="color:#222222; font-size:16px; line-height:1.6; margin:0 0 16px;">Salut, ${safeName}!</p>
    <p style="color:#7a7a7a; font-size:14px; line-height:1.8; margin:0 0 26px;">Ți-am citit mesajul trimis prin formularul de contact iar răspunsul nostru îl găsești mai jos.</p>

    <div style="color:#333333; font-size:16px; line-height:1.85; margin:0; white-space:pre-wrap;">${safeMessage}</div>

    <p style="color:#7a7a7a; font-size:14px; line-height:1.8; margin:32px 0 0;">Dacă mai ai întrebări, poți răspunde direct la acest email sau ne poți scrie pe <a href="https://discord.gg/7bkkg9a5ee" style="color:#9a7b2f; text-decoration:underline;">Discord</a>.</p>`
  );
}

// 4. TOKEN PENTRU RĂSPUNS (fără bază de date)
// Tokenul conține doar emailul și numele, semnate cu un secret, și expiră
// după 30 de zile. Nimeni nu îl poate modifica fără secret.
function signReplyToken({ email, nume }) {
  if (!REPLY_SECRET) return '';
  const payload = Buffer.from(
    JSON.stringify({ e: email, n: nume, t: Date.now() })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', REPLY_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyReplyToken(token) {
  if (!REPLY_SECRET || typeof token !== 'string') return null;

  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;

  const expected = crypto
    .createHmac('sha256', REPLY_SECRET)
    .update(payload)
    .digest('base64url');

  const given = Buffer.from(sig);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) {
    return null;
  }

  let data;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!data || typeof data.e !== 'string' || !EMAIL_REGEX.test(data.e)) return null;
  if (typeof data.t !== 'number' || Date.now() - data.t > REPLY_TTL_MS) return null;

  return {
    email: data.e,
    nume: String(data.n || '').slice(0, 100),
  };
}

// 5. TRIMITERE EMAIL prin Resend
export async function sendContactEmail(data) {
  const toAddress = process.env.CONTACT_TO || 'contact@artorias-kingdom.com';
  const senderName = String(data.nume || '').trim() || 'Anonim';
  const safeName = escapeHtml(senderName);
  const safeEmail = escapeHtml(data.email);
  const safeMessage = escapeHtml(data.mesaj || '');
  const cleanSubject = senderName.replace(/[\r\n]+/g, ' ').slice(0, 80);

  // Codificăm adresa ca parametru de URL: niciun caracter din email
  // nu poate deveni un parametru adițional în mailto:.
  const mailtoHref = `mailto:${encodeURIComponent(data.email)}`;

  const token = signReplyToken({ email: data.email, nume: senderName });
  const replyUrl = token
    ? `${REPLY_BASE_URL}/admin/reply?token=${encodeURIComponent(token)}`
    : '';

  const html = buildNotificationHtml({
    safeName,
    safeEmail,
    mailtoHref,
    safeMessage,
    replyUrl,
  });

  const logo = await getLogoAttachment();

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: "Artoria's Kingdom <contact@artorias-kingdom.com>",
      to: toAddress,
      reply_to: data.email,
      subject: `Mesaj nou de pe Artoria's Kingdom: ${cleanSubject}`,
      html,
      ...(logo ? { attachments: [logo] } : {})
    })
  });

  if (!res.ok) {
    const err = await res.json().catch(() => null);
    console.error('❌ Resend Error:', err);
    return {
      ok: false,
      error: 'Eroare server email.',
      detail: err ? JSON.stringify(err).slice(0, 500) : `HTTP ${res.status}`,
    };
  }

  const info = await res.json().catch(() => ({}));
  console.log(`[email] notificare trimisă către ${toAddress} — id ${info.id || 'necunoscut'}`);

  // Log în canalul privat de staff. Nu blocăm și nu stricăm trimiterea
  // emailului dacă Discord nu răspunde.
  notifyContactMessage({
    nume: senderName,
    email: data.email,
    mesaj: data.mesaj,
    replyUrl,
    urgent: /^\s*[\[(]?\s*urgent\b/i.test(String(data.mesaj || '')),
  });

  return { ok: true };
}

export async function sendReplyEmail({ to, nume, mesaj }) {
  const safeName = escapeHtml(String(nume || '').trim() || 'Prieten drag');
  const safeMessage = escapeHtml(mesaj || '');

  const html = buildReplyHtml({ safeName, safeMessage });

  const logo = await getLogoAttachment();

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: "Artoria's Kingdom <contact@artorias-kingdom.com>",
      to,
      reply_to: process.env.CONTACT_TO || 'contact@artorias-kingdom.com',
      subject: "Răspuns de la Artoria's Kingdom",
      html,
      ...(logo ? { attachments: [logo] } : {})
    })
  });

  if (!res.ok) {
    const err = await res.json();
    console.error('❌ Resend Error:', err);
    return { ok: false, error: 'Eroare server email.' };
  }

  const info = await res.json().catch(() => ({}));
  console.log(`[email] răspuns trimis către ${to} — id ${info.id || 'necunoscut'}`);
  return { ok: true };
}

// 6. HANDLER PRINCIPAL
export async function handleContact(data) {

  // --- A. VALIDARE STRICTĂ (BACKEND) ---
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Date invalide.' };
  }

  // 1. Validare Nume / poreclă
  if (!data.nume || !String(data.nume).trim()) {
    return { ok: false, error: 'Te rugăm să introduci un nume sau o poreclă.' };
  }
  data.nume = String(data.nume).trim().slice(0, 100);

  // 2. Validare Email
  if (!data.email) {
    return { ok: false, error: 'Adresa de email lipsește.' };
  }

  data.email = String(data.email).trim().toLowerCase();

  if (data.email.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(data.email)) {
    return { ok: false, error: 'Adresă de email invalidă.' };
  }

  // 3. Validare Mesaj
  if (!data.mesaj || String(data.mesaj).trim().length < 5) {
    return { ok: false, error: 'Mesajul tău este prea scurt (min 5 caractere).' };
  }
  data.mesaj = String(data.mesaj).trim().slice(0, 10000);

  // Aceeași limită de 500 de cuvinte ca în browser (contact.js).
  if (data.mesaj.split(/\s+/).filter(Boolean).length > 500) {
    return { ok: false, error: 'Mesajul depășește limita de 500 de cuvinte.' };
  }

  // 4. Validare Consimțământ (nu ne bazăm doar pe bifa din browser)
  if (data.consent !== true) {
    return {
      ok: false,
      error: 'Te rugăm să fii de acord ca datele să fie folosite doar pentru a-ți răspunde.',
    };
  }

  // --- B/C/D. CONTOR + TRIMITERE, SUB O SINGURĂ "BLOCARE" ---
  // Rezervăm locul în contor înainte de trimitere și îl eliberăm dacă
  // emailul nu pleacă. Nimeni nu poate trece de limită trimițând mai
  // multe cereri în același timp.
  return withStoreLock(async () => {
    const now = Date.now();
    const store = await readStore();

    if (!store.resetAt || now > store.resetAt) {
      store.count = 0;
      store.resetAt = now + MS_DAY;
    }

    if ((store.count || 0) >= DAILY_LIMIT) {
      console.warn('⚠️ Limita zilnică atinsă.');
      notifyContactLimit({ limit: DAILY_LIMIT });
      return {
        ok: false,
        reason: 'limit',
        error: '⚠️ Limita zilnică de mesaje a fost atinsă. Te rugăm să ne scrii direct pe discord sau să încerci mâine.'
      };
    }

    // Rezervare înainte de trimitere.
    store.count = (store.count || 0) + 1;
    await writeStore(store);

    const sent = await sendContactEmail(data);
    if (!sent.ok) {
      // Emailul nu a plecat: dăm înapoi locul rezervat.
      store.count = Math.max(0, (store.count || 1) - 1);
      await writeStore(store);
      notifyEmailError({ error: sent.detail || sent.error || 'Eroare tehnică la trimitere.' });
      return { ok: false, error: sent.error || 'Eroare tehnică la trimitere.' };
    }

    return { ok: true };
  });
}
