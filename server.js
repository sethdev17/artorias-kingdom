import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

import {
  handleContact,
  verifyReplyToken,
  sendReplyEmail,
} from "./contact-page/contact_logic.js";
import {
  verifyBotApiKey,
  updateBotStats,
  getPublicBotStats,
} from "./bot-stats.js";
import {
  getMaintenance,
  getPublicSite,
  getAiKnowledge,
  getTheme,
  getThemeAssets,
  getThemeCss,
  isSnowSeason,
  setThemeOverride,
  clearThemeOverride,
  setMaintenanceOverride,
  clearMaintenanceOverride,
  NOTICE,
  DISCORD_INVITE,
  BRAND_DESCRIPTION,
} from "./site-public.js";
import {
  recordPageView,
  recordSiteEvent,
  recordBotHit,
  recordHealthSample,
  getDailyReport,
  getTodayKey,
  markSummarySent,
  clearDay,
  flush,
} from "./site-analytics.js";
import { notifyDailySummary } from "./site-log.js";
import { startBotHealthMonitor } from "./bot-health.js";
import {
  getFeedbackCounts,
  castFeedbackVote,
  getFeedbackState,
  applyFeedbackState,
} from "./feedback.js";
import {
  castSaberPollVote,
  getSaberPollVotesState,
  applySaberPollVotesState,
  mergeSaberPollView,
} from "./saber-poll.js";
import { ipHashFor } from "./voter-ip.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const app = express();

// Site-ul rulează în spatele unui proxy (Render / Cloudflare / Docker).
// Express are încredere în primul strat ca limitarea pe IP să vadă IP-ul
// vizitatorului, nu pe cel al proxy-ului.
app.set("trust proxy", 1);

// Headere de securitate. CSP strictă e lăsată oprită pentru că avem
// scripturi inline în .ejs (Weglot, load); le putem muta ulterior în fișiere.
app.use(
  helmet({
    contentSecurityPolicy: false,
    // Logo-ul e folosit și în emailuri, deci trebuie încărcabil și de pe
    // alte origini (clienți de email), nu doar de pe site.
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);

// Doar domeniile noastre au voie să cheme API-ul din browser.
const ALLOWED_ORIGINS = new Set([
  "https://artorias-kingdom.com",
  "https://www.artorias-kingdom.com",
  "https://artorias-kingdom.onrender.com",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

function isAllowedOrigin(origin) {
  // Fără Origin: navigare directă, curl, server-server — aceptăm.
  if (!origin || ALLOWED_ORIGINS.has(origin)) return true;

  // Dezvoltare/testare: localhost pe orice port, inclusiv IPv6 și
  // adresele din rețeaua locală (telefon pe același Wi-Fi etc.).
  try {
    const u = new URL(origin);
    if (u.protocol === "https:" && (u.hostname === "artorias-kingdom.pages.dev" || u.hostname.endsWith(".artorias-kingdom.pages.dev"))) {
      return true;
    }
    if (u.protocol === "http:") {
      if (["localhost", "127.0.0.1", "[::1]", "::1"].includes(u.hostname)) {
        return true;
      }
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)) {
        return true;
      }
    }
  } catch {
    // Origine malformată — respinsă mai jos.
  }
  return false;
}

// --- STAFF / ADMIN ---
const STAFF_COOKIE = "ak_staff";

function safeEqual(a, b) {
  const left = crypto.createHash("sha256").update(String(a)).digest();
  const right = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return "";

  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return "";
    }
  }
  return "";
}

function getStaffToken() {
  return String(process.env.SITE_STAFF_BYPASS_TOKEN || "").trim();
}

function isStaffRequest(req) {
  const expected = getStaffToken();
  if (!expected) return false;

  const cookieToken = readCookie(req, STAFF_COOKIE);
  if (cookieToken && safeEqual(cookieToken, expected)) return true;

  const headerToken = typeof req.headers["x-staff-token"] === "string"
    ? req.headers["x-staff-token"].trim()
    : "";
  if (headerToken && safeEqual(headerToken, expected)) return true;

  return false;
}

function getMaintenanceAdminKey() {
  return String(
    process.env.MAINTENANCE_ADMIN_KEY || process.env.SITE_API_SECRET || "",
  ).trim();
}

function verifyMaintenanceAdmin(req) {
  const expected = getMaintenanceAdminKey();
  if (!expected) return { ok: false, reason: "unconfigured" };

  let provided = "";
  const header = req.headers["x-maintenance-key"];
  if (typeof header === "string") provided = header.trim();

  if (!provided) {
    const apiKey = req.headers["x-api-key"];
    if (typeof apiKey === "string") provided = apiKey.trim();
  }

  if (!provided) {
    const auth = req.headers.authorization;
    if (typeof auth === "string" && /^Bearer\s+/i.test(auth)) {
      provided = auth.replace(/^Bearer\s+/i, "").trim();
    }
  }

  if (!provided || !safeEqual(provided, expected)) {
    return { ok: false, reason: "unauthorized" };
  }

  return { ok: true };
}

