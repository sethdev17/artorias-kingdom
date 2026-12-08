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
  version: "2026-12-02",
  eyebrow: "Noutăți pe site",
  title: "Saber a ajuns pe site!",
  lines: [
    "Da, așa este cum ai citit în titlu, numai că doar parțial. Pentru a putea interacționa cu ea tot va trebui să intri pe server daaar... Acum ea va arăta câteva dintre datele de pe server, pe site, pentru utilizatorii ce încă nu ni s-au alăturat.",
    "Ea interacționează pasiv cu tine în funcție de cum te plimbi pe site. De asemenea acum are și ea propria sa pagină aici, dacă ești curios ce scrie acolo, te invităm să o citești!",
  ],
  okLabel: "Am citit, mulțumesc",
  linkLabel: "Vezi pagina lui Saber →",
  linkHref: "/comenzi-saber",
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
