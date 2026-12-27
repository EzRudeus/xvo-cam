import test from "node:test";
import assert from "node:assert/strict";
import { rotationFor, nextScale, setColor } from "./src/camera.js";
import { requestMode, tune, lowerMode } from "./src/quality.js";
test("1080p defaults to a 60 fps target", () => {
  const mode = requestMode(1920);
  assert.equal(mode.height.ideal, 1080);
  assert.equal(mode.frameRate.ideal, 60);
});
test("portrait and landscape streams already rotated by the browser stay unchanged", () => {
  assert.equal(rotationFor(1080, 1920, { portrait: true, angle: 0 }), 0);
  assert.equal(rotationFor(1920, 1080, { portrait: false, angle: 90 }), 0);
  assert.equal(rotationFor(1080, 1920, { portrait: false, angle: 90 }), 90);
  assert.equal(rotationFor(1080, 1920, { portrait: false, angle: 270 }), 270);
  assert.equal(rotationFor(1920, 1080, null), 0);
});
test("encoder drops scale only after sustained slowness then recovers cautiously", () => {
  let s = { scale: 1, low: 0, high: 0 };
  const tick = (fps) => (s = nextScale({ ...s, fps, width: 1920, target: 30 }));
  for (let i = 0; i < 3; i++) tick(12);
  assert.equal(s.scale, 1);
  tick(10);
  assert.equal(s.scale, 1.5);
  for (let i = 0; i < 20; i++) tick(30);
  assert.equal(s.scale, 1);
});
test("exposure compensation is clamped and unsupported devices keep their native settings", async () => {
  assert.equal(await setColor({ getSettings: () => ({}) }), null);
  let config;
  const range = await setColor(
    {
      getSettings: () => ({ exposureCompensation: -1 }),
      getConstraints: () => ({}),
      getCapabilities: () => ({
        exposureCompensation: { min: -1, max: 1 },
        whiteBalanceMode: ["continuous"],
      }),
      applyConstraints: (c) => (config = c),
    },
    -5,
  );
  assert.equal(range.value, -1);
  assert.deepEqual(config.advanced, [
    { whiteBalanceMode: "continuous" },
    { exposureCompensation: -1 },
  ]);
});

test("do not shrink a stream already reduced by WebRTC", () => {
  assert.equal(
    nextScale({
      fps: 14,
      target: 30,
      scale: 1,
      low: 3,
      high: 0,
      width: 1920,
      encodedWidth: 960,
    }).scale,
    1,
  );
});

import { slowSamples } from "./src/camera.js";
test("adaptive capture starts at 4K and counts only consecutive low samples", () => {
  assert.deepEqual(requestMode(-3), requestMode(3840));
  assert.equal([14, 15, 17, 15, 16, 14].reduce(slowSamples, 0), 6);
  assert.equal(slowSamples(5, 29), 0);
  assert.equal(slowSamples(4, 0), 0);
});

import { gravityAngle } from "./src/camera.js";
test("gravity detects both sideways turns with screen locked and ignores flat phones", () => {
  assert.equal(gravityAngle(9, 1), 270);
  assert.equal(gravityAngle(-9, 1), 90);
  assert.equal(gravityAngle(0, 9), 0);
  assert.equal(gravityAngle(0, 0), null);
  assert.equal(gravityAngle(7, 7), null);
});

import { capture } from "./src/quality.js";
test("busy camera gets one lower-resolution retry and denied permissions never retry", async () => {
  const old = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  let calls = 0;
  try {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async (options) => {
          calls++;
          if (calls === 1) throw new DOMException("busy", "NotReadableError");
          if (calls > 2) throw new DOMException("denied", "NotAllowedError");
          assert.equal(options.video.width.ideal, 1280);
          return { getVideoTracks: () => [{}] };
        },
      },
    });
    await capture("user", 1920);
    await assert.rejects(capture("user", 1920), { name: "NotAllowedError" });
    assert.equal(calls, 3);
  } finally {
    if (old) Object.defineProperty(navigator, "mediaDevices", old);
    else delete navigator.mediaDevices;
  }
});

