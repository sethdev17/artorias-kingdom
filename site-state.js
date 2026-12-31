// ============================================================
// Sincronizează starea live de pe Render (mentenanță, anunțuri NOTICE,
// și bypass /staff/enter) pe paginile statice servite de Cloudflare Pages.
// Când site-ul rulează direct pe Express (localhost / Render), EJS-ul de pe
// server a randat deja totul corect, deci acest modul nu face cereri în plus.
// ============================================================
(function () {
  "use strict";

  var STAFF_STORAGE_KEY = "ak_staff_token";
  var REQUEST_TIMEOUT_MS = 25000;

  var host = window.location.hostname;
  var isBackendOrigin =
    host === "localhost" ||
    host === "127.0.0.1" ||
    /^192\.168\./.test(host) ||
    /^10\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    /\.onrender\.com$/i.test(host);

  var API_BASE = isBackendOrigin ? "" : "https://artorias-kingdom.onrender.com";

  // Tema aplicată ultima dată (din pagină, la încărcare). Când tema live
  // diferă, anunțăm snow.js prin "ak:theme-changed" ca să-și schimbe
  // butonul și efectele fără reîncărcare.
  var lastTheme = typeof window !== "undefined" ? window.__AK_THEME || null : null;

  function readStorage(key) {
    try {
      return localStorage.getItem(key) || "";
    } catch {
      return "";
    }
  }

  function writeStorage(key, value) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {
      // localStorage indisponibil
    }
  }

  function normalizedPath() {
    var p = (window.location.pathname || "/")
      .replace(/^\/(en|ro)(?=\/|$)/i, "")
      .replace(/\.html$/i, "")
      .replace(/\/+$/, "");
    return p === "/index" || !p ? "/" : p;
  }

  function showToastNotice(text) {
    var box = document.createElement("div");
    box.setAttribute("role", "status");
    box.style.cssText =
      "position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:99999;" +
      "background:#141418;color:#f3ead2;border:1px solid rgba(255,215,0,0.45);" +
      "padding:10px 16px;border-radius:10px;font-size:14px;box-shadow:0 8px 24px rgba(0,0,0,.5);";
    box.textContent = text;
    document.body.appendChild(box);
    setTimeout(function () {
      box.remove();
    }, 5000);
  }

  // --- /staff/enter & /staff/exit pe Cloudflare Pages ---
  async function handleStaffRouteIfNeeded() {
    var p = normalizedPath();
    if (p === "/staff/exit") {
      writeStorage(STAFF_STORAGE_KEY, "");
      window.location.replace("/");
      return true;
    }
    if (p !== "/staff/enter") return false;

    var params = new URLSearchParams(window.location.search || "");
    var token = (params.get("token") || "").trim();
    if (!token) {
      showToastNotice("Lipsește tokenul staff.");
      try {
        history.replaceState(null, "", "/");
      } catch {}
      return false;
    }

    try {
      var res = await fetch(API_BASE + "/api/staff-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token }),
        credentials: "omit",
        signal: AbortSignal.timeout ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined,
      });
      var data = await res.json().catch(function () {
        return {};
      });
      if (res.ok && data.ok) {
        writeStorage(STAFF_STORAGE_KEY, token);
        window.location.replace("/");
        return true;
      }
      writeStorage(STAFF_STORAGE_KEY, "");
      showToastNotice(data.error || "Token staff invalid.");
    } catch {
      showToastNotice("Nu am putut verifica tokenul staff pe server.");
    }

    try {
      history.replaceState(null, "", "/");
    } catch {}
    return false;
  }

  // --- Bannerul de mentenanță ---
  function syncBanner(maintenance) {
    var existing = document.querySelector(".maintenance-banner");
    if (!maintenance || !maintenance.enabled) {
      if (existing) existing.remove();
      return;
    }

    var rawMsg = String(maintenance.message || "").replace(/\s+/g, " ").trim();
    var label = /^mentenan/i.test(rawMsg)
      ? ""
      : maintenance.hard
        ? "Mentenanță totală"
        : "Mentenanță";
    var line = label ? label + ": " + rawMsg : rawMsg;

    if (existing) {
      var staticEl = existing.querySelector(".maintenance-banner__static");
      var itemText = existing.querySelector(".maintenance-banner__item span:last-child");
      if (staticEl) {
        staticEl.textContent = "";
        var icon1 = document.createElement("span");
        icon1.className = "maintenance-banner__icon";
        icon1.setAttribute("aria-hidden", "true");
        icon1.textContent = "🛠️";
        staticEl.appendChild(icon1);
        staticEl.appendChild(document.createTextNode(" " + line));
      }
      if (itemText) itemText.textContent = line;
      return;
    }

    var banner = document.createElement("div");
    banner.className = "maintenance-banner notranslate";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");

    var staticSpan = document.createElement("span");
    staticSpan.className = "maintenance-banner__static";
    var iconStatic = document.createElement("span");
    iconStatic.className = "maintenance-banner__icon";
    iconStatic.setAttribute("aria-hidden", "true");
    iconStatic.textContent = "🛠️";
    staticSpan.appendChild(iconStatic);
    staticSpan.appendChild(document.createTextNode(" " + line));

    var marquee = document.createElement("div");
    marquee.className = "maintenance-banner__marquee";
    marquee.setAttribute("aria-hidden", "true");
    var item = document.createElement("span");
    item.className = "maintenance-banner__item";
    var iconMarquee = document.createElement("span");
    iconMarquee.className = "maintenance-banner__icon";
    iconMarquee.textContent = "🛠️";
    var textSpan = document.createElement("span");
    textSpan.textContent = line;
    item.appendChild(iconMarquee);
    item.appendChild(textSpan);
    marquee.appendChild(item);

    banner.appendChild(staticSpan);
    banner.appendChild(marquee);

    var header = document.querySelector("header.top-bar");
    if (header && header.parentNode) {
      header.parentNode.insertBefore(banner, header);
    } else {
      document.body.insertBefore(banner, document.body.firstChild);
    }
  }

  // --- Overlay-ul de mentenanță hard ---
  function syncOverlay(maintenance, hardActive) {
    var existing = document.getElementById("maintenance-overlay");
    var page = normalizedPath();

    if (!hardActive || !maintenance || page === "/comenzi-saber") {
      if (existing) existing.remove();
      document.body.classList.remove("maintenance-overlay-open");
      return;
    }

    if (existing) return;

    var key = "ak-maintenance-dismissed-" + maintenance.level + "-" + maintenance.message;
    try {
      if (sessionStorage.getItem(key) === "1") return;
    } catch {}

    var rawMsg = String(maintenance.message || "").replace(/\s+/g, " ").trim();
    var stripped = rawMsg.replace(/^\s*mentenan[țt]ă(\s+totală)?\s*[—–:-]\s*/i, "").trim();
    var overlayMsg = stripped
      ? stripped.charAt(0).toUpperCase() + stripped.slice(1)
      : rawMsg;

    var overlay = document.createElement("div");
    overlay.className = "maintenance-overlay";
    overlay.id = "maintenance-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "maintenance-overlay-title");
    overlay.setAttribute("aria-describedby", "maintenance-overlay-desc");

    var card = document.createElement("div");
    card.className = "maintenance-overlay__card";

    var icon = document.createElement("span");
    icon.className = "maintenance-overlay__icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "🛠️";

    var eyebrow = document.createElement("p");
    eyebrow.className = "maintenance-overlay__eyebrow";
    eyebrow.textContent = "Informare";

    var title = document.createElement("h2");
    title.className = "maintenance-overlay__title";
    title.id = "maintenance-overlay-title";
    title.textContent = maintenance.hard ? "Mentenanță totală" : "Mentenanță";

    var desc = document.createElement("p");
    desc.className = "maintenance-overlay__desc";
    desc.id = "maintenance-overlay-desc";
    desc.textContent = overlayMsg;

    var note = document.createElement("p");
    note.className = "maintenance-overlay__note";
    note.textContent =
      "Formularul de contact, invitațiile Discord și linkurile sociale sunt temporar dezactivate. Poți continua să citești site-ul.";

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "maintenance-overlay__ok";
    btn.id = "maintenance-overlay-ok";
    btn.textContent = "Am înțeles, arată-mi site-ul";

    card.appendChild(icon);
    card.appendChild(eyebrow);
    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(note);
    card.appendChild(btn);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    document.body.classList.add("maintenance-overlay-open");

    var closed = false;
    function closeOverlay() {
      if (closed) return;
      closed = true;
      try {
        sessionStorage.setItem(key, "1");
      } catch {}
      document.body.classList.remove("maintenance-overlay-open");
      document.removeEventListener("keydown", onKeyDown, true);
      overlay.classList.add("is-closing");
      setTimeout(function () {
        overlay.remove();
      }, 180);
    }

    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeOverlay();
      } else if (event.key === "Tab") {
        event.preventDefault();
        btn.focus();
      }
    }

    btn.addEventListener("click", closeOverlay);
    document.addEventListener("keydown", onKeyDown, true);
    setTimeout(function () {
      if (!closed && document.body.contains(overlay)) {
        try {
          btn.focus({ preventScroll: true });
        } catch {
          btn.focus();
        }
      }
    }, 40);
  }

  // --- Linkuri, card Saber, formular contact ---
  function toggleAnchorBlocked(a, blocked, titleText, fallbackHref) {
    if (!a) return;
    if (!a.dataset.akOrigHref) {
      var cur = a.getAttribute("href") || "";
      if (cur && cur !== "#") a.dataset.akOrigHref = cur;
      else if (fallbackHref) a.dataset.akOrigHref = fallbackHref;
    }
    if (blocked) {
      a.setAttribute("href", "#");
      a.removeAttribute("target");
      a.removeAttribute("rel");
      a.classList.add("is-disabled");
      a.setAttribute("aria-disabled", "true");
      a.setAttribute("tabindex", "-1");
      a.setAttribute("data-maintenance-blocked", "1");
      if (titleText) a.setAttribute("title", titleText);
    } else if (a.dataset.akOrigHref) {
      a.setAttribute("href", a.dataset.akOrigHref);
      if (/^https?:\/\//i.test(a.dataset.akOrigHref)) {
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener noreferrer");
      }
      a.classList.remove("is-disabled");
      a.removeAttribute("aria-disabled");
      a.removeAttribute("tabindex");
      a.removeAttribute("data-maintenance-blocked");
      a.removeAttribute("title");
    }
  }

  function syncInteractiveLocks(maintenance, hardActive, discordInvite) {
    var fallbackInvite = discordInvite && discordInvite !== "#" ? discordInvite : "https://discord.gg/7bkkg9a5ee";

    // Invitații Discord (.discord-link + linkuri discord.gg)
    document.querySelectorAll("a.discord-link, a[href*='discord.gg/']").forEach(function (a) {
      toggleAnchorBlocked(
        a,
        hardActive,
        "Invitațiile sunt temporar dezactivate (mentenanță)",
        fallbackInvite
      );
    });

    // Social footer (dezactivat atât la soft cât și la hard, la fel ca footer.ejs)
    var socialBlocked = Boolean(maintenance && Number(maintenance.level) >= 1);
    document.querySelectorAll(".footer-social a").forEach(function (a) {
      toggleAnchorBlocked(
        a,
        socialBlocked,
        "Linkurile sociale sunt temporar dezactivate (mentenanță)",
        ""
      );
    });

    // Header widget
    var headerWidget = document.getElementById("discord-widget-container");
    if (headerWidget) {
      headerWidget.hidden = Boolean(hardActive);
    }

    // Card Saber
    var saberWidget = document.getElementById("saber-widget");
    if (saberWidget) {
      if (hardActive) {
        saberWidget.classList.add("is-unavailable");
        var badge = document.getElementById("saber-status-badge");
        var dot = document.getElementById("saber-status-dot");
        var statusText = document.getElementById("saber-status-text");
        var ping = document.getElementById("saber-ping");
        var monster = document.getElementById("saber-monster");
        var role = saberWidget.querySelector(".saber-widget__role");
        var hint = saberWidget.querySelector(".saber-stat--link .saber-stat__hint");
        var cmdLink = saberWidget.querySelector(".saber-stat--link");

        if (badge) badge.className = "saber-badge saber-badge--offline";
        if (dot) dot.className = "saber-status-dot saber-status-dot--offline";
        if (statusText) statusText.textContent = "Indisponibil";
        if (ping) {
          ping.textContent = "";
          ping.hidden = true;
        }
        ["saber-online-members", "saber-total-members", "saber-commands-count", "saber-active-yesterday"].forEach(
          function (id) {
            var el = document.getElementById(id);
            if (el) el.textContent = "—";
          }
        );
        if (monster) monster.hidden = true;
        if (role) role.textContent = "Datele live sunt temporar indisponibile în timpul mentenanței.";
        if (hint) hint.textContent = "Disponibile și în mentenanță →";
        if (cmdLink) cmdLink.classList.add("is-available");
      } else {
        var wasUnavailable = saberWidget.classList.contains("is-unavailable");
        saberWidget.classList.remove("is-unavailable");
        var roleEl = saberWidget.querySelector(".saber-widget__role");
        var hintEl = saberWidget.querySelector(".saber-stat--link .saber-stat__hint");
        var cmdLinkEl = saberWidget.querySelector(".saber-stat--link");
        if (roleEl && wasUnavailable) {
          roleEl.textContent = "Asistent AI, moderare & mini-jocuri pe Artoria's Kingdom";
        }
        if (hintEl) hintEl.textContent = "Vezi toate comenzile →";
        if (cmdLinkEl) cmdLinkEl.classList.remove("is-available");
      }
    }

    // Pagina de contact
    var contactForm = document.getElementById("contact-form");
    if (contactForm) {
      window.__AK_CONTACT_BLOCKED = Boolean(hardActive);
      var fieldset = contactForm.querySelector(".contact-fieldset");
      if (fieldset) fieldset.disabled = Boolean(hardActive);

      var existingNotice = document.querySelector(".maintenance-form-notice");
      if (hardActive) {
        if (!existingNotice) {
          var notice = document.createElement("div");
          notice.className = "maintenance-form-notice";
          notice.setAttribute("role", "status");
          var strong = document.createElement("strong");
          strong.textContent = "🛠️ Formularul este temporar dezactivat.";
          var p = document.createElement("p");
          p.textContent = (maintenance && maintenance.message) || "Revenim în curând.";
          notice.appendChild(strong);
          notice.appendChild(p);
          contactForm.parentNode.insertBefore(notice, contactForm);
        }
      } else if (existingNotice) {
        existingNotice.remove();
      }

      document.querySelectorAll(".discord-hint a").forEach(function (a) {
        toggleAnchorBlocked(
          a,
          hardActive,
          "Contactul prin Discord este temporar dezactivat (mentenanță)",
          "https://discord.com/users/602431963688730624"
        );
      });
    }
  }

  // --- Tema sezonieră (doar pe site-ul static) ---
  // Pe Express, EJS-ul a randat deja tema corect. Aici, pe Cloudflare
  // Pages, o aplicăm din mers: fundalurile din <style id="ak-theme-style">
  // și pozele (logo, welcome, favicon) din tema activă.
  function syncTheme(data) {
    var assets = data.themeAssets;
    if (!assets) return;

    var theme = data.theme || assets.name || "normal";
    if (typeof data.snowSeason === "boolean") window.__AK_SNOW = data.snowSeason;
    var changed = theme !== lastTheme;
    lastTheme = theme;

    var style = document.getElementById("ak-theme-style");
    if (style && typeof data.themeCss === "string") {
      style.textContent = data.themeCss;
    }

    var logoFiles = ["logo.png", "ak-craciun.png", "ak-halloween.png"];
    var welcomeFiles = ["welcome.gif", "welcome-craciun.gif", "welcome-halloween.gif"];

    document.querySelectorAll("img").forEach(function (img) {
      var src = img.getAttribute("src") || "";
      if (
        logoFiles.some(function (f) {
          return src.indexOf("/images/" + f) !== -1;
        })
      ) {
        img.setAttribute("src", assets.logo);
      } else if (
        welcomeFiles.some(function (f) {
          return src.indexOf("/images/" + f) !== -1;
        })
      ) {
        img.setAttribute("src", assets.welcome);
      }
    });

    var fav = document.querySelector('link[rel="icon"]');
    if (fav) fav.setAttribute("href", assets.logo);

    // Tema s-a schimbat din mers (prin curl): butonul de efecte trebuie
    // să se adapteze fără reîncărcare (ex: normal -> halloween).
    if (changed || typeof data.snowSeason === "boolean") {
      window.__AK_THEME = theme;
      window.dispatchEvent(
        new CustomEvent("ak:theme-changed", { detail: { theme: theme, snowSeason: window.__AK_SNOW === true } }),
      );
    }
  }

  async function syncSiteState() {
    if (isBackendOrigin) {
      window.dispatchEvent(
        new CustomEvent("ak:notice-updated", {
          detail: window.__AK_NOTICE === undefined ? null : window.__AK_NOTICE,
        })
      );
      return;
    }

    var redirected = await handleStaffRouteIfNeeded();
    if (redirected) return;

    var token = readStorage(STAFF_STORAGE_KEY);
    var headers = {};
    if (token) headers["x-staff-token"] = token;

    try {
      var res = await fetch(API_BASE + "/api/site-state", {
        method: "GET",
        headers: headers,
        cache: "no-store",
        credentials: "omit",
        signal: AbortSignal.timeout ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined,
      });
      if (!res.ok) throw new Error("HTTP " + res.status);

      var data = await res.json();
      if (!data || !data.ok) return;

      if (token && data.staff === false) {
        writeStorage(STAFF_STORAGE_KEY, "");
      }

      syncBanner(data.maintenance);
      syncOverlay(data.maintenance, data.hardActive);
      syncInteractiveLocks(data.maintenance, data.hardActive, data.discordInvite);
      syncTheme(data);

      window.__AK_NOTICE = data.notice || null;
      window.dispatchEvent(new CustomEvent("ak:notice-updated", { detail: window.__AK_NOTICE }));
      window.dispatchEvent(new CustomEvent("ak:site-state-ready", { detail: data }));
    } catch {
      // Dacă Render nu răspunde la timp, lăsăm site-ul utilizabil și anunțăm fallback-ul.
      window.dispatchEvent(
        new CustomEvent("ak:notice-updated", {
          detail: window.__AK_NOTICE === undefined ? null : window.__AK_NOTICE,
        })
      );
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", syncSiteState);
  } else {
    syncSiteState();
  }
})();
