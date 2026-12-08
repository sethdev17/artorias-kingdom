// ============================================================
// NINSOARE + VISCOL — animație lină de fulgi, cu buton în 3 stări:
// oprit -> ninsoare -> viscol -> oprit...
// Butonul apare în dreapta-jos pe toate paginile. Alegerea se ține
// minte în localStorage (ak_snow = "off" / "snow" / "blizzard").
// Implicit: oprită.
// ============================================================

(function () {
  "use strict";

  var STORAGE_KEY = "ak_snow";
  var FLAKE_COUNT = 120;
  var STREAK_COUNT = 16;

  var MODES = ["off", "snow", "blizzard"];

  var canvas = null;
  var ctx = null;
  var flakes = [];
  var streaks = [];
  var rafId = null;
  var lastTime = 0;
  var mode = "off";
  var button = null;

  function loadPreference() {
    try {
      var saved = window.localStorage.getItem(STORAGE_KEY);
      return MODES.indexOf(saved) !== -1 ? saved : "off";
    } catch (err) {
      return "off";
    }
  }

  function savePreference(value) {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch (err) {
      // localStorage indisponibil (mod privat etc.) — merge pe sesiune.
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

  // Vântul, în pixeli pe secundă, de la stânga la dreapta.
  // Variază în rafale, ca să nu bată mecanic, uniform.
  function windAt(timeSec) {
    return 170 + 110 * Math.sin(timeSec * 0.45) + 70 * Math.sin(timeSec * 1.15 + 1.2);
  }

  function resize() {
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

  function tick(nowMs) {
    if (mode === "off") return;
    var dt = Math.min((nowMs - lastTime) / 1000, 0.05); // maxim 50ms per cadru
    lastTime = nowMs;
    var timeSec = nowMs / 1000;
    var width = window.innerWidth;
    var height = window.innerHeight;
    var blizzard = mode === "blizzard";
    // În ninsoare, vântul abia se simte; în viscol bate tare, în rafale.
    var wind = blizzard ? windAt(timeSec) : windAt(timeSec) * 0.12;

    ctx.clearRect(0, 0, width, height);
    if (blizzard) drawStreaks(dt, timeSec, wind);
    for (var i = 0; i < flakes.length; i++) {
      var flake = flakes[i];
      flake.y += flake.speed * (blizzard ? 1.35 : 1) * dt;
      flake.x += wind * flake.windFactor * dt;
      if (flake.y - flake.radius > height) {
        flakes[i] = makeFlake(width, height, false);
        flake = flakes[i];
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
    flakes = [];
    for (var i = 0; i < FLAKE_COUNT; i++) {
      flakes.push(makeFlake(window.innerWidth, window.innerHeight, true));
    }
    streaks = [];
    for (var j = 0; j < STREAK_COUNT; j++) {
      streaks.push(makeStreak(window.innerWidth, window.innerHeight));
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

  // Un click trece la starea următoare: oprit -> ninsoare -> viscol -> oprit.
  function nextMode() {
    var idx = MODES.indexOf(mode);
    var next = MODES[(idx + 1) % MODES.length];
    savePreference(next);
    if (next === "off") stop();
    else start(next);
  }

  function updateButton() {
    if (!button) return;
    var labels = {
      off: { icon: "&#10052;", title: "Pornește ninsoarea", label: "Pornește ninsoarea" },
      snow: { icon: "&#10052;", title: "Treci la viscol", label: "Ninsoare pornită. Apasă pentru viscol." },
      blizzard: { icon: "&#128168;", title: "Oprește viscolul", label: "Viscol pornit. Apasă pentru a opri." },
    };
    var info = labels[mode];
    button.innerHTML = info.icon;
    button.title = info.title;
    button.setAttribute("aria-label", info.label);
    button.setAttribute("aria-pressed", mode === "off" ? "false" : "true");
    button.classList.toggle("is-on", mode === "snow");
    button.classList.toggle("is-blizzard", mode === "blizzard");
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

  function buildCanvas() {
    canvas = document.createElement("canvas");
    canvas.id = "snow-canvas";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
  }

  function init() {
    buildCanvas();
    buildButton();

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

    // Dacă vizitatorul a lăsat ninsoarea sau viscolul pornite, pornesc din nou.
    // Nu pornim singuri dacă preferă mișcare redusă.
    var prefersReducedMotion =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var saved = loadPreference();
    if (saved !== "off" && !prefersReducedMotion) start(saved);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
