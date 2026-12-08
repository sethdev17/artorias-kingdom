// Notificări către canalul privat de staff prin webhook Discord.
//
// IMPORTANT: webhook-ul este unidirecțional (site -> Discord). El doar
// primește mesaje prin HTTP POST; nu poate citi mesaje și nu poate primi
// evenimente din Discord. Comunicarea bot <-> site rămâne pe HTTP:
//   bot  -> site : POST /api/bot-stats
//   site -> bot  : GET  /api/ai-knowledge (botul o citește)
//
// Modulul e „fire-and-forget”: formularul de contact nu așteaptă Discord.
// Dacă webhook-ul lipsește sau pică, doar apare un log local, iar site-ul
// funcționează normal.

const REQUEST_TIMEOUT_MS = 5000;
const MAX_QUEUE = 25;
const LIMIT_LOG_COOLDOWN_MS = 15 * 60 * 1000;
const EMAIL_ERROR_COOLDOWN_MS = 5 * 60 * 1000;
const OFFLINE_COOLDOWN_MS = 30 * 60 * 1000;
const TRANSPORT_ERROR_COOLDOWN_MS = 5 * 60 * 1000;

const OWNER_ID = String(
  process.env.DISCORD_SITE_LOGS_OWNER_ID || '602431963688730624'
).trim();
const URGENT_ROLE_ID = String(
  process.env.DISCORD_SITE_LOGS_URGENT_ROLE_ID || '1286430532502032424'
).trim();

const COLORS = {
  gold: 0xc9a84c,
  red: 0xed4245,
  orange: 0xfaa61a,
  green: 0x3ba55d,
  blue: 0x0088b3,
};

let queue = [];
let draining = false;
let lastLimitAt = 0;
let lastEmailErrorAt = 0;
let lastOfflineAt = 0;
let lastTransportErrorAt = 0;
let disabledLogged = false;

function webhookUrl() {
  return String(process.env.DISCORD_SITE_LOGS_WEBHOOK_URL || '').trim();
}

export function isSiteLogEnabled() {
  const raw = webhookUrl();
  if (!raw) return false;

  try {
    const url = new URL(raw);
    const hostOk = /(^|\.)discord(app)?\.com$/i.test(url.hostname);
    return url.protocol === 'https:' && hostOk && url.pathname.startsWith('/api/webhooks/');
  } catch {
    return false;
  }
}

function logDisabledOnce() {
  if (disabledLogged) return;
  disabledLogged = true;
  console.log('[site-log] Notificările Discord sunt dezactivate (lipsește sau e invalid DISCORD_SITE_LOGS_WEBHOOK_URL).');
}

