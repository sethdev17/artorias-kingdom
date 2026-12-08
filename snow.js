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

  function themeModes(theme) {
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
  }

  function buildButton() {
    button = document.createElement("button");
    button.id = "snow-toggle";
    button.className = "snow-toggle";
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", "Pornește ninsoarea");
    button.innerHTML = "&#10052;";
    button.addEventListener("click", nextMode);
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
  function configure(theme) {
    currentTheme = theme;
    var modes = themeModes(theme);

    // Tema normală: niciun buton, niciun efect.
    if (modes.length === 0) {
      stop();
      removeButton();
      removeHint();
      removeCanvas();
      return;
    }

    if (!canvas) buildCanvas();
    if (!button) buildButton();
    if (!hint) buildHint();
    hint.textContent = THEME_HINT[theme] || "";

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
      start(THEME_DEFAULT[theme]);
      if (!hintSeen(theme)) showHint();
    } else {
      mode = "off";
      updateButton();
    }
  }

  function init() {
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
