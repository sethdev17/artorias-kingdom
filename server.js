import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "path";
import { fileURLToPath } from "url";
import {
  handleContact,
  verifyReplyToken,
  sendReplyEmail,
} from "./contact-page/contact_logic.js";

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
// 32kb lasă loc mesajelor lungi cu diacritice (UTF-8), fără să permită
// încărcări uriașe.
app.use(express.json({ limit: "32kb" }));
app.use(express.urlencoded({ extended: false, limit: "32kb" }));

// Weglot poate pune prefix de limbă în URL (/en/...). Îl eliminăm înainte
// de rutare, ca aceeași pagină EJS să fie servită și pentru traducere.
app.use((req, res, next) => {
  const match = req.url.match(/^\/(en|ro)(\/|$|\?)/);
  if (match) {
    let stripped = req.url.replace(/^\/(en|ro)/, "");
    if (!stripped || stripped.startsWith("?")) stripped = "/" + stripped;
    req.url = stripped;
  }
  next();
});

// --- FIȘIERE PUBLICE (doar ce are nevoie browserul) ---
// Nu mai servim tot directorul proiectului: server.js, package.json,
// contact_store.json și contact_logic.js nu trebuie să fie accesibile public.
app.use("/images", express.static(path.join(__dirname, "images")));
app.get(
  [
    "/main.css",
    "/logic.js",
    "/consent.js",
    "/site-notice.js",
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

// --- RUTE PAGINI (EJS) ---
app.get("/", (req, res) => {
  res.render("index");
});

app.get("/contact", (req, res) => {
  res.render("contact");
});

app.get("/termeni", (req, res) => {
  res.render("termeni");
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

app.post("/contact/send", rejectForeignOrigins, contactLimiter, async (req, res) => {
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
// Linkul din notificare conține un token semnat (email + nume + dată),
// valabil 30 de zile. Nu stocăm mesajele nicăieri.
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
  res.status(500).json({ ok: false, error: "Eroare internă server." });
});

// Handle 404
app.use((req, res) => {
  res.status(404).render("index", { currentPage: "404" }); // Sau poți crea un 404.ejs
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}/`);
});
