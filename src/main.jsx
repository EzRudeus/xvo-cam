import { desktop } from "./desktop.js";
import { PrivacyPage } from "./Privacy.jsx";
import { Desk } from "./Desk.jsx";
import { trackRotation } from "./camera.js";
import { observeStream } from "./performance.js";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  QrCode,
  Smartphone,
  ShieldCheck,
  MonitorUp,
  FlipHorizontal2,
  Maximize,
  Pause,
  Play,
  Square,
  RotateCw,
  Expand,
  ArrowUpRight,
  Radio,
  Grid3X3,
  RotateCcw,
  Video,
  PictureInPicture2,
  X,
} from "lucide-react";
import { Pair, Phone, ReceivedPhoto } from "./phone.jsx";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./style.css";
import "./studio.css";

const StandbyArt = React.memo(function StandbyArt() {
  return (
    <div className="scenery" aria-hidden="true">
      <svg viewBox="0 0 900 460" preserveAspectRatio="none">
        <defs>
          <linearGradient id="spectrum">
            <stop stopColor="var(--lime)" />
            <stop offset=".5" stopColor="#e6c96e" stopOpacity=".12" />
            <stop offset="1" stopColor="var(--lime)" />
          </linearGradient>
        </defs>
        <g fill="none" stroke="url(#spectrum)" strokeWidth="1">
          {Array.from({ length: 50 }, (_, i) => (
            <path
              key={i}
              d={`M-30 ${180 + i * 6} C145 ${45 + i * 9} 130 ${528 - i * 3} 435 ${402 + i * 3} S740 ${75 + i * 10} 940 ${222 + i * 4}`}
            />
          ))}
        </g>
      </svg>
      <span>UP TO 4K / 60 FPS</span>
    </div>
  );
});

