import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, "data");
const STATS_PATH = path.join(DATA_DIR, "bot-stats.json");

// Dacă botul nu a mai trimis date de peste 10 minute, îl marcăm offline pe site.
const STALE_AFTER_MS = 10 * 60 * 1000;
const ALLOWED_STATUSES = new Set(["online", "idle", "dnd", "offline"]);

const DEFAULT_STATS = {
  botName: "Saber",
  botAvatar: "",
  botStatus: "offline",
  ping: null,
  uptimeSec: null,
  totalMembers: 0,
  onlineMembers: 0,
  activeYesterday: null,
  commandsCount: null,
  commandCatalog: { groups: [] },
  activeMonster: null,
  // Rezumatul zilnic al Regatului (teme generale, niciodată persoane/citate).
  dailySummary: null,
  // Evenimente Discord + oameni pe canale de voce, raportate de bot.
  liveEvents: { active: [], next: null, voiceCount: null, voiceChannels: null },
  newMembersToday: null,
  // Oglinda poll-ului nativ Discord (doar-citire; votul rămâne pe server).
  activePoll: null,
  // Poll-ul propriu Saber (votabil și de pe site; Saber îl controlează).
  saberPoll: null,
  updatedAt: 0,
};

function sanitizeInt(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function sanitizeAvatarUrl(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().slice(0, 300);
  if (!trimmed) return "";
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:") return "";
    return u.toString();
  } catch {
    return "";
  }
}

function sanitizeMonster(value) {
  if (!value || typeof value !== "object") return null;
  const name = String(value.name || "").trim().slice(0, 80);
  const hp = sanitizeInt(value.hp, null);
  const maxHp = sanitizeInt(value.maxHp, null);
  if (!name || hp === null || maxHp === null || maxHp <= 0) return null;
  return { name, hp: Math.min(hp, maxHp), maxHp };
}

// Catalogul de comenzi primit de la bot (pentru /comenzi-saber). Textele sunt
// deja publice, dar limităm dimensiunile ca un payload compromis să nu poată
// umfla fișierul sau pagina.
function sanitizeCommandList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value.slice(0, 80)) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "").trim().slice(0, 60);
    const usage = String(item.usage || "").trim().slice(0, 120);
    const description = String(item.description || "").trim().slice(0, 600);
    if (!name || !usage || !description) continue;
    const aliases = Array.isArray(item.aliases)
      ? item.aliases
          .map((a) => String(a || "").trim().slice(0, 40))
          .filter(Boolean)
          .slice(0, 8)
      : [];
    out.push({ name, usage, description, aliases });
  }
  return out;
}

function sanitizeCommandCatalog(value) {
  if (!value || typeof value !== "object" || !Array.isArray(value.groups)) {
    return { groups: [] };
  }
  const groups = [];
  for (const group of value.groups.slice(0, 12)) {
    if (!group || typeof group !== "object") continue;
    const id = String(group.id || "").trim().slice(0, 40);
    const title = String(group.title || "").trim().slice(0, 100);
    const description = String(group.description || "").trim().slice(0, 300);
    const commands = sanitizeCommandList(group.commands);
    if (!id || !title || !commands.length) continue;
    groups.push({
      id,
      title,
      description,
      staffOnly: Boolean(group.staffOnly),
      commands,
    });
  }
  return { groups };
}

function sanitizeDailySummary(value) {
  if (!value || typeof value !== "object") return null;
  const text = String(value.text || "").replace(/\s+/g, " ").trim().slice(0, 400);
  const date = String(value.date || "").trim().slice(0, 10);
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { text, date, quiet: Boolean(value.quiet) };
}

function sanitizeEvent(value) {
  if (!value || typeof value !== "object") return null;
  const name = String(value.name || "").replace(/\s+/g, " ").trim().slice(0, 120);
  const startsAt = sanitizeInt(value.startsAt, null);
  if (!name || startsAt === null) return null;
  return {
    id: String(value.id || "").trim().slice(0, 32),
    name,
    startsAt,
    endsAt: sanitizeInt(value.endsAt, null),
    location: String(value.location || "").replace(/\s+/g, " ").trim().slice(0, 120),
  };
}

function sanitizeLiveEvents(value) {
  const empty = { active: [], next: null, voiceCount: null, voiceChannels: null };
  if (!value || typeof value !== "object") return empty;
  const active = Array.isArray(value.active)
    ? value.active.map(sanitizeEvent).filter(Boolean).slice(0, 3)
    : [];
  return {
    active,
    next: sanitizeEvent(value.next),
    voiceCount: sanitizeInt(value.voiceCount, null),
    voiceChannels: sanitizeInt(value.voiceChannels, null),
  };
}