function truncate(value, max) {
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (!text) return '—';
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function truncateMultiline(value, max) {
  const text = String(value == null ? '' : value)
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return '—';
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function field(name, value, inline = false) {
  return {
    name: truncate(name, 100),
    value: truncate(value, 1024),
    inline,
  };
}

function buildPayload({
  title,
  description = '',
  color = COLORS.gold,
  fields = [],
  content = '',
  mentionUsers = [],
  mentionRoles = [],
}) {
  const embed = {
    title: truncate(title, 256),
    color,
    timestamp: new Date().toISOString(),
    footer: { text: "Artoria's Kingdom · site logs" },
  };

  if (description) embed.description = truncate(description, 4096);
  if (fields.length) embed.fields = fields.slice(0, 25);

  const payload = {
    username: 'AK Site Logs',
    allowed_mentions: { parse: [] },
    embeds: [embed],
  };

  if (content) {
    payload.content = content;
    payload.allowed_mentions = {
      parse: [],
      users: mentionUsers.filter(Boolean),
      roles: mentionRoles.filter(Boolean),
    };
  }

  return payload;
}

async function post(payload, attempt = 0) {
  const res = await fetch(webhookUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (res.ok) return true;

  if (res.status === 429 && attempt === 0) {
    const data = await res.json().catch(() => ({}));
    const retryAfterSec = Number(data.retry_after);
    const waitMs = Number.isFinite(retryAfterSec)
      ? Math.min(5000, Math.max(500, Math.round(retryAfterSec * 1000)))
      : 1000;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return post(payload, attempt + 1);
  }

  const body = await res.text().catch(() => '');
  throw new Error(`HTTP ${res.status}${body ? `: ${body.slice(0, 180)}` : ''}`);
}

async function drain() {
  if (draining || !isSiteLogEnabled()) return;
  draining = true;

  while (queue.length) {
    const payload = queue.shift();
    try {
      await post(payload);
      console.log(`[site-log] Trimis în Discord: ${payload.embeds?.[0]?.title || 'notificare'}`);
    } catch (err) {
      const now = Date.now();
      if (now - lastTransportErrorAt > TRANSPORT_ERROR_COOLDOWN_MS) {
        lastTransportErrorAt = now;
        console.error('[site-log] Nu pot trimite notificarea:', err.message);
      }
    }
  }

  draining = false;
}

function enqueue(payload) {
  if (!payload) return;
  if (!webhookUrl()) {
    logDisabledOnce();
    return;
  }
  if (!isSiteLogEnabled()) {
    logDisabledOnce();
    return;
  }

  queue.push(payload);
  if (queue.length > MAX_QUEUE) queue.shift();
  drain().catch(() => {});
}

export function notifyContactMessage({ nume, email, mesaj, replyUrl, urgent }) {
  const isUrgent = Boolean(urgent);
  const fields = [
    field('Nume / poreclă', nume || 'Anonim', true),
    field('Email', email || '—', true),
    field('Prioritate', isUrgent ? '🚨 URGENT' : 'Normal', true),
    { name: 'Mesaj', value: truncateMultiline(mesaj, 1000), inline: false },
  ];

  if (replyUrl) {
    fields.push({
      name: 'Răspunde rapid',
      value: `[Deschide pagina de răspuns](${replyUrl})`,
      inline: false,
    });
  }

  enqueue(
    buildPayload({
      title: isUrgent ? '🚨 Mesaj URGENT de pe site' : '📩 Mesaj nou de pe site',
      description: isUrgent
        ? 'Un mesaj marcat URGENT a fost trimis prin formularul de contact.'
        : 'A intrat un mesaj nou prin formularul de contact.',
      color: isUrgent ? COLORS.red : COLORS.gold,
      fields,
      content: isUrgent && URGENT_ROLE_ID ? `<@&${URGENT_ROLE_ID}>` : '',
      mentionRoles: isUrgent && URGENT_ROLE_ID ? [URGENT_ROLE_ID] : [],
    })
  );
}

export function notifyContactLimit({ limit }) {
  const now = Date.now();
  if (now - lastLimitAt < LIMIT_LOG_COOLDOWN_MS) return;
  lastLimitAt = now;

  enqueue(
    buildPayload({
      title: '⚠️ Limita zilnică de contact a fost atinsă',
      description:
        'Formularul de contact a ajuns la limita zilnică. Mesajele noi primesc 429 până la resetarea contorului.',
      color: COLORS.orange,
      fields: [field('Limită', `${limit} mesaje / 24h`, true)],
    })
  );
}

export function notifyEmailError({ error }) {
  const now = Date.now();
  if (now - lastEmailErrorAt < EMAIL_ERROR_COOLDOWN_MS) return;
  lastEmailErrorAt = now;

  enqueue(
    buildPayload({
      title: '❌ Eroare la trimiterea emailului de contact',
      description:
        'Un mesaj din formular NU a ajuns pe email. Verifică Resend și logurile site-ului.',
      color: COLORS.red,
      fields: [field('Eroare', error || 'Eroare necunoscută')],
    })
  );
}

export function notifyBotOffline({ botName, lastSeenAt, totalMembers }) {
  const now = Date.now();
  if (now - lastOfflineAt < OFFLINE_COOLDOWN_MS) return;
  lastOfflineAt = now;

  const lastSeen = Number(lastSeenAt) > 0
    ? `<t:${Math.floor(Number(lastSeenAt) / 1000)}:R>`
    : 'necunoscut';

  enqueue(
    buildPayload({
      title: `🔴 ${botName || 'Saber'} nu mai trimite date către site`,
      description:
        'Site-ul nu a mai primit statistici de la bot de peste 10 minute. Botul poate fi oprit, blocat sau deconectat de la Discord — datele afișate pe site pot fi vechi până la următoarea sincronizare.',
      color: COLORS.red,
      fields: [
        field('Ultima sincronizare', lastSeen, true),
        field('Membri pe server', totalMembers ?? '—', true),
        field('Ce faci', 'Verifică botul pe Render sau local și repornește-l dacă e oprit.', false),
      ],
      content: OWNER_ID ? `<@${OWNER_ID}>` : '',
      mentionUsers: OWNER_ID ? [OWNER_ID] : [],
    })
  );
}

export function notifyBotOnline({ botName, uptimeSec }) {
  lastOfflineAt = 0;

  const uptime = Number.isFinite(Number(uptimeSec)) && Number(uptimeSec) > 0
    ? `${Math.floor(Number(uptimeSec) / 60)} min`
    : '—';

  enqueue(
    buildPayload({
      title: `🟢 ${botName || 'Saber'} a revenit online`,
      description: 'Botul a reluat sincronizarea statisticilor cu site-ul.',
      color: COLORS.green,
      fields: [field('Uptime', uptime, true)],
    })
  );
}

export function notifySiteTest({ mention = false } = {}) {
  enqueue(
    buildPayload({
      title: '🧪 Test notificări site',
      description: 'Dacă vezi acest mesaj, webhook-ul funcționează.',
      color: COLORS.blue,
      fields: [field('Sursă', 'artorias-kingdom.com', true)],
      content: mention && OWNER_ID ? `<@${OWNER_ID}>` : '',
      mentionUsers: mention && OWNER_ID ? [OWNER_ID] : [],
    })
  );
}

/**
 * Rezumat zilnic trimis la 23:59 (ora României). Combină datele de analytics
 * cu statisticile botului și starea site-ului.
 */
export async function notifyDailySummary({
  dateKey,
  analytics,
  botStats,
  maintenanceSec,
  uptimeSec,
  contactCount,
  isTest = false,
  immediate = false,
}) {
  if (!analytics) {
    return { ok: false, error: 'Nu există date analytics pentru această zi.' };
  }

  const views = Number(analytics.views) || 0;
  const uniqueVisitors = Number(analytics.uniqueVisitors) || 0;
  const health = analytics.health || {};
  const events = Array.isArray(analytics.events) ? analytics.events : [];

  const eventCount = (name) => {
    const found = events.find((item) => item && item.name === name);
    return found ? Number(found.count) || 0 : 0;
  };
  const percent = (part, total) => (total > 0 ? Math.round((Number(part) || 0) / total * 100) : 0);
  const top = (list, limit) => (Array.isArray(list) ? list.slice(0, limit) : []);

  const hours = Object.entries(analytics.hours || {})
    .map(([hour, count]) => ({ hour, count: Number(count) || 0 }))
    .sort((a, b) => b.count - a.count);
  const peakHour = hours[0];
  const peakHourLabel = peakHour
    ? `${String(peakHour.hour).padStart(2, '0')}:00–${String(peakHour.hour).padStart(2, '0')}:59 (${peakHour.count})`
    : '—';

  const fields = [];

  const pages = top(analytics.pages, 5);
  fields.push({
    name: '🌐 Trafic & pagini',
    value: [
      `**Accesări reale:** ${views}`,
      `**Vizitatori unici (~aprox):** ${uniqueVisitors}`,
      `**Oră de vârf:** ${peakHourLabel}`,
      pages.length
        ? `**Pagini:** ${pages.map((page) => `\`${page.name}\` (${page.count})`).join(', ')}`
        : '',
    ].filter(Boolean).join('\n'),
    inline: false,
  });

  const langLines = top(analytics.languages, 5)
    .map((lang) => `${lang.name}: ${percent(lang.count, views)}% (${lang.count})`);
  fields.push({
    name: `🗣️ Origine & limbă (${analytics.romanianPercent || 0}% limba română)`,
    value: langLines.length ? langLines.join('\n') : 'Nicio înregistrare',
    inline: true,
  });

  const refLines = top(analytics.referrers, 4)
    .map((ref) => `${ref.name}: ${percent(ref.count, views)}% (${ref.count})`);
  fields.push({
    name: '🔗 De unde au venit',
    value: refLines.length ? refLines.join('\n') : 'Direct / bookmark',
    inline: true,
  });

  fields.push({
    name: '🖱️ Interacțiuni pe site',
    value: [
      `**Click invitație Discord:** ${eventCount('discord_invite_click')}`,
      `**Click Comenzi Saber:** ${eventCount('commands_page_click')}`,
      `**Click social (IG/TikTok):** ${eventCount('social_click')}`,
      `**Schimbări limbă:** ${eventCount('language_switch')}`,
      `**Mesaje contact:** ${Number(contactCount) || 0}`,
      `**Click DM Discord:** ${eventCount('discord_dm_click')}`,
    ].join('\n'),
    inline: false,
  });

  if (botStats && botStats.available) {
    const totalSamples = Number(health.botTotalSamples) || 0;
    const onlineSamples = Number(health.botOnlineSamples) || 0;
    const syncPercent = totalSamples > 0 ? Math.round((onlineSamples / totalSamples) * 100) : 0;
    const outages = Number(health.botOutages) || 0;
    const status = botStats.isFresh
      ? (botStats.botStatus === 'online' ? '🟢 Online' : `🟡 ${botStats.botStatus}`)
      : '🔴 Fără date';
    const pingAvg = Number.isFinite(Number(health.pingAvg)) ? `${health.pingAvg} ms` : '—';
    const pingMax = Number.isFinite(Number(health.pingMax)) && Number(health.pingMax) > 0
      ? `${health.pingMax} ms`
      : '—';

    fields.push({
      name: '🤖 Saber (toată ziua)',
      value: [
        `**Status acum:** ${status}`,
        `**Membri acum:** ${botStats.onlineMembers} online / ${botStats.totalMembers} total`,
        `**Vârf online azi:** ${Number(health.peakOnlineMembers) || 0} membri`,
        `**Sync bot azi:** ${syncPercent}% (${outages} căderi)`,
        `**Ping mediu / max:** ${pingAvg} / ${pingMax}`,
        `**Activi ieri pe server:** ${botStats.activeYesterday ?? '—'}`,
      ].join('\n'),
      inline: true,
    });
  }

  const maintenanceMinutes = Math.round((Number(maintenanceSec) || 0) / 60);
  const monitoredMinutes = Number(health.uptimeMinutes) || 0;
  const errorCount = events
    .filter((item) => item && /^error_(404|429|500)$/.test(item.name))
    .reduce((sum, item) => sum + (Number(item.count) || 0), 0);
  const uptimeHours = Math.floor((Number(uptimeSec) || 0) / 3600);
  const uptimeMinutes = Math.floor(((Number(uptimeSec) || 0) % 3600) / 60);

  fields.push({
    name: '🛠️ Stare site (toată ziua)',
    value: [
      `**Uptime proces:** ${uptimeHours}h ${uptimeMinutes}m`,
      `**Monitorizat azi:** ${monitoredMinutes} min`,
      `**Mentenanță azi:** ${maintenanceMinutes} min${maintenanceMinutes === 0 ? ' (normal)' : ''}`,
      `**Erori / blocaje:** ${errorCount} (${errorCount === 0 ? 'curat' : 'verifică logurile'})`,
    ].join('\n'),
    inline: false,
  });

  const payload = buildPayload({
    title: `${isTest ? '🧪 [TEST] ' : ''}Rezumat zilnic — ${dateKey || 'astăzi'}`,
    description: isTest
      ? `Test manual cu datele strânse până acum: ${views} accesări reale, ${uniqueVisitors} vizitatori unici.`
      : (views > 0
        ? `${views} accesări de pagini, ${uniqueVisitors} vizitatori unici.`
        : 'Nu au fost înregistrate vizite astăzi.'),
    color: COLORS.blue,
    fields: fields.slice(0, 25),
    content: !isTest && OWNER_ID ? `<@${OWNER_ID}>` : '',
    mentionUsers: !isTest && OWNER_ID ? [OWNER_ID] : [],
  });

  if (immediate) {
    if (!isSiteLogEnabled()) {
      return { ok: false, error: 'Webhook-ul Discord nu este configurat (DISCORD_SITE_LOGS_WEBHOOK_URL).' };
    }
    try {
      await post(payload);
      return { ok: true, sent: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  enqueue(payload);
  return { ok: true, queued: true };
}
