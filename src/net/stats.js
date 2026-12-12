// Read the numbers that matter out of RTCPeerConnection.getStats().
import { classifyRoute, estimateLagMs, lossBetween } from '../core/link-quality.js';

/**
 * @returns {Promise<{route, rttMs, lagMs, fps, lossPct, inbound}>} or null
 * `prevInbound` is the inbound-rtp report from the last call (for loss %).
 */
export async function readLinkStats(pc, prevInbound) {
  if (!pc) return null;
  const stats = await pc.getStats();
  let pair = null, inbound = null;
  stats.forEach((r) => {
    if (r.type === 'transport' && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId);
    if (!pair && r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r;
    if (r.type === 'inbound-rtp' && r.kind === 'video') inbound = r;
  });
  let jitterBufferMs = 0, fps = null;
  if (inbound) {
    if (inbound.framesPerSecond != null) fps = Math.round(inbound.framesPerSecond);
    if (inbound.jitterBufferEmittedCount) jitterBufferMs = (1000 * inbound.jitterBufferDelay) / inbound.jitterBufferEmittedCount;
  }
  let route = null, rttMs = null;
  if (pair) {
    const l = stats.get(pair.localCandidateId), r = stats.get(pair.remoteCandidateId);
    route = classifyRoute(l?.candidateType, r?.candidateType);
    if (pair.currentRoundTripTime != null) rttMs = pair.currentRoundTripTime * 1000;
  }
  return {
    route, rttMs, fps,
    lagMs: pair ? estimateLagMs(rttMs, jitterBufferMs) : null,
    lossPct: lossBetween(prevInbound, inbound),
    inbound: inbound ? { packetsLost: inbound.packetsLost, packetsReceived: inbound.packetsReceived } : null,
  };
}
