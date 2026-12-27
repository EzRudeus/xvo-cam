const root = "/vision/";
export async function vision(background, follow) {
  const { FilesetResolver, ImageSegmenter, FaceDetector } = await import(
    "@mediapipe/tasks-vision"
  );
  const runtime = await FilesetResolver.forVisionTasks("/vision");
  const model = (path) => ({
    baseOptions: { modelAssetPath: root + path.split("/").pop() },
    runningMode: "VIDEO",
  });
  const segment =
    background !== "Off"
      ? await ImageSegmenter.createFromOptions(runtime, {
          ...model(
            "image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite",
          ),
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        })
      : null;
  try {
    const face = follow
      ? await FaceDetector.createFromOptions(
          runtime,
          model(
            "face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
          ),
        )
      : null;
    return {
      face,
      segment,
      close() {
        face?.close();
        segment?.close();
      },
    };
  } catch (error) {
    segment?.close();
    throw error;
  }
}
export const looks = {
  Natural: "",
  Cinema: "contrast(1.14) saturate(.8) sepia(.12)",
  Warm: "sepia(.23) saturate(1.24)",
  Mono: "grayscale(1) contrast(1.15)",
  Night: "brightness(1.4) contrast(.9)",
};
export function processVideo(stream, options, models, fail) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  const surface = (w, h) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c.getContext("2d", { willReadFrequently: w <= 256 });
  };
  const out = surface(1280, 720),
    sample = surface(256, 144),
    mask = surface(256, 144);
  const result = out.canvas.captureStream(30);
  // Keep the effects cadence independent of the display refresh rate.
  const byVideo = typeof video.requestVideoFrameCallback === "function";
  const schedule = () =>
    byVideo
      ? video.requestVideoFrameCallback(render)
      : requestAnimationFrame(render);
  const cancel = () => {
    if (frame == null) return;
    if (byVideo) video.cancelVideoFrameCallback(frame);
    else cancelAnimationFrame(frame);
    frame = null;
  };
  let alpha, backdrop;
  let due = 0,
    detected = -1000,
    cx = 0.5,
    cy = 0.5,
    zoom = 1,
    brightness = 1,
    frame,
    closed = false;
  function render(now, metadata) {
    if (closed) return;
    const settings = options.current;
    if (!settings.auto) brightness = 1;
    frame = schedule();
    const time = metadata?.expectedDisplayTime ?? now;
    if (video.readyState < 2 || time + 1 < due) return;
    const period = 1000 / 30;
    due = time - due >= period ? time + period : due + period;
    try {
      const w = video.videoWidth,
        h = video.videoHeight;
      const scale = Math.min(1, 1920 / Math.max(w, h));
      const W = 2 * Math.round((w * scale) / 2),
        H = 2 * Math.round((h * scale) / 2);
      if (out.canvas.width !== W || out.canvas.height !== H) {
        out.canvas.width = W;
        out.canvas.height = H;
      }
      if (now - detected > 105 && (models || settings.auto)) {
        detected = now;
        const a = sample.canvas.width,
          b = Math.round((a * h) / w);
        if (sample.canvas.height !== b) sample.canvas.height = b;
        sample.drawImage(video, 0, 0, a, b);
        if (settings.auto) {
          const pixels = sample.getImageData(0, 0, a, b).data;
          let sum = 0;
          for (let i = 0; i < pixels.length; i += 16)
            sum +=
              pixels[i] * 0.25 + pixels[i + 1] * 0.65 + pixels[i + 2] * 0.1;
          brightness =
            0.85 * brightness +
            0.15 *
              Math.min(
                1.8,
                Math.max(0.78, 116 / (1 + (sum * 16) / pixels.length)),
              );
        }
        if (models?.face) {
          const box = models.face.detectForVideo(sample.canvas, now)
            .detections[0]?.boundingBox;
          zoom += ((box ? 1.35 : 1) - zoom) * 0.2;
          if (box) {
            cx += ((box.originX + box.width / 2) / a - cx) * 0.27;
            cy += ((box.originY + box.height / 2) / b - cy) * 0.27;
          }
        }
        models?.segment?.segmentForVideo(sample.canvas, now, (r) => {
          const m = r.confidenceMasks[0],
            values = m.getAsFloat32Array();
          if (!alpha || alpha.width !== m.width || alpha.height !== m.height) {
            mask.canvas.width = m.width;
            mask.canvas.height = m.height;
            alpha = mask.createImageData(m.width, m.height);
          }
          for (let i = 0; i < values.length; i++)
            alpha.data[i * 4 + 3] = 255 * (values[i] - 0.25) * 2;
          mask.putImageData(alpha, 0, 0);
        });
      }
      const x = Math.min(1 - 1 / zoom, Math.max(0, cx - 0.5 / zoom));
      const y = Math.min(1 - 1 / zoom, Math.max(0, cy - 0.5 / zoom));
      const draw = (img) =>
        out.drawImage(img, -x * W * zoom, -y * H * zoom, W * zoom, H * zoom);
      out.clearRect(0, 0, W, H);
      const filters = [];
      if (looks[settings.look]) filters.push(looks[settings.look]);
      if (settings.auto) filters.push("brightness(" + brightness + ")");
      if (settings.tone)
        filters.push("saturate(" + (1 + settings.tone / 100) + ")");
      if (settings.tone > 0) filters.push("sepia(" + settings.tone / 250 + ")");
      if (settings.soft) filters.push("blur(" + settings.soft + "px)");
      if (filters.length) out.filter = filters.join(" ");
      draw(video);
      out.filter = "none";
      if (models?.segment) {
        out.globalCompositeOperation = "destination-in";
        draw(mask.canvas);
        out.globalCompositeOperation = "destination-over";
        if (settings.bg === "Blur") {
          // Only the intentionally blurred background needs a smaller surface.
          const bw = Math.ceil(W / 4),
            bh = Math.ceil(H / 4);
          if (
            !backdrop ||
            backdrop.canvas.width !== bw ||
            backdrop.canvas.height !== bh
          ) {
            backdrop = surface(bw, bh);
            backdrop.filter = "blur(4.5px)";
          }
          backdrop.clearRect(0, 0, bw, bh);
          backdrop.drawImage(video, -8, -8, bw + 16, bh + 16);
          out.drawImage(backdrop.canvas, 0, 0, W, H);
        } else {
          out.fillStyle = "#00ff00";
          out.fillRect(0, 0, W, H);
        }
        out.globalCompositeOperation = "source-over";
      }
    } catch (e) {
      cancel();
      fail(e);
    }
  }
  video
    .play()
    .then(() => {
      if (!closed) frame = schedule();
    })
    .catch((e) => {
      if (!closed) fail(e);
    });
  return {
    stream: result,
    close() {
      closed = true;
      cancel();
      video.srcObject = null;
      result.getTracks().forEach((t) => t.stop());
    },
  };
}
