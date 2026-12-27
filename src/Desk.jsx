import React, { useEffect, useState, useRef } from "react";
import { Sliders } from "./phone.jsx";
import { looks, vision, processVideo } from "./effects.js";

const neutral = {
  look: "Natural",
  bg: "Off",
  auto: false,
  follow: false,
  soft: 0,
  tone: 0,
};
const sizes = {
  Auto: -3,
  "Battery saver": -4,
  "4K": 3840,
  "1440p": 2560,
  "1080p": 1920,
  "720p": 1280,
  "480p": 854,
  Native: 0,
  Motion: -1,
};
function Graphs({ connection }) {
  const [history, set] = useState([]);
  useEffect(() => {
    let prev,
      stopped = false;
    const timer = setInterval(async () => {
      try {
        const stats = await connection.stats();
        let video, route;
        stats.forEach((r) => {
          if (r.type === "inbound-rtp" && r.kind === "video") video = r;
          if (r.type === "transport")
            route = stats.get(r.selectedCandidatePairId);
        });
        if (!video || stopped) return;
        if (
          prev &&
          prev.ssrc === video.ssrc &&
          video.timestamp > prev.timestamp
        ) {
          const dt = (video.timestamp - prev.timestamp) / 1000;
          const fps = (video.framesDecoded - prev.framesDecoded) / dt;
          const mbps =
            ((video.bytesReceived - prev.bytesReceived) * 8) / 1e6 / dt;
          const ms = route?.currentRoundTripTime * 1000;
          set((old) => [...old.slice(-39), [fps, mbps, video.frameHeight, ms]]);
        }
        prev = video;
      } catch {}
    }, 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [connection]);
  const [fps, , , ms] = history.at(-1) || [];
  return (
    <div className="graphs">
      <b>
        {!Number.isFinite(fps)
          ? "Measuring"
          : fps < 5
            ? "Stalled"
            : fps < 18 || ms > 180
              ? "Limited"
              : "Streaming"}
      </b>
      {["FPS", "Mbps", "Height (px)", "RTT (ms)"].map((label, i) => {
        const values = history.map((row) => row[i]),
          value = values.at(-1);
        const scale = 32 / Math.max(1, ...values.filter(Number.isFinite));
        return (
          <div key={i}>
            <small>
              {label} ·{" "}
              {Number.isFinite(value) ? value.toFixed(i === 1 ? 1 : 0) : "—"}
            </small>
            <svg
              viewBox="0 0 200 36"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <polyline
                fill="none"
                stroke="currentColor"
                points={values
                  .map((v, j) => 5 * j + "," + (34 - (v || 0) * scale))
                  .join(" ")}
              />
            </svg>
          </div>
        );
      })}
    </div>
  );
}

export function Desk({ connection, cam, pop, paused, saveClip }) {
  const [options, setOptions] = useState(connection.session.options);
  const [lost, recover] = useState(false),
    [low, latency] = useState(true);
  const [fx, setFx] = useState(neutral),
    [note, message] = useState("");
  const [recording, record] = useState(false);
  const recorder = useRef();
  const original = useRef(connection.source);
  const settings = useRef(fx);
  useEffect(() => {
    settings.current = fx;
  }, [fx]);
  const active = Object.keys(neutral).some((k) => neutral[k] !== fx[k]);
  const patch = (data) => setFx((old) => ({ ...old, ...data }));
  useEffect(() => {
    connection.session.refresh = setOptions;
    connection.session.recover = recover;
    return () => {
      if (recorder.current?.state === "recording") recorder.current.stop();
      connection.session.refresh = connection.session.recover = null;
    };
  }, [connection]);

  useEffect(() => {
    let cancelled = false,
      engine,
      models;
    const swap = (stream) => {
      const target = cam.current;
      if (!target?.srcObject) return;
      target.srcObject = stream;
      const output = pop.current;
      if (output && !output.closed)
        output.document.querySelector("video").srcObject = stream;
    };
    const failed = () => {
      if (cancelled) return;
      message("Effect unavailable. Original feed restored.");
      swap(original.current);
    };
    async function start() {
      message("");
      if (paused || !active) return;
      if (fx.bg !== "Off" || fx.follow) {
        message("Loading vision model…");
        models = await vision(fx.bg, fx.follow);
        if (cancelled) {
          models.close();
          return;
        }
      }
      engine = processVideo(original.current, settings, models, failed);
      swap(engine.stream);
      message("Effects active · up to 1080p / 30 fps");
    }
    start().catch(failed);
    return () => {
      cancelled = true;
      swap(original.current);
      engine?.close();
      models?.close();
    };
  }, [active, fx.bg, fx.follow, paused]);
  useEffect(() => {
    if (paused && recorder.current?.state === "recording")
      recorder.current.stop();
  }, [paused]);
  function capture() {
    if (recording) {
      if (recorder.current.state === "inactive") return;
      recorder.current.stop();
      return;
    }
    try {
      const chunks = [];
      const r = new MediaRecorder(cam.current.srcObject, {
        videoBitsPerSecond: 24000000,
      });
      recorder.current = r;
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      r.onstop = () => {
        record(false);
        if (!chunks.length) {
          message("No video frames recorded.");
          return;
        }
        const url = URL.createObjectURL(new Blob(chunks, { type: r.mimeType }));
        const name =
          "XVO-" + Date.now() + (r.mimeType.includes("mp4") ? ".mp4" : ".webm");
        saveClip({ url, name });
      };
      r.onerror = () => message("Recording failed. Check browser support.");
      r.start(1000);
      record(true);
    } catch {
      message("Recording is unavailable in this browser.");
    }
  }
  return (
    <section className="desk pro">
      <h2>Studio tools</h2>
      {lost && <p role="status">Reconnecting…</p>}
      <button
        className={recording ? "danger" : ""}
        disabled={paused || !window.MediaRecorder || note.startsWith("Loading")}
        onClick={capture}
      >
        {recording ? "Stop recording" : "Record video"}
      </button>

      <small>
        Video only, before framing. Save below the preview. Pause ends
        recording.
      </small>
      <details>
        <summary>Phone controls</summary>
        {options ? (
          <>
            <select
              aria-label="Remote quality"
              value=""
              onChange={(e) =>
                connection.control("quality", Number(e.target.value))
              }
            >
              <option disabled value="">
                Change phone quality
              </option>
              {Object.entries(sizes).map(([label, v]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
            <Sliders options={options} change={connection.control} />
          </>
        ) : (
          <p>Enable PC control under Camera controls on the phone.</p>
        )}
      </details>
      <details>
        <summary>Color &amp; effects</summary>
        <fieldset disabled={recording || paused}>
          <label>
            Color preset
            <select
              value={fx.look}
              onChange={(e) => patch({ look: e.target.value })}
            >
              {Object.keys(looks).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Background
            <select
              value={fx.bg}
              onChange={(e) => patch({ bg: e.target.value })}
            >
              <option>Off</option>
              <option>Blur</option>
              <option>Green screen</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={fx.follow}
              onChange={(e) => patch({ follow: e.target.checked })}
            />{" "}
            Follow face
          </label>
          <label>
            <input
              type="checkbox"
              checked={fx.auto}
              onChange={(e) => patch({ auto: e.target.checked })}
            />{" "}
            Auto lighting
          </label>
          <label>
            Softening / noise reduction
            <input
              type="range"
              min="0"
              max="1.5"
              step=".1"
              value={fx.soft}
              onChange={(e) => patch({ soft: +e.target.value })}
            />
          </label>
          <label>
            Skin tone warmth
            <input
              type="range"
              min="-30"
              max="40"
              value={fx.tone}
              onChange={(e) => patch({ tone: +e.target.value })}
            />
          </label>
          <button onClick={() => setFx(neutral)}>Reset effects</button>
          <small>
            Effects apply to output too. The original may show while switching
            or if an effect fails.
          </small>
        </fieldset>
      </details>
      {note && <small role="status">{note}</small>}
      <details>
        <summary>Connection</summary>
        <label>
          <input
            type="checkbox"
            checked={low}
            onChange={(e) => {
              latency(e.target.checked);
              connection.latency(e.target.checked);
            }}
          />{" "}
          Low latency where supported
        </label>
        {!paused && <Graphs connection={connection} />}
      </details>
    </section>
  );
}
