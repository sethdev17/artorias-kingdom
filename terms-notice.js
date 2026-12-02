// ============================================================
// ANUNȚ PENTRU MODIFICĂRILE LA „TERMENI ȘI REGULI”
// Versiunea vine din <meta name="terms-version"> (head.ejs).
// Se arată o singură dată per browser, per versiune, după ce
// vizitatorul a ales ce face cu cookie-urile.
// ============================================================

(function () {
  "use strict";

  const STORAGE_KEY = "ak_terms_seen";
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
      // dacă localStorage e blocat, nu stricăm pagina
    }
  }

  function getVersion() {
    const meta = document.querySelector('meta[name="terms-version"]');
    return meta ? meta.getAttribute("content") : "";
  }

  function formatDate(version) {
    const date = new Date(version + "T12:00:00");
    if (isNaN(date.getTime())) return version;
    return new Intl.DateTimeFormat("ro-RO", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
  }

  function hide(version) {
    const box = document.getElementById("terms-notice");
    if (box) box.hidden = true;
    if (version) write(STORAGE_KEY, version);
    document.body.classList.remove("terms-notice-open");
  }

  function show(version) {
    const box = document.getElementById("terms-notice");
    if (!box) return;

    const dateEl = document.getElementById("terms-notice-date");
    if (dateEl) dateEl.textContent = formatDate(version);

    box.hidden = false;
    document.body.classList.add("terms-notice-open");

    const okBtn = box.querySelector(".terms-notice__ok");
    if (okBtn) okBtn.focus();
  }

  function maybeShow() {
    const version = getVersion();
    if (!version || read(STORAGE_KEY) === version) return;

    // Nu suprapunem două ferestre: așteptăm alegerea de la cookie-uri.
    const cookieChoice = read(COOKIE_KEY);
    if (cookieChoice !== "all" && cookieChoice !== "essential") {
      window.addEventListener("ak:cookie-chosen", function once() {
        window.removeEventListener("ak:cookie-chosen", once);
        maybeShow();
      });
      return;
    }

    show(version);
  }

  document.addEventListener("DOMContentLoaded", function () {
    const box = document.getElementById("terms-notice");
    if (!box) return;

    maybeShow();

    box.querySelectorAll("[data-terms-dismiss]").forEach(function (el) {
      el.addEventListener("click", function () {
        hide(getVersion());
      });
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !box.hidden) {
        hide(getVersion());
      }
    });
  });
})();