app.use(
  cors({
    origin(origin, callback) {
      if (isAllowedOrigin(origin)) return callback(null, true);
      return callback(null, false); // browserul blochează răspunsul
    },
  }),
);

// Configurare EJS
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Corpuri limitate: formularul trimite doar nume, email, mesaj, consimțământ.
app.use(express.json({ limit: "32kb" }));
app.use(express.urlencoded({ extended: false, limit: "32kb" }));

// Weglot poate pune prefix de limbă în URL (/en/...). Îl eliminăm înainte
// de rutare, ca aceeași pagină EJS să fie servită și pentru traducere.
app.use((req, res, next) => {
  const match = req.url.match(/^\/(en|ro)(\/|$|\?)/);
  if (match) {
    req._akTranslated = true;
    let stripped = req.url.replace(/^\/(en|ro)/, "");
    if (!stripped || stripped.startsWith("?")) stripped = "/" + stripped;
    req.url = stripped;
  }
  next();
});

// --- FIȘIERE PUBLICE (doar ce are nevoie browserul) ---
app.use("/images", express.static(path.join(__dirname, "images")));
app.get(
  [
    "/main.css",
    "/logic.js",
    "/snow.js",
    "/consent.js",
    "/site-notice.js",
    "/site-state.js",
    "/site-events.js",
    "/saber-bubble.js",
    "/terms-toc.js",
    "/robots.txt",
    "/sitemap.xml",
    "/contact-page/contact.css",
    "/contact-page/contact.js",
    "/terms-page/terms.css",
  ],
  (req, res) => {
    res.sendFile(path.join(__dirname, req.path.slice(1)));
  },
);

// --- STAFF: intrare/ieșire din modul de mentenanță (cookie) ---
// Linkul e secret. Cu cookie-ul setat, hard mode nu mai blochează
// formularul, invitațiile și overlay-ul pentru acel browser.
app.get("/staff/enter", (req, res) => {
  const expected = getStaffToken();
  if (!expected) {
    return res
      .status(503)
      .type("text/plain")
      .send("Accesul staff nu este configurat (lipsește SITE_STAFF_BYPASS_TOKEN).");
  }

  const provided = String(req.query.token || "");
  if (!provided || !safeEqual(provided, expected)) {
    return res.status(403).type("text/plain").send("Token staff invalid.");
  }

  res.cookie(STAFF_COOKIE, expected, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  });

  return res.redirect("/");
});

app.get("/staff/exit", (req, res) => {
  res.clearCookie(STAFF_COOKIE, { path: "/" });
  return res.redirect("/");
});

// --- LOCALS COMUNE PENTRU TOATE PAGINILE EJS ---
app.use((req, res, next) => {
  const maintenance = getMaintenance();
  const site = getPublicSite();
  const staff = isStaffRequest(req);
  // Staff-ul cu cookie valid trece de mentenanța hard (ca să poată testa).
  const hardActive = maintenance.hard && !staff;

  res.locals.site = { ...site, brandDescription: BRAND_DESCRIPTION };
  res.locals.siteNotice = hardActive ? null : NOTICE;
  res.locals.theme = getThemeAssets();
  res.locals.themeCss = getThemeCss();
  res.locals.snowSeason = isSnowSeason();
  res.locals.maintenance = maintenance;
  res.locals.siteMaintenance = maintenance;
  res.locals.maintenanceStaff = staff;
  res.locals.maintenanceHardActive = hardActive;
  res.locals.maintenanceSoftActive = maintenance.soft;
  res.locals.discordInvite = hardActive ? "#" : DISCORD_INVITE;
  res.locals.discordInviteBlocked = hardActive;
  res.locals.discordStats = getPublicBotStats();
  // Poll-ul Saber afișat îmbină voturile Discord (de la bot) cu voturile
  // proaspete de pe site, ca procentele să fie live fără refresh.
  res.locals.discordStats.saberPoll = mergeSaberPollView(res.locals.discordStats.saberPoll);
  res.locals.feedbackCounts = getFeedbackCounts();
  res.locals.currentPage = "/";
  next();
});

// Înregistrăm vizualizările doar pentru paginile HTML (nu pentru API/static).
function trackPage(req, res, next) {
  try {
    recordPageView(req, { translated: Boolean(req._akTranslated) });
  } catch (err) {
    console.error("[analytics] recordPageView:", err.message);
  }
  next();
}

// --- RUTE PAGINI (EJS) ---
app.get("/", trackPage, (req, res) => {
  res.render("index", { currentPage: "/" });
});

app.get("/contact", trackPage, (req, res) => {
  const maintenance = getMaintenance();
  res.render("contact", {
    currentPage: "/contact",
    contactBlocked: maintenance.hard && !isStaffRequest(req),
  });
});

