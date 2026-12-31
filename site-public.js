// ============================================================
// DATE PUBLICE ALE SITE-ULUI — editează aici.
// Footer-ul, anunțul de noutăți și endpoint-ul /api/ai-knowledge
// citesc din acest fișier, ca să nu se desincronizeze.
// Nu pune secrete, inbox-ul real (CONTACT_TO) sau rute de admin.
// ============================================================

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAINTENANCE_FILE = path.join(__dirname, "data", "maintenance.json");
const MAINTENANCE_CACHE_MS = 1000;

const DEFAULT_SITE_URL = "https://artorias-kingdom.com";

export const NOTICE = {
  // Schimbă versiunea când vrei ca anunțul să reapară pentru toată lumea.
  version: "2026-12-08",

  eyebrow: "Update",
  title: "Un nou look de sărbători",

  // Fiecare linie devine un paragraf. Scri aici ce vrei.
  lines: [
    "Odată cu venirea sărbătorilor de iarnă am decis să ne împodobim și noi pentru prima dată site-ul cu o atmosferă de Crăciun. Nu-i mare lucru dar sperăm că vă place!",
    "Sărbători fericite tuturor!",
  ],

  okLabel: "Am citit, mulțumesc",

  // Opțional: lasă linkHref gol dacă nu vrei link secundar.
  linkLabel: "",
  linkHref: "",
};

export const BRAND_DESCRIPTION =
  "Artoria's Kingdom este o comunitate pentru fanii anime și oamenii cu aceleași gusturi și același vibe. Regulile sunt clare și pentru toată lumea. Această comunitate este un loc unde fiecare se simte bine, fără prejudecăți.";

export const SOCIAL_LINKS = [
  { label: "Instagram", url: "https://www.instagram.com/artroiaskingdom.ro/" },
  { label: "TikTok", url: "https://www.tiktok.com/@artorias.kingdom24" },
];

export const NAV_LINKS = [
  { label: "Acasă", href: "/" },
  { label: "Introducere", href: "/#introducere" },
  { label: "Ce găsești la noi", href: "/#sectiune-server" },
  { label: "De ce am creat serverul", href: "/#sectiune-scop" },
  { label: "Comenzi Saber", href: "/comenzi-saber" },
  { label: "Contact", href: "/contact" },
  { label: "Reguli și confidențialitate", href: "/termeni" },
];

// Adresa pe care o vede lumea (expeditorul emailurilor). Inbox-ul real
// rămâne în CONTACT_TO și nu pleacă către bot.
export const PUBLIC_CONTACT_EMAIL = "contact@artorias-kingdom.com";

export const DISCORD_INVITE = "https://discord.gg/7bkkg9a5ee";

const SECTIONS = [
  {
    id: "introducere",
    titlu: "Introducere",
    rezumat:
      "Comunitate Discord pentru fanii de anime, mică și calmă. Nu contează cât de bine cunoști anime-urile; ideea e să te simți bine, fără prejudecăți sau toxicitate.",
  },
  {
    id: "sectiune-server",
    titlu: "Ce găsești la noi",
    rezumat:
      "Canale de discuții, recomandări de anime, meme-uri, momente chill și botul Saber, făcut de comunitate, cu mini-jocuri.",
  },
  {
    id: "sectiune-scop",
    titlu: "De ce am creat serverul",
    rezumat:
      "Un loc în care poți fi tu, fără să fii judecat. Comunitatea e încă mică și la început.",
  },
];

export function siteBaseUrl() {
  const raw = String(process.env.SITE_URL || DEFAULT_SITE_URL).trim();
  return raw.replace(/\/+$/, "") || DEFAULT_SITE_URL;
}

function absoluteUrl(href) {
  const value = String(href || "");
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/#")) return `${siteBaseUrl()}/${value.slice(1)}`;
  if (value.startsWith("/")) return `${siteBaseUrl()}${value}`;
  return value;
}

let maintenanceCache = { at: 0, value: null };

function normalizeMaintenanceLevel(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (["2", "hard", "total"].includes(raw)) return 2;
  if (["1", "true", "yes", "da", "on", "soft"].includes(raw)) return 1;
  return 0;
}

