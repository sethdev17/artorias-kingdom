// Analytics minimalist, fără cookie-uri, fără servicii externe.
// Stochează doar agregări pe zi: vizualizări, limbă, referrer, pagini,
// evenimente publice și starea de sănătate a site-ului/botului.
// IP-urile sunt hash-uite (SHA-256 + salt zilnic) — nu stocăm adrese reale.
//
// Fișierul se rotește automat: păstrăm doar ultimele 7 zile.

import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const STORE_PATH = path.join(DATA_DIR, "analytics.json");
const MAX_DAYS = 7;
const FLUSH_INTERVAL_MS = 15 * 1000; // scriem pe disc la fiecare 15 secunde

// --- Helperi ---

export function getDateKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTodayKey() {
  return getDateKey(new Date());
}

function ipHash(ip, dateKey) {
  if (!ip) return "";
  // Păstrăm primele 3 octeți (ex: 192.168.1.xxx) + hash simplu
  const parts = ip.replace(/^::ffff:/, "").split(".");
  const anonymized = parts.length === 4
    ? `${parts[0]}.${parts[1]}.${parts[2]}.0`
    : ip;
  return crypto
    .createHash("sha256")
    .update(`${anonymized}::${dateKey}`)
    .digest("hex")
    .slice(0, 16);
}

function detectLanguage(acceptLanguage) {
  if (!acceptLanguage) return "necunoscută";
  const langs = acceptLanguage
    .split(",")
    .map((part) => {
      const [lang] = part.trim().split(";")[0].split("-");
      return lang ? lang.toLowerCase() : "";
    })
    .filter(Boolean);

  if (!langs.length) return "necunoscută";

  const primary = langs[0];
  const map = {
    ro: "Română",
    en: "Engleză",
    fr: "Franceză",
    de: "Germană",
    it: "Italiană",
    es: "Spaniolă",
    ru: "Rusă",
    hu: "Maghiară",
    bg: "Bulgară",
    uk: "Ucraineană",
  };

  return map[primary] || `Alta (${primary.toUpperCase()})`;
}

function categorizeReferrer(ref) {
  if (!ref || ref === "-" || ref.trim() === "") return "Direct / bookmark";
  try {
    const url = new URL(ref);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();

    if (host.includes("discord")) return "Discord";
    if (host.includes("instagram") || host.includes("tiktok") || host.includes("facebook") || host.includes("x.com") || host.includes("twitter")) return "Rețele sociale";
    if (host.includes("google") || host.includes("bing") || host.includes("yahoo") || host.includes("duckduckgo") || host.includes("ecosia")) return "Motor de căutare";
    if (host === "artorias-kingdom.com" || host === "artorias-kingdom.onrender.com" || host === "localhost") return "Intern";
    return `Extern (${host})`;
  } catch {
    return "Direct / bookmark";
  }
}

// --- Stocare ---

let store = null;
let dirty = false;
let flushTimer = null;

function defaultHealth() {
  return {
    uptimeMinutes: 0,
    maintenanceSoftMinutes: 0,
    maintenanceHardMinutes: 0,
    botTotalSamples: 0,
    botOnlineSamples: 0,
    botOutages: 0,
    peakOnlineMembers: 0,
    pingSum: 0,
    pingCount: 0,
    pingMax: 0,
  };
}

function loadStore() {
  try {
    const raw = fs.readFileSync(STORE_PATH, "utf8");
    store = JSON.parse(raw);
    if (typeof store !== "object" || Array.isArray(store)) store = {};
  } catch {
    store = {};
  }

  // Curățăm zilele mai vechi de MAX_DAYS
  const keys = Object.keys(store).sort();
  if (keys.length > MAX_DAYS) {
    const toRemove = keys.slice(0, keys.length - MAX_DAYS);
    for (const key of toRemove) delete store[key];
  }

  return store;
}