app.get("/comenzi-saber", trackPage, (req, res) => {
  res.render("comenzi-saber", { currentPage: "/comenzi-saber" });
});

app.get("/cronica", trackPage, (req, res) => {
  const membri = [
    { nume: "Felie", avatar: "/images/pfp/felie.png", personalitate: "Curios 🔭", zileActive: 173, questuri: 90, serie: 21, smaralde: 512, notita: "Rămâne doar un vis...", embleme: [
      { id: "inima-regatului", nume: "Inima lui Regatului", nivel: 4, xp: 920 },
      { id: "otaku-regatului", nume: "Otaku", nivel: 3, xp: 540 },
      { id: "mana-de-ajutor", nume: "Mâna de Ajutor", nivel: 2, xp: 260 },
      { id: "inteleptul-regatului", nume: "Înțeleptul", nivel: 2, xp: 210 } ] },
    { nume: "Seth", avatar: "/images/pfp/seth.png", personalitate: "Retras 🕯️", zileActive: 148, questuri: 80, serie: 12, smaralde: 340, notita: "", embleme: [
      { id: "exploratorul-regatului", nume: "Călătorul Curios", nivel: 3, xp: 480 },
      { id: "glasul-regatului", nume: "Vocea Curții", nivel: 2, xp: 300 } ] },
    { nume: "Remin", avatar: "/images/pfp/remin.png", personalitate: "Liniștit 🌙", zileActive: 96, questuri: 50, serie: 8, smaralde: 210, notita: "", embleme: [
      { id: "copilul-regatului", nume: "Copilul din tine", nivel: 2, xp: 190 } ] },
    { nume: "Kazumi", avatar: "/images/pfp/kazumi.png", personalitate: "Vorbăreț 💬", zileActive: 74, questuri: 40, serie: 5, smaralde: 128, notita: "", embleme: [
      { id: "melomanul-regatului", nume: "Melomanul", nivel: 1, xp: 80 } ] },
  ];
  res.render("cronica", { currentPage: "/cronica", membri });
});

app.get("/cronica/:nume", trackPage, (req, res) => {
  const date = {
    Felie: { rang: 1, avatar: "/images/pfp/felie.png", personalitate: "Curios 🔭", din: "3 martie 2024", zileActive: 173, serie: 21, serieScris: 14, smaralde: 512, notita: "Încerc toate comenzile o dată.", embleme: [
      { id: "exploratorul-regatului", nume: "Călătorul Curios", nivel: 9, xp: 640 },
      { id: "glasul-regatului", nume: "Vocea Curții", nivel: 8, xp: 520 },
      { id: "serialistul-regatului", nume: "Serialistul", nivel: 6, xp: 380 },
      { id: "copilul-regatului", nume: "Copilul din tine", nivel: 5, xp: 290 },
      { id: "poarta-deschisa", nume: "Poarta Deschisă", nivel: 4, xp: 210 },
      { id: "mana-de-ajutor", nume: "Mâna de Ajutor", nivel: 3, xp: 140 },
      { id: "otaku-regatului", nume: "Otaku", nivel: 2, xp: 80 },
      { id: "steaua-seriei", nume: "Steaua Seriei", nivel: 1, xp: 35 } ] },
    Seth: { rang: 2, avatar: "/images/pfp/seth.png", personalitate: "Retras 🕯️", din: "12 ianuarie 2024", zileActive: 148, serie: 12, serieScris: 9, smaralde: 340, notita: "Rămâne doar un vis...", embleme: [
      { id: "inima-regatului", nume: "Inima lui Regatului", nivel: 7, xp: 420 },
      { id: "otaku-regatului", nume: "Otaku", nivel: 5, xp: 260 },
      { id: "steaua-seriei", nume: "Steaua Seriei", nivel: 0, xp: 0 },
      { id: "poarta-deschisa", nume: "Poarta Deschisă", nivel: 0, xp: 0 } ] },
    Remin: { rang: 3, avatar: "/images/pfp/remin.png", personalitate: "Liniștit 🌙", din: "5 iunie 2024", zileActive: 96, serie: 8, serieScris: 6, smaralde: 210, notita: "Aici pentru anime și liniște.", embleme: [
      { id: "poarta-deschisa", nume: "Poarta Deschisă", nivel: 6, xp: 350 },
      { id: "mana-de-ajutor", nume: "Mâna de Ajutor", nivel: 4, xp: 180 },
      { id: "cinefilul-regatului", nume: "Cinefilul", nivel: 3, xp: 120 },
      { id: "melomanul-regatului", nume: "Melomanul", nivel: 0, xp: 0 } ] },
    Kazumi: { rang: 4, avatar: "/images/pfp/kazumi.png", personalitate: "Vorbăreț 💬", din: "20 septembrie 2024", zileActive: 74, serie: 5, serieScris: 11, smaralde: 128, notita: "Salut pe toată lumea!", embleme: [
      { id: "glasul-regatului", nume: "Vocea Curții", nivel: 5, xp: 240 },
      { id: "poarta-deschisa", nume: "Poarta Deschisă", nivel: 4, xp: 170 },
      { id: "sufletul-regatului", nume: "Suflet deschis", nivel: 0, xp: 0 },
      { id: "inteleptul-regatului", nume: "Înțeleptul", nivel: 0, xp: 0 } ] },
  };
  const real=(cronicaData.membri||[]).find(x=>x.nume===req.params.nume); const m = real || date[req.params.nume] || { rang: "-", avatar: "/images/pfp/seth.png", personalitate: "Personalitate originală", din: "—", zileActive: 0, serie: 0, serieScris: 0, smaralde: 0, notita: "", embleme: [] };
  res.render("cronica-membru", { currentPage: "/cronica", membru: { nume: req.params.nume, ...m } });
});

