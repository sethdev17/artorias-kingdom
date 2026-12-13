// Rulează imediat ce structura paginii (DOM) este gata
document.addEventListener('DOMContentLoaded', () => {

    // 1. MESAJ DE BUN VENIT (Doar dacă elementul există)
    const hour = new Date().getHours();
    const welcomeMessageElement = document.querySelector('.welcome-message');
    if (welcomeMessageElement) {
        if (hour >= 5 && hour < 12) welcomeMessageElement.textContent = "Bună dimineața!";
        else if (hour >= 12 && hour < 18) welcomeMessageElement.textContent = "Bună ziua!";
        else welcomeMessageElement.textContent = "Bună seara!";
    }

    // 2. CONFIGURARE MENIU HAMBURGER (Peste tot unde există)
    const hamburger = document.querySelector('.hamburger');
    const navMenu = document.querySelector('.nav-menu');
    
    if (hamburger && navMenu) {
        console.log("🍔 Hamburger elements found");
        hamburger.addEventListener('click', (e) => {
            console.log("🍔 Hamburger clicked");
            e.stopPropagation(); 
            const isActive = navMenu.classList.toggle('active');
            hamburger.classList.toggle('active', isActive);
            hamburger.textContent = isActive ? '✕' : '☰';
            console.log("🍔 Menu status active:", isActive);
        });

        // Închide meniul la click pe un link
        navMenu.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', () => {
                console.log("🍔 Link clicked, closing menu");
                navMenu.classList.remove('active');
                hamburger.classList.remove('active');
                hamburger.textContent = '☰';
            });
        });
    }

    // 3. SCROLL LIN (Doar pentru link-urile cu ancoră #)
    document.querySelectorAll('.nav-menu a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function(e) {
            const targetId = this.getAttribute('href');
            if (targetId === "#") return;
            
            const target = document.querySelector(targetId);
            if (target) {
                e.preventDefault();
                target.scrollIntoView({ behavior: 'smooth' });
            }
        });
    });
    
    // 4. LOGICA BUTONULUI DE TRADUCERE
    const languageSwitcher = document.querySelector('.language-switcher');
    const languageButton = document.querySelector('.language-button');
    const languageDropdown = document.querySelector('.language-dropdown');
    const languageOptions = document.querySelectorAll('.language-option');
    let isTranslating = false;

    if (languageSwitcher && languageButton && languageDropdown) {
        languageButton.addEventListener('click', (e) => {
            e.stopPropagation();
            if (isTranslating) return;
            const isVisible = languageDropdown.style.display === 'block';
            languageDropdown.style.display = isVisible ? 'none' : 'block';
            languageButton.classList.toggle('expanded', !isVisible);
        });

        languageOptions.forEach(option => {
            option.addEventListener('click', (e) => {
                e.preventDefault();
                if (isTranslating) return;
                isTranslating = true;
                languageSwitcher.classList.add('translating');
                const selectedLang = option.getAttribute('data-lang');
                
                if (typeof Weglot !== 'undefined' && Weglot.switchTo) {
                    Weglot.switchTo(selectedLang);
                }

                const currentLangSpan = document.getElementById('current-lang');
                if (currentLangSpan) {
                    currentLangSpan.textContent = selectedLang.toUpperCase();
                }

                languageDropdown.style.display = 'none';
                languageButton.classList.remove('expanded');
                setTimeout(() => {
                    isTranslating = false;
                    languageSwitcher.classList.remove('translating');
                }, 2000);
            });
        });
    }

    // Listener global pentru închidere (Dropdown și Hamburger) - MUTAT ÎN AFARĂ PENTRU SIGURANȚĂ
    document.addEventListener('click', (e) => {
        // Închidere Dropdown Limbă
        if (languageDropdown && languageButton && !languageButton.contains(e.target)) {
            languageDropdown.style.display = 'none';
            languageButton.classList.remove('expanded');
        }
        
        // Închidere Hamburger
        if (navMenu && navMenu.classList.contains('active') && hamburger && !hamburger.contains(e.target) && !navMenu.contains(e.target)) {
            navMenu.classList.remove('active');
            hamburger.classList.remove('active');
            hamburger.textContent = '☰';
        }
    });

    // 5. WIDGET DISCORD + CARD SABER (funcționează atât local/Render cât și de pe Cloudflare Pages)
    const isBackendOrigin =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        /\.onrender\.com$/i.test(window.location.hostname);
    const API_BASE = isBackendOrigin ? '' : 'https://artorias-kingdom.onrender.com';

    const STATUS_LABELS = {
        online: 'Online',
        idle: 'Inactivă',
        dnd: 'Ocupată',
        offline: 'Offline'
    };

    const saberAvatarEl = document.getElementById('saber-avatar');
    if (saberAvatarEl) {
        saberAvatarEl.addEventListener('error', () => {
            if (!saberAvatarEl.src.endsWith('/images/logo.png')) {
                saberAvatarEl.src = '/images/logo.png';
            }
        });
    }

    // 5b. POLL-URI PE SITE
    // Poll-ul propriu Saber (votabil și de pe site) are prioritate și se
    // actualizează live, fără refresh: polling scurt (7s) cât secțiunea e
    // vizibilă. Oglinda nativă Discord rămâne doar-citire când nu există
    // poll Saber. Votul de site: un vot activ per browser, liber de
    // schimbat/retractat, ca feedback-ul.
    const pollBox = document.getElementById('site-poll');
    let currentSaberPoll = null;
    let pollThanksMessage = '';

    const pollVoterId = () => {
        try {
            let id = window.localStorage.getItem('ak:saber-poll:voter');
            if (!id) {
                id = (window.crypto && crypto.randomUUID)
                    ? crypto.randomUUID().replace(/-/g, '')
                    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
                window.localStorage.setItem('ak:saber-poll:voter', id);
            }
            return id;
        } catch {
            return '';
        }
    };

    const myPollVote = (pollId) => {
        try {
            const raw = window.localStorage.getItem(`ak:saber-poll:vote:${pollId}`);
            const n = raw ? Number(raw) : null;
            return Number.isInteger(n) ? n : null;
        } catch {
            return null;
        }
    };

    const renderSitePoll = (saberPoll, nativePoll) => {
        if (!pollBox) return;
        const poll = saberPoll || nativePoll;
        const isSaber = Boolean(saberPoll);
        currentSaberPoll = saberPoll || null;
        const titleEl = document.getElementById('site-poll-title');
        const questionEl = document.getElementById('site-poll-question');
        const answersEl = document.getElementById('site-poll-answers');
        const metaEl = document.getElementById('site-poll-meta');
        const ctaEl = document.getElementById('site-poll-cta');
        const thanksEl = document.getElementById('site-poll-thanks');
        if (!poll || !poll.question || !Array.isArray(poll.answers) || poll.answers.length < 2) {
            pollBox.hidden = true;
            return;
        }
        if (titleEl) titleEl.textContent = isSaber ? '📊 Sondajul lui Saber' : '📊 Sondaj pe server';
        if (questionEl) questionEl.textContent = poll.question;
        if (answersEl) {
            answersEl.textContent = '';
            const winners = poll.ended && poll.winnerText ? poll.winnerText.split(' / ') : [];
            const mine = isSaber ? myPollVote(poll.id) : null;
            poll.answers.forEach((answer) => {
                const pct = poll.totalVotes > 0 ? Math.round((answer.votes / poll.totalVotes) * 100) : 0;
                const row = document.createElement('div');
                row.className = 'site-poll__answer' + (winners.includes(answer.text) ? ' is-winner' : '');
                if (isSaber) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'site-poll__answer-btn' + (mine === answer.id ? ' is-selected' : '');
                    btn.setAttribute('aria-pressed', mine === answer.id ? 'true' : 'false');
                    btn.disabled = Boolean(poll.ended);
                    const main = document.createElement('span');
                    main.className = 'site-poll__answer-main';
                    if (answer.image) {
                        const img = document.createElement('img');
                        img.className = 'site-poll__answer-img';
                        img.src = answer.image;
                        img.alt = '';
                        img.loading = 'lazy';
                        main.appendChild(img);
                    }
                    const label = document.createElement('span');
                    label.className = 'site-poll__answer-text notranslate';
                    label.textContent = answer.text;
                    main.appendChild(label);
                    const split = document.createElement('span');
                    split.className = 'site-poll__answer-split notranslate';
                    split.textContent = `${pct}% · ${answer.votes} voturi (${answer.discordVotes} pe server · ${answer.siteVotes} de pe site)`;
                    const bar = document.createElement('span');
                    bar.className = 'site-poll__bar';
                    bar.setAttribute('aria-hidden', 'true');
                    const fill = document.createElement('span');
                    fill.style.width = pct + '%';
                    bar.appendChild(fill);
                    btn.append(main, split, bar);
                    btn.addEventListener('click', () => voteSaberPoll(answer.id));
                    row.appendChild(btn);
                } else {
                    const head = document.createElement('div');
                    head.className = 'site-poll__answer-head';
                    const label = document.createElement('span');
                    label.className = 'site-poll__answer-text notranslate';
                    label.textContent = (answer.emoji ? answer.emoji + ' ' : '') + answer.text;
                    const pctEl = document.createElement('span');
                    pctEl.className = 'site-poll__answer-pct notranslate';
                    pctEl.textContent = `${pct}% · ${answer.votes}`;
                    head.append(label, pctEl);
                    const bar = document.createElement('div');
                    bar.className = 'site-poll__bar';
                    bar.setAttribute('aria-hidden', 'true');
                    const fill = document.createElement('span');
                    fill.style.width = pct + '%';
                    bar.appendChild(fill);
                    row.append(head, bar);
                }
                answersEl.appendChild(row);
            });
        }
        if (metaEl) {
            if (poll.ended) {
                metaEl.textContent = poll.winnerText
                    ? `Sondaj încheiat · a câștigat: ${poll.winnerText}`
                    : 'Sondaj încheiat';
            } else {
                const when = new Date(poll.expiresAt).toLocaleString('ro-RO', {
                    timeZone: 'Europe/Bucharest', weekday: 'long', day: 'numeric',
                    month: 'short', hour: '2-digit', minute: '2-digit',
                });
                const leftMs = poll.expiresAt - Date.now();
                let left = '';
                if (leftMs > 0) {
                    const mins = Math.floor(leftMs / 60000);
                    const days = Math.floor(mins / 1440);
                    const hours = Math.floor((mins % 1440) / 60);
                    const restMins = mins % 60;
                    left = days > 0 ? ` · mai sunt ${days}z ${hours}h`
                        : hours > 0 ? ` · mai sunt ${hours}h ${restMins}m`
                        : ` · mai sunt ${Math.max(restMins, 1)}m`;
                }
                metaEl.textContent = `Valabil până ${when}${left}`;
            }
        }
        if (thanksEl) {
            thanksEl.textContent = pollThanksMessage;
            thanksEl.hidden = !pollThanksMessage;
        }
        if (ctaEl) ctaEl.hidden = Boolean(poll.ended) || isSaber;
        pollBox.hidden = false;
    };

    const voteSaberPoll = async (optionId) => {
        if (!currentSaberPoll || currentSaberPoll.ended) return;
        const voterId = pollVoterId();
        if (!voterId) return;
        const pollId = currentSaberPoll.id;
        try {
            const response = await fetch(`${API_BASE}/api/saber-poll/vote`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'omit',
                body: JSON.stringify({ optionId, voterId }),
            });
            const data = await response.json().catch(() => null);
            if (response.ok && data && data.ok) {
                try {
                    if (data.yourVote) window.localStorage.setItem(`ak:saber-poll:vote:${pollId}`, String(data.yourVote));
                    else window.localStorage.removeItem(`ak:saber-poll:vote:${pollId}`);
                } catch {}
                pollThanksMessage = data.action === 'retracted'
                    ? 'Vot retras. Poți vota oricând din nou.'
                    : data.action === 'changed'
                        ? 'Vot schimbat. Mulțumim pentru părere! ♡'
                        : 'Mulțumim pentru vot! ♡';
                if (data.saberPoll) renderSitePoll(data.saberPoll, null);
                return;
            }
            throw new Error('vote failed');
        } catch {
            pollThanksMessage = '';
            refreshSitePoll();
        }
    };

    // Actualizare live fără refresh: la 7 secunde cât pagina e vizibilă și
    // secțiunea există; altfel tăcere (nu consumăm degeaba).
    const refreshSitePoll = async () => {
        if (!pollBox || document.visibilityState !== 'visible') return;
        try {
            const response = await fetch(`${API_BASE}/api/saber-poll`, {
                cache: 'no-store',
                credentials: 'omit',
            });
            if (!response.ok) return;
            const data = await response.json().catch(() => null);
            if (data && data.ok) renderSitePoll(data.saberPoll, data.activePoll);
        } catch {}
    };
    if (pollBox) {
        setInterval(refreshSitePoll, 7000);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') refreshSitePoll();
        });
    }

    const updateSaberWidget = (data) => {
        const widget = document.getElementById('saber-widget');
        if (!widget || !data || widget.classList.contains('is-unavailable')) return;

        const status = STATUS_LABELS[data.botStatus] ? data.botStatus : 'offline';
        const nameEl = document.getElementById('saber-bot-name');
        const dotEl = document.getElementById('saber-status-dot');
        const badgeEl = document.getElementById('saber-status-badge');
        const statusTextEl = document.getElementById('saber-status-text');
        const pingEl = document.getElementById('saber-ping');
        const onlineEl = document.getElementById('saber-online-members');
        const totalEl = document.getElementById('saber-total-members');
        const commandsEl = document.getElementById('saber-commands-count');
        const activeEl = document.getElementById('saber-active-yesterday');
        const monsterBox = document.getElementById('saber-monster');
        const monsterText = document.getElementById('saber-monster-text');
        const liveBox = document.getElementById('saber-live');
        const summaryBox = document.getElementById('saber-summary');
        const summaryText = document.getElementById('saber-summary-text');

        if (saberAvatarEl && data.botAvatar) {
            saberAvatarEl.src = data.botAvatar;
        }
        if (nameEl && data.botName) {
            nameEl.textContent = data.botName;
        }
        if (dotEl) {
            dotEl.className = `saber-status-dot saber-status-dot--${status}`;
        }
        if (badgeEl) {
            badgeEl.className = `saber-badge saber-badge--${status}`;
        }
        if (statusTextEl) {
            statusTextEl.textContent = data.available ? STATUS_LABELS[status] : 'Se conectează...';
        }
        if (pingEl) {
            if (status !== 'offline' && typeof data.ping === 'number') {
                pingEl.textContent = ` · ${data.ping} ms`;
                pingEl.hidden = false;
            } else {
                pingEl.textContent = '';
                pingEl.hidden = true;
            }
        }
        if (onlineEl && typeof data.onlineMembers === 'number') {
            onlineEl.textContent = String(data.onlineMembers);
        }
        if (totalEl && typeof data.totalMembers === 'number') {
            totalEl.textContent = String(data.totalMembers);
        }
        if (commandsEl) {
            commandsEl.textContent = typeof data.commandsCount === 'number' ? String(data.commandsCount) : '—';
        }
        if (activeEl) {
            activeEl.textContent = typeof data.activeYesterday === 'number' ? String(data.activeYesterday) : '—';
        }
        if (monsterBox && monsterText) {
            if (data.activeMonster && data.activeMonster.name) {
                monsterText.textContent = '';
                monsterText.append('Luptă activă pe server: ');
                const strong = document.createElement('strong');
                strong.className = 'notranslate';
                strong.textContent = data.activeMonster.name;
                monsterText.appendChild(strong);
                monsterText.append(' (');
                const hpSpan = document.createElement('span');
                hpSpan.className = 'notranslate';
                hpSpan.textContent = `${data.activeMonster.hp} / ${data.activeMonster.maxHp} HP`;
                monsterText.appendChild(hpSpan);
                monsterText.append(')');
                monsterBox.hidden = false;
            } else {
                monsterBox.hidden = true;
            }
        }
        // Status live: voce + evenimente Discord.
        if (liveBox) {
            const live = data.liveEvents || {};
            const activeEvent = Array.isArray(live.active) && live.active.length ? live.active[0] : null;
            const nextEvent = live.next || null;
            const voiceRow = document.getElementById('saber-live-voice');
            const voiceText = document.getElementById('saber-live-voice-text');
            const activeRow = document.getElementById('saber-live-active');
            const activeText = document.getElementById('saber-live-active-text');
            const nextRow = document.getElementById('saber-live-next');
            const nextText = document.getElementById('saber-live-next-text');
            const fmtDate = (ts) => new Date(ts).toLocaleString('ro-RO', {
                timeZone: 'Europe/Bucharest', weekday: 'short', day: 'numeric',
                month: 'short', hour: '2-digit', minute: '2-digit',
            });
            const showVoice = typeof live.voiceCount === 'number' && live.voiceCount > 0;
            if (voiceRow && voiceText) {
                voiceText.textContent = showVoice
                    ? `${live.voiceCount} ${live.voiceCount === 1 ? 'om' : 'oameni'} pe voce acum`
                    : '';
                voiceRow.hidden = !showVoice;
            }
            if (activeRow && activeText) {
                activeText.textContent = '';
                if (activeEvent) {
                    activeText.append('Eveniment în desfășurare: ');
                    const strong = document.createElement('strong');
                    strong.className = 'notranslate';
                    strong.textContent = activeEvent.name;
                    activeText.appendChild(strong);
                }
                activeRow.hidden = !activeEvent;
            }
            if (nextRow && nextText) {
                nextText.textContent = '';
                if (nextEvent) {
                    nextText.append('Următorul eveniment: ');
                    const strong = document.createElement('strong');
                    strong.className = 'notranslate';
                    strong.textContent = nextEvent.name;
                    nextText.appendChild(strong);
                    nextText.append(` · ${fmtDate(nextEvent.startsAt)}`);
                }
                nextRow.hidden = !nextEvent;
            }
            liveBox.hidden = !(showVoice || activeEvent || nextEvent);
        }
        // Rezumatul zilei („Azi în Regat").
        if (summaryBox && summaryText) {
            const summary = data.dailySummary;
            if (summary && summary.text) {
                summaryText.textContent = summary.text;
                summaryBox.hidden = false;
            } else {
                summaryBox.hidden = true;
            }
        }
        // Poll-uri: Saber (votabil de pe site) are prioritate, oglinda
        // nativă rămâne doar-citire. Actualizarea live o face refreshSitePoll.
        renderSitePoll(data.saberPoll || null, data.activePoll || null);
        // Bula lui Saber ascultă datele live (anunț eveniment, bilanțul serii).
        window.dispatchEvent(new CustomEvent('ak:bot-stats', { detail: data }));
    };

    const appendFormattedDescription = (p, text) => {
        const parts = String(text || '').split(/(`[^`]+`)/g);
        parts.forEach((part) => {
            if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
                const code = document.createElement('code');
                code.textContent = part.slice(1, -1);
                p.appendChild(code);
            } else if (part) {
                p.appendChild(document.createTextNode(part));
            }
        });
    };

    const buildCommandCard = (cmd, isStaff) => {
        const article = document.createElement('article');
        article.className = isStaff ? 'command-card command-card--staff' : 'command-card';

        const head = document.createElement('div');
        head.className = 'command-card__head';

        const usage = document.createElement('code');
        usage.className = 'command-card__usage notranslate';
        usage.textContent = cmd.usage || '';
        head.appendChild(usage);

        if (Array.isArray(cmd.aliases) && cmd.aliases.length) {
            const aliases = document.createElement('span');
            aliases.className = 'command-card__aliases';
            aliases.append('și ');
            const list = document.createElement('span');
            list.className = 'notranslate';
            list.textContent = cmd.aliases.join(', ');
            aliases.appendChild(list);
            head.appendChild(aliases);
        }

        const desc = document.createElement('p');
        desc.className = 'command-card__desc';
        appendFormattedDescription(desc, cmd.description);

        article.appendChild(head);
        article.appendChild(desc);
        return article;
    };

    const hydrateCommandsCatalog = (data) => {
        const main = document.querySelector('.commands-main');
        const groups = data?.commandCatalog?.groups;
        if (!main || !Array.isArray(groups) || !groups.length) return;

        const emptyNotice = main.querySelector('.commands-empty');
        const publicGroups = groups.filter((g) => !g.staffOnly && Array.isArray(g.commands) && g.commands.length);
        const staffGroups = groups.filter((g) => g.staffOnly && Array.isArray(g.commands) && g.commands.length);
        const uniqueCount = groups.reduce((sum, g) => sum + (g.commands?.length || 0), 0);
        if (!uniqueCount) return;

        const totalCount = typeof data.commandsCount === 'number' && data.commandsCount > 0 ? data.commandsCount : uniqueCount;
        const aliasCount = Math.max(totalCount - uniqueCount, 0);
        const publicCount = publicGroups.reduce((n, g) => n + g.commands.length, 0);

        const statValues = main.querySelectorAll('.commands-stats .commands-stat__value');
        if (statValues.length >= 4) {
            statValues[0].textContent = String(totalCount);
            statValues[1].textContent = String(uniqueCount);
            statValues[2].textContent = String(aliasCount);
            statValues[3].textContent = String(publicCount);
        }

        // Dacă HTML-ul static nu a avut catalogul la build, îl construim acum din API.
        if (!emptyNotice) return;

        const hero = main.querySelector('.commands-hero');
        const cta = main.querySelector('.commands-cta');
        if (hero) {
            const nav = document.createElement('nav');
            nav.className = 'commands-jump';
            nav.setAttribute('aria-label', 'Sari la o secțiune');
            publicGroups.forEach((group) => {
                const a = document.createElement('a');
                a.href = `#${group.id}`;
                a.textContent = group.title;
                nav.appendChild(a);
            });
            if (staffGroups.length) {
                const a = document.createElement('a');
                a.href = '#staff';
                a.className = 'commands-jump__staff';
                a.textContent = 'Pentru staff';
                nav.appendChild(a);
            }
            emptyNotice.replaceWith(nav);
        }

        const insertBeforeTarget = cta || null;
        publicGroups.forEach((group) => {
            const section = document.createElement('section');
            section.className = 'commands-group';
            section.id = group.id;
            section.setAttribute('aria-labelledby', `${group.id}-title`);

            const head = document.createElement('div');
            head.className = 'commands-group__head';
            const h2 = document.createElement('h2');
            h2.className = 'section-title';
            h2.id = `${group.id}-title`;
            h2.textContent = group.title;
            const desc = document.createElement('p');
            desc.className = 'commands-group__desc';
            desc.textContent = group.description || '';
            head.appendChild(h2);
            head.appendChild(desc);

            const grid = document.createElement('div');
            grid.className = 'commands-grid';
            group.commands.forEach((cmd) => grid.appendChild(buildCommandCard(cmd, false)));

            section.appendChild(head);
            section.appendChild(grid);
            main.insertBefore(section, insertBeforeTarget);
        });

        if (staffGroups.length) {
            const staffSection = document.createElement('section');
            staffSection.className = 'commands-staff';
            staffSection.id = 'staff';
            staffSection.setAttribute('aria-labelledby', 'staff-title');

            const staffHead = document.createElement('div');
            staffHead.className = 'commands-group__head';
            const badge = document.createElement('span');
            badge.className = 'commands-staff__badge';
            badge.textContent = 'Doar staff';
            const h2 = document.createElement('h2');
            h2.className = 'section-title';
            h2.id = 'staff-title';
            h2.textContent = 'Comenzi pentru echipă';
            const p = document.createElement('p');
            p.className = 'commands-group__desc';
            appendFormattedDescription(p, 'Aceste comenzi nu apar în `!ajutor`, pentru că necesită permisiuni de moderare sau administrare. Le găsești aici ca să știi ce poate face echipa serverului.');
            staffHead.appendChild(badge);
            staffHead.appendChild(h2);
            staffHead.appendChild(p);
            staffSection.appendChild(staffHead);

            staffGroups.forEach((group) => {
                const sub = document.createElement('div');
                sub.className = 'commands-staff__group';
                sub.id = group.id;
                const h3 = document.createElement('h3');
                h3.className = 'commands-staff__title';
                h3.textContent = group.title;
                const desc = document.createElement('p');
                desc.className = 'commands-group__desc';
                desc.textContent = group.description || '';
                const grid = document.createElement('div');
                grid.className = 'commands-grid';
                group.commands.forEach((cmd) => grid.appendChild(buildCommandCard(cmd, true)));
                sub.appendChild(h3);
                sub.appendChild(desc);
                sub.appendChild(grid);
                staffSection.appendChild(sub);
            });

            main.insertBefore(staffSection, insertBeforeTarget);
        }
    };

    const fetchDiscordInviteFallback = async (countElement) => {
        const inviteCode = '7bkkg9a5ee';
        const apiUrl = `https://discord.com/api/v9/invites/${inviteCode}?with_counts=true`;
        const response = await fetch(apiUrl);
        if (!response.ok) throw new Error('Network response was not ok');
        const data = await response.json();
        const online = Number(data.approximate_presence_count);
        const total = Number(data.approximate_member_count);
        if (Number.isFinite(online) && Number.isFinite(total)) {
            if (countElement) countElement.textContent = `${online} / ${total}`;
            const widget = document.getElementById('saber-widget');
            if (widget && !widget.classList.contains('is-unavailable')) {
                const onlineEl = document.getElementById('saber-online-members');
                const totalEl = document.getElementById('saber-total-members');
                if (onlineEl) onlineEl.textContent = String(online);
                if (totalEl) totalEl.textContent = String(total);
            }
        }
    };

    const fetchDiscordStatus = async () => {
        const countElement = document.getElementById('discord-member-count');
        try {
            const response = await fetch(`${API_BASE}/api/bot-stats`, {
                cache: 'no-store',
                credentials: 'omit',
            });
            if (response.ok) {
                const data = await response.json();
                if (data && data.available) {
                    if (countElement) {
                        countElement.textContent = `${data.onlineMembers} / ${data.totalMembers}`;
                    }
                    updateSaberWidget(data);
                    hydrateCommandsCatalog(data);
                    return;
                }
            }
        } catch (error) {
            console.warn('Bot stats indisponibile momentan, folosim fallback Discord:', error);
        }

        try {
            await fetchDiscordInviteFallback(countElement);
        } catch (error) {
            console.error('Failed to fetch Discord status:', error);
            if (countElement && countElement.textContent === '.../...') {
                countElement.textContent = 'N/A';
            }
        }
    };

    // 6. FEEDBACK LIKE/DISLIKE (un vot per browser, fără cont)
    const feedbackSection = document.getElementById('site-feedback');
    if (feedbackSection) {
        const likeBtn = document.getElementById('feedback-like');
        const dislikeBtn = document.getElementById('feedback-dislike');
        const likeCount = document.getElementById('feedback-like-count');
        const dislikeCount = document.getElementById('feedback-dislike-count');
        const thanks = document.getElementById('feedback-thanks');
        const VOTER_KEY = 'ak:feedback:voter';
        const VOTE_KEY = 'ak:feedback:vote';

        const getVoterId = () => {
            try {
                let id = window.localStorage.getItem(VOTER_KEY);
                if (!id) {
                    id = (window.crypto && crypto.randomUUID)
                        ? crypto.randomUUID().replace(/-/g, '')
                        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
                    window.localStorage.setItem(VOTER_KEY, id);
                }
                return id;
            } catch {
                return '';
            }
        };

        // Contoare compacte de la mii în sus: 1000 → 1k, 1100 → 1.1k,
        // 1000000 → 1M. Sub 1000, numărul exact.
        const formatCount = (n) => {
            if (n < 1000) return String(n);
            const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']];
            for (const [value, suffix] of units) {
                if (n >= value) {
                    const scaled = Math.floor((n / value) * 10) / 10;
                    return `${Number.isInteger(scaled) ? scaled : scaled.toFixed(1)}${suffix}`;
                }
            }
            return String(n);
        };

        const renderFeedback = (counts, yourVote, message) => {
            if (likeCount && typeof counts?.like === 'number') likeCount.textContent = formatCount(counts.like);
            if (dislikeCount && typeof counts?.dislike === 'number') dislikeCount.textContent = formatCount(counts.dislike);
            const voted = yourVote === 'like' || yourVote === 'dislike';
            if (likeBtn) {
                likeBtn.classList.toggle('is-selected', yourVote === 'like');
                likeBtn.setAttribute('aria-pressed', yourVote === 'like' ? 'true' : 'false');
                likeBtn.disabled = false;
            }
            if (dislikeBtn) {
                dislikeBtn.classList.toggle('is-selected', yourVote === 'dislike');
                dislikeBtn.setAttribute('aria-pressed', yourVote === 'dislike' ? 'true' : 'false');
                dislikeBtn.disabled = false;
            }
            if (thanks) {
                if (message) {
                    thanks.textContent = message;
                    thanks.hidden = false;
                } else {
                    thanks.textContent = 'Mulțumim pentru părere! ♡';
                    thanks.hidden = !voted;
                }
            }
        };

        let myVote = '';
        try { myVote = window.localStorage.getItem(VOTE_KEY) || ''; } catch { myVote = ''; }
        renderFeedback(null, myVote);

        // Contoarele proaspete de la server (pe static, HTML-ul are seed-ul).
        fetch(`${API_BASE}/api/feedback`, { cache: 'no-store', credentials: 'omit' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => { if (data) renderFeedback(data, myVote); })
            .catch(() => {});

        const vote = async (choice) => {
            const voterId = getVoterId();
            if (!voterId) return;
            if (likeBtn) likeBtn.disabled = true;
            if (dislikeBtn) dislikeBtn.disabled = true;
            try {
                const response = await fetch(`${API_BASE}/api/feedback/vote`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'omit',
                    body: JSON.stringify({ choice, voterId }),
                });
                const data = await response.json().catch(() => null);
                if (response.ok && data && data.ok) {
                    myVote = data.yourVote || '';
                    try {
                        if (myVote) window.localStorage.setItem(VOTE_KEY, myVote);
                        else window.localStorage.removeItem(VOTE_KEY);
                    } catch {}
                    const message = data.action === 'retracted'
                        ? 'Vot retras. Poți vota oricând din nou.'
                        : data.action === 'changed'
                            ? 'Vot schimbat. Mulțumim pentru părere! ♡'
                            : null;
                    renderFeedback(data, myVote, message);
                    return;
                }
                throw new Error('vote failed');
            } catch {
                renderFeedback(null, myVote);
            }
        };

        if (likeBtn) likeBtn.addEventListener('click', () => vote('like'));
        if (dislikeBtn) dislikeBtn.addEventListener('click', () => vote('dislike'));
    }

    fetchDiscordStatus();
    setInterval(fetchDiscordStatus, 3 * 60 * 1000);
    window.addEventListener('ak:site-state-ready', (event) => {
        if (event.detail && !event.detail.hardActive) {
            fetchDiscordStatus();
        }
    });
});

// 6. SCHIMBARE FUNDAL LA SCROLL (MOBIL)
function handleScrollBackgroundChange() {
  if (window.innerWidth < 768) {
    if (window.scrollY > 50) {
      document.body.classList.add('scrolled');
    } else {
      document.body.classList.remove('scrolled');
    }
  } else {
    document.body.classList.remove('scrolled');
  }
}

window.addEventListener('scroll', handleScrollBackgroundChange);
window.addEventListener('load', handleScrollBackgroundChange);
window.addEventListener('resize', handleScrollBackgroundChange);
