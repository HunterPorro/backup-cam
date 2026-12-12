export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

let current = null;
/** Swap the visible view with a short entrance. */
export function show(id) {
  if (current === id) return;
  for (const v of $$('[data-view]')) {
    const on = v.id === id;
    v.classList.toggle('active', on);
    // the landing page is already painted by the HTML, so don't replay its entrance
    if (on && !(current === null && id === 'v-home')) { v.classList.remove('entering'); void v.offsetWidth; v.classList.add('entering'); }
  }
  current = id;
  document.documentElement.dataset.view = id;
  document.dispatchEvent(new CustomEvent('viewchange', { detail: id }));
}
export const currentView = () => current;

let toastTimer = null;
export function toast(text, ms = 2600) {
  const t = $('#toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/** Wire a segmented control (role=radiogroup with role=radio buttons). */
export function segmented(el, value, onChange) {
  const buttons = $$('button[role=radio]', el);
  const set = (v) => buttons.forEach((b) => { const on = b.dataset.value === v; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
  set(value);
  el.addEventListener('click', (e) => { const b = e.target.closest('button[role=radio]'); if (!b) return; set(b.dataset.value); onChange(b.dataset.value); });
  el.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const i = buttons.findIndex((b) => b.getAttribute('aria-checked') === 'true');
    const n = buttons[(i + (e.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length];
    n.focus(); n.click(); e.preventDefault();
  });
  return set;
}
