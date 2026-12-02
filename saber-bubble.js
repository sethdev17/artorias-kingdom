// ============================================================
// Saber — bula de text animată a cardului de pe prima pagină.
//
// Funcții:
//   • salut în funcție de ora vizitatorului + limba browserului
//   • reacții contextuale când te întorci de pe Contact / Reguli / Comenzi
//   • reacții scurte la hover pe linkurile interne ale site-ului
//   • „pat pat” pe avatar (easter egg), cu particule
//   • scriere cu efect de mașină de scris, fără să spargă emoji-urile
//
// Starea se păstrează în localStorage, doar local, fără date personale.
// Cardul rămâne lipit la scroll din CSS (.saber-widget { position: sticky }).
// ============================================================

(function () {
  'use strict';

  const STORAGE_KEY = 'ak:saber:bubble:v1';
  const CONTEXT_WINDOW_MS = 45 * 60 * 1000; // 45 de minute
  const TYPE_SPEED_MS = 26;

  const bubble = document.getElementById('saber-bubble');
  const bubbleText = document.getElementById('saber-bubble-text');
  const bubbleCaret = document.getElementById('saber-bubble-caret');
  const avatarWrap = document.getElementById('saber-avatar-wrap');

  const reduceMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

  // ---------- limbă ----------
  function currentLanguage() {
    const htmlLang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    const navLang = (navigator.language || '').toLowerCase();
    const lang = htmlLang.startsWith('en') || navLang.startsWith('en') ? 'en' : 'ro';
    return lang;
  }

  // ---------- stare locală ----------
  function loadState() {
    const fallback = { counts: {}, lastPage: '', lastAt: 0, lastLine: '', pats: 0 };
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        counts: parsed && typeof parsed.counts === 'object' && parsed.counts ? parsed.counts : {},
        lastPage: typeof parsed.lastPage === 'string' ? parsed.lastPage : '',
        lastAt: Number(parsed.lastAt) || 0,
        lastLine: typeof parsed.lastLine === 'string' ? parsed.lastLine : '',
        pats: Number(parsed.pats) || 0,
      };
    } catch {
      return fallback;
    }
  }

  function saveState(state) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // localStorage poate fi blocat — site-ul funcționează și fără el.
    }
  }

  // ---------- pagina curentă ----------
  function currentPageKey() {
    let path = window.location.pathname.replace(/^\/(en|ro)(?=\/|$)/, '') || '/';
    path = path.replace(/\/+$/, '') || '/';
    if (path === '/' || path === '/index.html') return 'home';
    if (path.startsWith('/contact')) return 'contact';
    if (path.startsWith('/termeni')) return 'rules';
    if (path.startsWith('/comenzi-saber')) return 'commands';
    return 'other';
  }

  function pageLabel(key) {
    if (key === 'contact') return currentLanguage() === 'en' ? 'Contact' : 'Contact';
    if (key === 'rules') return currentLanguage() === 'en' ? 'Rules' : 'Reguli';
    if (key === 'commands') return currentLanguage() === 'en' ? 'Commands' : 'Comenzi';
    return '';
  }

  // ---------- texte ----------
  const RO = {
    greetings: {
      morning: ['Bună dimineața! ☀️', 'Neața! ☕', 'Bună dimineața! Ai dormit destul? 👀'],
      afternoon: ['Bună ziua! 🌤️', 'Salut! ☀️', 'Bună! Te-ai oprit exact unde trebuie. ✨'],
      evening: ['Bună seara! 🌙', 'Seară bună! ✨', 'Bună seara! Serverul e mai viu seara, știai? 👀'],
      night: ['Bună noaptea! 🌟', 'Noaptea bună! 🌙', 'Ooh, un noctambul! 🌙'],
    },
    firstVisit: 'Eu sunt Saber, botul comunității. Treci pe la Comenzi să vezi ce pot face. ⚔️',
    returning: [
      'Bine ai revenit! Ce mai faci? 🌸',
      'Iar pe aici? Mă bucur că ți-a plăcut. 😄',
      'Ne vedem des azi — îmi place asta. ✨',
      'Încă o vizită? Serverul te-a cucerit, recunoaște. 😌',
      'Te plimbi prin site? Ia loc, e loc pentru toți. 🍵',
    ],
    context: {
      contact: [
        'Ai trecut pe la Contact? Dacă ai scris ceva, îți răspundem cât de curând. 💌',
        'Am văzut că ai vizitat pagina de Contact. Sper că nu te-ai răzgândit! 👀',
        'Formularul de contact e mereu deschis dacă vrei să ne scrii. ✍️',
      ],
      rules: [
        'Ai citit regulile? Sunt scurte și ne ajută să ținem comunitatea chill. 🛡️',
        'Ai trecut pe la Reguli — respect! Majoritatea sar peste ele. 😅',
        'Regulile sunt acolo ca să ne simțim toți bine, nu ca să strice distracția. 📜',
      ],
      commands: [
        'Ai văzut comenzile mele? Sunt mai multe decât credeai, nu-i așa? ⚔️',
        'Dacă ai nevoie de ajutor cu o comandă, întreabă-mă pe Discord. 🤖',
        'Ai fost la Comenzi? Încearcă /help pe server, îți arăt tot. ✨',
      ],
    },
    hover: {
      contact: 'Scrie-ne! Nu mușcăm. 💌',
      rules: 'Reguli scurte, comunitate faină. 📜',
      commands: 'Am o grămadă de comenzi, te aștept. ⚔️',
      discord: 'Te aștept pe server! 🎮',
      home: 'Aici începe povestea. ✨',
      default: ['Hmm, bună alegere. 👀', 'Te urmăresc... cu drag. ✨', 'Aproape de un click bun. 😉'],
    },
    pat: [
      'Pat pat! ♡ Mă rumeni? 🥰',
      'Hei, mângâierea e tehnică avansată! ✨',
      'Mai încet, îmi strici părul. 😤 (dar continuă)',
      'Pat pat! Acum sunt oficial a ta. 💛',
      'Aww, pat pat! Ești drăguț. 🌸',
    ],
  };

  const EN = {
    greetings: {
      morning: ['Good morning! ☀️', 'Morning! ☕', 'Good morning! Slept well? 👀'],
      afternoon: ['Good afternoon! 🌤️', 'Hey there! ☀️', 'Good afternoon! ✨'],
      evening: ['Good evening! 🌙', 'Evening! ✨', 'Good evening! The server is livelier at night. 👀'],
      night: ['Good night! 🌟', 'Late night, huh? 🌙', 'A night owl! 🌙'],
    },
    firstVisit: 'I am Saber, the community bot. Check out Commands to see what I can do. ⚔️',
    returning: [
      'Welcome back! How are you? 🌸',
      'Here again? Glad you liked it. 😄',
      'Nice to see you so often. ✨',
      'Another visit? The server got you. 😌',
    ],
    context: {
      contact: [
        'Visited Contact? If you wrote something, we will reply soon. 💌',
        'I saw you checked the Contact page. Hope you did not change your mind! 👀',
      ],
      rules: [
        'Read the rules? They keep the community chill. 🛡️',
        'Thanks for reading the rules — most people skip them. 😅',
      ],
      commands: [
        'Saw my commands? There are more than you thought. ⚔️',
        'Need help with a command? Ask me on Discord. 🤖',
      ],
    },
    hover: {
      contact: 'Write to us! We do not bite. 💌',
      rules: 'Short rules, lovely community. 📜',
      commands: 'Lots of commands waiting for you. ⚔️',
      discord: 'See you on the server! 🎮',
      home: 'The story starts here. ✨',
      default: ['Nice choice. 👀', 'Following you... lovingly. ✨', 'One click away. 😉'],
    },
    pat: ['Pat pat! ♡', 'Careful, advanced technique! ✨', 'Pat pat! Officially yours now. 💛'],
  };

  const copy = currentLanguage() === 'en' ? EN : RO;

  function pick(list, avoid) {
    if (!Array.isArray(list) || !list.length) return '';
    if (list.length === 1) return list[0];
    let value = list[Math.floor(Math.random() * list.length)];
    for (let i = 0; i < 4 && value === avoid; i += 1) {
      value = list[Math.floor(Math.random() * list.length)];
    }
    return value;
  }

  function timeBucket() {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'morning';
    if (hour >= 12 && hour < 18) return 'afternoon';
    if (hour >= 18 && hour < 22) return 'evening';
    return 'night';
  }

  function greeting() {
    return pick(copy.greetings[timeBucket()]);
  }

  // ---------- bulă ----------
  let typingTimer = null;
  let hideTimer = null;
  let showToken = 0;
  let bubbleVisible = false;

  function clearTimers() {
    if (typingTimer) {
      window.clearInterval(typingTimer);
      typingTimer = null;
    }
    if (hideTimer) {
      window.clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function hideBubble(immediate) {
    if (!bubble) return;
    clearTimers();
    showToken += 1;
    bubble.classList.remove('is-visible');
    bubble.classList.remove('is-typing');
    bubbleVisible = false;
    if (immediate) {
      bubble.hidden = true;
      return;
    }
    window.setTimeout(() => {
      if (!bubbleVisible) bubble.hidden = true;
    }, 320);
  }

  function typeText(text, token, onDone) {
    const chars = Array.from(text);
    let index = 0;
    bubbleText.textContent = '';
    bubble.classList.add('is-typing');

    typingTimer = window.setInterval(() => {
      if (token !== showToken) {
        window.clearInterval(typingTimer);
        typingTimer = null;
        return;
      }
      if (index >= chars.length) {
        window.clearInterval(typingTimer);
        typingTimer = null;
        bubble.classList.remove('is-typing');
        onDone();
        return;
      }
      // Grupăm 1-2 caractere ca textul lung să nu dureze o veșnicie.
      const step = chars.length > 90 ? 2 : 1;
      bubbleText.textContent += chars.slice(index, index + step).join('');
      index += step;
    }, TYPE_SPEED_MS);
  }

  function showBubble(text, options) {
    if (!bubble || !bubbleText || !text) return;
    const opts = options || {};
    const duration = Math.max(
      opts.duration || 0,
      3200 + Math.min(String(text).length * 55, 6000),
    );

    clearTimers();
    showToken += 1;
    const token = showToken;

    bubble.hidden = false;
    bubbleVisible = true;
    // Permitem tranziția CSS după ce elementul a devenit vizibil.
    window.requestAnimationFrame(() => {
      if (token === showToken) bubble.classList.add('is-visible');
    });

    if (reduceMotion) {
      bubbleText.textContent = text;
      bubble.classList.remove('is-typing');
      hideTimer = window.setTimeout(() => hideBubble(false), duration);
      return;
    }

    typeText(text, token, () => {
      if (token !== showToken) return;
      hideTimer = window.setTimeout(() => hideBubble(false), duration);
    });
  }

  // ---------- vizite + mesaj la intrarea pe prima pagină ----------
  const state = loadState();
  const pageKey = currentPageKey();
  const previousPage = state.lastPage;
  const previousAt = state.lastAt;

  state.counts[pageKey] = (state.counts[pageKey] || 0) + 1;
  state.lastPage = pageKey;
  state.lastAt = Date.now();
  saveState(state);

  function homeMessage() {
    const isReturningFromContext =
      previousPage &&
      previousPage !== 'home' &&
      previousPage !== 'other' &&
      Date.now() - previousAt < CONTEXT_WINDOW_MS &&
      Array.isArray(copy.context[previousPage]);

    if (isReturningFromContext) {
      const label = pageLabel(previousPage);
      const line = pick(copy.context[previousPage], state.lastLine);
      // Alternăm între „Bună seara! ...” și mesajul contextual.
      const useGreeting = Math.random() < 0.5;
      return {
        text: useGreeting && label ? `${greeting()} ${line}` : line,
        line,
      };
    }

    if ((state.counts.home || 1) > 1) {
      const line = pick(copy.returning, state.lastLine);
      return { text: line, line };
    }

    return { text: `${greeting()} ${copy.firstVisit}`, line: copy.firstVisit };
  }

  if (pageKey === 'home' && bubble) {
    const delay = reduceMotion ? 600 : 900;
    window.setTimeout(() => {
      const message = homeMessage();
      state.lastLine = message.line;
      saveState(state);
      showBubble(message.text);
    }, delay);
  }

  // ---------- hover pe linkurile interne ----------
  let lastHoverAt = 0;
  let hoverLine = '';

  function hoverReactionFor(link) {
    const explicit = link.getAttribute('data-saber');
    if (explicit) return explicit;

    const href = (link.getAttribute('href') || '').toLowerCase();
    const text = (link.textContent || '').toLowerCase();

    if (href.includes('/contact') || text.includes('contact')) return copy.hover.contact;
    if (href.includes('/termeni') || text.includes('regul') || text.includes('termeni')) return copy.hover.rules;
    if (href.includes('/comenzi-saber') || text.includes('comenzi')) return copy.hover.commands;
    if (href.includes('discord')) return copy.hover.discord;
    if (href === '/' || href.startsWith('/#') || text.includes('acas')) return copy.hover.home;
    return pick(copy.hover.default, hoverLine);
  }

  function isInternalLink(link) {
    if (!link || link.closest('#saber-widget')) return false;
    const href = link.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return false;
    if (href.startsWith('/')) return true;
    try {
      const url = new URL(href, window.location.href);
      return url.origin === window.location.origin;
    } catch {
      return false;
    }
  }

  document.addEventListener('mouseover', (event) => {
    const link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!link || !isInternalLink(link)) return;

    const now = Date.now();
    if (now - lastHoverAt < 1400) return;
    lastHoverAt = now;

    const line = hoverReactionFor(link);
    if (!line) return;
    hoverLine = line;
    showBubble(line, { duration: 2200 });
  });

  document.addEventListener('mouseout', (event) => {
    const link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!link) return;
    if (link.contains(event.relatedTarget)) return;
    // Ascundem doar reacția scurtă de hover, nu și mesajul principal.
    if (bubbleVisible && bubbleText && bubbleText.textContent === hoverLine) {
      hideBubble(false);
    }
  });

  // ---------- „pat pat” pe avatar ----------
  let lastPatAt = 0;

  function spawnPatParticles() {
    if (!avatarWrap || reduceMotion) return;
    for (let i = 0; i < 7; i += 1) {
      const particle = document.createElement('span');
      particle.className = 'saber-pat-particle';
      particle.textContent = i % 2 === 0 ? '♡' : '✦';
      particle.style.left = `${18 + Math.random() * 64}%`;
      particle.style.top = `${30 + Math.random() * 45}%`;
      particle.style.animationDelay = `${Math.random() * 0.15}s`;
      avatarWrap.appendChild(particle);
      window.setTimeout(() => particle.remove(), 1100);
    }
  }

  function pat() {
    const now = Date.now();
    if (now - lastPatAt < 900) return;
    lastPatAt = now;

    avatarWrap.classList.add('is-patted');
    window.setTimeout(() => avatarWrap.classList.remove('is-patted'), 650);

    spawnPatParticles();
    state.pats = (state.pats || 0) + 1;
    saveState(state);

    const line = pick(copy.pat, state.lastLine);
    state.lastLine = line;
    saveState(state);
    showBubble(line, { duration: 2800 });
  }

  if (avatarWrap) {
    avatarWrap.addEventListener('mouseenter', pat);
    // Pe telefon nu există hover, dar atingerea funcționează.
    avatarWrap.addEventListener('click', (event) => {
      event.preventDefault();
      pat();
    });
  }
})();