function frame(v, turn, mirror, fill) {
  if (!v) return;
  const sideways = turn % 180 !== 0;
  const { clientWidth: w, clientHeight: h } = v.parentNode;
  Object.assign(v.style, {
    position: "absolute",
    top: "50%",
    left: "50%",
    width: (sideways ? h : w) + "px",
    height: (sideways ? w : h) + "px",
    objectFit: fill ? "cover" : "contain",
    transform:
      "translate(-50%,-50%) scaleX(" +
      (mirror ? -1 : 1) +
      ") rotate(" +
      turn +
      "deg)",
  });
}
function Studio({ id, add, remove }) {
  const [clips, saveClips] = useState([]);
  const urls = useRef(new Set());
  useEffect(
    () => () => urls.current.forEach((url) => URL.revokeObjectURL(url)),
    [],
  );
  const saveClip = React.useCallback((clip) => {
    urls.current.add(clip.url);
    saveClips((old) => [...old, clip]);
  }, []);
  const [ratio, aspect] = useState("");
  const [fold, collapse] = useState(false);
  const [grid, setGrid] = useState(false);
  const [autoTurn, autoRotate] = useState(0);
  const [metrics, setMetrics] = useState("");
  const [remote, setRemote] = useState("");
  const [photo, setPhoto] = useState(null);
  const [pair, setPair] = useState(false),
    [live, setLive] = useState(false),
    [paused, pause] = useState(false),
    [turn, rotate] = useState(0),
    [mirror, flip] = useState(false),
    [fill, crop] = useState(false),
    [stats, info] = useState("Waiting for video"),
    [error, warn] = useState(""),
    [output, show] = useState(false);
  const cam = useRef(),
    session = useRef(),
    pop = useRef(),
    guide = useRef();
  useEffect(() => {
    if (live && session.current)
      return trackRotation(cam.current, session.current.session, autoRotate);
  }, [live]);
  function stop(msg = "") {
    autoRotate(0);
    rotate(0);
    session.current?.close();
    session.current = null;
    pop.current?.close();
    pop.current = null;
    if (cam.current) cam.current.srcObject = null;
    setLive(false);
    setRemote("");
    setMetrics("");
    pause(false);
    show(false);
    warn(msg);
    info("Waiting for video");
  }
  useEffect(() => {
    const leave = () => stop();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  useEffect(() => {
    const v = cam.current,
      win = pop.current;
    const layout = () => {
      frame(v, (turn + autoTurn) % 360, mirror, fill);
      if (win && !win.closed)
        frame(
          win.document.querySelector("video"),
          (turn + autoTurn) % 360,
          mirror,
          fill,
        );
    };
    const o = new ResizeObserver(layout);
    o.observe(v.parentNode);
    win?.addEventListener("resize", layout);
    layout();
    return () => {
      o.disconnect();
      win?.removeEventListener("resize", layout);
    };
  }, [turn, autoTurn, mirror, fill, output, live]);
  useEffect(() => {
    if (!live) return;
    const v = cam.current;
    const unwatch = paused
      ? () => {}
      : observeStream(v, session.current, setMetrics);
    const shown = () => {
      const q = v.getVideoPlaybackQuality?.();
      return q
        ? q.totalVideoFrames - q.droppedVideoFrames
        : v.webkitDecodedFrameCount;
    };
    let count = shown(),
      last = performance.now();
    const id = setInterval(() => {
      if (pop.current?.closed) {
        pop.current = null;
        show(false);
      }
      const t = performance.now(),
        n = shown();
      if (v.videoWidth)
        info(
          v.videoWidth +
            " × " +
            v.videoHeight +
            (Number.isFinite(n - count) && !paused
              ? " · " + Math.round(((n - count) * 1000) / (t - last)) + " fps"
              : ""),
        );
      last = t;
      count = n;
    }, 1000);
    return () => {
      clearInterval(id);
      unwatch();
    };
  }, [live, paused]);
  function connect(stream, c) {
    session.current = c;
    c.source = stream;
    c.session.rate = setRemote;
    setPhoto(null);
    c.session.photo = setPhoto;
    c.lost = (message) => {
      if (session.current === c) stop(message);
    };
    setPair(false);
    setLive(true);
    warn("");
    cam.current.srcObject = stream;
    cam.current.play().catch(() => {
      if (session.current === c)
        stop("Playback blocked. Allow video and pair again.");
    });
  }
  function open() {
    if (pop.current && !pop.current.closed) {
      pop.current.focus();
      return;
    }
    const [rw, rh] = (ratio || "16 / 9").split(" / ").map(Number);
    const height = Math.min(720, Math.round((960 * rh) / rw));
    const w = window.open(
      "",
      "_blank",
      "popup,width=" + Math.round((height * rw) / rh) + ",height=" + height,
    );
    if (!w) {
      warn("Allow pop-ups for XVO Cam to open the video window.");
      return;
    }
    pop.current = w;
    w.document.title = "XVO Cam — Live output";
    w.document.body.style.cssText =
      "margin:0;background:black;position:relative;width:100vw;height:100vh;overflow:hidden";
    const v = w.document.createElement("video");
    v.muted = true;
    v.autoplay = true;
    v.playsInline = true;
    v.srcObject = cam.current.srcObject;
    w.document.body.append(v);
    frame(v, (turn + autoTurn) % 360, mirror, fill);
    show(true);
    warn("");
  }
  function toggle() {
    session.current?.pause(!paused);
    session.current.source
      .getVideoTracks()
      .forEach((t) => (t.enabled = paused));
    pause(!paused);
  }
  const pairNow = () => {
    warn("");
    setPair(true);
  };
  return (
    <>
      {id === 1 && (
        <header>
          <div className="wrap">
            <div className="brand">
              <img width="32" style={{ aspectRatio: "1" }} src="/xvo.svg" alt="" />
              XVO <span>Cam</span>
            </div>
            <select
              aria-label="Color theme"
              defaultValue={document.documentElement.dataset.theme || ""}
              className="theme"
              onChange={(e) =>
                setAccent(e.target.value)
              }
            >
              <option value="">Mint</option>
              <option value="lime">Lime</option>
              <option value="ice">Ice</option>
              <option value="peach">Peach</option>
            </select>
            <span className="secure">
              <ShieldCheck /> No microphone
            </span>
            <button aria-haspopup="dialog" onClick={() => guide.current.showModal()}>
              Sharing guide <ArrowUpRight />
            </button>
          </div>
        </header>
      )}
      <main className="wrap" aria-label={`Camera ${id}`}>
        <div className="intro">
          <div>
            <h1>{id === 1 ? "Camera studio" : "Camera " + id}</h1>
            <p>Use your phone as a wireless webcam.</p>
          </div>
          {!live ? (
            <button className="pairShortcut" aria-haspopup="dialog" onClick={pairNow}>
              <Smartphone />
              Pair phone
            </button>
          ) : (
            <button className="danger" onClick={() => stop()}>
              <Square />
              Disconnect
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <nav className="rack" aria-label={`Camera ${id} controls`}>
          {id === 1 && (
            <button disabled={!add} onClick={add} title={add ? "Add another phone" : "Four cameras maximum"}>
              {add ? "+ Add camera" : "4 cameras · limit reached"}
            </button>
          )}
          {id !== 1 && !live && <button onClick={remove}>Remove camera</button>}
          <select
            aria-label={`Frame shape for camera ${id}`}
            value={ratio}
            onChange={(e) => aspect(e.target.value)}
          >
            <option value="">Fit preview</option>
            {["16:9", "9:16", "4:3", "1:1"].map((r) => (
              <option key={r} value={r.replace(":", " / ")}>
                {r}
              </option>
            ))}
          </select>
          <button aria-controls={`controls-${id}`} aria-expanded={!fold} onClick={() => collapse(!fold)}>
            {fold ? "Show controls" : "Hide controls"}
          </button>
        </nav>
        <div
          className={
            "layout" + (fold ? " wide" : "") + (live ? " streaming" : "")
          }
        >
          <section className="player">
            <div
              style={
                ratio
                  ? {
                      aspectRatio: ratio,
                      flex: "none",
                      minHeight: 0,
                      width: "100%",
                      maxWidth: "min(100%, calc(70vh * " + ratio + "))",
                      margin: "auto",
                    }
                  : {}
              }
              className={"stage " + (live ? "active" : "")}
            >
              <video ref={cam} aria-label={`Camera ${id} preview`} autoPlay playsInline muted hidden={!live} />
              {!live && (
                <>
                  <StandbyArt />
                  <div className="tag">
                    <i /> Standby
                  </div>
                  <div className="center">
                    <div
                      className="optic"
                      aria-hidden="true"
                      onPointerMove={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        e.currentTarget.style.transform =
                          "perspective(350px) rotateY(" +
                          ((e.clientX - r.left) / r.width - 0.5) * 38 +
                          "deg) rotateX(" +
                          (0.5 - (e.clientY - r.top) / r.height) * 38 +
                          "deg)";
                      }}
                      onPointerLeave={(e) =>
                        (e.currentTarget.style.transform = "")
                      }
                    >
                      <i />
                    </div>
                    <h2>Connect your phone</h2>
                    <p>
                      Use the same Wi-Fi on both devices. Scan the QR code with your
                      phone, then match the numbers before approving.
                    </p>
                    <button className="primary" aria-haspopup="dialog" onClick={pairNow}>
                      <QrCode />
                      Show QR code
                    </button>
                  </div>
                </>
              )}
              {grid && !paused && <div className="thirds" aria-hidden="true" />}
              {paused && <div className="paused">Video paused</div>}
            </div>
            <div className="bar">
              <span role="status" className={live && !paused ? "lime" : ""}>
                <Radio />
                {live ? (paused ? "Paused" : "Live") : "Offline"}
              </span>
              <small>{stats}</small>
              <button
                disabled={!live}
                onClick={toggle}
                aria-label={`${paused ? "Play" : "Pause"} camera ${id}`}
                title={paused ? "Play" : "Pause"}
              >
                {paused ? <Play /> : <Pause />}
              </button>
              <button
                disabled={!live}
                aria-label={`Fullscreen camera ${id}`}
                title="Fullscreen"
                onClick={() =>
                  Promise.resolve()
                    .then(() => cam.current.parentNode.requestFullscreen())
                    .catch(() =>
                      warn("Use the output window for a larger preview."),
                    )
                }
              >
                <Maximize />
              </button>
            </div>
            {live && !paused && (
              <div
                className="metrics"
                title="Delay estimates use browser capture and display timestamps. Network round-trip time excludes video processing."
              >
                <small>
                  {remote} {metrics || "Measuring stream…"}
                </small>
              </div>
            )}
            {clips.map((clip) => (
              <div className="bar" key={clip.url}>
                <a download={clip.name} href={clip.url}>
                  Save recording
                </a>
                <small style={{ overflowWrap: "anywhere" }}>{clip.name}</small>
                <button
                  aria-label={`Dismiss ${clip.name}`}
                  onClick={() => {
                    URL.revokeObjectURL(clip.url);
                    urls.current.delete(clip.url);
                    saveClips((old) => old.filter((v) => v !== clip));
                  }}
                >
                  Dismiss
                </button>
              </div>
            ))}
          </section>
          <aside id={`controls-${id}`} style={fold ? { display: "none" } : undefined}>
            {live && (
              <Desk
                saveClip={saveClip}
                connection={session.current}
                cam={cam}
                pop={pop}
                paused={paused}
              />
            )}
            <section>
              <h2>
                <Video />
                Framing
                <button
                  className="reset"
                  aria-label={`Reset framing for camera ${id}`}
                  title="Reset framing"
                  disabled={!grid && !turn && !mirror && !fill}
                  onClick={() => {
                    rotate(0);
                    flip(false);
                    crop(false);
                    setGrid(false);
                  }}
                >
                  <RotateCcw />
                </button>
              </h2>
              {[
                [FlipHorizontal2, "Mirror", mirror, () => flip(!mirror)],
                [Grid3X3, "Preview grid", grid, () => setGrid(!grid)],
                [Expand, "Fill frame", fill, () => crop(!fill)],
              ].map(([Icon, name, on, action]) => (
                <button
                  className="row"
                  key={name}
                  aria-pressed={on}
                  onClick={action}
                >
                  <Icon />
                  {name}
                  <i />
                </button>
              ))}
              <button className="row" title="Rotate clockwise by 90°" aria-label={`Rotate camera ${id} clockwise by 90 degrees. Current angle ${turn} degrees`} onClick={() => rotate((turn + 90) % 360)}>
                <RotateCw />
                Rotate <small>{turn}°</small>
              </button>
            </section>
            <section>
              <h2>
                <MonitorUp />
                Share video
              </h2>
              <p>
                Select the output window in Discord, Meet or OBS. The grid stays
                in this preview.
              </p>
              <button disabled={!live} className="primary" onClick={open}>
                <PictureInPicture2 />
                {output ? "Focus output" : "Open output"}
              </button>
            </section>
          </aside>
        </div>
        <ReceivedPhoto blob={photo} clear={() => setPhoto(null)} />
        {id === 1 && (
          <p className="privacyNote">
            <ShieldCheck />
            <span>No app to install. Video streams directly to your computer.
              Photos and recordings stay in your browser unless you save them.</span>
          </p>
        )}
        <footer>
          <span> XVO CAM / WEBRTC </span>
          {id === 1 && (desktop ? <span>Rust desktop · Local studio</span> : (
            <a className="desktopDownload" href="https://github.com/EzRudeus/xvo-cam/releases/latest">Download desktop app ↓</a>
          ))}
          <a href="/privacy" aria-label="Terms & Privacy (opens in a new tab)" target="_blank" rel="noreferrer">Terms &amp; Privacy</a>
          <span>Video only · Recording optional</span>
        </footer>
      </main>
      {pair && <Pair accept={connect} cancel={() => setPair(false)} />}
      <dialog aria-label="Sharing guide" ref={guide}>
        <h2>
          Sharing guide
          <button aria-label="Close" onClick={() => guide.current.close()}>
            <X />
          </button>
        </h2>
        <h3>01 · Pair</h3>
        <p>
          Keep both devices on the same Wi-Fi. Scan the code, match the digits
          and approve only if they match. If they differ, cancel and scan a new code. Keep your phone screen on and the camera page visible.
        </p>
        <h3>02 · Share the window</h3>
        <p>
          Click Open output. In Discord or your meeting app, choose screen
          sharing and select XVO Cam — Live output. Keep that window visible.
        </p>
        <h3>03 · Use as a webcam</h3>
        <small>When finished, tap Stop sharing on your phone to turn off the camera.</small>
        <p>
          In OBS Studio, add Window Capture for the output window. Start Virtual
          Camera, then select OBS Virtual Camera in your app. Use your computer
          microphone separately.
        </p>
        <a
          href="https://obsproject.com/kb/virtual-camera-guide"
          target="_blank"
          rel="noreferrer"
        >
          OBS setup guide ↗
        </a>
      </dialog>
    </>
  );
}
function setAccent(value) {
  document.documentElement.dataset.theme = value;
  try { localStorage.setItem("xvo-cam-accent", value); } catch { /* session only */ }
}
try {
  const saved = localStorage.getItem("xvo-cam-accent");
  if (["lime", "ice", "peach"].includes(saved)) document.documentElement.dataset.theme = saved;
} catch { /* storage unavailable */ }

function Workspace() {
  const [ids, setIds] = useState([1]);
  const next = useRef(2);
  function add() {
    const id = next.current++;
    setIds((old) => [...old, id]);
    requestAnimationFrame(() =>
      document.querySelector("main.wrap:last-of-type")?.scrollIntoView(),
    );
  }
  return ids.map((id) => (
    <Studio
      key={id}
      id={id}
      add={ids.length < 4 ? add : null}
      remove={() => setIds((old) => old.filter((n) => n !== id))}
    />
  ));
}
createRoot(document.getElementById("root")).render(
  location.pathname === "/privacy" ? <PrivacyPage /> : location.pathname === "/phone" ? <Phone /> : <Workspace />,
);
