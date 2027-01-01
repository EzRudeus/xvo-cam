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
  if (!now || !prev || now.ssrc !== prev.ssrc) return null;
  const frames = now.jitterBufferEmittedCount - prev.jitterBufferEmittedCount;
  const delta = now.jitterBufferDelay - prev.jitterBufferDelay;
  if (!Number.isFinite(frames) || !Number.isFinite(delta) || frames <= 0 || delta < 0)
    return null;
  return Math.round((1000 * delta) / frames);
}
export function streamSample(video, last, route) {
  if (
    !video ||
    !last ||
    video.ssrc !== last.ssrc ||
    !Number.isFinite(video.timestamp) ||
    !Number.isFinite(last.timestamp) ||
    video.timestamp <= last.timestamp
  )
    return null;
  const dt = (video.timestamp - last.timestamp) / 1000;
  return [
    video.framesDecoded >= last.framesDecoded
      ? (video.framesDecoded - last.framesDecoded) / dt
      : NaN,
    video.bytesReceived >= last.bytesReceived
      ? ((video.bytesReceived - last.bytesReceived) * 8) / 1e6 / dt
      : NaN,
    video.frameHeight,
    route?.currentRoundTripTime * 1000,
  ];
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
    if (delays.length >= 480 || received.length >= 480) {
      delays = [];
      received = [];
    }
    if (Number.isFinite(m.captureTime))
      delays.push(m.expectedDisplayTime - m.captureTime);
    if (Number.isFinite(m.receiveTime))
      received.push(m.expectedDisplayTime - m.receiveTime);
    callback = video.requestVideoFrameCallback(onFrame);
  };
  if (video.requestVideoFrameCallback)
    callback = video.requestVideoFrameCallback(onFrame);
  const timer = setInterval(async () => {
    if (pending || closed) return;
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
      const sample = streamSample(videoStats, last, route);
      if (sample) {
        const session = connection.session;
        session.history = [...(session.history || []).slice(-39), sample];
        session.graph?.(session.history);
      }
      const fps = Math.round(sample?.[0]);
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
  }, 1000);
  return () => {
    closed = true;
    clearInterval(timer);
    if (callback != null) video.cancelVideoFrameCallback?.(callback);
  };
}
