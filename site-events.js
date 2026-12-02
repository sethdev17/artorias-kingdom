// Urmărire minimalistă a interacțiunilor publice (fără cookie-uri, fără date personale).
// Trimite doar numele acțiunii către /api/site-event prin navigator.sendBeacon.
(function () {
  "use strict";

  function sendEvent(name) {
    if (!name) return;
    var payload = JSON.stringify({ event: name });

    if (navigator.sendBeacon) {
      try {
        var blob = new Blob([payload], { type: "application/json" });
        if (navigator.sendBeacon("/api/site-event", blob)) return;
      } catch (e) {
        // Fallback la fetch mai jos.
      }
    }

    if (typeof fetch === "function") {
      fetch("/api/site-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(function () {});
    }
  }

  document.addEventListener("click", function (event) {
    var target = event.target && event.target.closest ? event.target.closest("a, button") : null;
    if (!target) return;

    if (target.classList.contains("is-disabled") || target.getAttribute("aria-disabled") === "true") {
      return;
    }

    if (target.classList.contains("language-option") && target.getAttribute("data-lang")) {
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
