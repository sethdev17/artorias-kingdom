// Feedback like/dislike pentru site/server, fără cont.
//
// Persistență: voturile trăiesc pe site în data/feedback.json, dar discul
// Render e efemer (reset la deploy), așa că Saber-Bot ține copia durabilă
// pe volumul lui Docker (data/site-feedback.json) și sincronizează starea
// la fiecare ~3 minute prin /api/feedback/state (autentificat cu același
// SITE_API_SECRET ca /api/bot-stats): trage starea de pe site, o contopește
// cu a lui (per votant câștigă acțiunea cea mai recentă, inclusiv
// retragerile) și împinge rezultatul înapoi. După un deploy, contoarele
// revin singure în maximum un ciclu de sincronizare. Fără bot, site-ul
// funcționează ca înainte, doar că voturile se resetează la deploy.
//
// Un vot activ per utilizator: browserul generează un id aleator în
// localStorage (ak:feedback:voter) și îl trimite la vot; serverul păstrează
// doar hash-ul lui, niciodată id-ul brut. Votul e liber de schimbat sau
// retractat: același buton din nou = retragere, celălalt buton = mutare.
// Retragerea lasă o urmă cu timestamp (choice: null), ca sincronizarea cu
// botul să nu „învie" votul retras dintr-o copie mai veche.

import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const STORE_PATH = path.join(DATA_DIR, "feedback.json");
const MAX_VOTERS = 20000; // plasă de siguranță, nu limită realistă la scara noastră
const HASH_RE = /^[a-f0-9]{64}$/;

// Starea canonică: { voters: { [hash]: { choice: "like"|"dislike"|null, at } }, updatedAt }
// Contoarele se derivă mereu din votanți, niciodată stocate separat.
function normalizeEntry(value) {
  // Format vechi: voters[hash] = "like" | "dislike" (fără timestamp).
  if (value === "like" || value === "dislike") return { choice: value, at: 0 };
  if (!value || typeof value !== "object") return null;
  const choice = value.choice === "like" || value.choice === "dislike" ? value.choice : null;
  const at = Number.isFinite(value.at) && value.at > 0 ? Math.floor(value.at) : 0;
  if (choice === null && at === 0) return null;
  return { choice, at };
}

export function normalizeFeedbackState(raw) {
  const voters = {};
  if (raw?.voters && typeof raw.voters === "object") {
    for (const [hash, value] of Object.entries(raw.voters).slice(0, MAX_VOTERS)) {
      if (!HASH_RE.test(hash)) continue;
      const entry = normalizeEntry(value);
      if (entry) voters[hash] = entry;
    }
  }
  const updatedAt = Number.isFinite(raw?.updatedAt) && raw.updatedAt > 0
    ? Math.floor(raw.updatedAt)
    : 0;
  return { voters, updatedAt };
}

// Contopire per votant: câștigă timestamp-ul mai mare. La egalitate câștigă
// al doilea argument (starea de pe site, la sincronizare) — voturile vechi
// fără timestamp (at: 0) nu suprascriu niciodată acțiuni reale.
export function mergeFeedbackStates(a, b) {
  const left = normalizeFeedbackState(a);
  const right = normalizeFeedbackState(b);
  const voters = { ...left.voters };
  for (const [hash, entry] of Object.entries(right.voters)) {
    const existing = voters[hash];
    if (!existing || entry.at >= existing.at) voters[hash] = entry;
  }
  return {
    voters,
    updatedAt: Math.max(left.updatedAt, right.updatedAt),
  };
}

function countsOf(state) {
  let like = 0;
  let dislike = 0;
  for (const entry of Object.values(state.voters)) {
    if (entry.choice === "like") like += 1;
    else if (entry.choice === "dislike") dislike += 1;
  }
  return { like, dislike };
}

function loadInitial() {
  try {
    return normalizeFeedbackState(JSON.parse(fs.readFileSync(STORE_PATH, "utf8")));
  } catch {
    return { voters: {}, updatedAt: 0 };
  }
}

let store = loadInitial();
let writeQueue = Promise.resolve();

function persist() {
  const snapshot = JSON.stringify(store, null, 2);
  writeQueue = writeQueue
    .then(async () => {
      await fsp.mkdir(DATA_DIR, { recursive: true });
      await fsp.writeFile(STORE_PATH, snapshot, "utf8");
    })
    .catch((err) => console.error("[feedback] Eroare la salvare:", err.message));
  return writeQueue;
}

function voterHash(voterId) {
  return crypto.createHash("sha256").update(`ak-feedback:${voterId}`).digest("hex");
}

export function getFeedbackCounts() {
  return countsOf(store);
}

// Starea completă, doar pentru sincronizarea cu botul (endpoint autentificat).
export function getFeedbackState() {
  return JSON.parse(JSON.stringify(store));
}

// Primește starea contopită de bot și o contopește cu cea locală (voturile
// apărute între timp pe site, cu timestamp mai nou, câștigă).
export async function applyFeedbackState(raw) {
  const before = JSON.stringify(store);
  store = mergeFeedbackStates(store, raw);
  if (JSON.stringify(store) !== before) await persist();
  return { ok: true, ...getFeedbackCounts(), updatedAt: store.updatedAt };
}

/**
 * Înregistrează / schimbă / retrage un vot.
 * Același vot din nou = retragere (yourVote: null), vot opus = mutare.
 * Returnează { ok, like, dislike, yourVote, action } unde action e
 * "cast" | "changed" | "retracted".
 */
export async function castFeedbackVote(choice, voterId) {
  if (choice !== "like" && choice !== "dislike") {
    return { ok: false, error: "Vot invalid." };
  }
  const id = String(voterId || "").trim();
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(id)) {
    return { ok: false, error: "Identificator de votant invalid." };
  }

  const hash = voterHash(id);
  const existing = store.voters[hash]?.choice || null;
  const now = Date.now();

  if (existing === choice) {
    // Retragere: același buton apăsat din nou. Lăsăm urma cu timestamp.
    store.voters[hash] = { choice: null, at: now };
    store.updatedAt = now;
    await persist();
    return { ok: true, ...getFeedbackCounts(), yourVote: null, action: "retracted" };
  }

  if (!existing && !store.voters[hash]
      && Object.keys(store.voters).length >= MAX_VOTERS) {
    return { ok: false, error: "Prea multe voturi momentan." };
  }

  store.voters[hash] = { choice, at: now };
  store.updatedAt = now;
  await persist();
  return {
    ok: true,
    ...getFeedbackCounts(),
    yourVote: choice,
    action: existing ? "changed" : "cast",
  };
}
