// ============================================================
// ANUNȚ DE ACTUALIZARE — EDITEAZĂ DOAR BLOCUL NOTICE DE MAI JOS
// Pentru orice noutate pe site: schimbi textul și `version`.
// Pop-upul reapare o singură dată per vizitator, per versiune.
// ============================================================

const NOTICE = {
  // Schimbă versiunea când vrei ca anunțul să reapară pentru toată lumea.
  version: "2026-11-25-6",

  eyebrow: "Noutăți pe site",
  title: "Mai multă transparență",

  // Fiecare linie devine un paragraf. Scri aici ce vrei.
  lines: [
    "Interfața site-ului a fost finisată puțin și de asemenea am adăugat o nouă secțiune numită Reguli și confidențialitate pentru mai multă transparență față de voi și informații extra despre noi.",
    "Totul e scris simplu, pentru a fi clar pentru toată lumea.",
  ],

  okLabel: "Am citit, mulțumesc",

  // Opțional: lasă linkHref gol dacă nu vrei link secundar.
  linkLabel: "Vezi ce s-a schimbat →",
  linkHref: "/termeni",
};

(function () {
  "use strict";

  const STORAGE_KEY = "ak_notice_seen";
  const COOKIE_KEY = "ak_cookie_consent";

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      // localStorage blocat – nu stricăm pagina
    }
  }

  function activeNotice() {
    if (typeof window !== "undefined" && window.__AK_NOTICE !== undefined) {
      return window.__AK_NOTICE;
    }
    return NOTICE;
  }

  function fill(box) {
    const current = activeNotice();
    if (!current) return;

    const eyebrow = document.getElementById("site-notice-eyebrow");
    const title = document.getElementById("site-notice-title");
    const body = document.getElementById("site-notice-body");
    const ok = document.getElementById("site-notice-ok");
    const link = document.getElementById("site-notice-link");

    if (eyebrow) eyebrow.textContent = current.eyebrow || "";
    if (title) title.textContent = current.title || "";
    if (ok) ok.textContent = current.okLabel || "Am citit";

    if (body) {
      body.textContent = "";
      (current.lines || []).forEach(function (line) {
        const p = document.createElement("p");
        p.textContent = line;
        body.appendChild(p);
      });
    }

    if (link) {
      if (current.linkHref) {
        link.textContent = current.linkLabel || "Află mai mult →";
        link.setAttribute("href", current.linkHref);
        link.hidden = false;
      } else {
        link.hidden = true;
      }
    }
  }

  function hide() {
    const current = activeNotice();
    const box = document.getElementById("site-notice");
    if (box) box.hidden = true;
    if (current && current.version) write(STORAGE_KEY, current.version);
    document.body.classList.remove("site-notice-open");
  }

  function show() {
    const box = document.getElementById("site-notice");
    if (!box || !activeNotice()) return;
    fill(box);
    box.hidden = false;
    document.body.classList.add("site-notice-open");
    const ok = document.getElementById("site-notice-ok");
    if (ok) ok.focus();
  }

  function maybeShow() {
    const current = activeNotice();
    if (!current || !current.version || read(STORAGE_KEY) === current.version) return;

    // Așteptăm alegerea cookie-urilor ca să nu avem două ferestre suprapuse.
    const cookieChoice = read(COOKIE_KEY);
    if (cookieChoice !== "all" && cookieChoice !== "essential") {
      window.addEventListener("ak:cookie-chosen", function once() {
        window.removeEventListener("ak:cookie-chosen", once);
        maybeShow();
      });
      return;
    }

    show();
  }

  document.addEventListener("DOMContentLoaded", function () {
    const box = document.getElementById("site-notice");
    if (!box) return;

    const host = window.location.hostname;
    const isBackendOrigin =
      host === "localhost" ||
      host === "127.0.0.1" ||
      /\.onrender\.com$/i.test(host);

    if (isBackendOrigin) {
      maybeShow();
    } else {
      // Pe Cloudflare Pages așteptăm răspunsul /api/site-state de pe Render,
      // ca să nu arătăm un anunț vechi sau peste overlay-ul de mentenanță hard.
      let handled = false;
      const fallbackTimer = setTimeout(function () {
        if (handled) return;
        handled = true;
        maybeShow();
      }, 4500);

      window.addEventListener("ak:notice-updated", function (event) {
        handled = true;
        clearTimeout(fallbackTimer);
        if (!event.detail) {
          if (!box.hidden) {
            box.hidden = true;
            document.body.classList.remove("site-notice-open");
          }
          return;
        }
        maybeShow();
      });
    }

    box.querySelectorAll("[data-notice-dismiss]").forEach(function (el) {
      el.addEventListener("click", hide);
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !box.hidden) hide();
    });
  });
})();
