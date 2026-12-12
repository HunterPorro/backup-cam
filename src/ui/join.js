// The Screen's code entry: a licence plate with six digit cells. A real
// <input> sits invisibly on top so typing, paste and SMS-style autofill work.
// The check digit (core/pairing.js) flags a typo the moment the sixth digit lands.

import { $, $$ } from './dom.js';
import { normalizeCode, checkCode } from '../core/pairing.js';

const LAST_KEY = 'bcam-last';
let onConnect = () => {}, autoTimer = null;

export function initJoin(connect) {
  onConnect = connect;
  const input = $('#join-code');
  input.addEventListener('input', () => render(true));
  input.addEventListener('focus', () => render(false));
  input.addEventListener('blur', () => render(false));
  $('#join-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
}

export function openJoin(prefill) {
  const input = $('#join-code');
  input.value = normalizeCode(prefill ?? localStorage.getItem(LAST_KEY) ?? '');
  render(false);
  // a QR scan already filled in a good code: connect straight away
  if (prefill && checkCode(prefill) === 'ok') { autoTimer = setTimeout(submit, 450); return; }
  requestAnimationFrame(() => input.focus({ preventScroll: true }));
}

function render(typed) {
  if (typed) clearTimeout(autoTimer); // focus/blur re-renders must not cancel a pending connect
  const input = $('#join-code');
  const code = normalizeCode(input.value);
  if (input.value !== code) input.value = code;
  const cells = $$('#join-plate .d');
  cells.forEach((c, i) => {
    const ch = code[i] || '';
    if (typed && ch && c.textContent !== ch) { c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
    c.textContent = ch;
    c.classList.toggle('caret', document.activeElement === input && i === Math.min(code.length, 5) && code.length < 6);
  });
  const state = checkCode(code), plate = $('#join-plate'), msgEl = $('#join-msg');
  plate.classList.toggle('typo', state === 'typo');
  plate.classList.toggle('ok', state === 'ok');
  msgEl.classList.toggle('bad', state === 'typo');
  msgEl.textContent = {
    empty: 'The last digit is a check digit, so a typo shows up right away.',
    partial: `${6 - code.length} more digit${code.length === 5 ? '' : 's'}`,
    typo: 'That code has a typo. Check it against the Camera phone.',
    ok: 'Code looks right.',
  }[state];
  $('#join-go').disabled = state !== 'ok';
  if (typed && state === 'typo' && navigator.vibrate) navigator.vibrate([30, 40, 30]);
  // finishing the sixth digit connects, no extra tap needed
  if (typed && state === 'ok') autoTimer = setTimeout(submit, 350);
}

function submit() {
  clearTimeout(autoTimer);
  const code = normalizeCode($('#join-code').value);
  if (checkCode(code) !== 'ok') { $('#join-code').focus(); return; }
  localStorage.setItem(LAST_KEY, code);
  $('#join-code').blur();
  onConnect(code);
}
