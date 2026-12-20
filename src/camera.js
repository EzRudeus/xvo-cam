// Browsers usually rotate WebRTC frames themselves. Correct only a mismatch.
export function rotationFor(width, height, orientation) {
  if (!width || !height || width === height || !orientation) return 0;
  const { portrait, angle } = orientation;
  if (typeof portrait !== "boolean" || ![0, 90, 180, 270].includes(angle))
    return 0;
  if (height > width === portrait) return 0;
  return angle === 270 || angle === 180 ? 270 : 90;
}
export function gravityAngle(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (Math.abs(x) > 6 && Math.abs(x) > Math.abs(y) * 1.35)
    return x > 0 ? 270 : 90;
  if (Math.abs(y) > 6 && Math.abs(y) > Math.abs(x) * 1.35)
    return y > 0 ? 0 : 180;
  return null;
}
export function watchOrientation(send) {
  let physical = null,
    candidate,
    since,
    last;
  function motion(event) {
    const { x, y } = event.accelerationIncludingGravity || {};
    const next = gravityAngle(x, y);
    if (next !== candidate) {
      candidate = next;
      since = performance.now();
      return;
    }
    if (
      next !== null &&
      performance.now() - since >= 180 &&
      physical !== next
    ) {
      physical = next;
      report();
    }
  }
  window.addEventListener("devicemotion", motion);
  let timer;
  const orientation = screen.orientation;
  function report() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const angle =
        ((orientation?.angle ?? window.orientation ?? 0) + 360) % 360;
      const portrait = orientation?.type
        ? orientation.type.startsWith("portrait")
        : matchMedia("(orientation: portrait)").matches;
      const current =
        physical == null
          ? { angle, portrait }
          : { angle: physical, portrait: physical % 180 === 0 };
      const key = JSON.stringify(current);
      if (key !== last) {
        last = key;
        send({ orientation: current });
      }
    }, 80);
  }
  orientation?.addEventListener?.("change", report);
  window.addEventListener("orientationchange", report);
  window.addEventListener("resize", report);
  report();
  const poll = setInterval(report, 1000);
  return () => {
    clearInterval(poll);
    window.removeEventListener("devicemotion", motion);
    clearTimeout(timer);
    orientation?.removeEventListener?.("change", report);
    window.removeEventListener("orientationchange", report);
    window.removeEventListener("resize", report);
  };
}
export function trackRotation(video, session, apply) {
  let timer;
  function update() {
    clearTimeout(timer);
    timer = setTimeout(
      () =>
        apply(
          rotationFor(video.videoWidth, video.videoHeight, session.orientation),
        ),
      120,
    );
  }
  session.onOrientation = update;
  video.addEventListener("resize", update);
  update();
  return () => {
    clearTimeout(timer);
    video.removeEventListener("resize", update);
    session.onOrientation = null;
  };
}
export async function setColor(track, ev) {
  const cap = track.getCapabilities?.() || {};
  const advanced = [];
  for (const name of ["exposureMode", "whiteBalanceMode", "focusMode"]) {
    if (cap[name]?.includes("continuous"))
      advanced.push({ [name]: "continuous" });
  }
  const range = cap.exposureCompensation;
  if (range && Number.isFinite(ev))
    advanced.push({
      exposureCompensation: Math.min(range.max, Math.max(range.min, ev)),
    });
  if (advanced.length) {
    try {
      await track.applyConstraints({ ...track.getConstraints(), advanced });
    } catch {
      /* Keep native settings on cameras with partial support. */
    }
  }
  const actual = track.getSettings().exposureCompensation;
  return range?.max > range?.min && Number.isFinite(actual)
    ? { min: range.min, max: range.max, step: range.step || 0.1, value: actual }
    : null;
}
export function nextScale({
  fps,
  target,
  scale,
  low,
  high,
  width,
  encodedWidth,
}) {
  const ceiling = Math.max(1, width / 854);
  const goal = Math.min(30, target || 30);
  if (!Number.isFinite(fps) || fps <= 0) return { scale, low: 0, high: 0 };
  // Avoid stacking our scaling on top of WebRTC congestion control.
  const limited = encodedWidth && encodedWidth < (width / scale) * 0.9;
  low = !limited && fps < goal * 0.75 ? low + 1 : 0;
  high = fps >= goal * 0.95 ? high + 1 : 0;
  if (low >= 4)
    return { scale: Math.min(ceiling, scale * 1.5), low: 0, high: 0 };
  if (high >= 20) return { scale: Math.max(1, scale / 1.5), low: 0, high: 0 };
  return { scale, low, high };
}
export function adaptive(peer) {
  let state = { scale: 1, low: 0, high: 0 },
    busy = false;
  return {
    reset() {
      state = { scale: 1, low: 0, high: 0 };
    },
    async check(fps, encodedWidth) {
      if (busy) return;
      const sender = peer.getSenders().find((s) => s.track?.kind === "video");
      if (!sender?.track.enabled) return;
      const { width, height, frameRate } = sender.track.getSettings();
      if (!(width && height)) return;
      const prev = state;
      state = nextScale({
        ...state,
        fps,
        target: frameRate,
        encodedWidth,
        width: Math.max(width, height),
      });
      if (state.scale === prev.scale) return;
      busy = true;
      try {
        const p = sender.getParameters();
        for (const enc of p.encodings) enc.scaleResolutionDownBy = state.scale;
        await sender.setParameters(p);
      } catch {
        state = { scale: prev.scale, low: 0, high: 0 };
      } finally {
        busy = false;
      }
    },
  };
}

export function slowSamples(previous, fps) {
  return Number.isFinite(fps) && fps > 0 && fps < 22 ? previous + 1 : 0;
}
