// ============================================================
// Saber — bula de text animată a cardului de pe prima pagină.
//
// Funcții:
//   • salut în funcție de ora vizitatorului + limba browserului
//   • reacții contextuale când te întorci de pe Contact / Reguli / Comenzi
//   • reacții scurte la hover pe linkurile interne ale site-ului
//   • „pat pat” pe avatar (easter egg), cu particule și replici speciale la milestone-uri
//   • reacție la pauză lungă (30 s fără interacțiune) și la click pe logo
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
  // Ordinea contează: întâi limba aleasă pe site (Weglot / prefix /en/),
  // apoi limba declarată de pagină, apoi limba browserului.
  // Astfel, pe site-ul românesc Saber vorbește română chiar dacă browserul
  // vizitatorului e pe engleză; dacă utilizatorul comută site-ul pe EN,
  // Saber trece și el pe engleză.
  function detectLanguage() {
    try {
      if (window.Weglot && typeof window.Weglot.getCurrentLang === 'function') {
        const weglotLang = String(window.Weglot.getCurrentLang() || '').toLowerCase();
        if (weglotLang.startsWith('en')) return 'en';
        if (weglotLang.startsWith('ro')) return 'ro';
      }
    } catch {
      // Weglot poate să nu fie încă încărcat.
    }

    const path = (window.location.pathname || '').toLowerCase();
    if (/^\/en(\/|$)/.test(path)) return 'en';

    const htmlLang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (htmlLang.startsWith('en')) return 'en';
    if (htmlLang.startsWith('ro')) return 'ro';

    const navLang = (navigator.language || '').toLowerCase();
    if (navLang.startsWith('en')) return 'en';
    if (navLang.startsWith('ro')) return 'ro';

    return 'ro';
  }

  // ---------- stare locală ----------
  function loadState() {
    const fallback = { counts: {}, lastPage: '', lastAt: 0, lastLine: '', pats: 0, lastMaintenance: '', lastEventKey: '', lastEveningSlot: '', lastPollKey: '' };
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
        lastMaintenance: typeof parsed.lastMaintenance === 'string' ? parsed.lastMaintenance : '',
        lastEventKey: typeof parsed.lastEventKey === 'string' ? parsed.lastEventKey : '',
        lastEveningSlot: typeof parsed.lastEveningSlot === 'string' ? parsed.lastEveningSlot : '',
        lastPollKey: typeof parsed.lastPollKey === 'string' ? parsed.lastPollKey : '',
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

  // ---------- texte ----------
  const RO = {
    greetings: {
      morning: ['Bună dimineața! ☀️', 'Neața! ☕', 'Bună dimineața! Ai dormit destul? 👀'],
      afternoon: ['Bună ziua! 🌤️', 'Salut! ☀️', 'Bună! Te-ai oprit exact unde trebuie. ✨', 'Ce-ai mâncat bun la prânz? 🍽️'],
      evening: ['Bună seara! 🌙', 'Seară bună! ✨', 'Bună seara! Serverul e mai viu seara, știai? 👀', 'Dacă tot te relaxezi, ce-ai zice să intri pe server să vorbești cu noi așa de seară? 🤭', 'Că tot e seară, ce-ai zice de o vorbă? 😊'],
      night: ['Bună noaptea! 🌟', 'Noaptea bună! 🌙', 'Ooh, un noctambul! 🌙', 'Wow, dar ce cauți atât de târziu pe aici, ai chef de-o vorbă? 😄', 'E cam târziu, cred că ar fi cazul să te culci. 🌙'],
    },
    firstVisit: [
      'Eu sunt Saber, botul comunității. Treci pe la Comenzi să vezi ce pot face. ⚔️',
      'Bine ai venit, cetățene, eu sunt Saber, apărătoarea acestui Regat! ⚔️',
      'Salut, bine ai venit pe la noi. Poți accesa pagina de Contact dacă vrei să ne cunoști mai bine. 😄',
    ],
    returning: [
      'Bine ai revenit! Ce mai faci? 🌸',
      'Iar pe aici? Mă bucur că ți-a plăcut. 😄',
      'Ne vedem des azi — îmi place asta. ✨',
      'Încă o vizită? Serverul te-a cucerit, recunoaște. 😌',
      'Te plimbi prin site? Ia loc, e loc pentru toți. 🍵',
      'Îți place compania noastră, nu-i așa? 😌',
      'Nu știam că îți place atât de mult la noi. Ce zici, ni te alături? 😄',
    ],
    returningLong: [
      'A trecut ceva de când ne-am văzut. Mi-a fost dor! 🌸',
      'În sfârșit! Credeam că ai uitat de noi. 😄',
    ],
    context: {
      contact: [
        'Ai trecut pe la Contact? Dacă ai scris ceva, îți răspundem cât de curând. 💌',
        'Am văzut că ai vizitat pagina de Contact. Sper că nu te-ai răzgândit! 👀',
        'Formularul de contact e mereu deschis dacă vrei să ne scrii. ✍️',
        'Lasă emoțiile deoparte și scrie-ne ceva frumos! 💌',
        'Ne-ai scris ceva? Sper că de bine și că nu s-a întâmplat ceva. 👀',
      ],
      rules: [
        'Ai citit regulile? Sunt scurte și ne ajută să ținem comunitatea chill. 🛡️',
        'Ai trecut pe la Reguli — respect! Majoritatea sar peste ele. 😅',
        'Regulile sunt acolo ca să ne simțim toți bine, nu ca să strice distracția. 📜',
      ],
      commands: [
        'Ai văzut comenzile mele? Sunt mai multe decât credeai, nu-i așa? ⚔️',
        'Dacă ai nevoie de ajutor cu o comandă, întreabă-mă pe Discord. 🤖',
        'Ai fost la Comenzi? Încearcă /ajutor pe server, îți arăt tot. ✨',
      ],
    },
    hover: {
      contact: 'Scrie-ne! Nu mușcăm. 💌',
      rules: 'Reguli scurte, comunitate faină. 📜',
      commands: 'Am o grămadă de comenzi, te aștept. ⚔️',
      discord: 'Te aștept pe server! 🎮',
      home: 'Aici începe povestea. ✨',
      default: ['Hmm, bună alegere. 👀', 'Te urmăresc... cu drag. ✨', 'Aproape de un click bun. 😉', 'Sunt cu ochii pe tine. În sensul bun. 👀⚔️'],
    },
    section: {
      hero: [
        'Bine ai ajuns în regat! Eu sunt Saber, ghidul tău. ⚔️',
        'Stai o clipă, îți arăt ce e prin zonă. 👀',
        'Ai nimerit exact la intrare. Intră, fără grabă. 🏰',
        'Aici începe totul. Ia loc și simte-te ca acasă. 🍵',
        'Prima oprire? Bună alegere. Mai ai multe de văzut. ✨',
        'Salut! Dă scroll încet, am pus detalii peste tot. 😄',
      ],
      intro: [
        'Aici îți spunem pe scurt cine suntem. Fără scroll infinit. 📖',
        'Introducerea e felul nostru de a zice „bine ai venit”. 🤝',
        'Comunitate mică, vibe mare — cam asta e rezumatul. ✨',
        'Nu trebuie să fii expert în anime ca să te simți bine aici. 😌',
        'Dacă ai citit până aici, ești deja aproape de casă. 🌸',
        'Ne place să credem că suntem oameni faini. Tu decizi. 👀',
      ],
      content: [
        'Aici găsești anime, meme-uri, chill și un bot simpatic. Adică eu. 🤖',
        'Canale de discuții, recomandări și mini-jocuri — ai din ce alege. 🎮',
        'Dacă lipsește ceva, spune-ne și facem loc. 🛠️',
        'Nu suntem un server random. Sau... poate puțin. 👀',
        'Partea bună? Poți propune și tu ce adăugăm. ✨',
        'Discuții, recomandări, momente chill. Cam tot ce trebuie. 🍵',
      ],
      purpose: [
        'Am creat serverul ca să ai un loc unde să fii tu. Simplu. 💛',
        'Fără judecată, fără presiune, fără caterincă ieftină. 🛡️',
        'Creștem încet, dar creștem împreună. Și tu ești parte din asta. 🌱',
        'Dacă te regăsești aici, ai găsit locul potrivit. 🏡',
        'Scopul e simplu: să te simți bine. Restul vine de la sine. ✨',
        'Am vrut un colț de internet cald. Sper că se simte. 🔥',
      ],
      join: [
        'Un click și ești în regat. Te aștept! 🎮',
        'Serverul e la un click distanță. Nu te codi. 😄',
        'Hai, mai suntem puțini. Locul tău e liber. ✨',
        'Dacă ai ajuns până aici, hai să ne cunoaștem. 🤝',
        'Te invit cu drag. Pe cuvânt de cavaler. ⚔️',
      ],
      footer: [
        'Ai ajuns până jos de tot. Aici stau linkurile de folos. 🧰',
        'Footer-ul e mic, dar util. Ca mine. 😌',
        'Înainte să pleci, mai aruncă un ochi prin linkuri. 👀',
        'Te-ai plimbat tot site-ul? Respect. 🫡',
        'Jos e locul unde găsești tot ce contează. ✨',
      ],
      'footer-brand': [
        'Asta e sigla noastră. Ne place să credem că e iconică. 🏰',
        'Artoria’s Kingdom — un colț de internet făcut cu grijă. 💛',
        'Brandul e simplu: anime, oameni faini, vibe chill. ✨',
        'Logo-ul e mic, dar comunitatea e mare. 🫶',
        'Ne vedem pe Discord, nu doar pe site. 😉',
      ],
      'footer-nav': [
        'Navigare rapidă, ca să nu te pierzi. 🧭',
        'Toate paginile importante, la un click. 🖱️',
        'Dacă vrei să revii sus, știi unde să apeși. ⬆️',
        'Linkuri curate, fără labirint. ✨',
        'Alege o pagină și hai mai departe. 🚪',
      ],
      'footer-social': [
        'Urmărește-ne și pe Instagram și TikTok. Avem poze faine. 📸',
        'Poze, clipuri, behind the scenes. Te așteptăm. 🎬',
        'Social media e ușa din spate a regatului. 👀',
        'Dacă îți place aici, dă-ne un follow. 💛',
        'Mai multe momente faine, direct pe telefon. 📱',
      ],
      'footer-bottom': [
        'Copyright, linkuri și cookie-uri. Parte din viață. 🍪',
        'Aici se termină pagina. Sper că ți-a plăcut. ✨',
        'Setările de cookie-uri stau chiar aici, dacă ai nevoie. 🍪',
        'Mersi că ai ajuns până la capăt. Ești oficial curios. 🫡',
        'Gata, ai văzut tot. Acum hai pe Discord. 🎮',
      ],
    },
    pat: [
      'Pat pat! ♡ ...Mă faci să mă înroșesc. 🥰',
      'Mai încet, îmi strici părul! 😤 ...bine, continuă.',
      'Pat pat acceptat. Loialitatea mea e a ta. ⚔️',
      'Aww, pat pat! Ești drăguț. 🌸',
      'Încă un pat pat și te declar Cavalerul meu. ⚔️',
      'Hmph! Bine, recunosc, îmi place. 😌',
      'Să știi că nu las pe oricine să mă mângâie pe cap... tu ai voie. ✨',
      'Pat pat! Simt cum îmi crește nivelul de fericire. 💛',
      'Încă unul și îți spun un secret al regatului. 🤫',
      'Dacă mă mângâi așa, o să-ți fiu loială toată ziua. ⚔️',
    ],
    patMilestones: {
      first: 'Primul pat pat! Să știi că nu-l uit. 🌸',
      10: '10 pat pat-uri! Ești oficial Cavalerul meu. ⚔️💛',
      25: '25! Dacă mai continui, îți jur loialitate veșnică. ⚔️',
      50: '50 de pat pat-uri. Bine, ești preferatul meu. Nu spune la nimeni. 🤫',
      spam: 'Prea multe pat pat-uri deodată! Amețesc. 😵',
    },
    idle: [
      'Încă ești aici? Mă bucur. Stai cât vrei. 🍵',
      'Te-ai oprit din scroll? Ia o gură de ceai și continuăm. 🍵',
    ],
    logo: [
      'Ăsta-i regatul nostru. Frumos, nu? 🏰',
      'Ai dat click pe logo! Ești atent la detalii. 👀',
    ],
    themeLines: {
      craciun: [
        'Uite, s-a făcut Crăciun și pe site! 🎄',
        'Ninge și pe site acum, nu doar afară! ❄️',
        'Ho ho ho! M-am îmbrăcat de sărbătoare. 🎅',
        'Crăciun în regat! Eu zic să ningă toată ziua. ❄️',
      ],
      halloween: [
        'Brrr, s-a făcut Halloween! Liliecii sunt prietenii mei. 🦇',
        'Am schimbat decorul... ți-e frică? 🎃',
        'Boo! Regatul s-a îmbrăcat de Halloween. 👻',
      ],
      normal: [
        'Înapoi la normal. Curat și simplu, ca mine. ✨',
        'Am dat jos decorațiile. Regatul revine la normal. 🏰',
        'Gata cu sărbătorile, ne întoarcem la treabă. ⚔️',
      ],
    },
    maintenance: {
      active: [
        'Mentenanță pe site! 🛠️ Stai liniștit, eu păzesc regatul cât se lucrează.',
        'Se lucrează la site chiar acum. Eu rămân aici cu tine. 🛠️',
      ],
      hard: [
        'Mentenanță totală! Regatul e în reparații, dar eu sunt aici. 🛠️',
        'Site-ul e în mentenanță totală. Eu țin fortul. 🛡️',
      ],
      withMessage: 'Mentenanță: „{msg}” — nu-ți face griji, revine totul la normal. 🛠️',
      back: [
        'Gata mentenanța! Regatul e din nou al nostru. 🎉',
        'S-a terminat mentenanța. Am supraviețuit! 😄',
      ],
    },
    liveEvent: {
      active: 'Chiar acum pe server e evenimentul „{name}”! 🔴 Intri și tu?',
      next: 'Se pregătește un eveniment în Regat: „{name}”, {when}. 📅 Te așteptăm!',
    },
    pollEnded: {
      winner: 'Sondajul de pe server s-a încheiat! 📊 A câștigat „{winner}”. Mulțumim celor care au votat!',
      noVotes: 'Sondajul de pe server s-a încheiat fără voturi. 📊 Data viitoare intră și tu să votezi!',
      saberWinner: 'Sondajul meu s-a încheiat! 📊 A câștigat „{winner}” ({discord} voturi pe server, {site} de pe site). Mulțumim tuturor!',
      saberNoVotes: 'Sondajul meu s-a încheiat fără voturi. 📊 Data viitoare votează și tu, de pe server sau de aici!',
    },
    eveningReport: {
      some: [
        'Bilanțul serii: azi au intrat {n} călători noi în Regat! 🎉',
        'Raport de seară: {n} membri noi azi. Regatul crește! ✨',
      ],
      one: 'Bilanțul serii: azi a intrat un călător nou în Regat! 🎉',
      none: [
        'Bilanțul serii: azi n-a intrat nimeni nou... Vrei să fii tu primul? 👀',
        'Raport de seară: zero călători noi azi. Locul de primul e liber, îl iei tu? 😄',
      ],
    },
  };

  const EN = {
    greetings: {
      morning: ['Good morning! ☀️', 'Morning! ☕', 'Good morning! Slept well? 👀'],
      afternoon: ['Good afternoon! 🌤️', 'Hey there! ☀️', 'Good afternoon! ✨', 'What did you have for lunch? Something good? 🍽️'],
      evening: ['Good evening! 🌙', 'Evening! ✨', 'Good evening! The server is livelier at night. 👀', 'Since you are relaxing, what do you say about coming to the server to chat with us tonight? 🤭', 'Since it is evening, what do you say about a little chat? 😊'],
      night: ['Good night! 🌟', 'Late night, huh? 🌙', 'A night owl! 🌙', 'Wow, what are you doing here so late, fancy a chat? 😄', 'It is getting late, I think you should go to sleep. 🌙'],
    },
    firstVisit: [
      'I am Saber, the community bot. Check out Commands to see what I can do. ⚔️',
      'Welcome, citizen, I am Saber, the protector of this Kingdom! ⚔️',
      'Hi, welcome to our place. You can visit the Contact page if you want to get to know us better. 😄',
    ],
    returning: [
      'Welcome back! How are you? 🌸',
      'Here again? Glad you liked it. 😄',
      'Nice to see you so often. ✨',
      'Another visit? The server got you. 😌',
      'You like our company, do you not? 😌',
      'I did not know you liked it here that much. What do you say, will you join us? 😄',
    ],
    returningLong: [
      'It has been a while since we last met. I missed you! 🌸',
      'Finally! I thought you forgot about us. 😄',
    ],
    context: {
      contact: [
        'Visited Contact? If you wrote something, we will reply soon. 💌',
        'I saw you checked the Contact page. Hope you did not change your mind! 👀',
        'Put your feelings aside and write us something nice! 💌',
        'Did you write to us? I hope it is good news and nothing happened. 👀',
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
      default: ['Nice choice. 👀', 'Following you... lovingly. ✨', 'One click away. 😉', 'I have got my eyes on you. In a good way. 👀⚔️'],
    },
    section: {
      hero: [
        'Welcome to the kingdom! I am Saber, your guide. ⚔️',
        'Hold on, let me show you around. 👀',
        'You found the entrance. No rush. 🏰',
        'This is where it all starts. Make yourself at home. 🍵',
        'First stop? Good choice. There is more ahead. ✨',
        'Hey! Scroll slowly, I hid details everywhere. 😄',
      ],
      intro: [
        'Here is who we are, in short. No endless scroll. 📖',
        'The intro is our way of saying welcome. 🤝',
        'Small community, big vibe. That is the summary. ✨',
        'You do not need to be an anime expert to feel at home. 😌',
        'If you read this far, you are almost home. 🌸',
        'We like to think we are nice people. You decide. 👀',
      ],
      content: [
        'Anime, memes, chill and a friendly bot here. That is me. 🤖',
        'Chat channels, recommendations and mini-games — take your pick. 🎮',
        'If something is missing, tell us and we will make room. 🛠️',
        'We are not a random server. Or maybe a little. 👀',
        'The good part? You can suggest what we add next. ✨',
        'Talks, recommendations, chill moments. Pretty much all you need. 🍵',
      ],
      purpose: [
        'We made this server so you have a place to be yourself. Simple. 💛',
        'No judgment, no pressure, no cheap jokes. 🛡️',
        'We grow slowly, but together. And you are part of it. 🌱',
        'If this feels like you, you found the right place. 🏡',
        'The goal is simple: feel good. The rest follows. ✨',
        'We wanted a warm corner of the internet. Hope it shows. 🔥',
      ],
      join: [
        'One click and you are in. I am waiting! 🎮',
        'The server is one click away. Do not be shy. 😄',
        'Come on, we are still few. Your spot is free. ✨',
        'If you made it this far, let us meet. 🤝',
        'You are invited. On my word as a knight. ⚔️',
      ],
      footer: [
        'You made it all the way down. Useful links live here. 🧰',
        'The footer is small but useful. Like me. 😌',
        'Before you go, take one more look at the links. 👀',
        'You walked the whole site? Respect. 🫡',
        'Down here is where everything important lives. ✨',
      ],
      'footer-brand': [
        'That is our logo. We like to think it is iconic. 🏰',
        'Artoria’s Kingdom — a corner of the internet made with care. 💛',
        'The brand is simple: anime, nice people, chill vibe. ✨',
        'Small logo, big community. 🫶',
        'See you on Discord, not just on the site. 😉',
      ],
      'footer-nav': [
        'Quick navigation so you do not get lost. 🧭',
        'All important pages, one click away. 🖱️',
        'If you want to go back up, you know where to click. ⬆️',
        'Clean links, no maze. ✨',
        'Pick a page and let us go. 🚪',
      ],
      'footer-social': [
        'Follow us on Instagram and TikTok too. We have nice photos. 📸',
        'Photos, clips, behind the scenes. See you there. 🎬',
        'Social media is the back door of the kingdom. 👀',
        'If you like it here, give us a follow. 💛',
        'More good moments, right on your phone. 📱',
      ],
      'footer-bottom': [
        'Copyright, links and cookies. Part of life. 🍪',
        'This is the end of the page. Hope you liked it. ✨',
        'Cookie settings are right here if you need them. 🍪',
        'Thanks for reaching the bottom. Officially curious. 🫡',
        'That is all. Now come to Discord. 🎮',
      ],
    },
    pat: [
      'Pat pat! ♡ ...You make me blush. 🥰',
      'Careful, you will mess up my hair! 😤 ...fine, continue.',
      'Pat pat accepted. My loyalty is yours. ⚔️',
      'Aww, pat pat! You are sweet. 🌸',
      'One more pat and I declare you my Knight. ⚔️',
      'Hmph! Fine, I admit it, I like it. 😌',
      'You should know I do not let just anyone pat my head... you may. ✨',
      'Pat pat! I can feel my happiness level rising. 💛',
      'One more and I will tell you a secret of the kingdom. 🤫',
      'Keep patting like that and I will be loyal to you all day. ⚔️',
    ],
    patMilestones: {
      first: 'First pat pat! I will not forget it. 🌸',
      10: '10 pat pats! You are officially my Knight. ⚔️💛',
      25: '25! Keep going and I swear you eternal loyalty. ⚔️',
      50: '50 pat pats. Fine, you are my favorite. Do not tell anyone. 🤫',
      spam: 'Too many pat pats at once! I am dizzy. 😵',
    },
    idle: [
      'Still here? I am glad. Stay as long as you like. 🍵',
      'Stopped scrolling? Have a sip of tea and let us continue. 🍵',
    ],
    logo: [
      'That is our kingdom. Beautiful, right? 🏰',
      'You clicked the logo! You notice details. 👀',
    ],
    themeLines: {
      craciun: [
        'Look, it is Christmas on the site too! 🎄',
        'It is snowing on the site now, not just outside! ❄️',
        'Ho ho ho! I dressed up for the holidays. 🎅',
        'Christmas in the kingdom! I say let it snow all day. ❄️',
      ],
      halloween: [
        'Brrr, it is Halloween! Bats are my friends. 🦇',
        'We changed the decor... are you scared? 🎃',
        'Boo! The kingdom dressed up for Halloween. 👻',
      ],
      normal: [
        'Back to normal. Clean and simple, like me. ✨',
        'We took the decorations down. The kingdom is back to normal. 🏰',
        'Holidays over, back to work. ⚔️',
      ],
    },
    maintenance: {
      active: [
        'Maintenance on the site! 🛠️ Do not worry, I guard the kingdom while they work.',
        'They are working on the site right now. I am staying here with you. 🛠️',
      ],
      hard: [
        'Full maintenance! The kingdom is under repair, but I am here. 🛠️',
        'The site is in full maintenance. I am holding the fort. 🛡️',
      ],
      withMessage: 'Maintenance: “{msg}” — do not worry, everything will be back to normal. 🛠️',
      back: [
        'Maintenance is over! The kingdom is ours again. 🎉',
        'Maintenance finished. We survived! 😄',
      ],
    },
    liveEvent: {
      active: 'The event “{name}” is happening on the server right now! 🔴 Joining us?',
      next: 'An event is coming up in the kingdom: “{name}”, {when}. 📅 We will be waiting!',
    },
    pollEnded: {
      winner: 'The server poll has ended! 📊 “{winner}” won. Thanks to everyone who voted!',
      noVotes: 'The server poll ended with no votes. 📊 Join us next time and cast yours!',
      saberWinner: 'My poll has ended! 📊 “{winner}” won ({discord} votes on the server, {site} from the site). Thanks everyone!',
      saberNoVotes: 'My poll ended with no votes. 📊 Next time cast yours, on the server or right here!',
    },
    eveningReport: {
      some: [
        'Evening report: {n} new travellers joined the kingdom today! 🎉',
        'Evening report: {n} new members today. The kingdom grows! ✨',
      ],
      one: 'Evening report: one new traveller joined the kingdom today! 🎉',
      none: [
        'Evening report: nobody new joined today... Want to be the first? 👀',
        'Evening report: zero new travellers today. The first spot is free, taking it? 😄',
      ],
    },
  };

  let currentLang = detectLanguage();
  let copy = currentLang === 'en' ? EN : RO;

  function refreshLanguage() {
    const next = detectLanguage();
    if (next === currentLang) return;
    currentLang = next;
    copy = next === 'en' ? EN : RO;
  }

  // Weglot poate schimba limba după ce scriptul a pornit; reîmprospătăm copy-ul.
  window.addEventListener('load', () => {
    refreshLanguage();
    try {
      if (window.Weglot && typeof window.Weglot.on === 'function') {
        window.Weglot.on('languageChanged', refreshLanguage);
      }
    } catch {
      // Fără Weglot, rămâne limba detectată inițial.
    }
  });
  window.setTimeout(refreshLanguage, 1200);
  if (window.MutationObserver) {
    new MutationObserver(refreshLanguage).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang'],
    });
  }
  document.addEventListener('click', (event) => {
    if (event.target && event.target.closest && event.target.closest('.language-option')) {
      window.setTimeout(refreshLanguage, 500);
    }
  });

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

  function currentThemeName() {
    const raw = String(
      (typeof window !== 'undefined' && window.__AK_THEME) || 'normal',
    ).toLowerCase();
    return raw === 'craciun' || raw === 'halloween' ? raw : 'normal';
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
      // Doar mesajul contextual, fără salutul generic lipit de el: două
      // texte diferite în aceeași bulă arătau greșit.
      const line = pick(copy.context[previousPage], state.lastLine);
      return { text: line, line };
    }

    // Când tema e de sezon, Saber mai spune din când în când câte o replică
    // în ton cu ea (Crăciun / Halloween), nu doar la schimbarea temei.
    const themeName = currentThemeName();
    if (themeName !== 'normal' && Math.random() < 0.35) {
      const line = pick((copy.themeLines || {})[themeName], state.lastLine);
      if (line) return { text: line, line };
    }

    if ((state.counts.home || 1) > 1) {
      // Revenire după mai mult de 7 zile: salut special, nu unul aleatoriu.
      if (previousAt && Date.now() - previousAt > 7 * 24 * 60 * 60 * 1000) {
        const line = pick(copy.returningLong, state.lastLine);
        return { text: line, line };
      }
      const line = pick(copy.returning, state.lastLine);
      return { text: line, line };
    }

    const first = pick(copy.firstVisit, state.lastLine);
    return { text: `${greeting()} ${first}`, line: first };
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

  // ---------- hover pe linkuri și secțiuni ----------
  let lastHoverAt = 0;
  let hoverLine = '';
  let activeSection = null;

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

  function sectionReactionFor(section) {
    const key = section.getAttribute('data-saber-section');
    const list = key && copy.section ? copy.section[key] : null;
    if (!Array.isArray(list) || !list.length) return '';
    return pick(list, hoverLine);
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
    const target = event.target;
    if (!target || !target.closest) return;
    if (target.closest('#saber-widget')) return;

    // Linkurile au prioritate: reacția lor e mai specifică.
    const link = target.closest('a[href]');
    if (link && isInternalLink(link)) {
      activeSection = link.closest('[data-saber-section]');
      const now = Date.now();
      if (now - lastHoverAt < 1400) return;
      lastHoverAt = now;

      const line = hoverReactionFor(link);
      if (!line) return;
      hoverLine = line;
      showBubble(line, { duration: 2400 });
      return;
    }

    // Hover pe o secțiune întreagă (prima pagină, footer etc.).
    const section = target.closest('[data-saber-section]');
    if (!section) {
      activeSection = null;
      return;
    }
    if (section === activeSection) return;
    activeSection = section;

    const now = Date.now();
    if (now - lastHoverAt < 900) return;
    const line = sectionReactionFor(section);
    if (!line) return;
    lastHoverAt = now;
    hoverLine = line;
    showBubble(line, { duration: 3000 });
  });

  document.addEventListener('mouseout', (event) => {
    const target = event.target;
    if (!target || !target.closest) return;

    const link = target.closest('a[href]');
    if (link && !link.contains(event.relatedTarget)) {
      // Ascundem doar reacția scurtă de hover, nu și mesajul principal.
      if (bubbleVisible && bubbleText && bubbleText.textContent === hoverLine) {
        hideBubble(false);
      }
    }

    const section = target.closest('[data-saber-section]');
    if (section && !section.contains(event.relatedTarget) && activeSection === section) {
      activeSection = null;
    }
  });

  // ---------- „pat pat” pe avatar ----------
  let lastPatAt = 0;

  const PAT_SYMBOLS = ['♡', '✦', '★'];
  const PAT_COLORS = ['#ff9ac1', '#ffd700', '#ffb3d1'];

  function spawnPatParticles(count) {
    if (!avatarWrap || reduceMotion) return;
    const total = count || 7;
    for (let i = 0; i < total; i += 1) {
      const particle = document.createElement('span');
      particle.className = 'saber-pat-particle';
      particle.textContent = PAT_SYMBOLS[i % PAT_SYMBOLS.length];
      particle.style.color = PAT_COLORS[i % PAT_COLORS.length];
      particle.style.left = `${18 + Math.random() * 64}%`;
      particle.style.top = `${30 + Math.random() * 45}%`;
      particle.style.animationDelay = `${Math.random() * 0.15}s`;
      // Deriva laterală și rotația diferă la fiecare particulă.
      particle.style.setProperty('--dx', `${Math.round(-28 + Math.random() * 56)}px`);
      particle.style.setProperty('--rot', `${Math.round(-45 + Math.random() * 90)}deg`);
      avatarWrap.appendChild(particle);
      window.setTimeout(() => particle.remove(), 1100);
    }
  }

  let patStreak = 0;

  function pat() {
    const now = Date.now();
    if (now - lastPatAt < 900) return;
    const gap = now - lastPatAt;
    lastPatAt = now;

    // Serie rapidă: pat-uri la mai puțin de 2 secunde unul de altul.
    patStreak = gap < 2000 ? patStreak + 1 : 1;

    avatarWrap.classList.add('is-patted');
    window.setTimeout(() => avatarWrap.classList.remove('is-patted'), 650);

    state.pats = (state.pats || 0) + 1;
    saveState(state);

    const milestones = copy.patMilestones || {};
    let line = '';
    let particles = 7;
    if (state.pats === 1 && milestones.first) {
      line = milestones.first;
      particles = 12;
    } else if (milestones[state.pats]) {
      line = milestones[state.pats];
      particles = 14;
    } else if (patStreak >= 4 && milestones.spam) {
      line = milestones.spam;
      patStreak = 0;
    }
    if (!line) line = pick(copy.pat, state.lastLine);

    spawnPatParticles(particles);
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

  // ---------- pauză lungă + click pe logo ----------
  // După 30 de secunde fără nicio interacțiune, Saber întreabă dacă mai ești
  // pe aici. O singură dată per încărcare de pagină, ca să nu devină agasant.
  // Re-armarea e limitată la o dată la 5 secunde, ca mousemove-ul să nu
  // creeze/curețe timerul la fiecare pixel.
  let idleFired = false;
  let idleTimer = null;
  let idleLastArm = 0;
  function armIdleTimer() {
    if (idleFired) return;
    const now = Date.now();
    if (now - idleLastArm < 5000) return;
    idleLastArm = now;
    if (idleTimer) window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      idleFired = true;
      const line = pick(copy.idle, state.lastLine);
      if (!line) return;
      state.lastLine = line;
      saveState(state);
      showBubble(line);
    }, 30000);
  }
  ['mousemove', 'keydown', 'scroll', 'click'].forEach((name) => {
    window.addEventListener(name, armIdleTimer, { passive: true });
  });
  armIdleTimer();

  // Click pe logo: pe prima pagină rămâne pe loc și Saber comentează; de pe
  // celelalte pagini linkul navighează normal spre casă.
  const logoLink = document.querySelector('.logo-link');
  if (logoLink) {
    logoLink.addEventListener('click', (event) => {
      if (pageKey !== 'home') return;
      event.preventDefault();
      const line = pick(copy.logo, state.lastLine);
      if (!line) return;
      state.lastLine = line;
      saveState(state);
      showBubble(line);
    });
  }

  // ---------- mentenanță + schimbarea temei ----------
  function maintenanceKey(maintenance) {
    if (!maintenance || !maintenance.enabled) return '0';
    return `1:${Number(maintenance.level) || 0}:${String(maintenance.message || '').trim()}`;
  }

  function shortMaintenanceMessage(message) {
    const raw = String(message || '').replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    return raw.length > 80 ? `${raw.slice(0, 80).trim()}…` : raw;
  }

  function maintenanceLine(maintenance, hardActive) {
    const lines = copy.maintenance || {};
    if (hardActive && Array.isArray(lines.hard) && lines.hard.length) {
      return pick(lines.hard, state.lastLine);
    }
    const msg = shortMaintenanceMessage(maintenance && maintenance.message);
    if (msg && typeof lines.withMessage === 'string' && Math.random() < 0.5) {
      return lines.withMessage.replace('{msg}', msg);
    }
    return pick(lines.active, state.lastLine);
  }

  // Comentează o singură dată per stare de mentenanță: când apare, când se
  // schimbă mesajul, și când se termină. Cheia stă în localStorage, ca să nu
  // repete aceeași replică la fiecare încărcare de pagină.
  function handleMaintenance(maintenance, hardActive) {
    const key = maintenanceKey(maintenance);
    if (key === state.lastMaintenance) return;
    const wasActive = Boolean(state.lastMaintenance && state.lastMaintenance !== '0');
    state.lastMaintenance = key;
    saveState(state);
    if (key === '0') {
      if (!wasActive) return;
      const line = pick((copy.maintenance || {}).back, state.lastLine);
      if (!line) return;
      state.lastLine = line;
      saveState(state);
      showBubble(line);
      return;
    }
    const line = maintenanceLine(maintenance, hardActive);
    if (!line) return;
    state.lastLine = line;
    saveState(state);
    showBubble(line);
  }

  // Pe site-ul static, starea vine de la /api/site-state (o dată la încărcare).
  window.addEventListener('ak:site-state-ready', (event) => {
    const data = (event && event.detail) || {};
    // Mentenanța bate tema: dacă ambele se schimbă odată, replica de
    // mentenanță (mai târzie) rămâne pe ecran.
    window.setTimeout(() => handleMaintenance(data.maintenance, data.hardActive), 3200);
  });

  // Pe Express (Render / local), mentenanța e randată deja în pagină: o citim
  // din banner/overlay. Pe static, lipsa bannerului la 1,5 s nu înseamnă că
  // nu e mentenanță (fetch-ul poate întârzia), așa că acolo așteptăm
  // evenimentul de mai sus și nu tragem concluzii pripite.
  const host = window.location.hostname;
  const isBackendOrigin =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    /\.onrender\.com$/i.test(host);
  function checkDomMaintenance() {
    if (document.querySelector('#maintenance-overlay')) {
      handleMaintenance({ enabled: true, level: 2, message: '' }, true);
      return;
    }
    const banner = document.querySelector('.maintenance-banner__static');
    if (banner) {
      const text = (banner.textContent || '')
        .replace(/^\s*🛠️\s*/, '')
        .replace(/^mentenan[țt]ă(\s+totală)?\s*[—–:-]\s*/i, '')
        .trim();
      handleMaintenance({ enabled: true, level: 1, message: text }, false);
    } else if (isBackendOrigin) {
      handleMaintenance({ enabled: false }, false);
    }
  }
  window.setTimeout(checkDomMaintenance, 1500);

  // Când tema live se schimbă (pe static, după fetch), Saber comentează.
  window.addEventListener('ak:theme-changed', (event) => {
    const theme = String((event && event.detail && event.detail.theme) || '').toLowerCase();
    const lines = (copy.themeLines || {})[theme];
    if (!Array.isArray(lines) || !lines.length) return;
    window.setTimeout(() => {
      const line = pick(lines, state.lastLine);
      if (!line) return;
      state.lastLine = line;
      saveState(state);
      showBubble(line);
    }, 1800);
  });

  // ---------- date live de la bot (evenimente + bilanțul serii) ----------
  // logic.js trimite ak:bot-stats la fiecare reîmprospătare (3 minute).
  // Anunțul de eveniment se face o singură dată per eveniment (cheie în
  // localStorage), iar bilanțul serii doar între 20:00 și 21:00, o dată
  // per interval de 20 de minute, cu o șansă aleatorie ca să nu fie mecanic.
  let lastBotStats = null;

  function announceLiveEvent(data) {
    const live = (data && data.liveEvents) || {};
    const active = Array.isArray(live.active) && live.active.length ? live.active[0] : null;
    const next = live.next || null;
    const ev = active || next;
    if (!ev || !ev.name) return;
    const key = `${active ? 'active' : 'next'}:${ev.id || ev.name}:${ev.startsAt || ''}`;
    if (key === state.lastEventKey) return;
    state.lastEventKey = key;
    saveState(state);
    const lines = copy.liveEvent || {};
    let line = '';
    if (active && lines.active) {
      line = lines.active.replace('{name}', ev.name);
    } else if (next && lines.next) {
      const when = new Date(ev.startsAt).toLocaleString(currentLang === 'en' ? 'en-GB' : 'ro-RO', {
        timeZone: 'Europe/Bucharest', weekday: 'short', day: 'numeric',
        month: 'short', hour: '2-digit', minute: '2-digit',
      });
      line = lines.next.replace('{name}', ev.name).replace('{when}', when);
    }
    if (!line) return;
    window.setTimeout(() => {
      state.lastLine = line;
      saveState(state);
      showBubble(line);
    }, 6500);
  }

  function maybeEveningReport(data) {
    if (!data || typeof data.newMembersToday !== 'number') return;
    const now = new Date();
    if (now.getHours() !== 20) return; // fereastra 20:00–20:59
    const slot = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}:${Math.floor(now.getMinutes() / 20)}`;
    if (slot === state.lastEveningSlot) return;
    state.lastEveningSlot = slot;
    saveState(state);
    if (Math.random() < 0.35) return; // ocazional, nu la fiecare interval
    const report = copy.eveningReport || {};
    const n = data.newMembersToday;
    let line = '';
    if (n === 0) line = pick(report.none, state.lastLine);
    else if (n === 1) line = report.one || '';
    else line = (pick(report.some, state.lastLine) || '').replace('{n}', String(n));
    if (!line) return;
    window.setTimeout(() => {
      state.lastLine = line;
      saveState(state);
      showBubble(line);
    }, 9000);
  }

  // Rezultatul poll-ului se anunță o singură dată per poll încheiat.
  // Poll-ul Saber are prioritate și anunțul separă voturile server/site.
  function announcePollResult(data) {
    const saberPoll = data && data.saberPoll;
    const poll = (saberPoll && saberPoll.ended) ? saberPoll : (data && data.activePoll);
    if (!poll || !poll.ended) return;
    const isSaber = poll === saberPoll;
    const key = `ended:${isSaber ? 'saber:' : ''}${poll.id || poll.question}:${poll.expiresAt || ''}`;
    if (key === state.lastPollKey) return;
    state.lastPollKey = key;
    saveState(state);
    const lines = copy.pollEnded || {};
    let line = '';
    if (isSaber) {
      line = poll.winnerText
        ? (lines.saberWinner || '')
          .replace('{winner}', poll.winnerText)
          .replace('{discord}', String(poll.discordTotal ?? 0))
          .replace('{site}', String(poll.siteTotal ?? 0))
        : (lines.saberNoVotes || '');
    } else {
      line = poll.winnerText
        ? (lines.winner || '').replace('{winner}', poll.winnerText)
        : (lines.noVotes || '');
    }
    if (!line) return;
    window.setTimeout(() => {
      state.lastLine = line;
      saveState(state);
      showBubble(line);
    }, 8000);
  }

  window.addEventListener('ak:bot-stats', (event) => {
    lastBotStats = (event && event.detail) || null;
    if (!lastBotStats) return;
    announceLiveEvent(lastBotStats);
    announcePollResult(lastBotStats);
    maybeEveningReport(lastBotStats);
  });

  // Dacă pagina rămâne deschisă peste granița unui interval de 20 de minute,
  // bilanțul poate apărea și fără o reîmprospătare nouă a statisticilor.
  window.setInterval(() => {
    if (lastBotStats) maybeEveningReport(lastBotStats);
  }, 60 * 1000);
})();
