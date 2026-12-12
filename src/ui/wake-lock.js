// Keep the display on while a phone is acting as Camera or Screen.
import { log } from '../state.js';

let lock = null, wanted = false;

export async function keepAwake(on = true) {
  wanted = on;
  try {
    if (on && 'wakeLock' in navigator && document.visibilityState === 'visible' && !lock) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) {
      await lock.release(); lock = null;
    }
  } catch (e) { log('wake lock', e.name); }
}

// The browser drops the lock whenever the page is hidden; take it back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wanted && !lock) keepAwake(true);
});

export const isAwake = () => !!lock;