function getDayStore(dateKey) {
  if (!store) loadStore();
  if (!store[dateKey]) {
    store[dateKey] = {
      views: 0,
      botHits: 0,
      translatedViews: 0,
      uniqueIPs: [], // hash-uri, maxim 2000
      languages: {},
      countries: {},
      referrers: {},
      pages: {},
      hours: {},
      events: {},
      health: defaultHealth(),
      summarySentAt: 0,
      lastUpdated: Date.now(),
    };
  }
  const day = store[dateKey];
  // Compatibilitate cu fișiere mai vechi (lipsesc câmpuri noi).
  if (!day.health) day.health = defaultHealth();
  if (!day.events) day.events = {};
  if (!day.hours) day.hours = {};
  if (!day.countries) day.countries = {};
  if (typeof day.botHits !== "number") day.botHits = 0;
  if (typeof day.translatedViews !== "number") day.translatedViews = 0;
  if (typeof day.summarySentAt !== "number") day.summarySentAt = 0;
  return day;
}

async function flushStore() {
  if (!dirty || !store) return;
  dirty = false;

  try {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    await fsp.writeFile(STORE_PATH, JSON.stringify(store, null, 2), "utf8");
  } catch (err) {
    console.error("[Analytics] Eroare la salvare:", err.message);
  }
}

function scheduleFlush() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushStore().catch(() => {});
  }, FLUSH_INTERVAL_MS);
}

// --- API publică ---

/**
 * Înregistrează o vizită pe o pagină.
 * Se apelează din middleware-ul Express pentru fiecare pagină EJS servită.
 * `translated` = true când URL-ul a avut prefix /en/ sau /ro/.
 */
export function recordPageView(req, { translated = false, pagePath = "", referrer = "" } = {}) {
  const dateKey = getDateKey();
  const day = getDayStore(dateKey);

  day.views += 1;
  if (translated) day.translatedViews += 1;
  day.lastUpdated = Date.now();

  // Vizitator unic (hash IP + dată)
  const ip = req.ip || req.socket?.remoteAddress || req.connection?.remoteAddress || "";
  const hashed = ipHash(ip, dateKey);
  if (hashed && day.uniqueIPs.length < 2000) {
    if (!day.uniqueIPs.includes(hashed)) {
      day.uniqueIPs.push(hashed);
    }
  }

  // Limbă browser
  const lang = detectLanguage(req.headers["accept-language"]);
  day.languages[lang] = (day.languages[lang] || 0) + 1;

  // Referrer (în modul split Cloudflare -> Render, browserul trimite document.referrer)
  const ref = referrer || req.headers.referer || req.headers.referrer || "";
  const category = categorizeReferrer(ref);
  day.referrers[category] = (day.referrers[category] || 0) + 1;

  // Pagină
  const allowedPages = new Set(["/", "/contact", "/comenzi-saber", "/termeni"]);
  const rawPage = String(pagePath || req.path || "/").split("?")[0].replace(/\/+$/, "") || "/";
  const page = allowedPages.has(rawPage) ? rawPage : (pagePath ? "Altă pagină" : rawPage);
  day.pages[page] = (day.pages[page] || 0) + 1;

  // Ora locală a serverului (pentru graficul pe ore)
  const hour = String(new Date().getHours()).padStart(2, "0");
  day.hours[hour] = (day.hours[hour] || 0) + 1;

  dirty = true;
  scheduleFlush();
}

/**
 * Înregistrează o interacțiune publică (click pe invitație, social etc.).
 * Numele evenimentului vine din site-events.js și este limitat ca lungime.
 */
export function recordSiteEvent(name) {
  const clean = String(name || "").trim().slice(0, 48);
  if (!clean) return;
  const day = getDayStore(getDateKey());
  day.events[clean] = (day.events[clean] || 0) + 1;
  day.lastUpdated = Date.now();
  dirty = true;
  scheduleFlush();
}

/**
 * Marchează o sincronizare primită de la bot.
 */
