// Quality targets are requests. Always report the negotiated dimensions separately.
export function requestMode(width, cap = {}) {
  if (width === -4)
    return {
      width: { ideal: 854 },
      height: { ideal: 480 },
      frameRate: { ideal: 24, max: 24 },
    };
  // Keep native sensor detail available separately from the video presets.
  if (width === 0) {
    return {
      width: { ideal: cap.width?.max || 3840 },
      height: { ideal: cap.height?.max || 2160 },
      resizeMode: { ideal: "none" },
      frameRate: { ideal: 60 },
    };
  }
  const target = width === -3 ? 3840 : width < 0 ? 1280 : width;
  return {
    width: { ideal: target },
    height: { ideal: Math.round((target * 9) / 16) },
    frameRate: { ideal: width === -1 ? cap.frameRate?.max || 120 : 60 },
  };
}

export function lowerMode(mode) {
  const modes = { "-3": 2560, 2560: 1920, 1920: -2 };
  return Object.hasOwn(modes, mode) ? modes[mode] : undefined;
}

export async function capture(facingMode, width) {
  let timeout,
    expired = false;
  const pending = openCamera(facingMode, width).then((stream) => {
    if (expired) stream.getTracks().forEach((track) => track.stop());
    return stream;
  });
  try {
    return await Promise.race([
      pending,
      new Promise((_, reject) => {
        timeout = setTimeout(() => {
          expired = true;
          reject(
            new DOMException(
              "Camera timed out. Check camera permission and retry.",
              "TimeoutError",
            ),
          );
        }, 30000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}
async function openCamera(facingMode, width) {
  const open = (constraints) =>
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(typeof facingMode === "object"
          ? facingMode
          : { facingMode: { ideal: facingMode } }),
        ...constraints,
      },
    });
  let stream;
  try {
    stream = await open(requestMode(width));
  } catch (e) {
    if (
      ![
        "OverconstrainedError",
        "NotReadableError",
        "AbortError",
        "ConstraintNotSatisfiedError",
      ].includes(e.name)
    )
      throw e;
    if (e.name === "NotReadableError" || e.name === "AbortError")
      await new Promise((resolve) => setTimeout(resolve, 350));
    stream = await open({
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 60 },
    });
  }
  const track = stream.getVideoTracks()[0];
  if ((width === 0 || width === -1) && track.getCapabilities) {
    try {
      const caps = track.getCapabilities();
      await track.applyConstraints({
        ...requestMode(width, caps),
        ...(typeof facingMode === "object"
          ? facingMode
          : { facingMode: { ideal: facingMode } }),
      });
    } catch {
      /* Keep the working mode on devices with incompatible maxima. */
    }
  }
  return stream;
}
export async function tune(sender, mode) {
  if (!sender?.track) return;
  try {
    sender.track.contentHint = mode === 0 || mode >= 1920 ? "detail" : "motion";
  } catch {}
  try {
    const params = sender.getParameters();
    if (!params.encodings?.length) return;
    params.degradationPreference =
      mode >= 0 ? "maintain-resolution" : "maintain-framerate";
    for (const layer of params.encodings) {
      layer.scaleResolutionDownBy = 1;
      // Avoid carrying a low ceiling into a higher quality mode.
      // WebRTC estimates usable bandwidth and controls the actual bitrate.
      delete layer.maxFramerate;
      if (mode === -4) layer.maxBitrate = 1000000;
      else if (mode === 854) layer.maxBitrate = 3000000;
      else delete layer.maxBitrate;
    }
    await sender.setParameters(params);
  } catch {
    /* Browsers can choose their own adaptation policy. */
  }
}
export function describe(w, h, fps) {
  if (!w || !h) return "";
  return (
    w +
    " × " +
    h +
    " · " +
    ((w * h) / 1e6).toFixed(1) +
    " MP" +
    (Number.isFinite(fps) && fps >= 0 ? " · " + Math.round(fps) + " fps" : "")
  );
}
export function monitor(peer, track, update, report) {
  let prev, previousCapture, previousSent;
  let pending = false,
    closed = false;
  const timer = setInterval(async () => {
    if (pending || closed) return;
    pending = true;
    try {
      const stats = await peer.getStats();
      if (closed) return;
      const s = track()?.getSettings();
      for (const r of stats.values()) {
        if (r.type !== "outbound-rtp" || !r.frameWidth) continue;
        const fps =
          r.framesPerSecond ??
          (prev && prev.ssrc === r.ssrc && r.timestamp > prev.timestamp
            ? ((r.framesEncoded - prev.framesEncoded) * 1000) /
              (r.timestamp - prev.timestamp)
            : null);
        const source = stats.get(r.mediaSourceId);
        const cameraFps = source?.framesPerSecond;
        const bitrate =
          prev && prev.ssrc === r.ssrc && r.timestamp > prev.timestamp &&
          r.bytesSent >= prev.bytesSent
            ? Math.round(
                (8 * (r.bytesSent - prev.bytesSent)) /
                  (r.timestamp - prev.timestamp),
              )
            : null;
        prev = r;
        if (Number.isFinite(fps) && fps >= 0)
          report(
            Math.round(fps),
            Math.max(r.frameWidth, r.frameHeight),
            cameraFps,
            bitrate,
            r.qualityLimitationReason,
          );
        const capture = describe(s?.width, s?.height, cameraFps);
        const sent = describe(r.frameWidth, r.frameHeight, fps);
        if (capture !== previousCapture || sent !== previousSent) {
          previousCapture = capture;
          previousSent = sent;
          update({ capture, sent });
        }
      }
    } catch {
      /* Stats can disappear while switching cameras. */
    } finally {
      pending = false;
    }
  }, 1000);
  return () => {
    closed = true;
    clearInterval(timer);
  };
}
const limit = 64 * 1024 * 1024;
export function listenPhotos(peer, receive) {
  peer.ondatachannel = ({ channel: c }) => {
    if (c.label !== "photo") {
      c.close();
      return;
    }
    c.binaryType = "arraybuffer";
    let parts = [],
      remaining = 0,
      type = "";
    c.onmessage = ({ data }) => {
      if (typeof data === "string") {
        parts = [];
        remaining = 0;
        try {
          const h = JSON.parse(data);
          if (
            !["image/jpeg", "image/png"].includes(h.type) ||
            !Number.isSafeInteger(h.size) ||
            h.size < 1 ||
            h.size > limit
          )
            return;
          type = h.type;
          remaining = h.size;
        } catch {}
      } else if (
        remaining &&
        data.byteLength > 0 &&
        data.byteLength <= remaining
      ) {
        parts.push(data);
        remaining -= data.byteLength;
        if (!remaining) {
          receive(new Blob(parts, { type }));
          parts = [];
          c.send("received");
        }
      }
    };
  };
}
async function take(track, v) {
  if (window.ImageCapture) {
    try {
      const camera = new ImageCapture(track);
      const cap = await camera.getPhotoCapabilities().catch(() => null);
      const opts =
        cap?.imageWidth?.max && cap?.imageHeight?.max
          ? { imageWidth: cap.imageWidth.max, imageHeight: cap.imageHeight.max }
          : {};
      const image = await camera
        .takePhoto(opts)
        .catch(() => camera.takePhoto());
      if (["image/jpeg", "image/png"].includes(image.type))
        return { image, mode: "Photo" };
    } catch {}
  }
  const canvas = document.createElement("canvas");
  canvas.width = v.videoWidth;
  canvas.height = v.videoHeight;
  canvas.getContext("2d").drawImage(v, 0, 0);
  return {
    image: await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.98),
    ),
    mode: "Video frame",
  };
}
export async function sendPhoto(c, track, v, update) {
  update({ taking: true, note: "Capturing…" });
  try {
    const { image, mode } = await take(track, v);
    if (!image || image.size > limit)
      throw Error("Photo unavailable or larger than 64 MB.");
    if (
      !track.enabled ||
      track.readyState !== "live" ||
      c.readyState !== "open"
    )
      throw Error("Camera connection unavailable.");
    const temp = URL.createObjectURL(image);
    const photo = new Image();
    try {
      photo.src = temp;
      await photo.decode();
    } finally {
      URL.revokeObjectURL(temp);
    }
    const label =
      mode + " · " + describe(photo.naturalWidth, photo.naturalHeight);
    update({ note: "Sending " + label });
    const bytes = await image.arrayBuffer();
    const until = Date.now() + 45000;
    c.send(JSON.stringify({ type: image.type, size: image.size }));
    for (let i = 0; i < bytes.byteLength; i += 16384) {
      while (
        c.bufferedAmount > 262144 &&
        c.readyState === "open" &&
        Date.now() < until
      )
        await new Promise((r) => setTimeout(r, 30));
      if (Date.now() >= until || !track.enabled || track.readyState !== "live")
        throw Error("Photo transfer interrupted.");
      c.send(bytes.slice(i, i + 16384));
    }
    update({ note: label + " · Sent" });
  } catch (e) {
    update({ note: e.message || "Photo transfer failed." });
  } finally {
    update({ taking: false });
  }
}
