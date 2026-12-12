// Pairing codes: 5 random digits + 1 Luhn check digit.
// The check digit lets the Screen phone catch a mistyped code instantly,
// instead of waiting ~10 s for the broker to say "no such camera".

export const PEER_PREFIX = 'hp-backupcam-v2-';
export const CODE_LENGTH = 6;

/** Luhn check digit for a string of digits. */
export function luhnDigit(body) {
  let sum = 0;
  // Walk right-to-left; double every digit in an even position counting the
  // (not-yet-appended) check digit as position 0.
  for (let i = body.length - 1, dbl = true; i >= 0; i--, dbl = !dbl) {
    let d = body.charCodeAt(i) - 48;
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}

/** A fresh code. `rand` is injectable for tests. */
export function newCode(rand = Math.random) {
  const body = String(Math.floor(10000 + rand() * 90000));
  return body + luhnDigit(body);
}

/** Strip anything that isn't a digit and clamp to code length. */
export function normalizeCode(input) {
  return String(input ?? '').replace(/\D/g, '').slice(0, CODE_LENGTH);
}

/**
 * 'empty' | 'partial' | 'typo' | 'ok'.
 * 'typo' means six digits whose check digit doesn't match.
 */
export function checkCode(input) {
  const c = normalizeCode(input);
  if (!c) return 'empty';
  if (c.length < CODE_LENGTH) return 'partial';
  return luhnDigit(c.slice(0, -1)) === c.at(-1) ? 'ok' : 'typo';
}

export const isValidCode = (c) => checkCode(c) === 'ok';

export const peerIdFor = (code) => PEER_PREFIX + code;

/** Link the Camera's QR points at: opens the Screen with the code filled in. */
export function joinUrl(base, code) {
  const u = new URL(base);
  u.search = ''; u.hash = 'join=' + code;
  return u.href;
}

/** Read a code from a location hash: '#join=123455' (also old '#screen=' links). */
export function codeFromHash(hash) {
  const m = String(hash || '').match(/(?:join|screen)=(\d{6})/);
  return m ? m[1] : null;
}

/** "123 455" — grouped for reading aloud and for the plate. */
export const formatCode = (c) => normalizeCode(c).replace(/^(\d{3})(\d{0,3})$/, (_, a, b) => b ? `${a} ${b}` : a);