app.get("/termeni", trackPage, (req, res) => {
  res.render("termeni", { currentPage: "/termeni" });
});

// --- API: STATISTICI DE LA BOT (bot -> site) ---
const botStatsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Prea multe actualizări. Încearcă mai târziu." },
});

app.post("/api/bot-stats", botStatsLimiter, async (req, res) => {
  const auth = verifyBotApiKey(req);
  if (!auth.ok) {
    return res.status(auth.reason === "unconfigured" ? 503 : 401).json({
      ok: false,
      error: auth.reason === "unconfigured"
        ? "Cheia API nu este configurată pe server."
        : "Acces interzis.",
    });
  }

  try {
    const result = await updateBotStats(req.body);
    if (!result.ok) {
      return res.status(400).json({ ok: false, error: result.error });
    }
    recordBotHit();
    return res.json({ ok: true, updatedAt: result.updatedAt });
  } catch (err) {
    console.error("[api/bot-stats]", err);
    return res.status(500).json({ ok: false, error: "Eroare internă." });
  }
});

// Datele publice ale lui Saber pentru frontend (inclusiv de pe Cloudflare Pages).
app.get("/api/bot-stats", (req, res) => {
  res.set("Cache-Control", "no-store");
  const stats = getPublicBotStats();
  stats.saberPoll = mergeSaberPollView(stats.saberPoll);
  return res.json({ ok: true, ...stats });
});


// --- API: CRONICA LUI SABER (bot -> site, date reale) ---
let cronicaData = { membri: [], updatedAt: null };
try {
  const raw = fs.readFileSync(path.join(__dirname, "data", "cronica.json"), "utf8");
  cronicaData = JSON.parse(raw);
} catch {}
app.post("/api/cronica", botStatsLimiter, async (req, res) => {
  const auth = verifyBotApiKey(req);
  if (!auth.ok) return res.status(auth.reason === "unconfigured" ? 503 : 401).json({ ok: false, error: "Acces interzis." });
  if (!Array.isArray(req.body?.membri)) return res.status(400).json({ ok: false, error: "Lipsesc membrii." });
  cronicaData = { membri: req.body.membri.slice(0, 200), updatedAt: new Date().toISOString() };
  try { fs.writeFileSync(path.join(__dirname, "data", "cronica.json"), JSON.stringify(cronicaData, null, 2)); } catch {}
  return res.json({ ok: true, updatedAt: cronicaData.updatedAt, membri: cronicaData.membri.length });
});
app.get("/api/cronica", (req, res) => {
  res.set("Cache-Control", "no-store");
  return res.json({ ok: true, ...cronicaData });
});

// --- API: FEEDBACK LIKE/DISLIKE (fără cont, un vot per browser) ---
const feedbackLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Prea multe voturi. Încearcă mai târziu." },
});

app.get("/api/feedback", (req, res) => {
  res.set("Cache-Control", "no-store");
  return res.json({ ok: true, ...getFeedbackCounts() });
});

app.post("/api/feedback/vote", feedbackLimiter, async (req, res) => {
  if (!isAllowedOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: "Origine nepermisă." });
  }
  try {
    const result = await castFeedbackVote(
      req.body?.choice,
      req.body?.voterId,
      ipHashFor("feedback", req.ip),
    );
    if (!result.ok) {
      return res.status(400).json({ ok: false, error: result.error });
    }
    return res.json(result);
  } catch (err) {
    console.error("[api/feedback/vote]", err);
    return res.status(500).json({ ok: false, error: "Eroare internă." });
  }
});

// Sincronizarea stării de feedback cu Saber-Bot (copia durabilă e pe volumul
// botului; discul Render e efemer). Același secret ca /api/bot-stats.
function requireBotAuth(req, res) {
  const auth = verifyBotApiKey(req);
  if (auth.ok) return true;
  res.status(auth.reason === "unconfigured" ? 503 : 401).json({
    ok: false,
    error: auth.reason === "unconfigured"
      ? "Cheia API nu este configurată pe server."
      : "Acces interzis.",
  });
  return false;
}

