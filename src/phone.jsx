import { desktop } from "./desktop.js";
import { PhonePrivacy } from "./Privacy.jsx";
import { adjust, ranges, proControls, autoStep } from "./pro.js";
import { watchOrientation, adaptive, setColor } from "./camera.js";
import { requestMode } from "./quality.js";
import {
  capture,
  tune,
  monitor,
  listenPhotos,
  sendPhoto,
  describe,
} from "./quality.js";
import { hostedSignal } from "./hosted.js";
const hosted = desktop ||
  location.protocol === "https:" &&
  !/^([0-9]+\.){3}[0-9]+$/.test(location.hostname);
import React, { useEffect, useRef, useState } from "react";
import qr from "qrcode-generator";
import { Smartphone } from "lucide-react";

function link(sender, update, receive, fail, usb = false) {
  const token = location.hash.slice(1);
  const ws = hosted
    ? hostedSignal(sender, token)
    : new WebSocket(
        sender
          ? (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/join/" +
            token
          : "ws://" + location.host + (usb ? "/pair-usb" : "/pair"),
      );
  const peer = new RTCPeerConnection({
    iceServers: hosted ? [{ urls: "stun:stun.cloudflare.com:3478" }] : [],
  });
  const photos = sender ? peer.createDataChannel("photo") : null;
  const session = { photo: null };
  let unrotate,
    retry,
    allowRemote = false,
    recovering = false;
  function publish() {
    const track = local?.getVideoTracks()[0];
    if (!track || closed) return;
    const options = ranges(track);
    update({ options });
    send({ options: allowRemote ? options : null });
  }
  async function configure(key, value) {
    if (changing || adjusting || paused || !local || closed) return;
    adjusting = true;
    update({ adjusting: true });
    try {
      const track = local.getVideoTracks()[0];
      if (key === "reset") {
        ev = 0;
        await setColor(track, ev);
      } else if (!(await adjust(track, key, value))) throw Error();
      update({ note: "" });
    } catch {
      update({ note: "Camera could not apply that setting." });
    } finally {
      adjusting = false;
      update({ adjusting: false });
      publish();
    }
  }
  const adapt = adaptive(peer);
  let ev,
    slow = 0,
    changing = false,
    automatic = false,
    adjusting = false;
  if (!sender) listenPhotos(peer, (blob) => session.photo?.(blob));
  const unwatch = sender
    ? monitor(
        peer,
        () => local?.getVideoTracks()[0],
        update,
        (fps, encodedWidth, cameraFps, bitrate, reason) => {
          if (!paused && !closed && peer.connectionState === "connected") {
            send({ fps, cameraFps, bitrate, reason });
            if (changing || adjusting) return;
            if (automatic) {
              const step = autoStep(mode, slow, fps, cameraFps, reason);
              slow = step.streak;
              if (step.next !== undefined)
                void controls.change(step.next, true);
              else if (mode === -2) adapt.check(fps, encodedWidth);
            } else if (mode === -1) adapt.check(fps, encodedWidth);
          }
        },
      )
    : () => {};
  let mode = 0,
    paused = false,
    local,
    closed = false,
    timer;
  function close() {
    if (closed) return;
    closed = true;
    unwatch();
    clearTimeout(retry);
    unrotate?.();
    clearTimeout(timer);
    local?.getTracks().forEach((t) => t.stop());
    peer.close();
    ws.close();
  }
  function end(message) {
    if (!closed) {
      close();
      fail(message);
    }
  }
  function send(data) {
    if (ws.readyState === 1) ws.send(JSON.stringify(data));
  }
  peer.onicecandidate = (e) => {
    if (e.candidate) send({ ice: e.candidate });
  };
  peer.onconnectionstatechange = () => {
    if (
      ["failed", "disconnected"].includes(peer.connectionState) &&
      !recovering
    ) {
      recovering = true;
      update({ reconnecting: true });
      session.recover?.(true);
      clearTimeout(timer);
      timer = setTimeout(() => end("Connection lost. Pair again."), 30000);
      const restart = async () => {
        if (closed || !recovering) return;
        try {
          if (
            sender &&
            peer.signalingState === "stable" &&
            ws.readyState === 1
          ) {
            await peer.setLocalDescription(
              await peer.createOffer({ iceRestart: true }),
            );
            send({ sdp: peer.localDescription });
          }
        } catch {}
        if (!closed && recovering) retry = setTimeout(restart, 6500);
      };
      if (sender) retry = setTimeout(restart, 1500);
    }
    if (peer.connectionState === "connected") {
      recovering = false;
      clearTimeout(retry);
      clearTimeout(timer);
      session.recover?.(false);
      update({ reconnecting: false });
      if (sender) publish();
      if (sender && !unrotate) unrotate = watchOrientation(send);
      update({ live: true });
    }
  };
  peer.ontrack = (e) => {
    if ("jitterBufferTarget" in e.receiver) {
      try {
        e.receiver.jitterBufferTarget = 0;
      } catch {}
    }
    if (!sender && e.track.kind === "video" && !closed)
      receive(new MediaStream([e.track]));
  };
  ws.onclose = () =>
    queueMicrotask(() =>
      end(
        sender
          ? "Link expired or desktop disconnected. Scan a new QR code."
          : "Pairing ended. Check the connection and generate a fresh QR code.",
      ),
    );
  const candidates = [];
  let chain = Promise.resolve();
  ws.onmessage = (e) => {
    chain = chain
      .then(async () => {
        if (closed) return;
        const m = JSON.parse(e.data);
        if (!sender && "options" in m) {
          session.options = m.options;
          session.refresh?.(m.options);
          return;
        }
        if (sender && allowRemote && m.control && local) {
          const { key, value } = m.control;
          if (
            key === "quality" &&
            [-4, -3, -1, 0, 854, 1280, 1920, 2560, 3840].includes(value)
          ) {
            if (await controls.change(value)) update({ selected: value });
          } else if (key === "reset" || Object.hasOwn(proControls, key)) {
            await configure(key, value);
          }
          return;
        }
        if (!sender && m.orientation) {
          session.orientation = m.orientation;
          session.onOrientation?.();
          return;
        }
        if (m.error) return end(m.error);
        if (!sender && Number.isInteger(m.fps) && m.fps >= 0 && m.fps <= 500) {
          const camera = Number.isFinite(m.cameraFps)
            ? "Camera " + Math.round(m.cameraFps) + " fps · "
            : "";
          const rate =
            Number.isFinite(m.bitrate) && m.bitrate >= 0
              ? " " + (m.bitrate / 1000).toFixed(2) + " Mbps ·"
              : "";
          const limit =
            m.reason === "cpu"
              ? " CPU limited ·"
              : m.reason === "bandwidth"
                ? " Bandwidth limited ·"
                : "";
          session.rate?.(camera + "Sent " + m.fps + " fps ·" + rate + limit);
          return;
        }
        if (m.url && !sender) {
          const q = qr(0, "M");
          q.addData(m.url);
          q.make();
          update({ ...m, img: q.createDataURL(5, 20) });
        } else if (m.code) update({ code: m.code });
        else if (sender && m.approved) update({ approved: true });
        else if (m.sdp && m.sdp.type === (sender ? "answer" : "offer")) {
          await peer.setRemoteDescription(m.sdp);
          for (const candidate of candidates.splice(0))
            await peer.addIceCandidate(candidate);
          if (sender) await tune(peer.getSenders()[0], automatic ? -3 : mode);
          if (!sender) {
            await peer.setLocalDescription(await peer.createAnswer());
            send({ sdp: peer.localDescription });
          }
        } else if (m.ice) {
          if (peer.remoteDescription) await peer.addIceCandidate(m.ice);
          else candidates.push(m.ice);
        } else if (sender && typeof m.pause === "boolean") {
          paused = m.pause;
          local?.getVideoTracks().forEach((t) => (t.enabled = !m.pause));
          update({ paused: m.pause });
        }
      })
      .catch(() =>
        end("Video connection failed. Check your Wi-Fi and pair again."),
      );
  };
  const controls = {
    close,
    configure,
    allow(value) {
      allowRemote = value;
      publish();
    },
    control(key, value) {
      send({ control: { key, value } });
    },
    latency(low) {
      for (const r of peer.getReceivers()) {
        try {
          if ("jitterBufferTarget" in r) r.jitterBufferTarget = low ? 0 : null;
        } catch {}
      }
    },
    stats: () => peer.getStats(),
    session,
    snap(v) {
      return sendPhoto(photos, local.getVideoTracks()[0], v, update);
    },
    switchMode(next) {
      if (ws.readyState !== 1) {
        close();
        next();
        return;
      }
      ws.onclose = () => {
        close();
        next();
      };
      ws.send("switch");
    },
    approve: () => {
      ws.send("approve");
      timer = setTimeout(
        () => end("Phone did not connect. Pair again."),
        90000,
      );
    },
    pause: (pause) => send({ pause }),
    async exposure(value) {
      const track = local?.getVideoTracks()[0];
      if (!track || closed) return;
      adjusting = true;
      update({ adjusting: true });
      try {
        const range = await setColor(track, value);
        ev = range?.value;
        update({ range });
      } finally {
        adjusting = false;
        update({ adjusting: false });
      }
    },
    async change(next, fallback = false) {
      const track = local?.getVideoTracks()[0];
      if (!track || paused || closed || changing || adjusting) return false;
      changing = true;
      update({ switching: true, note: "Changing quality…" });
      try {
        await track.applyConstraints({
          ...requestMode(next, track.getCapabilities?.() || {}),
          ...Object.fromEntries(
            Object.entries(track.getConstraints()).filter(
              ([key]) => key === "facingMode" || key === "deviceId",
            ),
          ),
        });
        if (!fallback) automatic = next === -3;
        slow = 0;
        mode = next;
        adapt.reset();
        update({ range: await setColor(track, ev) });
        await tune(peer.getSenders()[0], automatic ? -3 : mode);
        publish();
        update({
          note: fallback ? "Auto adjusted the resolution." : "",
          switching: false,
        });
        return true;
      } catch {
        update({
          switching: false,
          note: "Mode unavailable. Kept the previous quality.",
        });
        return false;
      } finally {
        changing = false;
      }
    },
    async share(facingMode, width = 0) {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
          return end(
            "Camera requires trusted HTTPS or forwarded localhost. Try Android USB on the desktop.",
          );
        local?.getTracks().forEach((t) => t.stop());
        automatic = width === -3;
        slow = 0;
        mode = width;
        let stream;
        try {
          stream = await capture(facingMode, width);
          if (document.hidden) {
            stream.getTracks().forEach((t) => t.stop());
            update({
              busy: false,
              note: "Return to the phone page and tap Share camera again.",
            });
            return;
          }
        } catch (error) {
          if (closed) return;
          if (!local) {
            update({
              busy: false,
              note:
                error.name === "TimeoutError"
                  ? error.message
                  : error.name === "NotAllowedError"
                    ? "Allow camera access in the browser settings and try again."
                    : error.name === "NotFoundError"
                      ? "No camera found. Check your device or switch cameras."
                      : "Camera unavailable. Close other camera apps and try again.",
            });
            return;
          }
          if (error.name === "NotAllowedError") throw error;
          const previous =
            typeof facingMode === "object"
              ? "environment"
              : facingMode === "user"
                ? "environment"
                : "user";
          stream = await capture(previous, width);
          update({
            note: "Could not switch cameras. Restored the previous camera.",
          });
        }
        const facing = stream.getVideoTracks()[0].getSettings().facingMode;
        if (!closed && facing) update({ facing });
        if (closed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        adapt.reset();
        local = stream;
        const range = await Promise.race([
          setColor(stream.getVideoTracks()[0], ev).catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
        if (closed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        update({ range });
        publish();
        navigator.mediaDevices
          .enumerateDevices?.()
          .then((devices) => {
            if (!closed)
              update({
                lenses: devices.filter((d) => d.kind === "videoinput"),
                lens: stream.getVideoTracks()[0].getSettings().deviceId,
              });
          })
          .catch(() => {});
        local = stream;
        receive(stream);
        const track = stream.getVideoTracks()[0];
        track.onended = () => end("Camera stopped.");
        const sender = peer.getSenders().find((s) => s.track?.kind === "video");
        track.enabled = !paused;
        if (sender) {
          await sender.replaceTrack(track);
          await tune(sender, mode);
          update({ switching: false });
          return;
        }
        peer.addTrack(track, stream);
        await peer.setLocalDescription(await peer.createOffer());
        send({ sdp: peer.localDescription });
        timer = setTimeout(
          () => end("Could not reach the desktop. Check Wi-Fi isolation."),
          20000,
        );
      } catch {
        end(
          "Camera unavailable. Check HTTPS trust and camera permission, then pair again.",
        );
      }
    },
  };
  return controls;
}

export function Pair({ accept, cancel }) {
  const [usb, toggle] = useState(false);
  return (
    <PairMode
      key={String(usb)}
      usb={usb}
      switchMode={() => toggle(!usb)}
      accept={accept}
      cancel={cancel}
    />
  );
}
function PairMode({ accept, cancel, usb, switchMode }) {
  const ref = useRef(),
    conn = useRef(),
    taken = useRef(false);
  const [data, set] = useState({});
  useEffect(() => {
    ref.current.showModal();
    const update = (patch) => set((old) => ({ ...old, ...patch }));
    const c = link(
      false,
      update,
      (stream) => {
        taken.current = true;
        accept(stream, c);
      },
      (error) => {
        if (taken.current) c.lost?.(error);
        else update({ error });
      },
      usb,
    );
    conn.current = c;
    return () => {
      if (!taken.current) c.close();
    };
  }, []);
  return (
    <dialog aria-label="Pair phone" className="pair" ref={ref} onCancel={cancel}>
      <h2>
        <Smartphone /> Phone camera
      </h2>
      {data.error ? (
        <p role="alert">{data.error}</p>
      ) : data.code ? (
        <>
          <p>Check that your phone shows the same number before you approve.</p>
          <strong role="status">{data.code}</strong>
          {data.allowed && (
            <p>Tap Share camera on your phone. Keep both pages open.</p>
          )}
        </>
      ) : data.img ? (
        <>
          <p>
            {hosted
              ? "Scan with your phone on the same Wi-Fi. PeerJS and Cloudflare STUN help connect the devices. Video goes directly to this browser."
              : usb
                ? "Android Chrome · Forward the port below to the same port on this computer over USB, then scan. Keep both devices on the same Wi-Fi for video."
                : "Connect to the same Wi-Fi and scan with your phone. Only continue if your browser trusts this address."}{" "}
            Code expires in five minutes. No app install or automatic media downloads.
          </p>
          <img draggable={false} src={data.img} alt="Pair phone with this desktop" />
          <small>{data.url.split("#")[0]}</small>
          {data.temporary && (
            <details>
              <summary>Local certificate · SHA-256</summary>
              <small>{data.fingerprint}</small>
              <p>
                If the phone blocks HTTPS, configure a trusted certificate using
                the README.
              </p>
            </details>
          )}
          <p>
            Only approve your own phone. Sharing starts after you grant camera
            access.
          </p>
        </>
      ) : (
        <p>Preparing your camera link…</p>
      )}
      <div className="actions">
        {!hosted && !data.code && (
          <button
            disabled={!data.img && !data.error}
            onClick={() => conn.current.switchMode(switchMode)}
          >
            {usb ? "Use Wi-Fi" : "Android USB"}
          </button>
        )}
        <button onClick={cancel}>Cancel</button>
        {data.code && !data.allowed && !data.error && (
          <button
            className="primary"
            onClick={() => {
              conn.current.approve();
              set({ ...data, allowed: true });
            }}
          >
            Approve phone
          </button>
        )}
      </div>
    </dialog>
  );
}

export function Phone() {
  const video = useRef(),
    conn = useRef();
  const [d, set] = useState({}),
    [rear, toggle] = useState(false),
    [width, quality] = useState(-3);
  useEffect(() => {
    if (!/^[\w-]{32}$/.test(location.hash.slice(1))) {
      set({ error: "Scan a new code from Phone camera on the other device." });
      return;
    }
    const c = link(
      true,
      (p) => {
        if (p.selected != null) quality(p.selected);
        if (p.facing) toggle(p.facing === "environment");
        set((old) => ({ ...old, ...p }));
      },
      (s) => {
        video.current.srcObject = s;
        video.current.play().catch(() => {});
      },
      (error) => set({ error }),
    );
    conn.current = c;
    const stop = () => {
      c.close();
      set({ error: "Sharing ended. Scan a new code to reconnect." });
    };
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", stop);
    return () => {
      c.close();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", stop);
    };
  }, []);
  useEffect(() => {
    if (!d.live || d.paused || d.error || !navigator.wakeLock) return;
    let released = false,
      lock;
    navigator.wakeLock
      .request("screen")
      .then((handle) => {
        if (released) return handle.release();
        lock = handle;
      })
      .catch(() => {});
    return () => {
      released = true;
      lock?.release().catch(() => {});
    };
  }, [d.live, d.paused, d.error]);
  return (
    <main className="phoneView">
      <h2>
        <Smartphone /> XVO Cam · Phone
      </h2>
      {!d.busy && <PhonePrivacy />}
      {d.error ? (
        <p role="alert">{d.error}</p>
      ) : (
        <>
          <p>
            {d.paused
              ? "Paused by desktop"
              : d.live
                ? "Live · No microphone"
                : d.busy
                  ? "Connecting…"
                  : d.approved
                    ? "Share video with your paired device. The viewer can record it. Photos are sent only when you tap the photo button. Keep this page visible. No microphone or GPS."
                    : d.code
                      ? "Match this number on the other device and approve the phone."
                      : "Connecting to desktop…"}
          </p>
          {d.reconnecting && (
            <p role="status">Reconnecting… Keep this tab open.</p>
          )}
          {!d.live && d.note && <p role="alert">{d.note}</p>}
          {d.code && !d.busy && <strong role="status">{d.code}</strong>}
          <video disablePictureInPicture ref={video} aria-label="Phone camera preview" hidden={!d.busy} playsInline autoPlay muted />
          <div className="actions">
            {d.live && (
              <>
                <small>
                  Camera · {d.capture || "Measuring…"}
                  <br />
                  Sending · {d.paused ? "Paused" : d.sent || "Measuring…"}
                </small>
                <button
                  disabled={d.paused || d.switching || d.taking}
                  onClick={() => conn.current.snap(video.current)}
                >
                  Take &amp; send photo
                </button>
                {d.note && <small role="status">{d.note}</small>}
              </>
            )}
            {d.live && (
              <button
                disabled={d.adjusting || d.switching || d.paused || d.taking}
                onClick={() => {
                  set({ ...d, switching: true, note: "" });
                  toggle(!rear);
                  conn.current.share(rear ? "user" : "environment", width);
                }}
              >
                Flip camera
              </button>
            )}
            {d.live && d.range && (
              <div className="light" role="group" aria-label="Exposure">
                <span>Exposure · {d.range.value.toFixed(1)} EV</span>
                <div>
                  {[-1, 0, 1].map((step) => (
                    <button
                      key={step}
                      disabled={d.adjusting || d.switching || d.paused}
                      onClick={() =>
                        conn.current.exposure(
                          step
                            ? d.range.value +
                                step *
                                  d.range.step *
                                  Math.max(1, Math.round(0.33 / d.range.step))
                            : 0,
                        )
                      }
                    >
                      {step === 0 ? "Reset" : step < 0 ? "Darker" : "Lighter"}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {d.approved && (!d.busy || d.live) && (
              <select
                aria-label="Stream quality"
                disabled={
                  (d.busy && !d.live) ||
                  d.taking ||
                  d.adjusting ||
                  d.switching ||
                  d.paused
                }
                value={width}
                onChange={async (e) => {
                  const next = Number(e.target.value);
                  if (!d.live || (await conn.current.change(next)))
                    quality(next);
                }}
              >
                <option value="-4">Battery saver · 480p / 24 fps</option>
                <option value="-3">Auto · Up to 4K 60 fps</option>
                <option value="3840">4K · Up to 60 fps</option>
                <option value="2560">1440p · Up to 60 fps</option>
                <option value="1920">1080p · Up to 60 fps</option>
                <option value="1280">720p · Up to 60 fps</option>
                <option value="854">480p · Up to 60 fps · Save data</option>
                <option value="0">Native · Maximum detail</option>
                <option value="-1">Motion · Highest available fps</option>
              </select>
            )}
            {d.live && (
              <details className="pro">
                <summary>Camera controls</summary>
                <label>
                  <input
                    type="checkbox"
                    onChange={(e) => conn.current.allow(e.target.checked)}
                  />{" "}
                  Allow paired PC to adjust camera
                </label>
                {d.lenses?.length > 1 && (
                  <select
                    aria-label="Camera lens"
                    value={d.lens || ""}
                    disabled={d.switching || d.paused || d.taking}
                    onChange={(e) => {
                      set((old) => ({ ...old, switching: true }));
                      conn.current.share(
                        { deviceId: { exact: e.target.value } },
                        width,
                      );
                    }}
                  >
                    {d.lenses.map((l, i) => (
                      <option key={l.deviceId} value={l.deviceId}>
                        {l.label || "Lens " + (i + 1)}
                      </option>
                    ))}
                  </select>
                )}
                <Sliders options={d.options} change={conn.current.configure} />
              </details>
            )}
            {d.approved && !d.busy && (
              <>
                <button onClick={() => toggle(!rear)}>
                  {rear ? "Rear · Switch to front" : "Front · Switch to rear"} camera
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    set({ ...d, busy: true, note: "" });
                    conn.current.share(rear ? "environment" : "user", width);
                  }}
                >
                  Share camera
                </button>
              </>
            )}
            <button
              onClick={() => {
                conn.current.close();
                set({ error: "Disconnected. Camera off." });
              }}
              className={d.busy ? "danger" : undefined}
            >
              {d.busy ? "Stop sharing" : "Cancel"}
            </button>
          </div>
        </>
      )}
    </main>
  );
}

export function ReceivedPhoto({ blob, clear }) {
  const [url, setUrl] = useState(""),
    [label, setLabel] = useState("");
  useEffect(() => {
    if (!blob) return;
    const next = URL.createObjectURL(blob);
    setUrl(next);
    setLabel("");
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  if (!blob || !url) return null;
  return (
    <section className="receivedPhoto">
      <img
        alt="Latest phone photo" decoding="async"
        src={url}
        onLoad={(e) =>
          setLabel(describe(e.target.naturalWidth, e.target.naturalHeight))
        }
      />
      <div>
        Latest photo
        <br />
        <small role="status">{label}</small>
      </div>
      <a
        download={
          "XVO-" + Date.now() + (blob.type === "image/png" ? ".png" : ".jpg")
        }
        href={url}
      >
        Save photo
      </a>
      <button aria-label="Dismiss unsaved photo" title="Save first to keep a copy" onClick={clear}>Dismiss</button>
    </section>
  );
}

export function Sliders({ options, change }) {
  return (
    <>
      {Object.entries(proControls).map(([key, [name]]) => {
        const range = options?.[key];
        if (!range || !Number.isFinite(range.value)) return null;
        return (
          <label key={key}>
            {name} · {Number(range.value.toFixed(3))}
            <input
              type="range"
              key={range.value}
              min={range.min}
              max={range.max}
              step={range.step}
              defaultValue={range.value}
              onPointerUp={(e) => change(key, e.target.valueAsNumber)}
              onKeyUp={(e) => change(key, e.target.valueAsNumber)}
            />
          </label>
        );
      })}
      <button onClick={() => change("reset")}>Auto camera settings</button>
    </>
  );
}
