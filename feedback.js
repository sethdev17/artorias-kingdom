// Feedback like/dislike pentru site/server, fără cont.
//
// Persistență, onest: contoarele stau în data/feedback.json. Pe Render discul
// e efemer, deci la fiecare deploy fișierul revine la seed-ul versionat din
// repo (data/feedback.json, pornit de la 0) și voturile se resetează. E
// compromisul simplu ales conștient: fără bază de date externă pentru două
// contoare. Dacă vreodată contează să nu se piardă, mutăm stocarea la bot
// (Firestore) — API-ul de aici rămâne același.
//
// Un vot per utilizator: browserul generează un id aleator în localStorage
// (ak:feedback:voter) și îl trimite la vot; serverul păstrează doar hash-ul
// lui, niciodată id-ul brut. Revotul e blocat (nu se poate schimba votul).

import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const STORE_PATH = path.join(DATA_DIR, "feedback.json");
const MAX_VOTERS = 20000; // plasă de siguranță, nu limită realistă la scara noastră

function normalize(raw) {
  const like = Number.isFinite(raw?.like) && raw.like > 0 ? Math.floor(raw.like) : 0;
  const dislike = Number.isFinite(raw?.dislike) && raw.dislike > 0 ? Math.floor(raw.dislike) : 0;
  const voters = {};
  if (raw?.voters && typeof raw.voters === "object") {
    for (const [hash, choice] of Object.entries(raw.voters).slice(0, MAX_VOTERS)) {
      if (/^[a-f0-9]{64}$/.test(hash) && (choice === "like" || choice === "dislike")) {
        voters[hash] = choice;
      }
    }
  }
  return { like, dislike, voters };
}

function loadInitial() {
  try {
    return normalize(JSON.parse(fs.readFileSync(STORE_PATH, "utf8")));
  } catch {
    return { like: 0, dislike: 0, voters: {} };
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
  return { like: store.like, dislike: store.dislike };
}

/**
 * Înregistrează un vot. Returnează { ok, like, dislike, yourVote, alreadyVoted }.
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
  const existing = store.voters[hash];
  if (existing) {
    return { ok: true, ...getFeedbackCounts(), yourVote: existing, alreadyVoted: true };
  }
  if (Object.keys(store.voters).length >= MAX_VOTERS) {
    return { ok: false, error: "Prea multe voturi momentan." };
  }

  store.voters[hash] = choice;
  store[choice] += 1;
  await persist();
  return { ok: true, ...getFeedbackCounts(), yourVote: choice, alreadyVoted: false };
}