app.get("/api/feedback/state", botStatsLimiter, (req, res) => {
  if (!requireBotAuth(req, res)) return;
  res.set("Cache-Control", "no-store");
  return res.json({ ok: true, state: getFeedbackState() });
});

app.post("/api/feedback/state", botStatsLimiter, async (req, res) => {
  if (!requireBotAuth(req, res)) return;
  try {
    const result = await applyFeedbackState(req.body?.state);
    return res.json(result);
  } catch (err) {
    console.error("[api/feedback/state]", err);
    return res.status(500).json({ ok: false, error: "Eroare internă." });
  }
});

// --- API: POLL SABER (votabil și de pe site, live fără refresh) ---
// Poll-ul propriu Saber are prioritate pe site; oglinda nativă rămâne
// doar-citire când nu există poll Saber. Clientul întreabă /api/saber-poll
// la câteva secunde cât secțiunea e vizibilă (polling scurt, ieftin).
app.get("/api/saber-poll", (req, res) => {
  res.set("Cache-Control", "no-store");
  const stats = getPublicBotStats();
  return res.json({
    ok: true,
    saberPoll: mergeSaberPollView(stats.saberPoll),
    activePoll: stats.activePoll,
  });
});

app.post("/api/saber-poll/vote", feedbackLimiter, async (req, res) => {
  if (!isAllowedOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: "Origine nepermisă." });
  }
  try {
    const poll = getPublicBotStats().saberPoll;
    const result = await castSaberPollVote(
      poll,
      req.body?.optionId,
      req.body?.voterId,
      ipHashFor("saber-poll", req.ip),
    );
    if (!result.ok) {
      return res.status(400).json({ ok: false, error: result.error });
    }
    return res.json({ ...result, saberPoll: mergeSaberPollView(poll) });
  } catch (err) {
    console.error("[api/saber-poll/vote]", err);
    return res.status(500).json({ ok: false, error: "Eroare internă." });
  }
});

// Sincronizarea voturilor de site cu Saber-Bot (copia durabilă e la bot).
app.get("/api/saber-poll/state", botStatsLimiter, (req, res) => {
  if (!requireBotAuth(req, res)) return;
  res.set("Cache-Control", "no-store");
  return res.json({ ok: true, state: getSaberPollVotesState() });
});

app.post("/api/saber-poll/state", botStatsLimiter, async (req, res) => {
  if (!requireBotAuth(req, res)) return;
  try {
    const result = await applySaberPollVotesState(req.body?.state);
    return res.json(result);
  } catch (err) {
    console.error("[api/saber-poll/state]", err);
    return res.status(500).json({ ok: false, error: "Eroare internă." });
  }
});

// Starea live a site-ului (mentenanță, anunț NOTICE, status staff) pentru frontend-ul static.
app.get("/api/site-state", (req, res) => {
  const maintenance = getMaintenance();
  const staff = isStaffRequest(req);
  const hardActive = maintenance.hard && !staff;

  res.set("Cache-Control", "no-store");
  return res.json({
    ok: true,
    maintenance,
    staff,
    hardActive,
    notice: hardActive ? null : NOTICE,
    discordInvite: hardActive ? "#" : DISCORD_INVITE,
    theme: getTheme(),
    themeAssets: getThemeAssets(),
    themeCss: getThemeCss(),
    snowSeason: isSnowSeason(),
  });
});

// Verifică tokenul de staff trimis din /staff/enter pe domeniul static (Cloudflare Pages).
const staffVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Prea multe încercări. Încearcă mai târziu." },
});

app.post("/api/staff-verify", staffVerifyLimiter, (req, res) => {
  if (!isAllowedOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false, error: "Origine nepermisă." });
  }
  const expected = getStaffToken();
  if (!expected) {
    return res.status(503).json({
      ok: false,
      error: "Accesul staff nu este configurat (lipsește SITE_STAFF_BYPASS_TOKEN).",
    });
  }
  const provided = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  if (!provided || !safeEqual(provided, expected)) {
    return res.status(403).json({ ok: false, error: "Token staff invalid." });
  }
  return res.json({ ok: true });
});

// --- API: CUNOȘTINȚE PENTRU AI (site -> bot) ---
app.get("/api/ai-knowledge", (req, res) => {
  const auth = verifyBotApiKey(req);
  if (!auth.ok) {
    return res.status(auth.reason === "unconfigured" ? 503 : 401).json({
      ok: false,
      error: "Acces interzis.",
    });
  }
  res.json(getAiKnowledge());
});

// --- API: EVENIMENTE PUBLICE (click-uri, fără date personale) ---
const siteEventLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

