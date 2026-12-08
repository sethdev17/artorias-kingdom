// Monitorizează dacă botul mai trimite statistici către site.
//
// Botul face POST la /api/bot-stats la fiecare ~3 minute, iar bot-stats.js
// consideră datele „stale” după 10 minute. Când trece de acest prag, anunțăm
// în canalul de loguri și îl menționăm pe owner ca să poată reporni botul.
// Când botul revine, trimitem un mesaj scurt de recuperare.

import { getPublicBotStats } from './bot-stats.js';
import { notifyBotOffline, notifyBotOnline } from './site-log.js';
import { recordBotOutageEvent } from './site-analytics.js';

const CHECK_EVERY_MS = 60 * 1000;
const STARTUP_GRACE_MS = 4 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = STARTUP_GRACE_MS + 10 * 1000;

export function startBotHealthMonitor() {
  let offline = false;
  const startedAt = Date.now();

  const check = () => {
    // După un restart al site-ului, statisticile salvate pot fi vechi chiar
    // dacă botul e pornit. Îi dăm timp să trimită următorul sync înainte
    // să anunțăm o problemă.
    if (Date.now() - startedAt < STARTUP_GRACE_MS) return;

    const stats = getPublicBotStats();

    // Dacă botul nu a trimis niciodată date, nu avem ce monitoriza.
    if (!stats.available) return;

    if (stats.isFresh) {
      if (offline) {
        offline = false;
        notifyBotOnline({
          botName: stats.botName,
          uptimeSec: stats.uptimeSec,
        });
      }
      return;
    }

    if (offline) return;
    offline = true;
    recordBotOutageEvent();

    notifyBotOffline({
      botName: stats.botName,
      lastSeenAt: stats.updatedAt,
      totalMembers: stats.totalMembers,
    });
  };

  const firstCheck = setTimeout(check, FIRST_CHECK_DELAY_MS);
  if (typeof firstCheck.unref === 'function') firstCheck.unref();

  const timer = setInterval(check, CHECK_EVERY_MS);
  if (typeof timer.unref === 'function') timer.unref();

  return () => clearInterval(timer);
}
