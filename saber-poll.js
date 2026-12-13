// Voturile de pe site pentru poll-ul propriu Saber (votabil și de pe site).
//
// Poll-ul trăiește la bot (comanda .poll, starea pe volumul Docker) și
// ajunge pe site prin payload-ul /api/bot-stats (câmpul saberPoll, cu
// voturile Discord + voturile de site cunoscute de bot). Voturile date de
// pe site se înregistrează aici, în data/saber-poll-votes.json, ca să fie
// vizibile imediat, fără să aștepte sincronizarea de ~3 minute; botul
// trage starea prin /api/saber-poll/state (același SITE_API_SECRET),
// o contopește în copia lui durabilă și o împinge înapoi — exact ca la
// feedback. După un deploy Render, voturile revin în maximum un ciclu.
//
// Un vot activ per vizitator, fără cont: id aleator în localStorage,
// serverul păstrează doar hash-ul. Votul e liber de schimbat/retractat;
// retragerea lasă o urmă cu timestamp, ca sincronizarea să nu-l „învie".

import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const STORE_PATH = path.join(DATA_DIR, "saber-poll-votes.json");
const MAX_VOTERS = 20000;
const HASH_RE = /^[a-f0-9]{64}$/;

// Starea: { pollId, voters: { [hash]: { choice: <optionId>|null, at } }, updatedAt }
// Când botul pornește un poll nou (alt pollId), voturile vechi nu se mai
// aplică: starea se resetează la prima sincronizare/vot pentru noul poll.
function normalizeEntry(value) {
  if (!value || typeof value !== "object") return null;
  const choice = Number.isInteger(value.choice) && value.choice >= 1 && value.choice <= 10
    ? value.choice
    : null;
  const at = Number.isFinite(value.at) && value.at > 0 ? Math.floor(value.at) : 0;
  if (choice === null && at === 0) return null;
  return { choice, at };
}

export function normalizeSaberPollVotes(raw) {
  const voters = {};
  if (raw?.voters && typeof raw.voters === "object") {
    for (const [hash, value] of Object.entries(raw.voters).slice(0, MAX_VOTERS)) {
      if (!HASH_RE.test(hash)) continue;
      const entry = normalizeEntry(value);
      if (entry) voters[hash] = entry;
    }
  }
  return {
    pollId: String(raw?.pollId || "").trim().slice(0, 64),
    voters,
    updatedAt: Number.isFinite(raw?.updatedAt) && raw.updatedAt > 0
      ? Math.floor(raw.updatedAt)
      : 0,
  };
}

// Contopire per votant (câștigă timestamp-ul mai mare; la egalitate al
// doilea argument). Stări pentru poll-uri diferite nu se contopesc:
// câștigă starea cu updatedAt mai mare (poll-ul curent).
export function mergeSaberPollVotes(a, b) {
  const left = normalizeSaberPollVotes(a);
  const right = normalizeSaberPollVotes(b);
  if (left.pollId && right.pollId && left.pollId !== right.pollId) {
    return right.updatedAt >= left.updatedAt ? right : left;
  }
  const voters = { ...left.voters };
  for (const [hash, entry] of Object.entries(right.voters)) {
    const existing = voters[hash];
    if (!existing || entry.at >= existing.at) voters[hash] = entry;
  }
  return {
    pollId: right.pollId || left.pollId,
    voters,
    updatedAt: Math.max(left.updatedAt, right.updatedAt),
  };
}

function loadInitial() {
  try {
    return normalizeSaberPollVotes(JSON.parse(fs.readFileSync(STORE_PATH, "utf8")));
  } catch {
    return { pollId: "", voters: {}, updatedAt: 0 };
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
    .catch((err) => console.error("[saber-poll] Eroare la salvare:", err.message));
  return writeQueue;
}

function voterHash(voterId) {
  return crypto.createHash("sha256").update(`ak-saber-poll:${voterId}`).digest("hex");
}

// Numără voturile de site per opțiune, doar dacă starea e pentru poll-ul cerut.
export function getSiteVoteCounts(pollId) {
  const counts = {};
  if (!pollId || store.pollId !== pollId) return counts;
  for (const entry of Object.values(store.voters)) {
    if (entry.choice !== null) counts[entry.choice] = (counts[entry.choice] || 0) + 1;
  }
  return counts;
}

export function getSaberPollVotesState() {
  return JSON.parse(JSON.stringify(store));
}

export async function applySaberPollVotesState(raw) {
  const before = JSON.stringify(store);
  store = mergeSaberPollVotes(store, raw);
  if (JSON.stringify(store) !== before) await persist();
  return { ok: true, pollId: store.pollId, updatedAt: store.updatedAt };
}

/**
 * Înregistrează / schimbă / retrage un vot de pe site.
 * poll = poll-ul Saber curent (din bot-stats), pentru validare.
 * Returnează { ok, yourVote, action } unde action e
 * "cast" | "changed" | "retracted".
 */
export async function castSaberPollVote(poll, optionId, voterId) {
  if (!poll || !poll.id) return { ok: false, error: "Nu există un sondaj activ." };
  if (poll.ended || poll.expiresAt <= Date.now()) {
    return { ok: false, error: "Sondajul s-a încheiat." };
  }
  const option = Number(optionId);
  if (!poll.answers.some((a) => a.id === option)) {
    return { ok: false, error: "Opțiune invalidă." };
  }
  const id = String(voterId || "").trim();
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(id)) {
    return { ok: false, error: "Identificator de votant invalid." };
  }

  // Poll nou față de starea salvată: pornim curat pentru poll-ul curent.
  if (store.pollId !== poll.id) {
    store = { pollId: poll.id, voters: {}, updatedAt: Date.now() };
  }

  const hash = voterHash(id);
  const existing = store.voters[hash]?.choice ?? null;
  const now = Date.now();

  if (existing === option) {
    store.voters[hash] = { choice: null, at: now };
    store.updatedAt = now;
    await persist();
    return { ok: true, yourVote: null, action: "retracted" };
  }

  if (!existing && !store.voters[hash]
      && Object.keys(store.voters).length >= MAX_VOTERS) {
    return { ok: false, error: "Prea multe voturi momentan." };
  }

  store.voters[hash] = { choice: option, at: now };
  store.updatedAt = now;
  await persist();
  return { ok: true, yourVote: option, action: existing ? "changed" : "cast" };
}

// Îmbină poll-ul primit de la bot cu voturile proaspete de pe site:
// voturile Discord vin de la bot, voturile de site din stocarea locală
// (mai proaspete decât copia botului). Totalul și câștigătorul se
// recalculează aici, ca afișarea să fie mereu coerentă.
export function mergeSaberPollView(poll) {
  if (!poll) return null;
  const siteCounts = getSiteVoteCounts(poll.id);
  const hasLocal = store.pollId === poll.id;
  const answers = poll.answers.map((a) => {
    const siteVotes = hasLocal ? (siteCounts[a.id] || 0) : a.siteVotes;
    return { ...a, siteVotes, votes: a.discordVotes + siteVotes };
  });
  const discordTotal = answers.reduce((s, a) => s + a.discordVotes, 0);
  const siteTotal = answers.reduce((s, a) => s + a.siteVotes, 0);
  const totalVotes = discordTotal + siteTotal;
  let winnerText = "";
  if (poll.ended && totalVotes > 0) {
    const max = Math.max(...answers.map((a) => a.votes));
    winnerText = answers.filter((a) => a.votes === max).map((a) => a.text).join(" / ").slice(0, 240);
  }
  return { ...poll, answers, discordTotal, siteTotal, totalVotes, winnerText };
}