test("highest quality prioritizes native dimensions with a soft 60 fps target", () => {
  const mode = requestMode(0, {
    width: { max: 8192 },
    height: { max: 6144 },
    frameRate: { max: 120 },
  });
  assert.deepEqual(mode, {
    width: { ideal: 8192 },
    height: { ideal: 6144 },
    resizeMode: { ideal: "none" },
    frameRate: { ideal: 60 },
  });
});
test("highest quality favors detail, while adaptive mode still favors motion", async () => {
  const params = { encodings: [{}] };
  const sender = {
    track: {},
    getParameters: () => params,
    setParameters: async () => {},
  };
  await tune(sender, 0);
  assert.equal(params.degradationPreference, "maintain-resolution");
  assert.equal(sender.track.contentHint, "detail");
  await tune(sender, -3);
  assert.equal(params.degradationPreference, "maintain-framerate");
  assert.equal(sender.track.contentHint, "motion");
});

test("all video presets request 60 fps without requiring it", () => {
  for (const width of [3840, 2560, 1920, 1280, 854]) {
    const mode = requestMode(width);
    assert.equal(mode.width.ideal, width);
    assert.deepEqual(mode.frameRate, { ideal: 60 });
  }
  assert.equal(requestMode(-3).height.ideal, 2160);
  assert.equal(requestMode(2560).height.ideal, 1440);
  assert.equal(lowerMode(-3), 2560);
  assert.equal(lowerMode(2560), 1920);
  assert.equal(lowerMode(1920), -2);
  assert.equal(lowerMode(-2), undefined);
});
test("switching from saver to 4K clears encoder limits and scaling", async () => {
  const layer = { maxFramerate: 30, scaleResolutionDownBy: 2 };
  const params = { encodings: [layer] };
  const sender = {
    track: {},
    getParameters: () => params,
    setParameters: async () => {},
  };
  await tune(sender, 854);
  assert.equal(layer.maxBitrate, 3000000);
  await tune(sender, 3840);
  assert.deepEqual(layer, { scaleResolutionDownBy: 1 });
  assert.equal(params.degradationPreference, "maintain-resolution");
});

import { autoStep, adjust, ranges } from "./src/pro.js";
test("Auto lowers quality on sustained congestion, then probes after recovery", () => {
  let state = { streak: 0 };
  for (let i = 0; i < 5; i++)
    state = autoStep(-3, state.streak, 28, 60, "bandwidth");
  assert.equal(state.next, undefined);
  assert.equal(autoStep(-3, state.streak, 28, 60, "bandwidth").next, 2560);
  assert.equal(autoStep(2560, 34, 60, 60, "none").next, -3);
  assert.equal(autoStep(2560, 34, 60, 60, "cpu").next, undefined);
  assert.equal(autoStep(-3, 34, 60, 60, "none").next, undefined);
});
test("manual controls validate ranges and preserve unrelated camera constraints", async () => {
  let actual = { zoom: 1 },
    applied;
  const track = {
    getSettings: () => actual,
    getCapabilities: () => ({
      zoom: { min: 1, max: 5, step: 0.1 },
      focusDistance: { min: 0, max: 10 },
      focusMode: ["continuous"],
    }),
    getConstraints: () => ({
      width: { ideal: 3840 },
      advanced: [{ exposureMode: "continuous" }],
    }),
    applyConstraints: async (c) => {
      applied = c;
      actual = c.advanced.at(-1);
    },
  };
  assert.deepEqual(Object.keys(ranges(track)), ["zoom"]);
  assert.equal(await adjust(track, "zoom", 99), false);
  assert.equal(await adjust(track, "zoom", NaN), false);
  assert.equal(await adjust(track, "deviceId", 2), false);
  assert.equal(applied, undefined);
  assert.equal(await adjust(track, "zoom", 2), true);
  assert.equal(applied.width.ideal, 3840);
  assert.equal(applied.advanced[0].exposureMode, "continuous");
});
test("battery mode deliberately trades resolution and frame rate for power", () => {
  assert.equal(requestMode(-4).frameRate.max, 24);
  assert.equal(requestMode(-4).height.ideal, 480);
});