export function recordBotHit() {
  const day = getDayStore(getDateKey());
  day.botHits += 1;
  day.lastUpdated = Date.now();
  dirty = true;
  scheduleFlush();
}

/**
 * Înregistrează o cădere a botului (detectată de bot-health.js).
 */
export function recordBotOutageEvent() {
  const day = getDayStore(getDateKey());
  day.health.botOutages += 1;
  day.lastUpdated = Date.now();
  dirty = true;
  scheduleFlush();
}

/**
 * Eșantion de sănătate, o dată pe minut: uptime, mentenanță, stare bot.
 * Se apelează din server la fiecare minut.
 */
export function recordHealthSample({ botStats, maintenance } = {}) {
  const day = getDayStore(getDateKey());
  const h = day.health;

  h.uptimeMinutes += 1;
  if (maintenance?.soft) h.maintenanceSoftMinutes += 1;
  if (maintenance?.hard) h.maintenanceHardMinutes += 1;

  if (botStats && botStats.available) {
    h.botTotalSamples += 1;
    if (botStats.isFresh) h.botOnlineSamples += 1;
    const online = Number(botStats.onlineMembers) || 0;
    if (online > h.peakOnlineMembers) h.peakOnlineMembers = online;
    const ping = Number(botStats.ping);
    if (Number.isFinite(ping) && ping >= 0) {
      h.pingSum += ping;
      h.pingCount += 1;
      if (ping > h.pingMax) h.pingMax = ping;
    }
  }

  day.lastUpdated = Date.now();
  dirty = true;
  scheduleFlush();
}

/**
 * Returnează datele agregate pentru o zi. Format compatibil cu site-log.js:
 *   { dateKey, views, uniqueVisitors, languages, referrers, pages, topPage,
 *     topReferrer, romanianPercent, events, hours, health, ... }
 */
export function getDailyReport(dateKey) {
  if (!store) loadStore();
  const day = store?.[dateKey];
  if (!day) return null;

  const totalViews = day.views || 0;
  const uniqueVisitors = day.uniqueIPs?.length || 0;

  const languages = Object.entries(day.languages || {})
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const referrers = Object.entries(day.referrers || {})
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const pages = Object.entries(day.pages || {})
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const events = Object.entries(day.events || {})
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const romanianCount = day.languages?.["Română"] || 0;
  const romanianPercent = totalViews > 0
    ? Math.round((romanianCount / totalViews) * 100)
    : 0;

  const health = day.health || defaultHealth();
  const pingAvg = health.pingCount > 0 ? Math.round(health.pingSum / health.pingCount) : null;

  return {
    dateKey,
    views: totalViews,
    uniqueVisitors,
    botHits: day.botHits || 0,
    translatedViews: day.translatedViews || 0,
    languages: languages.slice(0, 8),
    referrers: referrers.slice(0, 8),
    pages: pages.slice(0, 10),
    events,
    hours: day.hours || {},
    topPage: pages[0] || null,
    topReferrer: referrers[0] || null,
    romanianPercent,
    health: { ...health, pingAvg },
    summarySentAt: day.summarySentAt || 0,
    lastUpdated: day.lastUpdated || 0,
  };
}

/**
 * Marchează că rezumatul zilei a fost trimis (ca să nu-l trimitem de două ori).
 */
export function markSummarySent(dateKey) {
  if (!store) loadStore();
  const day = store?.[dateKey];
  if (!day) return;
  day.summarySentAt = Date.now();
  dirty = true;
  scheduleFlush();
}

/**
 * Șterge datele pentru o zi (după ce au fost trimise).
 */
export function clearDay(dateKey) {
  if (store?.[dateKey]) {
    delete store[dateKey];
    dirty = true;
    scheduleFlush();
  }
}

/**
 * Forțează scrierea pe disc.
 */
export async function flush() {
  await flushStore();
}

// Inițializare
loadStore();
