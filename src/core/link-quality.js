// WebRTC stats → a 0–4 bar "link health" reading, like a phone's signal bars,
// plus a short plain-language label. Lag that the driver can feel matters more
// than resolution, so latency and stalls weigh the most.

/** Estimated glass-to-glass lag: one-way network + jitter buffer + ~decode/display. */
export function estimateLagMs(rttMs, jitterBufferMs) {
  return Math.round((rttMs || 0) / 2 + (jitterBufferMs || 0) + 35);
}

export function linkHealth({ lagMs = null, fps = null, lossPct = 0, route = null } = {}) {
  if (lagMs == null && fps == null) return { bars: 0, label: 'Waiting for video', tone: 'idle' };
  let bars = 4;
  if (lagMs != null) bars -= lagMs > 450 ? 3 : lagMs > 280 ? 2 : lagMs > 160 ? 1 : 0;
  if (fps != null) bars -= fps < 8 ? 2 : fps < 18 ? 1 : 0;
  if (lossPct > 8) bars -= 2; else if (lossPct > 2) bars -= 1;
  if (route === 'relay') bars = Math.min(bars, 3);
  bars = Math.max(1, Math.min(4, bars));
  const label = bars >= 4 ? 'Excellent' : bars === 3 ? 'Good' : bars === 2 ? 'Laggy' : 'Poor';
  const tone = bars >= 3 ? 'good' : bars === 2 ? 'warn' : 'bad';
  return { bars, label, tone };
}

/** How the video travels, in words a driver understands. */
export function routeLabel(route) {
  return route === 'local' ? 'Direct over Wi-Fi' : route === 'p2p' ? 'Direct over internet' : route === 'relay' ? 'Through a relay' : 'Connecting';
}

/**
 * Classify the selected ICE candidate pair.
 * host↔host = same network (best), any relay = TURN, otherwise direct p2p.
 */
export function classifyRoute(localType, remoteType) {
  const types = [localType, remoteType];
  if (types.includes('relay')) return 'relay';
  if (types.every((t) => t === 'host')) return 'local';
  return 'p2p';
}

/** Packet loss % between two inbound-rtp snapshots. */
export function lossBetween(prev, cur) {
  if (!prev || !cur) return 0;
  const lost = (cur.packetsLost ?? 0) - (prev.packetsLost ?? 0);
  const got = (cur.packetsReceived ?? 0) - (prev.packetsReceived ?? 0);
  const total = lost + got;
  return total > 0 ? Math.max(0, (lost / total) * 100) : 0;
}