app.post("/api/site-event", siteEventLimiter, (req, res) => {
  if (!isAllowedOrigin(req.headers.origin)) {
    return res.status(403).json({ ok: false });
  }
  const name = typeof req.body?.event === "string" ? req.body.event : "";
  if (name === "pageview") {
    try {
      recordPageView(req, {
        translated: Boolean(req.body?.translated),
        pagePath: typeof req.body?.page === "string" ? req.body.page : "/",
        referrer: typeof req.body?.referrer === "string" ? req.body.referrer : "",
      });
    } catch (err) {
      console.error("[analytics] pageview event:", err.message);
    }
    return res.json({ ok: true });
  }
  if (name) recordSiteEvent(name);
  res.json({ ok: true });
});

// --- API: STARE SITE (monitorizare) ---
app.get("/health", (req, res) => {
  const maintenance = getMaintenance();
  const botStats = getPublicBotStats();
  res.json({
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    // Botul (systems/siteHealth.js) citește obiectul, ca să afle imediat
    // despre mentenanță hard/soft și despre anunțurile noi.
    maintenance,
    maintenanceLevel: maintenance.level,
    noticeVersion: NOTICE.version,
    bot: {
      available: botStats.available,
      fresh: botStats.isFresh,
      status: botStats.botStatus,
      ping: botStats.ping,
    },
    time: new Date().toISOString(),
  });
});

// --- API: RAPORT ZI (doar staff) ---
app.get("/api/site-stats", (req, res) => {
  if (!isStaffRequest(req)) {
    return res.status(401).json({ ok: false, error: "Acces interzis." });
  }
  const dateKey = typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
    ? req.query.date
    : getTodayKey();
  res.json({ ok: true, report: getDailyReport(dateKey) });
});

// --- ADMIN: MENTENANȚĂ + REZUMAT ZILNIC (fără repornire) ---
const maintenanceAdminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Prea multe cereri. Încearcă din nou într-un minut." },
});

function rejectMaintenanceAdmin(req, res) {
  const auth = verifyMaintenanceAdmin(req);
  if (!auth.ok) {
    const status = auth.reason === "unconfigured" ? 503 : 401;
    res.status(status).json({
      ok: false,
      error: auth.reason === "unconfigured"
        ? "Cheia de administrare nu este configurată pe server."
        : "Acces interzis.",
    });
    return false;
  }
  return true;
}

function applyMaintenanceUpdate(req, res) {
  const body = req.body || {};

  const wantsClear = body.clear === true
    || String(body.action || "").toLowerCase() === "clear"
    || String(body.action || "").toLowerCase() === "off";

  if (wantsClear) {
    return res.json({
      ok: true,
      cleared: true,
      maintenance: clearMaintenanceOverride(),
    });
  }

  const level = Number(body.level);
  if (![0, 1, 2].includes(level)) {
    return res.status(400).json({
      ok: false,
      error: "level trebuie să fie 0 (oprit), 1 (soft) sau 2 (hard).",
    });
  }

  return res.json({
    ok: true,
    maintenance: setMaintenanceOverride({ level, message: body.message }),
  });
}

app.get("/admin/maintenance", maintenanceAdminLimiter, (req, res) => {
  if (!rejectMaintenanceAdmin(req, res)) return;
  return res.json({ ok: true, maintenance: getMaintenance() });
});

app.post("/admin/maintenance", maintenanceAdminLimiter, (req, res) => {
  if (!rejectMaintenanceAdmin(req, res)) return;
  return applyMaintenanceUpdate(req, res);
});

// Alias-uri păstrate pentru compatibilitate cu comenzile mai vechi.
app.get("/api/maintenance", (req, res) => {
  res.json({ ok: true, maintenance: getMaintenance() });
});

app.post("/api/maintenance", maintenanceAdminLimiter, (req, res) => {
  if (!rejectMaintenanceAdmin(req, res)) return;
  return applyMaintenanceUpdate(req, res);
});

// --- ADMIN: TEMA SEZONIERĂ (normal / craciun / halloween) ---
// Aceeași cheie ca la mentenanță (x-maintenance-key). Se aplică imediat,
// fără repornire, pentru toată lumea — inclusiv pe site-ul static, care
// își ia tema din /api/site-state.
app.get("/admin/theme", maintenanceAdminLimiter, (req, res) => {
  if (!rejectMaintenanceAdmin(req, res)) return;
  return res.json({ ok: true, theme: getTheme(), assets: getThemeAssets() });
});