function defaultMaintenanceMessage(level) {
  return level === 2
    ? "Site-ul este temporar în mentenanță. Formularul și invitațiile sunt dezactivate până revenim."
    : "Site-ul este temporar în mentenanță. Revenim în curând.";
}

// Fișierul `data/maintenance.json` are prioritate față de .env. Așa poți
// schimba modul din mers, fără repornire. Citirea e ținută în cache o
// secundă, ca să nu lovim discul la fiecare request.
function readMaintenanceOverride() {
  const now = Date.now();
  if (now - maintenanceCache.at < MAINTENANCE_CACHE_MS) {
    return maintenanceCache.value;
  }

  maintenanceCache.at = now;

  try {
    const raw = fs.readFileSync(MAINTENANCE_FILE, "utf8");
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      maintenanceCache.value = null;
      return null;
    }

    maintenanceCache.value = {
      level: normalizeMaintenanceLevel(
        data.level ?? data.mode ?? data.maintenance,
      ),
      message: typeof data.message === "string" ? data.message : "",
    };
    return maintenanceCache.value;
  } catch {
    maintenanceCache.value = null;
    return null;
  }
}

/**
 * Starea de mentenanță. Prioritate:
 *   1. data/maintenance.json (schimbat din /admin/maintenance, fără restart)
 *   2. SITE_MAINTENANCE din .env (0 = oprit, 1 = soft, 2 = hard)
 *   3. SITE_MAINTENANCE_MESSAGE din .env
 */
export function getMaintenance() {
  const override = readMaintenanceOverride();
  const level = override
    ? override.level
    : normalizeMaintenanceLevel(process.env.SITE_MAINTENANCE);

  const envMessage = String(process.env.SITE_MAINTENANCE_MESSAGE || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);

  const message = (override?.message || envMessage || defaultMaintenanceMessage(level))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);

  return {
    level,
    enabled: level > 0,
    soft: level === 1,
    hard: level === 2,
    message: message || defaultMaintenanceMessage(level),
  };
}

/**
 * Scrie starea de mentenanță în data/maintenance.json. Se aplică imediat,
 * fără repornirea site-ului.
 */