function sanitizePoll(value) {
  if (!value || typeof value !== 'object') return null;
  const question = String(value.question || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const expiresAt = sanitizeInt(value.expiresAt, null);
  if (!question || expiresAt === null || !Array.isArray(value.answers)) return null;
  const answers = [];
  for (const item of value.answers.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const text = String(item.text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!text) continue;
    answers.push({
      id: sanitizeInt(item.id, answers.length + 1),
      text,
      emoji: String(item.emoji || '').trim().slice(0, 16),
      votes: sanitizeInt(item.votes, 0) ?? 0,
    });
  }
  if (answers.length < 2) return null;
  const totalVotes = answers.reduce((sum, a) => sum + a.votes, 0);
  const ended = Boolean(value.ended) || expiresAt <= Date.now();
  let winnerText = '';
  if (ended && totalVotes > 0) {
    const max = Math.max(...answers.map((a) => a.votes));
    winnerText = answers.filter((a) => a.votes === max).map((a) => a.text).join(' / ').slice(0, 240);
  }
  return {
    id: String(value.id || '').trim().slice(0, 32),
    question,
    answers,
    totalVotes,
    expiresAt,
    ended,
    endedAt: sanitizeInt(value.endedAt, ended ? expiresAt : null),
    winnerText,
  };
}

// Poll-ul propriu Saber: ca oglinda nativă, plus imagine opțională per
// opțiune și separarea voturilor (Discord vs site). Voturile de pe site
// afișate aici sunt cele cunoscute de bot la sincronizare; serverul site-ului
// le îmbină cu voturile proaspete din stocarea lui (vezi saber-poll.js).
function sanitizeSaberPoll(value) {
  if (!value || typeof value !== 'object') return null;
  const question = String(value.question || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const expiresAt = sanitizeInt(value.expiresAt, null);
  const id = String(value.id || '').trim().slice(0, 64);
  if (!id || !question || expiresAt === null || !Array.isArray(value.answers)) return null;
  const answers = [];
  for (const item of value.answers.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const text = String(item.text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!text) continue;
    const discordVotes = sanitizeInt(item.discordVotes, 0) ?? 0;
    const siteVotes = sanitizeInt(item.siteVotes, 0) ?? 0;
    answers.push({
      id: sanitizeInt(item.id, answers.length + 1),
      text,
      image: sanitizeAvatarUrl(item.image),
      discordVotes,
      siteVotes,
      votes: discordVotes + siteVotes,
    });
  }
  if (answers.length < 2) return null;
  const discordTotal = answers.reduce((s, a) => s + a.discordVotes, 0);
  const siteTotal = answers.reduce((s, a) => s + a.siteVotes, 0);
  const totalVotes = discordTotal + siteTotal;
  const ended = Boolean(value.ended) || expiresAt <= Date.now();
  let winnerText = '';
  if (ended && totalVotes > 0) {
    const max = Math.max(...answers.map((a) => a.votes));
    winnerText = answers.filter((a) => a.votes === max).map((a) => a.text).join(' / ').slice(0, 240);
  }
  return {
    id,
    question,
    answers,
    totalVotes,
    discordTotal,
    siteTotal,
    expiresAt,
    ended,
    endedAt: sanitizeInt(value.endedAt, ended ? expiresAt : null),
    winnerText,
    source: 'saber',
  };
}

function normalizeStats(raw) {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_STATS };
  const status = String(raw.botStatus || "offline").toLowerCase();
  return {
    botName: String(raw.botName || "Saber").trim().slice(0, 64) || "Saber",
    botAvatar: sanitizeAvatarUrl(raw.botAvatar),
    botStatus: ALLOWED_STATUSES.has(status) ? status : "offline",
    ping: sanitizeInt(raw.ping, null),
    uptimeSec: sanitizeInt(raw.uptimeSec, null),
    totalMembers: sanitizeInt(raw.totalMembers, 0) ?? 0,
    onlineMembers: sanitizeInt(raw.onlineMembers, 0) ?? 0,
    activeYesterday: sanitizeInt(raw.activeYesterday, null),
    commandsCount: sanitizeInt(raw.commandsCount, null),
    commandCatalog: sanitizeCommandCatalog(raw.commandCatalog),
    activeMonster: sanitizeMonster(raw.activeMonster),
    dailySummary: sanitizeDailySummary(raw.dailySummary),
    liveEvents: sanitizeLiveEvents(raw.liveEvents),
    newMembersToday: sanitizeInt(raw.newMembersToday, null),
    activePoll: sanitizePoll(raw.activePoll),
    saberPoll: sanitizeSaberPoll(raw.saberPoll),
    updatedAt: sanitizeInt(raw.updatedAt, 0) ?? 0,
  };
}

function loadInitialStats() {
  try {
    const txt = fs.readFileSync(STATS_PATH, "utf8");
    return normalizeStats(JSON.parse(txt));
  } catch {
    return { ...DEFAULT_STATS };
  }
}

let currentStats = loadInitialStats();
let writeQueue = Promise.resolve();

function persistStats(snapshot) {
  writeQueue = writeQueue
    .then(async () => {
      await fsp.mkdir(DATA_DIR, { recursive: true });
      await fsp.writeFile(STATS_PATH, JSON.stringify(snapshot, null, 2), "utf8");
    })
    .catch((err) => {
      console.error("[bot-stats] Eroare la salvare:", err.message);
    });
  return writeQueue;
}

/**
 * Verifică cheia secretă din header-ul `x-api-key` în timp constant.
 */
export function verifyBotApiKey(req) {
  const expected = String(process.env.SITE_API_SECRET || "");
  if (!expected) return { ok: false, reason: "unconfigured" };

  const provided = typeof req.headers["x-api-key"] === "string"
    ? req.headers["x-api-key"]
    : "";
  if (!provided) return { ok: false, reason: "unauthorized" };

  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: "unauthorized" };
  }
  return { ok: true };
}

