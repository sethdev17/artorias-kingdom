// ============================================================
// EFECTE ANIMATE — buton plutitor, dreapta-jos.
// Ce efecte există depinde de tema activă a site-ului
// (window.__AK_THEME, pusă de server în head; tema se schimbă
// prin curl, iar pe site-ul static ajunge din mers prin
// evenimentul "ak:theme-changed", trimis de site-state.js):
// - normal:    niciun buton, niciun efect
// - craciun:   oprit -> ninsoare -> viscol -> oprit
// - halloween: oprit -> halloween (lilieci, ciori, ceață) -> oprit
//
// Alegerea se ține minte în localStorage (ak_snow = "off" / "snow" /
// "blizzard" / "halloween"), dar o alegere salvată pentru o temă
// nu se aplică altei teme.
//
// La prima vizită pe o temă (fără alegere salvată) pornește implicit
// efectul temei și apare un mesaj deasupra butonului. Mesajul dispare
// la primul click pe buton și nu mai apare pentru tema respectivă.
// ============================================================

(function () {
  "use strict";

  var STORAGE_KEY = "ak_snow";
  var HINT_KEY_PREFIX = "ak_snow_hint_seen_";
  var FLAKE_COUNT = 120;
  var STREAK_COUNT = 16;
  var BAT_COUNT = 6;
  var CROW_COUNT = 3;
  var FOG_COUNT = 4;

  // Ce stări are butonul pe fiecare temă. Ordinea = ordinea ciclării.
  var THEME_MODES = {
    normal: [],
    craciun: ["off", "snow", "blizzard"],
    halloween: ["off", "halloween"],
  };

  // Ce pornește implicit la prima vizită pe fiecare temă.
  var THEME_DEFAULT = {
    craciun: "snow",
    halloween: "halloween",
  };

  // Mesajul de deasupra butonului, la prima vizită pe fiecare temă.
  var THEME_HINT = {
    craciun: "Oprește ninsoarea de aici ❄",
    halloween: "Oprește efectul de Halloween de aici 🦇",
  };

  var currentTheme = "normal";
  var canvas = null;
  var ctx = null;
  var flakes = [];
  var streaks = [];
  var bats = [];
  var crows = [];
  var fogs = [];
  var rafId = null;
  var lastTime = 0;
  var mode = "off";
  var button = null;
  var hint = null;

  var snowSeason = window.__AK_SNOW === true;
  function themeModes(theme) {
    if (theme === "normal" && snowSeason) return ["off", "snow", "blizzard"];
    return THEME_MODES[theme] || [];
  }

  function prefersReducedMotion() {
    return (
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  // Alegerea salvată, dar numai dacă e valabilă pentru tema curentă.
  function loadPreference() {
    try {
      var saved = window.localStorage.getItem(STORAGE_KEY);
      return themeModes(currentTheme).indexOf(saved) !== -1 ? saved : null;
    } catch (err) {
      return null;
    }
  }

  function savePreference(value) {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch (err) {
      // localStorage indisponibil (mod privat etc.) — merge pe sesiune.
    }
  }

  // Mesajul se arată o singură dată per temă.
  function hintSeen(theme) {
    try {
      return window.localStorage.getItem(HINT_KEY_PREFIX + theme) === "1";
    } catch (err) {
      return false;
    }
  }

  function markHintSeen(theme) {
    try {
      window.localStorage.setItem(HINT_KEY_PREFIX + theme, "1");
    } catch (err) {
      // ignorăm — mesajul doar nu se mai ascunde permanent
    }
  }

  function random(min, max) {
    return min + Math.random() * (max - min);
  }

  function makeFlake(width, height, anywhere) {
    return {
      x: random(0, width),
      // La pornire, fulgii sunt împrăștiați pe tot ecranul, nu doar sus.
      y: anywhere ? random(0, height) : random(-20, -5),
      radius: random(1, 3.6),
      speed: random(22, 68), // pixeli pe secundă, pe verticală
      sway: random(12, 42), // amplitudinea legănării laterale
      swaySpeed: random(0.6, 1.8),
      phase: random(0, Math.PI * 2),
      opacity: random(0.45, 0.95),
      windFactor: random(0.6, 1.4), // cât de tare îl ia vântul
    };
  }

  function makeStreak(width, height) {
    return {
      x: random(0, width),
      y: random(0, height),
      len: random(60, 170),
      speed: random(1.1, 2.1), // multiplicator față de vânt
      opacity: random(0.05, 0.15),
    };
  }

  function makeBat(width, height) {
    return {
      x: random(0, width),
      y: random(40, height * 0.45),
      size: random(14, 26), // anvergura aripilor, în pixeli
      speed: random(45, 115),
      dir: Math.random() < 0.5 ? 1 : -1,
      phase: random(0, Math.PI * 2),
      flapSpeed: random(6, 10),
      bobAmp: random(8, 22),
      opacity: random(0.7, 0.95),
    };
  }

  function makeCrow(width, height) {
    return {
      x: random(0, width),
      y: random(60, height * 0.4),
      size: random(16, 26),
      speed: random(60, 130),
      dir: Math.random() < 0.5 ? 1 : -1,
      phase: random(0, Math.PI * 2),
      flapSpeed: random(4, 7),
      opacity: random(0.75, 0.95),
    };
  }

  function makeFog(width, height) {
    return {
      x: random(0, width),
      y: height * random(0.72, 0.96),
      rx: random(180, 340),
      ry: random(36, 70),
      speed: random(6, 16), // ceața se târăște încet
      opacity: random(0.05, 0.09),
    };
  }

  // Vântul, în pixeli pe secundă, de la stânga la dreapta.
  // Variază în rafale, ca să nu bată mecanic, uniform.
  function windAt(timeSec) {
    return 170 + 110 * Math.sin(timeSec * 0.45) + 70 * Math.sin(timeSec * 1.15 + 1.2);
  }

  function resize() {
    if (!canvas || !ctx) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    canvas.style.width = window.innerWidth + "px";
    canvas.style.height = window.innerHeight + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawFlake(flake, timeSec, blizzard) {
    var swayAmp = blizzard ? flake.sway * 1.9 : flake.sway;
    var x = flake.x + Math.sin(timeSec * flake.swaySpeed + flake.phase) * swayAmp;
    ctx.beginPath();
    ctx.arc(x, flake.y, flake.radius, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, " + flake.opacity + ")";
    ctx.fill();
  }

  // Dâre fine de vânt, vizibile doar în viscol: linii care se plimbă
  // pe orizontală odată cu rafalele.
  function drawStreaks(dt, timeSec, wind) {
    var width = window.innerWidth;
    var height = window.innerHeight;
    ctx.lineWidth = 1;
    for (var i = 0; i < streaks.length; i++) {
      var s = streaks[i];
      s.x += wind * s.speed * dt;
      if (s.x - s.len > width) {
        streaks[i] = makeStreak(width, height);
        s = streaks[i];
        s.x = -s.len;
      }
      if (s.x < -s.len - 50) {
        streaks[i] = makeStreak(width, height);
        s = streaks[i];
        s.x = width + 10;
      }
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + s.len, s.y);
      ctx.strokeStyle = "rgba(255, 255, 255, " + s.opacity + ")";
      ctx.stroke();
    }
  }

  function drawBat(bat, timeSec) {
    var s = bat.size;
    var flap = Math.sin(timeSec * bat.flapSpeed + bat.phase) * s * 0.38;
    var y = bat.y + Math.sin(timeSec * 1.4 + bat.phase) * bat.bobAmp;
    ctx.save();
    ctx.translate(bat.x, y);
    ctx.scale(bat.dir, 1);
    ctx.fillStyle = "rgba(24, 12, 32, " + bat.opacity + ")";
    // Silueta: corp + două aripi care bat.
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-s * 0.45, -s * 0.5 - flap, -s, -flap * 0.5);
    ctx.quadraticCurveTo(-s * 0.6, -s * 0.05, -s * 0.38, s * 0.16);
    ctx.quadraticCurveTo(-s * 0.18, s * 0.02, 0, s * 0.2);
    ctx.quadraticCurveTo(s * 0.18, s * 0.02, s * 0.38, s * 0.16);
    ctx.quadraticCurveTo(s * 0.6, -s * 0.05, s, -flap * 0.5);
    ctx.quadraticCurveTo(s * 0.45, -s * 0.5 - flap, 0, 0);
    ctx.fill();
    // Urechiușe.
    ctx.beginPath();
    ctx.moveTo(-s * 0.14, -s * 0.1);
    ctx.lineTo(-s * 0.2, -s * 0.32);
    ctx.lineTo(-s * 0.05, -s * 0.14);
    ctx.moveTo(s * 0.14, -s * 0.1);
    ctx.lineTo(s * 0.2, -s * 0.32);
    ctx.lineTo(s * 0.05, -s * 0.14);
    ctx.fill();
    ctx.restore();
  }

  function drawCrow(crow, timeSec) {
    var s = crow.size;
    var flap = Math.sin(timeSec * crow.flapSpeed + crow.phase) * s * 0.3;
    var y = crow.y + Math.sin(timeSec * 0.9 + crow.phase) * 6;
    ctx.save();
    ctx.translate(crow.x, y);
    ctx.scale(crow.dir, 1);
    ctx.fillStyle = "rgba(12, 12, 14, " + crow.opacity + ")";
    // Aripa care bate.
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, -s * 0.05);
    ctx.quadraticCurveTo(-s * 0.3, -s * 0.5 - flap, -s * 0.55, -s * 0.2 - flap * 0.5);
    ctx.quadraticCurveTo(-s * 0.3, -s * 0.02, -s * 0.05, s * 0.08);
    ctx.closePath();
    ctx.fill();
    // Corp.
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.55, s * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    // Coadă.
    ctx.beginPath();
    ctx.moveTo(-s * 0.45, -s * 0.05);
    ctx.lineTo(-s * 0.85, s * 0.12);
    ctx.lineTo(-s * 0.45, s * 0.14);
    ctx.closePath();
    ctx.fill();
    // Cap + cioc.
    ctx.beginPath();
    ctx.arc(s * 0.48, -s * 0.14, s * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(s * 0.6, -s * 0.18);
    ctx.lineTo(s * 0.86, -s * 0.1);
    ctx.lineTo(s * 0.6, -s * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawFog(fog) {
    ctx.save();
    ctx.translate(fog.x, fog.y);
    ctx.scale(1, fog.ry / fog.rx);
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, fog.rx);
    g.addColorStop(0, "rgba(200, 200, 215, " + fog.opacity + ")");
    g.addColorStop(1, "rgba(200, 200, 215, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, fog.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function wrapFlyer(f, width) {
    if (f.dir === 1 && f.x > width + 50) {
      f.x = -50;
      f.y = random(40, window.innerHeight * 0.45);
    } else if (f.dir === -1 && f.x < -50) {
      f.x = width + 50;
      f.y = random(40, window.innerHeight * 0.45);
    }
  }

  function tick(nowMs) {
    if (mode === "off") return;
    var dt = Math.min((nowMs - lastTime) / 1000, 0.05); // maxim 50ms per cadru
    lastTime = nowMs;
    var timeSec = nowMs / 1000;
    var width = window.innerWidth;
    var height = window.innerHeight;

    ctx.clearRect(0, 0, width, height);

    if (mode === "halloween") {
      var i;
      for (i = 0; i < fogs.length; i++) {
        var fog = fogs[i];
        fog.x += fog.speed * dt;
        if (fog.x - fog.rx > width) fog.x = -fog.rx;
        drawFog(fog);
      }
      for (i = 0; i < bats.length; i++) {
        var bat = bats[i];
        bat.x += bat.speed * bat.dir * dt;
        wrapFlyer(bat, width);
        drawBat(bat, timeSec);
      }
      for (i = 0; i < crows.length; i++) {
        var crow = crows[i];
        crow.x += crow.speed * crow.dir * dt;
        wrapFlyer(crow, width);
        drawCrow(crow, timeSec);
      }
      rafId = window.requestAnimationFrame(tick);
      return;
    }

    var blizzard = mode === "blizzard";
    // În ninsoare, vântul abia se simte; în viscol bate tare, în rafale.
    var wind = blizzard ? windAt(timeSec) : windAt(timeSec) * 0.12;

    if (blizzard) drawStreaks(dt, timeSec, wind);
    for (var j = 0; j < flakes.length; j++) {
      var flake = flakes[j];
      flake.y += flake.speed * (blizzard ? 1.35 : 1) * dt;
      flake.x += wind * flake.windFactor * dt;
      if (flake.y - flake.radius > height) {
        flakes[j] = makeFlake(width, height, false);
        flake = flakes[j];
      }
      if (flake.x - flake.radius > width) flake.x = -flake.radius;
      if (flake.x + flake.radius < 0) flake.x = width + flake.radius;
      drawFlake(flake, timeSec, blizzard);
    }
    rafId = window.requestAnimationFrame(tick);
  }

  function start(newMode) {
    if (mode === newMode) return;
    mode = newMode;
    savePreference(mode);
    if (mode === "off") {
      stop();
      return;
    }
    resize();
    if (mode === "halloween") {
      bats = [];
      for (var i = 0; i < BAT_COUNT; i++) {
        bats.push(makeBat(window.innerWidth, window.innerHeight));
      }
      crows = [];
      for (var j = 0; j < CROW_COUNT; j++) {
        crows.push(makeCrow(window.innerWidth, window.innerHeight));
      }
      fogs = [];
      for (var k = 0; k < FOG_COUNT; k++) {
        fogs.push(makeFog(window.innerWidth, window.innerHeight));
      }
    } else {
      flakes = [];
      for (var f = 0; f < FLAKE_COUNT; f++) {
        flakes.push(makeFlake(window.innerWidth, window.innerHeight, true));
      }
      streaks = [];
      for (var s = 0; s < STREAK_COUNT; s++) {
        streaks.push(makeStreak(window.innerWidth, window.innerHeight));
      }
    }
    lastTime = performance.now();
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    rafId = window.requestAnimationFrame(tick);
    updateButton();
  }

  function stop() {
    mode = "off";
    savePreference(mode);
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (ctx) ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    updateButton();
  }

  // Un click trece la starea următoare a temei curente.
  // La primul click dispare și mesajul, dacă era vizibil.
  function nextMode() {
    hideHint();
    var modes = themeModes(currentTheme);
    var idx = modes.indexOf(mode);
    var next = modes[(idx + 1) % modes.length];
    savePreference(next);
    if (next === "off") stop();
    else start(next);
  }

  function updateButton() {
    if (!button) return;
    var labels = {
      off:
        currentTheme === "halloween"
          ? { icon: "&#129415;", title: "Pornește efectul de Halloween", label: "Pornește efectul de Halloween" }
          : { icon: "&#10052;", title: "Pornește ninsoarea", label: "Pornește ninsoarea" },
      snow: { icon: "&#10052;", title: "Treci la viscol", label: "Ninsoare pornită. Apasă pentru viscol." },
      blizzard: { icon: "&#128168;", title: "Oprește viscolul", label: "Viscol pornit. Apasă pentru a opri." },
      halloween: { icon: "&#129415;", title: "Oprește efectul de Halloween", label: "Efect Halloween pornit. Apasă pentru a opri." },
    };
    var info = labels[mode];
    button.innerHTML = info.icon;
    button.title = info.title;
    button.setAttribute("aria-label", info.label);
    button.setAttribute("aria-pressed", mode === "off" ? "false" : "true");
    button.classList.toggle("is-on", mode === "snow");
    button.classList.toggle("is-blizzard", mode === "blizzard");
    button.classList.toggle("is-halloween", mode === "halloween");
    // Pe tema de Halloween, butonul arată fancy și când efectul e oprit.
    button.classList.toggle("is-halloween-theme", currentTheme === "halloween");
    button.classList.toggle("is-craciun-theme", currentTheme === "craciun");
  }


  // --- Ghirlanda de globuri sub banner + panoul de setări ---
  var garlandEl = null;
  var panelEl = null;
  var GARLAND = {
    craciun: { wire: "#2e5d33", colors: ["#e63946", "#FFD700", "#4361ee", "#f72585", "#ff9f1c"], special: ["brad"] },
    halloween: { wire: "#3a2a1a", colors: ["#ff7b00", "#ffb703", "#9d4edd", "#ff5400", "#ffd60a"], special: ["dovleac", "fantoma"] },
  };
  var SPECIAL_SVG = {
    brad: "<svg width='34' height='42' viewBox='0 0 34 42'><path d='M17 2 L26 16 H21 L29 28 H5 L13 16 H8 Z' fill='#1e7a3c' stroke='#2ecc71' stroke-width='1.5'/><rect x='14' y='28' width='6' height='6' fill='#7a4a21'/><circle cx='17' cy='12' r='2.4' fill='#FFD700'/><circle cx='12' cy='21' r='2.2' fill='#e63946'/><circle cx='22' cy='21' r='2.2' fill='#4361ee'/><circle cx='17' cy='25' r='2.2' fill='#f72585'/></svg>",
    dovleac: "<svg width='38' height='34' viewBox='0 0 38 34'><ellipse cx='19' cy='19' rx='16' ry='13' fill='#e86a00' stroke='#ffb703' stroke-width='1.5'/><path d='M19 6 q2-5 6-5' stroke='#2e7d32' stroke-width='3' fill='none'/><path d='M11 15 l4 4 h-8 Z M27 15 l4 4 h-8 Z' fill='#2b1600'/><path d='M10 24 q9 6 18 0 l-3 4 h-4 l-2-3 -2 3 h-4 Z' fill='#2b1600'/></svg>",
    fantoma: "<svg width='34' height='40' viewBox='0 0 34 40'><path d='M5 36 V18 a12 12 0 0 1 24 0 V36 l-6-5 -6 5 -6-5 Z' fill='#f4f1ff' stroke='#cdb4ff' stroke-width='1.5'/><circle cx='12' cy='17' r='2.6' fill='#241b3a'/><circle cx='22' cy='17' r='2.6' fill='#241b3a'/><ellipse cx='17' cy='24' rx='3' ry='4' fill='#241b3a'/></svg>",
  };
  var SPECIAL_GLOW = { brad: "#2ecc71", dovleac: "#ff7b00", fantoma: "#cdb4ff" };

  function garlandOn() {
    try { return window.localStorage.getItem("ak_garland") !== "off"; } catch (e) { return true; }
  }
  function garlandAnim() {
    try { return window.localStorage.getItem("ak_garland_anim") || "automat"; } catch (e) { return "automat"; }
  }

  function buildGarland() {
    removeGarland();
    var cfg = GARLAND[currentTheme];
    if (!cfg || !garlandOn()) return;
    garlandEl = document.createElement("div");
    garlandEl.className = "ak-garland";
    garlandEl.setAttribute("aria-hidden", "true");
    var html = "<svg viewBox='0 0 1280 120' preserveAspectRatio='none'><path d='M0,6 Q160,42 320,16 T640,16 T960,16 T1280,6' fill='none' stroke='" + cfg.wire + "' stroke-width='4'/></svg>";
    var total = window.innerWidth < 768 ? 13 : 26;
    for (var i = 0; i < total; i++) {
      var x = total === 1 ? 0.5 : i / (total - 1), y = 8 + Math.sin(x * Math.PI * 4) * 10 + 6;
      var delay = (i % 7) * 0.28 + "s," + (i % 5) * 0.4 + "s";
      if (i % 5 === 2) {
        var sp = cfg.special[Math.floor(i / 5) % cfg.special.length];
        html += "<div class='ak-glob ak-special' style='left:" + x * 100 + "%;top:" + (y - 4) + "px;filter:drop-shadow(0 0 12px " + SPECIAL_GLOW[sp] + ");animation-delay:" + delay + "'>" + SPECIAL_SVG[sp] + "</div>";
      } else {
        var s = (window.innerWidth < 768 ? 15 : 20) + ((i * 7) % 8), c = cfg.colors[i % cfg.colors.length];
        html += "<div class='ak-glob' style='left:" + x * 100 + "%;top:" + y + "px;width:" + s + "px;height:" + s + "px;background:radial-gradient(circle at 35% 30%,#fff8," + c + " 55%);box-shadow:0 0 18px " + c + ";animation-delay:" + delay + "'></div>";
      }
    }
    garlandEl.innerHTML = html;
    document.body.appendChild(garlandEl);
    applyGarlandAnim(garlandAnim());
  }

  function removeGarland() {
    if (garlandEl) { garlandEl.remove(); garlandEl = null; }
  }

  function applyGarlandAnim(mod) {
    if (!garlandEl) return;
    var globs = garlandEl.querySelectorAll(".ak-glob");
    globs.forEach(function (g, i) {
      if (mod === "oprit") g.style.animation = "none";
      else if (mod === "clipire") g.style.animation = "ak-clipire 1.1s ease-in-out " + i * 0.12 + "s infinite alternate";
      else if (mod === "val") g.style.animation = "ak-legan 1.6s ease-in-out " + i * 0.14 + "s infinite alternate, ak-clipire 1.6s ease-in-out " + i * 0.14 + "s infinite alternate";
      else if (mod === "respiratie") g.style.animation = "ak-clipire 3.2s ease-in-out infinite alternate";
      else g.style.animation = "";
    });
  }

  var garlandModes = ["clipire", "val", "respiratie"], garlandMi = 0;
  setInterval(function () {
    if (garlandEl && garlandAnim() === "automat") { applyGarlandAnim(garlandModes[garlandMi % 3]); garlandMi++; }
  }, 8000);

  function buildPanel() {
    removePanel();
    panelEl = document.createElement("div");
    panelEl.className = "ak-effects-panel";
    var craciun = currentTheme === "craciun";
    panelEl.innerHTML =
      (craciun
        ? "<label>Ninsoare <input type='checkbox' id='ak-opt-snow'></label>" +
          "<label>Viscol <input type='checkbox' id='ak-opt-blizzard'></label>"
        : "<label>Efect Halloween <input type='checkbox' id='ak-opt-halloween'></label>") +
      "<label>Globuri <input type='checkbox' id='ak-opt-garland'></label>" +
      "<label>Animație <select id='ak-opt-anim'>" +
      "<option value='automat'>Automată</option><option value='clipire'>Clipire</option>" +
      "<option value='val'>Val</option><option value='respiratie'>Respirație</option>" +
      "<option value='oprit'>Oprită</option></select></label>";
    document.body.appendChild(panelEl);
    var q = function (id) { return panelEl.querySelector(id); };
    if (craciun) {
      q("#ak-opt-snow").checked = mode === "snow" || mode === "blizzard";
      q("#ak-opt-blizzard").checked = mode === "blizzard";
      q("#ak-opt-snow").addEventListener("change", function (e) {
        if (e.target.checked) start(q("#ak-opt-blizzard").checked ? "blizzard" : "snow"); else stop();
      });
      q("#ak-opt-blizzard").addEventListener("change", function (e) {
        if (e.target.checked) { q("#ak-opt-snow").checked = true; start("blizzard"); }
        else if (q("#ak-opt-snow").checked) start("snow");
      });
    } else {
      q("#ak-opt-halloween").checked = mode === "halloween";
      q("#ak-opt-halloween").addEventListener("change", function (e) {
        if (e.target.checked) start("halloween"); else stop();
      });
    }
    q("#ak-opt-garland").checked = garlandOn();
    q("#ak-opt-garland").addEventListener("change", function (e) {
      try { window.localStorage.setItem("ak_garland", e.target.checked ? "on" : "off"); } catch (err) {}
      buildGarland();
    });
    q("#ak-opt-anim").value = garlandAnim();
    q("#ak-opt-anim").addEventListener("change", function (e) {
      try { window.localStorage.setItem("ak_garland_anim", e.target.value); } catch (err) {}
      applyGarlandAnim(e.target.value);
    });
  }

  function removePanel() {
    if (panelEl) { panelEl.remove(); panelEl = null; }
  }

  function togglePanel() {
    if (panelEl) removePanel(); else buildPanel();
  }

  document.addEventListener("click", function (e) {
    if (panelEl && !panelEl.contains(e.target) && e.target !== button) removePanel();
  });

  function buildButton() {
    button = document.createElement("button");
    button.id = "snow-toggle";
    button.className = "snow-toggle";
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", "Pornește ninsoarea");
    button.innerHTML = "&#10052;";
    button.addEventListener("click", function () { hideHint(); togglePanel(); });
    document.body.appendChild(button);
    updateButton();
  }

  function removeButton() {
    if (button) {
      button.remove();
      button = null;
    }
  }

  function buildHint() {
    hint = document.createElement("div");
    hint.id = "snow-hint";
    hint.setAttribute("aria-hidden", "true");
    hint.textContent = THEME_HINT[currentTheme] || "";
    document.body.appendChild(hint);
  }

  function removeHint() {
    if (hint) {
      hint.remove();
      hint = null;
    }
  }

  function showHint() {
    if (hint) hint.classList.add("is-visible");
  }

  function hideHint() {
    if (!hint) return;
    hint.classList.remove("is-visible");
    markHintSeen(currentTheme);
  }

  function buildCanvas() {
    canvas = document.createElement("canvas");
    canvas.id = "snow-canvas";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
  }

  function removeCanvas() {
    if (canvas) {
      canvas.remove();
      canvas = null;
      ctx = null;
    }
  }

  // (Re)configurează totul pentru o temă: la încărcarea paginii și
  // ori de câte ori tema se schimbă din mers (ak:theme-changed).

  // --- Sfântul Valentin: petale-inimă + săgeata lui Cupidon, fără buton ---
  var valTimer = null;
  function stopValentine() {
    if (valTimer) { clearInterval(valTimer); valTimer = null; }
    document.querySelectorAll(".ak-valentine").forEach(function(e){ e.remove(); });
  }
  function startValentine() {
    stopValentine();
    if (prefersReducedMotion()) return;
    var style = document.createElement("style");
    style.className = "ak-valentine";
    style.textContent = ".ak-petal{position:fixed;top:-30px;z-index:9998;pointer-events:none;color:#ff7aa8;animation:ak-fall linear forwards;text-shadow:0 0 8px #ff4d7e88}@keyframes ak-fall{to{transform:translateY(110vh) rotate(320deg)}}.ak-arrow{position:fixed;z-index:9999;pointer-events:none;font-size:34px;filter:drop-shadow(0 0 6px #ff4d7e)}.ak-inlove{animation:ak-loveglow 3.4s ease-in-out forwards}@keyframes ak-loveglow{0%{filter:drop-shadow(0 0 0 #ff4d7e00) saturate(1)}18%{filter:drop-shadow(0 0 22px #ff4d7ecc) saturate(1.45)}55%{filter:drop-shadow(0 0 14px #ff7aa8aa) saturate(1.3)}100%{filter:drop-shadow(0 0 0 #ff4d7e00) saturate(1)}}.ak-heartburst{position:fixed;z-index:10000;pointer-events:none;color:#ff5c8a;font-size:20px;animation:ak-burst 2.6s ease-out forwards}@keyframes ak-burst{to{transform:translateY(-70px) scale(1.6);opacity:0}}";
    document.head.appendChild(style);
    function petal() {
      var e = document.createElement("div");
      e.className = "ak-petal ak-valentine";
      e.innerHTML = "<svg width='26' height='26' viewBox='0 0 24 24'><defs><linearGradient id='pg' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#ffb3c9'/><stop offset='1' stop-color='#ff4d7e'/></linearGradient></defs><path d='M12 21 C5 15 2 11 2 7.5 C2 4.5 4.5 2 7.5 2 C9.5 2 11.2 3 12 4.5 C12.8 3 14.5 2 16.5 2 C19.5 2 22 4.5 22 7.5 C22 11 19 15 12 21Z' fill='url(#pg)' opacity='.92'/></svg>";
      e.style.left = Math.random() * 100 + "vw";
      e.style.fontSize = (12 + Math.random() * 16) + "px";
      e.style.opacity = .45 + Math.random() * .5;
      e.style.animationDuration = (7 + Math.random() * 7) + "s";
      document.body.appendChild(e);
      setTimeout(function(){ e.remove(); }, 15000);
    }
    for (var i = 0; i < 14; i++) setTimeout(petal, i * 450);
    function arrow() {
      var logo = document.querySelector(".logo-text-image");
      var saber = document.querySelector("#saber-avatar");
      var pool = [];
      if (logo) pool.push({ el: logo, kind: "logo" });
      if (saber) pool.push({ el: saber, kind: "saber" });
      var pick = pool.length && Math.random() < .7 ? pool[Math.floor(Math.random() * pool.length)] : null;
      var fromLeft = Math.random() < .5;
      var sx = fromLeft ? -110 : innerWidth + 110;
      var sy = 60 + Math.random() * innerHeight * .45;
      var tx, ty;
      if (pick) {
        var r = pick.el.getBoundingClientRect();
        var a0 = Math.random() * Math.PI * 2;
        tx = r.left + r.width / 2 + Math.cos(a0) * r.width / 2;
        ty = r.top + r.height / 2 + Math.sin(a0) * r.height / 2;
        // Vine perpendicular pe contur, ca într-o țintă: pornește pe
        // direcția normalei din punctul de impact, spre exterior.
        var reach = Math.max(innerWidth, innerHeight);
        sx = tx + Math.cos(a0) * reach;
        sy = ty + Math.sin(a0) * reach;
      } else {
        tx = fromLeft ? innerWidth + 140 : -140;
        ty = sy + 140 + Math.random() * 220;
      }
      var a = document.createElement("div");
      a.className = "ak-arrow ak-valentine";
      a.innerHTML = "<svg width='92' height='30' viewBox='0 0 92 30'><path d='M8 15 H74' stroke='#c98a3d' stroke-width='4' stroke-linecap='round'/><path d='M74 6 L90 15 L74 24 L79 15Z' fill='#e8b04b' stroke='#a86f1f'/><path d='M8 15 L2 4 L16 9 L12 15 L16 21 L2 26Z' fill='#ff8fab'/><path d='M46 8 C43 4 37 6 38 10 C39 13 43 15 46 18 C49 15 53 13 54 10 C55 6 49 4 46 8Z' fill='#ff4d7e'/></svg>";
      a.style.width = "92px"; a.style.height = "30px"; a.style.marginLeft = "-84px"; a.style.marginTop = "-15px"; a.style.transformOrigin = "84px 15px";
      a.style.left = sx + "px"; a.style.top = sy + "px";
      document.body.appendChild(a);
      var ang = Math.atan2(ty - sy, tx - sx) * 180 / Math.PI;
      var dist = Math.hypot(tx - sx, ty - sy);
      var dur = Math.max(1200, dist * 1.25);
      var anim = a.animate([
        { transform: "translate(0,0) rotate(" + ang + "deg)", opacity: 0 },
        { transform: "translate(" + (tx - sx) * .12 + "px," + (ty - sy) * .12 + "px) rotate(" + ang + "deg)", opacity: 1, offset: .12 },
        { transform: "translate(" + (tx - sx) + "px," + (ty - sy) + "px) rotate(" + ang + "deg)", opacity: pick ? 1 : 0 }
      ], { duration: dur, easing: "cubic-bezier(.25,.6,.35,1)", fill: "forwards" });
      anim.onfinish = function() {
        if (!pick) { a.remove(); return; }
        var hit = pick.el;
        a.animate([
          { transform: "translate(" + (tx - sx) + "px," + (ty - sy) + "px) rotate(" + (ang - 6) + "deg)", opacity: 1 },
          { transform: "translate(" + (tx - sx) + "px," + (ty - sy) + "px) rotate(" + (ang + 4) + "deg)", opacity: 1 },
          { transform: "translate(" + (tx - sx) + "px," + (ty - sy) + "px) rotate(" + (ang - 2) + "deg)", opacity: 1 },
          { transform: "translate(" + (tx - sx) + "px," + (ty - sy) + "px) rotate(" + ang + "deg)", opacity: 1 }
        ], { duration: 600, easing: "ease-out", fill: "forwards" });
        hit.animate([{ transform: "translateX(0)" }, { transform: "translateX(3px)" }, { transform: "translateX(-2px)" }, { transform: "translateX(0)" }], { duration: 340 });
        hit.classList.add("ak-inlove");
        for (var j = 0; j < 7; j++) {
          var h = document.createElement("div");
          h.className = "ak-heartburst ak-valentine"; h.textContent = "♥";
          h.style.left = (tx + (Math.random() * 90 - 45)) + "px";
          h.style.top = (ty + (Math.random() * 40 - 20)) + "px";
          document.body.appendChild(h);
          setTimeout(function(el){ return function(){ el.remove(); }; }(h), 2700);
        }
        setTimeout(function() {
          a.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1000, easing: "ease-in-out", fill: "forwards" }).onfinish = function(){ a.remove(); };
          setTimeout(function(){ hit.classList.remove("ak-inlove"); }, 700);
        }, 2600);
      };
    }
    valTimer = setInterval(function(){ petal(); if (Math.random() < .28) arrow(); }, 1400);
    setTimeout(arrow, 2500);
  }


  // --- Primăvară: petale căzând + fluturi, fără buton ---
  function startSpring() {
    stopValentine();
    if (prefersReducedMotion()) return;
    var style = document.createElement("style");
    style.className = "ak-valentine";
    style.textContent = ".ak-spetal{position:fixed;top:-30px;z-index:9998;pointer-events:none;animation:ak-fall linear forwards}.ak-butterfly{position:fixed;z-index:9999;pointer-events:none;transition:opacity 1s ease}";
    document.head.appendChild(style);
    function petal() {
      var e = document.createElement("div");
      e.className = "ak-spetal ak-valentine";
      var colors = ["#ffb3c9", "#ffd9ec", "#fff3b0", "#c8f2c0"];
      var c = colors[Math.floor(Math.random() * colors.length)];
      e.innerHTML = "<svg width='22' height='22' viewBox='0 0 24 24'><path d='M12 2 C17 7 17 14 12 22 C7 14 7 7 12 2Z' fill='" + c + "' opacity='.9'/></svg>";
      e.style.left = Math.random() * 100 + "vw";
      e.style.animationDuration = (8 + Math.random() * 7) + "s";
      document.body.appendChild(e);
      setTimeout(function(){ e.remove(); }, 16000);
    }
    function butterfly() {
      var b = document.createElement("div");
      b.className = "ak-butterfly ak-valentine";
      b.innerHTML = "<svg width='34' height='26' viewBox='0 0 34 26'><ellipse cx='9' cy='9' rx='8' ry='6' fill='#ffb3c9'/><ellipse cx='25' cy='9' rx='8' ry='6' fill='#c9a7eb'/><ellipse cx='10' cy='19' rx='6' ry='5' fill='#ffd9ec'/><ellipse cx='24' cy='19' rx='6' ry='5' fill='#b8e6ff'/><rect x='15.5' y='4' width='3' height='18' rx='1.5' fill='#5b4a68'/></svg>";
      var sx = Math.random() < .5 ? -50 : innerWidth + 50;
      var sy = 80 + Math.random() * innerHeight * .5;
      b.style.left = sx + "px"; b.style.top = sy + "px"; b.style.opacity = "0";
      document.body.appendChild(b);
      requestAnimationFrame(function(){ b.style.opacity = "1"; });
      var tx = sx < 0 ? innerWidth + 60 : -60;
      var ty = sy + (Math.random() * 160 - 80);
      var anim = b.animate([
        { transform: "translate(0,0) rotate(0deg)" },
        { transform: "translate(" + (tx - sx) * .35 + "px," + (ty - sy) * .35 - 40 + "px) rotate(-8deg)", offset: .35 },
        { transform: "translate(" + (tx - sx) * .7 + "px," + (ty - sy) * .7 + 30 + "px) rotate(8deg)", offset: .7 },
        { transform: "translate(" + (tx - sx) + "px," + (ty - sy) + "px) rotate(0deg)" }
      ], { duration: 14000, easing: "ease-in-out", fill: "forwards" });
      anim.onfinish = function(){ b.remove(); };
    }
    for (var i = 0; i < 12; i++) setTimeout(petal, i * 500);
    valTimer = setInterval(function(){ petal(); if (Math.random() < .12) butterfly(); }, 1500);
    setTimeout(butterfly, 3000);
  }

  function configure(theme) {
    currentTheme = theme;
    if (theme === "valentin") { stop(); removeGarland(); removePanel(); removeButton(); removeHint(); removeCanvas(); startValentine(); return; }
    stopValentine();
    var modes = themeModes(theme);

    // Tema normală: niciun buton, niciun efect.
    if (modes.length === 0) {
      stop();
      removeGarland();
      removePanel();
      removeButton();
      removeHint();
      removeCanvas();
      return;
    }

    buildGarland();
    removePanel();
    if (!canvas) buildCanvas();
    if (!button) buildButton();
    if (!hint) buildHint();
    hint.textContent = THEME_HINT[theme] || (snowSeason ? THEME_HINT.craciun : "");

    // Dacă vizitatorul are deja o alegere salvată valabilă pentru tema
    // asta, o respectăm. Altfel, la prima vizită pe temă pornește
    // implicit efectul temei și apare mesajul. Nu pornim nimic singuri
    // dacă vizitatorul preferă mișcare redusă.
    var saved = loadPreference();
    if (saved !== null) {
      if (saved === "off") stop();
      else if (!prefersReducedMotion()) start(saved);
      else {
        mode = "off";
        updateButton();
      }
    } else if (!prefersReducedMotion()) {
      start(THEME_DEFAULT[theme] || "snow");
      if (!hintSeen(theme)) showHint();
    } else {
      mode = "off";
      updateButton();
    }
  }

  function buildBackground() {
    if (document.querySelector(".ak-bg")) return;
    var bg = document.createElement("div");
    bg.className = "ak-bg";
    bg.setAttribute("aria-hidden", "true");
    document.body.prepend(bg);
  }

  function init() {
    buildBackground();
    window.addEventListener("resize", function () {
      if (mode !== "off") resize();
    });

    // Pauză când fila nu se vede — nu consumă resurse degeaba.
    document.addEventListener("visibilitychange", function () {
      if (mode === "off") return;
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    });

    // Tema se poate schimba din mers (site-ul static o ia din
    // /api/site-state); reconfigurăm butonul și efectele.
    window.addEventListener("ak:theme-changed", function (e) {
      var next =
        (e && e.detail && e.detail.theme) || window.__AK_THEME || "normal";
      if (e && e.detail && typeof e.detail.snowSeason === "boolean") snowSeason = e.detail.snowSeason;
      configure(next);
    });

    configure(window.__AK_THEME || "normal");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