export function setMaintenanceOverride({ level, message = "" } = {}) {
  const normalized = normalizeMaintenanceLevel(level);
  const payload = {
    level: normalized,
    mode: normalized === 2 ? "hard" : normalized === 1 ? "soft" : "off",
    message: String(message || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300),
    updatedAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.dirname(MAINTENANCE_FILE), { recursive: true });
  fs.writeFileSync(MAINTENANCE_FILE, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  maintenanceCache = { at: 0, value: null };
  return getMaintenance();
}

/**
 * Șterge suprascrierea și revine la valoarea din .env.
 */
export function clearMaintenanceOverride() {
  try {
    fs.unlinkSync(MAINTENANCE_FILE);
  } catch {
    // Fișierul nu există — nimic de șters.
  }

  maintenanceCache = { at: 0, value: null };
  return getMaintenance();
}

// ============================================================
// TEMA SEZONIERĂ: normal / craciun / halloween
// Se schimbă din mers, fără repornire și fără să atingi fișierele,
// la fel ca mentenanța: POST /admin/theme cu cheia de administrare.
// Imaginile fiecărei teme stau în images/:
//   normal:    logo.png, welcome.gif, pc-bg-1.png, pc-bg-2.png, ph-bg-1.png, ph-bg-2.png
//   craciun:   ak-craciun.png, welcome-craciun.gif, *-v2.png
//   halloween: ak-halloween.png, welcome-halloween.gif, *-v3.png
// ============================================================

const THEME_FILE = path.join(__dirname, "data", "theme.json");
// Tema implicită de sezon, versionată în repo. Supraviețuiește redeploy-urilor
// pe Render (unde data/theme.json se pierde, discul fiind efemer) și e
// fallback-ul build-ului static când Render nu răspunde.
const COMMITTED_THEME_FILE = path.join(__dirname, "theme.json");
const THEME_CACHE_MS = 1000;

export const THEMES = ["normal", "craciun", "halloween", "valentin", "primavara", "toamna"];

const THEME_ASSETS = {
  normal: {
    logo: "/images/logo.png",
    welcome: "/images/welcome.gif",
    pcBg1: "/images/pc-bg-1.png",
    pcBg2: "/images/pc-bg-2.png",
    phBg1: "/images/ph-bg-1.png",
    phBg2: "/images/ph-bg-2.png",
    bg: "/images/bg-normal.webp",
  },
  craciun: {
    logo: "/images/ak-craciun.png",
    welcome: "/images/welcome-craciun.gif",
    pcBg1: "/images/pc-bg-1-v2.png",
    pcBg2: "/images/pc-bg-2-v2.png",
    phBg1: "/images/ph-bg-1-v2.png",
    phBg2: "/images/ph-bg-2-v2.png",
    bg: "/images/bg-craciun.webp",
  },
  valentin: {
    logo: "/images/ak-valentin.png",
    welcome: "/images/welcome-valentin.gif",
    pcBg1: "/images/pc-bg-1-v4.png",
    pcBg2: "/images/pc-bg-2-v4.png",
    phBg1: "/images/ph-bg-1-v4.png",
    phBg2: "/images/ph-bg-2-v4.png",
    bg: "/images/bg-normal.webp",
  },
  primavara: {
    logo: "/images/ak-primavara.png",
    welcome: "/images/welcome-primavara.gif",
    pcBg1: "/images/pc-bg-1-v5.png",
    pcBg2: "/images/pc-bg-2-v5.png",
    phBg1: "/images/ph-bg-1-v5.png",
    phBg2: "/images/ph-bg-2-v5.png",
    bg: "/images/bg-normal.webp",
  },
  toamna: {
    logo: "/images/ak-toamna.png",
    welcome: "/images/welcome-toamna.gif",
    pcBg1: "/images/pc-bg-1-v6.png",
    pcBg2: "/images/pc-bg-2-v6.png",
    phBg1: "/images/ph-bg-1-v6.png",
    phBg2: "/images/ph-bg-2-v6.png",
    bg: "/images/bg-normal.webp",
  },
  halloween: {
    logo: "/images/ak-halloween.png",
    welcome: "/images/welcome-halloween.gif",
    pcBg1: "/images/pc-bg-1-v3.png",
    pcBg2: "/images/pc-bg-2-v3.png",
    phBg1: "/images/ph-bg-1-v3.png",
    phBg2: "/images/ph-bg-2-v3.png",
    bg: "/images/bg-halloween.webp",
  },
};

let themeCache = { at: 0, value: null };

function normalizeTheme(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  return THEMES.includes(raw) ? raw : "normal";
}

// Fișierul `data/theme.json` are prioritate față de .env. Citirea e ținută
// în cache o secundă, ca să nu lovim discul la fiecare request.
function readThemeOverride() {
  const now = Date.now();
  if (now - themeCache.at < THEME_CACHE_MS) {
    return themeCache.value;
  }

  themeCache.at = now;

  try {
    const raw = fs.readFileSync(THEME_FILE, "utf8");
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      themeCache.value = null;
      return null;
    }

    themeCache.value = normalizeTheme(data.theme ?? data.name);
    return themeCache.value;
  } catch {
    themeCache.value = null;
    return null;
  }
}

/**
 * Tema implicită de sezon din theme.json (versionat în repo). E fallback-ul
 * când nu există nici data/theme.json, nici SITE_THEME — de exemplu după un
 * redeploy pe Render, unde data/theme.json s-a pierdut odată cu discul.
 */
function readCommittedTheme() {
  try {
    const raw = fs.readFileSync(COMMITTED_THEME_FILE, "utf8");
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return "normal";
    return normalizeTheme(data.theme ?? data.name);
  } catch {
    return "normal";
  }
}

/**
 * Tema activă. Prioritate:
 *   1. data/theme.json (schimbat din /admin/theme, fără restart; se pierde
 *      la redeploy pe Render, discul fiind efemer)
 *   2. SITE_THEME din .env ("normal", "craciun" sau "halloween")
 *   3. theme.json din repo (tema implicită de sezon, versionată)
 *   4. "normal"
 */