app.post("/admin/theme", maintenanceAdminLimiter, (req, res) => {
  if (!rejectMaintenanceAdmin(req, res)) return;

  const body = req.body || {};
  const wantsClear =
    body.clear === true ||
    String(body.action || "").toLowerCase() === "clear";

  if (wantsClear) {
    return res.json({
      ok: true,
      cleared: true,
      theme: clearThemeOverride(),
      assets: getThemeAssets(),
    });
  }

  const theme = String(body.theme || "").trim().toLowerCase();
  if (!["normal", "craciun", "halloween"].includes(theme)) {
    return res.status(400).json({
      ok: false,
      error: 'theme trebuie să fie "normal", "craciun" sau "halloween".',
    });
  }

  setThemeOverride(theme);
  return res.json({ ok: true, theme: getTheme(), assets: getThemeAssets() });
});

function isDateKey(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

app.get("/admin/daily-summary/preview", maintenanceAdminLimiter, (req, res) => {
  if (!rejectMaintenanceAdmin(req, res)) return;

  const dateKey = isDateKey(req.query.date) ? req.query.date : getTodayKey();
  const report = getDailyReport(dateKey);
  if (!report) {
    return res.status(404).json({ ok: false, error: "Nu există date pentru această zi." });
  }

  return res.json({ ok: true, dateKey, report });
});

app.post("/admin/daily-summary/test", maintenanceAdminLimiter, async (req, res) => {
  if (!rejectMaintenanceAdmin(req, res)) return;

  const requested = isDateKey(req.query.date)
    ? req.query.date
    : (isDateKey(req.body?.date) ? req.body.date : getTodayKey());

  const report = getDailyReport(requested);
  if (!report) {
    return res.status(404).json({ ok: false, error: "Nu există date pentru această zi." });
  }

  const health = report.health || {};

  try {
    const result = await notifyDailySummary({
      dateKey: requested,
      analytics: report,
      botStats: getPublicBotStats(),
      maintenanceSec:
        ((health.maintenanceSoftMinutes || 0) + (health.maintenanceHardMinutes || 0)) * 60,
      uptimeSec: Math.round(process.uptime()),
      contactCount: await readContactCount(),
      isTest: true,
      immediate: true,
    });

    if (!result.ok) {
      return res.status(502).json({
        ok: false,
        error: result.error || "Trimiterea rezumatului a eșuat.",
      });
    }

    return res.json({
      ok: true,
      sent: true,
      dateKey: requested,
      views: report.views,
      uniqueVisitors: report.uniqueVisitors,
    });
  } catch (err) {
    console.error("[daily-summary/test]", err);
    return res.status(500).json({ ok: false, error: "Eroare internă la trimitere." });
  }
});

// --- API: CONTACT FORM ---
// Maxim 5 încercări la 15 minute per vizitator, ca să nu poată fi spammat.
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    ok: false,
    error: "Prea multe mesaje trimise. Încearcă din nou peste câteva minute sau scrie-ne pe Discord.",
  },
});

function rejectForeignOrigins(req, res, next) {
  if (!isAllowedOrigin(req.headers.origin)) {
    console.warn(`[security] Origine respinsă: ${req.headers.origin}`);
    return res.status(403).json({ ok: false, error: "Origine nepermisă." });
  }
  next();
}

function rejectHardMaintenance(req, res, next) {
  const maintenance = getMaintenance();
  if (!maintenance.hard || isStaffRequest(req)) return next();

  return res.status(503).json({
    ok: false,
    maintenance: true,
    error:
      "Formularul este temporar dezactivat pentru mentenanță. Revenim în curând.",
  });
}

app.post("/contact/send", rejectForeignOrigins, rejectHardMaintenance, contactLimiter, async (req, res) => {
  try {
    const data = req.body;
    const result = await handleContact(data);

    if (result.ok) {
      res.status(200).json({ ok: true });
    } else if (result.reason === "limit") {
      res.status(429).json({ ok: false, error: result.error });
    } else {
      res
        .status(400)
        .json({ ok: false, error: result.error || "Server error" });
    }
  } catch (err) {
    console.error("Error on /contact/send", err);
    res.status(500).json({ ok: false, error: "Internal Server Error" });
  }
});

// --- ADMIN: RĂSPUNS CU TEMPLATE CĂTRE CEL CARE A SCRIS ---
const replyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Prea multe încercări. Încearcă mai târziu." },
});

function noIndex(res) {
  res.set("X-Robots-Tag", "noindex, nofollow");
}

app.get("/admin/reply", (req, res) => {
  noIndex(res);
  const target = verifyReplyToken(req.query.token);

  if (!target) {
    return res.status(403).render("admin-reply", {
      error: "Linkul de răspuns este invalid sau a expirat.",
      token: "",
      target: null,
      sent: false,
    });
  }

  res.render("admin-reply", {
    error: "",
    token: req.query.token,
    target,
    sent: false,
  });
});

