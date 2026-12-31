import "dotenv/config";
import ejs from "ejs";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import {
  getMaintenance,
  getPublicSite,
  getThemeAssets,
  getThemeCss,
  isSnowSeason,
  NOTICE,
  DISCORD_INVITE,
  BRAND_DESCRIPTION,
} from "./site-public.js";
import { getPublicBotStats } from "./bot-stats.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, "dist");
const VIEWS = path.join(__dirname, "views");

// --- Curățăm build-ul anterior, ca să nu rămână fișiere vechi ---
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// --- Tema live de pe Render, ca site-ul static să se nască cu tema corectă ---
// Fără asta, build-ul de pe Pages randează mereu tema "normal" (mașina de
// build n-are data/theme.json), iar la încărcare site-state.js o schimbă
// abia după fetch-ul către /api/site-state — o secundă se vede site-ul
// normal (flash). Luăm tema live de la Render și o punem în SITE_THEME
// doar pentru acest build, fără să scriem nimic pe disc; dacă Render nu
// răspunde, rămâne tema locală (data/theme.json / .env).
try {
  const res = await fetch("https://artorias-kingdom.onrender.com/api/site-state", {
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json();
  const liveTheme = String(data?.theme ?? "").trim().toLowerCase();
  if (["normal", "craciun", "halloween"].includes(liveTheme)) {
    process.env.SITE_THEME = liveTheme;
    console.log(`✅ Tema live de pe Render: ${liveTheme} (site-ul static se construiește cu ea)`);
  } else {
    console.warn("⚠️  Render a întors o temă necunoscută — build cu tema locală.");
  }
} catch (err) {
  console.warn(
    `⚠️  Nu am putut lua tema live de pe Render (${err.message}) — build cu tema locală.`,
  );
}

// --- Locals identice cu middleware-ul din server.js ---
// Pagina statică nu are sesiune de staff, deci mentenanța hard se aplică
// tuturor. Restul câmpurilor vin din aceleași module ca pe server.
const maintenance = getMaintenance();
const site = getPublicSite();
const hardActive = maintenance.hard;

const baseLocals = {
  site: { ...site, brandDescription: BRAND_DESCRIPTION },
  siteNotice: hardActive ? null : NOTICE,
  maintenance,
  siteMaintenance: maintenance,
  maintenanceStaff: false,
  maintenanceHardActive: hardActive,
  maintenanceSoftActive: maintenance.soft,
  discordInvite: hardActive ? "#" : DISCORD_INVITE,
  discordInviteBlocked: hardActive,
  discordStats: getPublicBotStats(),
  theme: getThemeAssets(),
  themeCss: getThemeCss(),
  snowSeason: isSnowSeason(),
  brandDescription: BRAND_DESCRIPTION,
  contactBlocked: hardActive,
  currentPage: "/",
};

const PAGES = [
  { view: "index", file: "index.html", currentPage: "/" },
  { view: "contact", file: "contact.html", currentPage: "/contact" },
  { view: "comenzi-saber", file: "comenzi-saber.html", currentPage: "/comenzi-saber" },
  { view: "termeni", file: "termeni.html", currentPage: "/termeni" },
  { view: "cronica", file: "cronica.html", currentPage: "/cronica" },
  { view: "cronica-membru", file: "cronica-membru.html", currentPage: "/cronica", membru: { nume: "Membru", pfp: "/images/logo.png", pers: "", din: "", zileActive: 0, serie: 0, serieScris: 0, smaralde: 0, notita: "", rang: 0, embleme: [] } },
];

function writePage(html, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html);
}

// --- Compilăm paginile EJS ---
for (const page of PAGES) {
  const html = await ejs.renderFile(
    path.join(VIEWS, `${page.view}.ejs`),
    { ...baseLocals, currentPage: page.currentPage, membru: page.membru },
    { root: VIEWS },
  );

  const isHome = page.currentPage === "/";
  const cleanDir = isHome ? "" : page.view;

  // Fișier direct: /contact.html
  writePage(html, path.join(OUT, page.file));

  // URL curat: /contact/ -> contact/index.html
  if (cleanDir) {
    writePage(html, path.join(OUT, cleanDir, "index.html"));
  }

  // Prefixul de limbă folosit de Weglot: /en/index.html, /en/contact/ etc.
  const enTarget = isHome
    ? path.join(OUT, "en", "index.html")
    : path.join(OUT, "en", cleanDir, "index.html");
  writePage(html, enTarget);

  console.log(`✅ ${page.view}.ejs -> ${page.file} (+ URL curat${isHome ? "" : ` /${cleanDir}/`}, + /en/)`);
}

// --- Copiem foldere ---
function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

copyDir(path.join(__dirname, "images"), path.join(OUT, "images"));
console.log("✅ images/ copiat");

// Doar fișierele publice: NU copiem contact_logic.js sau contact_store.json.
fs.mkdirSync(path.join(OUT, "contact-page"), { recursive: true });
for (const file of ["contact.css", "contact.js"]) {
  fs.copyFileSync(
    path.join(__dirname, "contact-page", file),
    path.join(OUT, "contact-page", file),
  );
}
console.log("✅ contact-page/ fișiere publice copiate");

copyDir(path.join(__dirname, "terms-page"), path.join(OUT, "terms-page"));
console.log("✅ terms-page/ copiat");

// --- Fișiere din rădăcină ---
// `saber-bubble.js` și `site-events.js` lipsureau din build-ul vechi, deși
// paginile le încarcă — fără ele bulele Saber și analytics-ul de click nu merg.
const rootFiles = [
  "logic.js",
  "consent.js",
  "site-notice.js",
  "site-state.js",
  "site-events.js",
  "saber-bubble.js",
  "snow.js",
  "terms-toc.js",
  "terms-notice.js",
  "main.css",
  "robots.txt",
  "sitemap.xml",
];

for (const file of rootFiles) {
  const src = path.join(__dirname, file);
  if (!fs.existsSync(src)) {
    console.warn(`⚠️  Lipsește ${file} — a fost sărit.`);
    continue;
  }
  fs.copyFileSync(src, path.join(OUT, file));
  console.log(`✅ ${file} copiat`);
}

// --- Verificare rapidă: paginile trebuie să aibă widget-ul Saber ---
const homeHtml = fs.readFileSync(path.join(OUT, "index.html"), "utf8");
const commandsHtml = fs.readFileSync(path.join(OUT, "comenzi-saber.html"), "utf8");
if (!homeHtml.includes("saber-widget")) {
  console.warn("⚠️  index.html nu conține widget-ul Saber.");
}
if (!homeHtml.includes("/saber-bubble.js")) {
  console.warn("⚠️  index.html nu încarcă /saber-bubble.js.");
}
if (!homeHtml.includes("/snow.js")) {
  console.warn("⚠️  index.html nu încarcă /snow.js.");
}
if (!fs.existsSync(path.join(OUT, "snow.js"))) {
  console.warn(
    "⚠️  dist/ nu conține snow.js — efectele (ninsoare/viscol/Halloween) nu vor merge pe site-ul static.",
  );
}
if (!commandsHtml.includes("commands-grid")) {
  console.warn("⚠️  comenzi-saber.html nu conține lista de comenzi.");
}

console.log("\n🚀 Build complet! Fișiere în /dist");

fs.writeFileSync(path.join(OUT, '_redirects'), '/cronica/:nume /cronica-membru/?nume=:nume 200'+String.fromCharCode(10));
