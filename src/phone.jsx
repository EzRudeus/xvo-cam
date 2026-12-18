import { hostedSignal } from "./hosted.js";
const hosted =
  location.protocol === "https:" &&
  !/^([0-9]+\.){3}[0-9]+$/.test(location.hostname);
import React, { useEffect, useRef, useState } from "react";
import qr from "qrcode-generator";
import { Smartphone } from "lucide-react";

async function preferNativeQuality(track, base) {
  if ("contentHint" in track) track.contentHint = "detail";
  try {
    const caps = track.getCapabilities?.();
    if (!caps) return;
    const next = { ...base };
    if (caps.width?.max) next.width = { ideal: caps.width.max };
    else delete next.width;
    if (caps.height?.max) next.height = { ideal: caps.height.max };
    else delete next.height;
    if (caps.resizeMode?.includes("none")) next.resizeMode = { exact: "none" };
    await track.applyConstraints(next);
  } catch {
    // Retain the working capture if the driver can't apply these constraints.
  }
}

async function preserveSendDetail(sender, highestQuality) {
  if (!highestQuality) return;
  try {
    const params = sender.getParameters();
    if (!params.encodings?.length) return;
    params.degradationPreference = "maintain-resolution";
    await sender.setParameters(params);
  } catch {
    // Let the browser control quality if it does not accept the preference.
  }
}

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
  let paused = false,
    local,
    closed = false,
    timer;
  function close() {
    if (closed) return;
    closed = true;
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
    if (peer.connectionState === "failed")
      end("Video disconnected. Pair again.");
    if (peer.connectionState === "disconnected") {
      clearTimeout(timer);
      timer = setTimeout(() => end("Connection lost. Pair again."), 8000);
    }
    if (peer.connectionState === "connected") {
      clearTimeout(timer);
      update({ live: true });
    }
  };
  peer.ontrack = (e) => {
    if ("jitterBufferTarget" in e.receiver) {
      try {
        e.receiver.jitterBufferTarget = 40;
      } catch {}
    }
    if (!sender && e.track.kind === "video" && !closed)
      receive(new MediaStream([e.track]));
  };
  ws.onclose = () =>
    end(
      sender
        ? "Link expired or desktop disconnected. Scan a new QR code."
        : "Phone pairing unavailable. Use npm start and close other pairings.",
    );
  let chain = Promise.resolve();
  ws.onmessage = (e) => {
    chain = chain
      .then(async () => {
        if (closed) return;
        const m = JSON.parse(e.data);
        if (m.error) return end(m.error);
        if (m.url && !sender) {
          const q = qr(0, "M");
          q.addData(m.url);
          q.make();
          update({ ...m, img: q.createDataURL(5, 20) });
        } else if (m.code) update({ code: m.code });
        else if (sender && m.approved) update({ approved: true });
        else if (m.sdp && m.sdp.type === (sender ? "answer" : "offer")) {
          await peer.setRemoteDescription(m.sdp);
          if (!sender) {
            await peer.setLocalDescription(await peer.createAnswer());
            send({ sdp: peer.localDescription });
          }
        } else if (m.ice) await peer.addIceCandidate(m.ice);
        else if (sender && typeof m.pause === "boolean") {
          paused = m.pause;
          local?.getVideoTracks().forEach((t) => (t.enabled = !m.pause));
          update({ paused: m.pause });
        }
      })
      .catch(() =>
        end("Video connection failed. Check your Wi-Fi and pair again."),
      );
  };
  return {
    close,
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
    async share(facingMode, width = 0) {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
          return end(
            "Camera requires trusted HTTPS or forwarded localhost. Try Android USB on the desktop.",
          );
        local?.getTracks().forEach((t) => t.stop());
        const base = {
          facingMode: { ideal: facingMode },
          frameRate: { ideal: 30, max: 30 },
        };
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...base,
            width: { ideal: width || 1920 },
            height: { ideal: width ? Math.round((width * 9) / 16) : 1080 },
          },
          audio: false,
        });
        if (closed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        local = stream;
        const track = stream.getVideoTracks()[0];
        if (!width) await preferNativeQuality(track, base);
        if (closed) return;
        receive(stream);
        const { width: captureWidth, height: captureHeight } = track.getSettings();
        update({ capture: captureWidth && captureHeight ? `${captureWidth}×${captureHeight}` : "" });
        track.onended = () => end("Camera stopped.");
        const sender = peer.getSenders().find((s) => s.track?.kind === "video");
        track.enabled = !paused;
        if (sender) {
          await sender.replaceTrack(track);
          await preserveSendDetail(sender, !width);
          update({ switching: false });
          return;
        }
        const outbound = peer.addTrack(track, stream);
        await peer.setLocalDescription(await peer.createOffer());
        await preserveSendDetail(outbound, !width);
        if (closed) return;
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
    <dialog className="pair" ref={ref} onCancel={cancel}>
      <h2>
        <Smartphone /> Phone camera
      </h2>
      {data.error ? (
        <p role="alert">{data.error}</p>
      ) : data.code ? (
        <>
          <p>Check that your phone shows the same number before you approve.</p>
          <strong>{data.code}</strong>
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
            Code expires in five minutes.
          </p>
          <img src={data.img} alt="Pair phone with this desktop" />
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
    [width, quality] = useState(0);
  useEffect(() => {
    if (!/^[\w-]{32}$/.test(location.hash.slice(1))) {
      set({ error: "Scan a new code from Phone camera on your computer." });
      return;
    }
    const c = link(
      true,
      (p) => set((old) => ({ ...old, ...p })),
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
  return (
    <main className="phoneView">
      <h2>
        <Smartphone /> XVO Cam · Phone
      </h2>
      {d.error ? (
        <p>{d.error}</p>
      ) : (
        <>
          <p>
            {d.paused
              ? "Paused by desktop"
              : d.live
                ? `Live · Video only${d.capture ? ` · Camera ${d.capture}` : ""}`
                : d.busy
                  ? "Connecting…"
                  : d.approved
                    ? "Share video with your paired computer for live sharing. The computer can share this video with other apps. Keep this page visible. No microphone or GPS."
                    : d.code
                      ? "Match this number on your computer and approve the phone."
                      : "Connecting to desktop…"}
          </p>
          {d.code && !d.busy && <strong>{d.code}</strong>}
          <video ref={video} hidden={!d.busy} playsInline autoPlay muted />
          <div className="actions">
            {d.live && (
              <button
                disabled={d.switching || d.paused}
                onClick={() => {
                  set({ ...d, switching: true });
                  toggle(!rear);
                  conn.current.share(rear ? "user" : "environment", width);
                }}
              >
                Flip camera
              </button>
            )}
            {d.approved && !d.busy && (
              <>
                <select
                  aria-label="Stream quality"
                  value={width}
                  onChange={(e) => quality(Number(e.target.value))}
                >
                  <option value="0">Highest available · Camera detail</option>
                  <option value="854">480p · Save data</option>
                  <option value="1280">720p · Balanced</option>
                  <option value="1920">1080p · High detail</option>
                </select>
                <button onClick={() => toggle(!rear)}>
                  {rear ? "Rear" : "Front"} camera · Switch
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    set({ ...d, busy: true });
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
            >
              {d.busy ? "Stop sharing" : "Cancel"}
            </button>
          </div>
        </>
      )}
    </main>
  );
}
