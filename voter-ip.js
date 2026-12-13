// Identitate pe IP pentru protecția anti-vot-dublu (feedback + poll Saber).
//
// Votul fără cont era legat doar de id-ul din localStorage: incognito sau
// ștergerea datelor = identitate nouă = vot nou, nelimitat din aceeași
// casă. Acum fiecare vot poartă și hash-ul IP-ului clientului, iar regula
// e un singur vot activ per IP: același IP poate schimba/retrage votul
// existent din orice browser, dar nu poate adăuga voturi suplimentare.
//
// Confidențialitate: IP-ul brut nu se salvează și nu se loghează niciodată.
// Se păstrează doar HMAC-SHA256 cu secretul deja existent între site și bot
// (SITE_API_SECRET, fallback MAINTENANCE_ADMIN_KEY) — fără secret nou în
// cod. Fără secret configurat, identitatea pe IP e dezactivată și rămâne
// comportamentul vechi (doar id de browser), ca site-ul să nu crape local.
//
// IP-ul vine din req.ip: Express are „trust proxy: 1" (server.js), deci
// req.ip e IP-ul vizitatorului din X-Forwarded-For adăugat de proxy-ul
// Render, la fel ca la rate limiting. NU citim CF-Connecting-IP direct:
// API-ul e accesibil și direct pe Render, unde header-ul ar putea fi
// falsificat de oricine.
//
// Trade-off asumat: oameni diferiți din aceeași casă/rețea (NAT, CGNAT)
// împart un vot; VPN-ul ocolește regula. Protecție rezonabilă pentru miză
// mică (like/dislike, icon de server), nu vot oficial.

import crypto from "crypto";

function ipSecret() {
  return String(
    process.env.SITE_API_SECRET || process.env.MAINTENANCE_ADMIN_KEY || "",
  ).trim();
}

// Normalizează IP-ul ca aceeași adresă să dea mereu același hash:
// scoate prefixul IPv4-mapped (::ffff:1.2.3.4), zona IPv6 (%eth0) și
// spațiile, trece la litere mici.
export function normalizeIp(ip) {
  let value = String(ip || "").trim().toLowerCase();
  if (!value) return "";
  if (value.startsWith("::ffff:")) value = value.slice(7);
  const zone = value.indexOf("%");
  if (zone !== -1) value = value.slice(0, zone);
  return value;
}

/**
 * Hash-ul IP-ului pentru un scop ("feedback" | "saber-poll"), sau null
 * dacă nu avem IP ori secret. Scopurile diferite dau hash-uri diferite,
 * ca votul de feedback să nu poată fi corelat cu cel de poll.
 */
export function ipHashFor(scope, ip) {
  const normalized = normalizeIp(ip);
  const secret = ipSecret();
  if (!normalized || !secret) return null;
  return crypto
    .createHmac("sha256", secret)
    .update(`ak-ip:${scope}:${normalized}`)
    .digest("hex");
}