// Calendarul temelor (ora României): Crăciun 23 dec – 6 ian,
// Halloween 20 oct – 2 nov, în rest normal. Curl-ul manual câștigă mereu.
function bucharestMonthDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { month: "2-digit", day: "2-digit", timeZone: "Europe/Bucharest" }).formatToParts(now);
  const m = Number(parts.find(x => x.type === "month")?.value);
  const d = Number(parts.find(x => x.type === "day")?.value);
  return m * 100 + d;
}
export function calendarTheme(now = new Date()) {
  const md = bucharestMonthDay(now);
  if (md >= 1223 || md <= 106) return "craciun";
  if (md >= 207 && md <= 214) return "valentin";
  if (md >= 301 && md <= 831) return "primavara";
  if (md >= 901 && md <= 1019) return "toamna";
  if (md >= 1020 && md <= 1102) return "halloween";
  return "normal";
}
// Sezonul de ninsoare: 1 dec – 28 feb, indiferent de temă.
export function isSnowSeason(now = new Date()) {
  const md = bucharestMonthDay(now);
  return md >= 1201 || md <= 228;
}
export function getTheme() {
  const override = readThemeOverride();
  if (override) return override;
  const env = String(process.env.SITE_THEME ?? "").trim().toLowerCase();
  if (THEMES.includes(env)) return env;
  return calendarTheme();
}

/** Numele temei + căile imaginilor ei (cu /images/...). */
export function getThemeAssets() {
  const theme = getTheme();
  return { name: theme, ...THEME_ASSETS[theme] };
}

/**
 * CSS-ul cu fundalurile temei, pentru <style id="ak-theme-style">.
 * La tema normală e gol — fundalurile din main.css sunt deja cele normale.
 */
export function getThemeCss() {
  const assets = getThemeAssets();
  const valentinCss = assets.name === "primavara" ? `
    header.top-bar .logo-link { position: relative; display: inline-block; }
    header.top-bar .logo-text-image { transition: transform .45s cubic-bezier(.2,.8,.3,1.2), filter .45s ease; }
    header.top-bar .logo-link:hover .logo-text-image { transform: scale(1.08) rotate(2deg); filter: drop-shadow(0 0 16px #8fe388) saturate(1.3); }
    header.top-bar .logo-link::before, header.top-bar .logo-link::after { content: "✿"; position: absolute; color: #ffd9ec; opacity: 0; pointer-events: none; text-shadow: 0 0 10px #ff9ec7; }
    header.top-bar .logo-link::before { left: 6px; top: 2px; font-size: 16px; }
    header.top-bar .logo-link::after { right: 2px; top: 14px; font-size: 12px; }
    header.top-bar .logo-link:hover::before { opacity: 1; animation: ak-logo-heart 1.1s ease-out infinite; }
    header.top-bar .logo-link:hover::after { opacity: 1; animation: ak-logo-heart 1.1s .35s ease-out infinite; }
    @keyframes ak-logo-heart { 0% { transform: translateY(4px) scale(.7) rotate(0deg); opacity: 0; } 35% { opacity: 1; } 100% { transform: translateY(-16px) scale(1.15) rotate(40deg); opacity: 0; } }
  ` : assets.name === "valentin" ? `
    header.top-bar .logo-link { position: relative; display: inline-block; }
    header.top-bar .logo-text-image { transition: transform .45s cubic-bezier(.2,.8,.3,1.2), filter .45s ease; }
    header.top-bar .logo-link:hover .logo-text-image { transform: scale(1.08) rotate(-2deg); filter: drop-shadow(0 0 16px #ff4d7e) saturate(1.35); }
    header.top-bar .logo-link::before, header.top-bar .logo-link::after { content: "♥"; position: absolute; color: #ff5c8a; opacity: 0; pointer-events: none; text-shadow: 0 0 10px #ff4d7e; transition: opacity .3s ease; }
    header.top-bar .logo-link::before { left: 6px; top: 2px; font-size: 16px; }
    header.top-bar .logo-link::after { right: 2px; top: 14px; font-size: 12px; }
    header.top-bar .logo-link:hover::before { opacity: 1; animation: ak-logo-heart 1.1s ease-out infinite; }
    header.top-bar .logo-link:hover::after { opacity: 1; animation: ak-logo-heart 1.1s .35s ease-out infinite; }
    @keyframes ak-logo-heart { 0% { transform: translateY(4px) scale(.7); opacity: 0; } 35% { opacity: 1; } 100% { transform: translateY(-16px) scale(1.15); opacity: 0; } }
  ` : "";
  return [valentinCss,
    `html { background: #101010; } body.kingdom { background-color: #121212; } .ak-bg { display: none; }`,
    // Fundalul real al temei, pe tot ecranul, întunecat ca textul să se citească.
    // Caracterele temei stau peste fundal, în același strat fix.
    // .ak-bg e stilizat complet aici, inline, nu doar în main.css: telefoanele
    // țin main.css/snow.js vechi în cache, dar HTML-ul și stilul temei vin
    // proaspete, deci fundalul apare și fără ștergerea cache-ului.
    `body.kingdom::before { content: ""; position: fixed; inset: 0; z-index: -1; background-image: url('${assets.pcBg1}'), url('${assets.pcBg2}'); background-position: top left, bottom right; background-size: 20%, 30%; background-repeat: no-repeat; }`,
    `@media (min-width: 768px) { body.kingdom { background-image: url('${assets.pcBg1}'), url('${assets.pcBg2}'); } }`,
    `@media (max-width: 767px) { body.kingdom::before { top: 0; margin-left: 0; opacity: 1; z-index: 1; background-image: url('${assets.phBg1}'); background-position: top left; background-size: 125px auto; background-position: top 175px left -8px; } body.kingdom.scrolled::before { opacity: 1; } body.kingdom::after { background-image: url('${assets.phBg2}'); background-position: bottom right; background-size: 140px auto; } }`,
  ].join("\n");
}

