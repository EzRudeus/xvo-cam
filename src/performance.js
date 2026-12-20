export function median(values) {
  const clean = values
    .filter((n) => Number.isFinite(n) && n >= 0 && n < 10000)
    .sort((a, b) => a - b);
  if (!clean.length) return null;
  return Math.round(
    (clean[Math.floor((clean.length - 1) / 2)] +
      clean[Math.floor(clean.length / 2)]) /
      2,
  );
}
export function bufferTime(now, prev) {
  if (!prev || now.ssrc !== prev.ssrc) return null;
  const frames = now.jitterBufferEmittedCount - prev.jitterBufferEmittedCount;
  const delta = now.jitterBufferDelay - prev.jitterBufferDelay;
  return frames > 0 && delta >= 0 ? Math.round((1000 * delta) / frames) : null;
}
export function observeStream(video, connection, report) {
  let closed = false,
    last,
    callback,
    delays = [],
    received = [],
    pending = false;
  const onFrame = (_, m) => {
    if (closed) return;
    if (Number.isFinite(m.captureTime))
      delays.push(m.expectedDisplayTime - m.captureTime);
    if (Number.isFinite(m.receiveTime))
      received.push(m.expectedDisplayTime - m.receiveTime);
    callback = video.requestVideoFrameCallback(onFrame);
  };
  if (video.requestVideoFrameCallback)
    callback = video.requestVideoFrameCallback(onFrame);
  const timer = setInterval(async () => {
    if (pending) return;
    pending = true;
    const delay = median(delays),
      playout = median(received);
    received = [];
    delays = [];
    try {
      const stats = await connection.stats();
      if (closed) return;
      let videoStats, route;
      for (const r of stats.values()) {
        if (r.type === "inbound-rtp" && r.kind === "video") videoStats = r;
        if (r.type === "transport" && r.selectedCandidatePairId)
          route = stats.get(r.selectedCandidatePairId);
      }
      const buffer = videoStats ? bufferTime(videoStats, last) : null;
      const fps =
        last && videoStats && videoStats.ssrc === last.ssrc
          ? Math.round(
              ((videoStats.framesDecoded - last.framesDecoded) * 1000) /
                (videoStats.timestamp - last.timestamp),
            )
          : null;
      last = videoStats;
      const ms = (n) => (Number.isFinite(n) ? n + " ms" : "—");
      report(
        (Number.isFinite(fps) ? "Decoded " + fps + " fps · " : "") +
          "Est. video delay " +
          (delay === null ? "unavailable" : ms(delay)) +
          (playout === null ? "" : " / Receive to display " + ms(playout)) +
          " · Buffer " +
          ms(buffer) +
          " · Network RTT " +
          ms(Math.round(route?.currentRoundTripTime * 1000)),
      );
    } catch {
    } finally {
      pending = false;
    }
  }, 1500);
  return () => {
    closed = true;
    clearInterval(timer);
    if (callback != null) video.cancelVideoFrameCallback(callback);
  };
}
