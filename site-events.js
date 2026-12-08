// Urmărire minimalistă a interacțiunilor publice (fără cookie-uri, fără date personale).
// Trimite evenimentele către backend-ul Express (local, Render sau din Cloudflare Pages).
(function () {
  "use strict";

  var host = window.location.hostname;
  var isBackendOrigin =
    host === "localhost" ||
    host === "127.0.0.1" ||
    /\.onrender\.com$/i.test(host);

  var API_URL =
    (isBackendOrigin ? "" : "https://artorias-kingdom.onrender.com") +
    "/api/site-event";

  function sendPayload(bodyObj) {
    if (typeof fetch !== "function" || !bodyObj) return;
    fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyObj),
      keepalive: true,
      credentials: "omit",
    }).catch(function () {});
  }

  function sendEvent(name) {
    if (!name) return;
    sendPayload({ event: name });
  }

  // Când site-ul e servit static de pe Cloudflare Pages, Render nu vede
  // cererile GET de pagină — trimitem un semnal ușor de vizită o dată per load.
  if (!isBackendOrigin) {
    var rawPath = window.location.pathname || "/";
    var translated = /^\/en(\/|$)/i.test(rawPath);
    var cleanPage = rawPath
      .replace(/^\/(en|ro)(?=\/|$)/i, "")
      .replace(/\.html$/i, "")
      .replace(/\/+$/, "") || "/";
    if (cleanPage === "/index") cleanPage = "/";

    sendPayload({
      event: "pageview",
      page: cleanPage,
      translated: translated,
      referrer: document.referrer || "",
    });
  }

  document.addEventListener("click", function (event) {
    var target =
      event.target && event.target.closest
        ? event.target.closest("a, button")
        : null;
    if (!target) return;

    if (
      target.classList.contains("is-disabled") ||
      target.getAttribute("aria-disabled") === "true"
    ) {
      return;
    }

    if (
      target.classList.contains("language-option") &&
      target.getAttribute("data-lang")
    ) {
      sendEvent("language_switch");
      return;
    }

    if (target.tagName !== "A") return;
    var href = target.getAttribute("href") || "";
    if (!href || href === "#") return;

    if (/discord\.gg\/|discord\.com\/invite\//i.test(href)) {
      sendEvent("discord_invite_click");
    } else if (/^https:\/\/discord\.com\/users\//i.test(href)) {
      sendEvent("discord_dm_click");
    } else if (href === "/comenzi-saber" || /\/comenzi-saber(\?|#|$)/.test(href)) {
      sendEvent("commands_page_click");
    } else if (target.closest(".footer-social")) {
      sendEvent("social_click");
    }
  });
})();