/**
 * Scrie tema în data/theme.json. Se aplică imediat, fără repornire.
 * Atenție: pe Render fișierul se pierde la redeploy; tema de sezon care
 * trebuie să supraviețuiască se pune în theme.json din repo.
 */
export function setThemeOverride(theme) {
  const normalized = normalizeTheme(theme);
  const payload = {
    theme: normalized,
    updatedAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.dirname(THEME_FILE), { recursive: true });
  fs.writeFileSync(THEME_FILE, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  themeCache = { at: 0, value: null };
  return getTheme();
}

/**
 * Șterge suprascrierea și revine la valoarea din .env (sau "normal").
 */
export function clearThemeOverride() {
  try {
    fs.unlinkSync(THEME_FILE);
  } catch {
    // Fișierul nu există — nimic de șters.
  }

  themeCache = { at: 0, value: null };
  return getTheme();
}

export function getPublicSite() {
  return {
    name: "Artoria's Kingdom România",
    descriere: BRAND_DESCRIPTION,
    social: SOCIAL_LINKS,
    nav: NAV_LINKS,
    notice: NOTICE,
    maintenance: getMaintenance(),
    discordInvite: DISCORD_INVITE,
  };
}

/**
 * JSON-ul pe care îl citește Saber. Doar fapte deja publice pe site.
 */
export function getAiKnowledge() {
  const base = siteBaseUrl();
  const maintenance = getMaintenance();

  return {
    ok: true,
    numeComunitate: "Artoria's Kingdom România",
    descriere: BRAND_DESCRIPTION,
    siteUrl: base,
    contactEmail: PUBLIC_CONTACT_EMAIL,
    contactPage: `${base}/contact`,
    discordInvite: maintenance.hard ? "" : DISCORD_INVITE,
    pagini: NAV_LINKS.map((link) => ({
      label: link.label,
      url: absoluteUrl(link.href),
    })),
    social: SOCIAL_LINKS.map((link) => ({
      label: link.label,
      url: link.url,
    })),
    sectiuni: SECTIONS,
    mentenanta: maintenance,
    tema: getTheme(),
    noutati: {
      version: NOTICE.version,
      eyebrow: NOTICE.eyebrow,
      title: NOTICE.title,
      lines: NOTICE.lines,
      linkLabel: NOTICE.linkLabel,
      link: NOTICE.linkHref ? absoluteUrl(NOTICE.linkHref) : "",
    },
    formularContact: maintenance.hard
      ? `Formularul de contact este temporar dezactivat (mentenanță). ${maintenance.message}`
      : "Formularul de pe /contact cere un nume sau o poreclă, un email și mesajul. Datele se folosesc doar ca să răspundem. Nu există conturi pe site.",
  };
}