/**
 * Actualizează și salvează pe disc statisticile trimise de bot.
 */
export async function updateBotStats(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "Payload JSON invalid." };
  }

  const next = normalizeStats({
    ...payload,
    // Un bot mai vechi (fără catalog) nu trebuie să șteargă catalogul deja
    // primit. Păstrăm ultima versiune până când noul bot trimite una nouă.
    commandCatalog: payload.commandCatalog === undefined
      ? currentStats.commandCatalog
      : payload.commandCatalog,
    // La fel pentru rezumat: un bot vechi nu trebuie să șteargă rezumatul zilei.
    dailySummary: payload.dailySummary === undefined
      ? currentStats.dailySummary
      : payload.dailySummary,
    // La fel pentru poll: un bot vechi, fără oglindă, nu șterge poll-ul curent.
    activePoll: payload.activePoll === undefined
      ? currentStats.activePoll
      : payload.activePoll,
    saberPoll: payload.saberPoll === undefined
      ? currentStats.saberPoll
      : payload.saberPoll,
    updatedAt: Date.now(),
  });

  currentStats = next;
  await persistStats(next);
  return { ok: true, updatedAt: next.updatedAt };
}

/**
 * Returnează datele publice sigure pentru EJS și `GET /api/bot-stats`.
 */
export function getPublicBotStats() {
  const now = Date.now();
  const hasData = currentStats.updatedAt > 0 && currentStats.totalMembers > 0;
  const isFresh = currentStats.updatedAt > 0 && now - currentStats.updatedAt <= STALE_AFTER_MS;

  return {
    available: hasData,
    isFresh,
    botName: currentStats.botName,
    botAvatar: currentStats.botAvatar,
    botStatus: isFresh ? currentStats.botStatus : "offline",
    ping: isFresh ? currentStats.ping : null,
    uptimeSec: isFresh ? currentStats.uptimeSec : null,
    totalMembers: currentStats.totalMembers,
    onlineMembers: currentStats.onlineMembers,
    activeYesterday: currentStats.activeYesterday,
    commandsCount: currentStats.commandsCount,
    commandCatalog: currentStats.commandCatalog,
    activeMonster: isFresh ? currentStats.activeMonster : null,
    // Rezumatul rămâne vizibil și dacă botul tace câteva ore (e al zilei),
    // dar evenimentele/vocea/membrii noi sunt date „live": doar cât sunt proaspete.
    dailySummary: currentStats.dailySummary,
    liveEvents: isFresh
      ? currentStats.liveEvents
      : { active: [], next: null, voiceCount: null, voiceChannels: null },
    newMembersToday: isFresh ? currentStats.newMembersToday : null,
    // Poll-ul e dată live (voturi/procente): doar cât botul e proaspăt,
    // altfel am afișa voturi înghețate ca și cum ar fi curente.
    activePoll: isFresh ? sanitizePoll(currentStats.activePoll) : null,
    saberPoll: isFresh ? sanitizeSaberPoll(currentStats.saberPoll) : null,
    updatedAt: currentStats.updatedAt,
  };
}
