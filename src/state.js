// Shared app state. It's also exposed as window.bcam so the browser tests
// (tests/e2e) can read what the app thinks is happening.

import { sanitizeCalibration } from './core/corridor.js';

export const params = new URLSearchParams(location.search);
export const DEBUG = Number(params.get('debug') || 1);

export const S = (window.bcam = {
  role: null,            // 'camera' | 'screen' | 'demo'
  code: null,
  peerOpen: false,
  connected: false,
  frames: 0,
  link: { route: null, rttMs: null, lagMs: null, fps: null, lossPct: 0, bars: 0 },
  camera: { battery: null, charging: null, torch: false, torchOn: false },
  night: { level: null, on: false },
  ai: {
    mode: 'both', objReady: false, depthReady: false, depthDevice: null, depthError: null, depthSlow: false,
    objMs: null, depthMs: null, objects: [], objScore: 0, depthScore: 0, depthRatio: null, depthAt: 0, objRuns: 0, depthRuns: 0,
  },
  zone: 'off',
  closeness: 0,
  log: [],
});

export function log(...parts) {
  const m = parts.join(' ');
  S.log.push(`${new Date().toISOString().slice(11, 19)} ${m}`);
  if (S.log.length > 120) S.log.shift();
  if (DEBUG) console.log('[bcam]', m);
}

/* ---------- preferences (Screen phone) ---------- */
const PREF_KEY = 'bcam-prefs';
export const DEFAULT_PREFS = Object.freeze({
  guides: true, mirror: true, boxes: true, haptics: true, muted: false,
  mode: 'both', sens: 50, night: 'auto', calibration: null,
});

function loadPrefs() {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch { /* corrupted: start fresh */ }
  const p = { ...DEFAULT_PREFS, ...stored };
  if (!['both', 'objects', 'depth', 'off'].includes(p.mode)) p.mode = 'both';
  if (!['auto', 'on', 'off'].includes(p.night)) p.night = 'auto';
  p.sens = Math.min(100, Math.max(0, Number(p.sens) || 50));
  p.calibration = sanitizeCalibration(p.calibration || {});
  return p;
}

export const prefs = loadPrefs();
export function savePrefs() {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
}

/* ---------- tiny event bus ---------- */
const listeners = new Map();
export const bus = {
  on(type, fn) { (listeners.get(type) || listeners.set(type, new Set()).get(type)).add(fn); return () => listeners.get(type).delete(fn); },
  emit(type, detail) { for (const fn of listeners.get(type) || []) fn(detail); },
};