// Fără verificare de Origin aici: tokenul semnat este protecția reală,
// iar verificarea de origine ar strice testarea locală prin IP/tunel.
app.post("/admin/reply", replyLimiter, async (req, res) => {
  noIndex(res);

  const token = typeof req.body.token === "string" ? req.body.token : "";
  const target = verifyReplyToken(token);

  if (!target) {
    return res.status(403).render("admin-reply", {
      error: "Linkul de răspuns este invalid sau a expirat.",
      token: "",
      target: null,
      sent: false,
    });
  }

  const mesaj = String(req.body.mesaj || "").trim();

  if (mesaj.length < 5) {
    return res.status(400).render("admin-reply", {
      error: "Scrie un răspuns de minim 5 caractere.",
      token,
      target,
      sent: false,
    });
  }

  if (mesaj.length > 10000) {
    return res.status(400).render("admin-reply", {
      error: "Răspunsul este prea lung (maxim 10.000 de caractere).",
      token,
      target,
      sent: false,
    });
  }

  try {
    const sent = await sendReplyEmail({
      to: target.email,
      nume: target.nume,
      mesaj,
    });

    if (!sent.ok) {
      return res.status(502).render("admin-reply", {
        error: sent.error || "Eroare la trimitere.",
        token,
        target,
        sent: false,
      });
    }

    res.render("admin-reply", {
      error: "",
      token: "",
      target: null,
      sent: true,
    });
  } catch (err) {
    console.error("Error on /admin/reply", err);
    res.status(500).render("admin-reply", {
      error: "Eroare internă. Încearcă din nou.",
      token,
      target,
      sent: false,
    });
  }
});

// Răspuns curat pentru corpuri prea mari, în loc de stack trace în consolă.
app.use((err, req, res, next) => {
  if (err && err.type === "entity.too.large") {
    return res
      .status(413)
      .json({ ok: false, error: "Mesajul este prea mare. Scrie mai scurt, te rugăm." });
  }
  console.error(err);
  try {
    recordSiteEvent("error_500");
  } catch {
    // analytics nu trebuie să ascundă eroarea reală
  }
  res.status(500).json({ ok: false, error: "Eroare internă server." });
});

// Handle 404
app.use((req, res) => {
  try {
    recordSiteEvent("error_404");
  } catch {
    // ignorăm: pagina 404 trebuie servită oricum
  }
  res.status(404).render("index", { currentPage: "404" });
});

// --- REZUMAT ZILNIC LA 23:59 (ora României) ---
function romaniaClock(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("ro-RO", {
      timeZone: "Europe/Bucharest",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const get = (t) => parts.find((p) => p.type === t)?.value || "";
    return { hour: get("hour"), minute: get("minute") };
  } catch {
    return { hour: String(date.getHours()).padStart(2, "0"), minute: String(date.getMinutes()).padStart(2, "0") };
  }
}

async function readContactCount() {
  try {
    const fsp = await import("fs/promises");
    const raw = await fsp.readFile(path.join(__dirname, "contact-page", "contact_store.json"), "utf8");
    const store = JSON.parse(raw);
    return Number(store.count) || 0;
  } catch {
    return 0;
  }
}

let lastSummaryDay = "";
async function maybeSendDailySummary() {
  const clock = romaniaClock();
  if (clock.hour !== "23" || clock.minute !== "59") return;

  const dateKey = getTodayKey();
  if (lastSummaryDay === dateKey) return;

  const report = getDailyReport(dateKey);
  if (report && report.summarySentAt) {
    lastSummaryDay = dateKey;
    return;
  }

  if (!report || report.views === 0) {
    lastSummaryDay = dateKey;
    return;
  }

  lastSummaryDay = dateKey;

  try {
    const health = report.health || {};
    await notifyDailySummary({
      dateKey,
      analytics: report,
      botStats: getPublicBotStats(),
      maintenanceSec: ((health.maintenanceSoftMinutes || 0) + (health.maintenanceHardMinutes || 0)) * 60,
      uptimeSec: Math.round(process.uptime()),
      contactCount: await readContactCount(),
    });
    markSummarySent(dateKey);
  } catch (err) {
    console.error("[daily-summary]", err);
  }
}

const summaryTimer = setInterval(() => {
  maybeSendDailySummary().catch((err) => console.error("[daily-summary]", err));
}, 30 * 1000);
if (typeof summaryTimer.unref === "function") summaryTimer.unref();

// --- EȘANTION DE SĂNĂTATE LA FIECARE MINUT ---
const healthTimer = setInterval(() => {
  try {
    recordHealthSample({
      botStats: getPublicBotStats(),
      maintenance: getMaintenance(),
    });
  } catch (err) {
    console.error("[health-sample]", err.message);
  }
}, 60 * 1000);
if (typeof healthTimer.unref === "function") healthTimer.unref();

// --- MONITOR BOT ---
startBotHealthMonitor();

// --- OPRire CURATĂ: scriem analytics pe disc ---
async function shutdown(signal) {
  console.log(`[server] ${signal} — salvez datele...`);
  try {
    await flush();
  } catch (err) {
    console.error("[server] flush:", err.message);
  }
  process.exit(0);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}/`);
});
