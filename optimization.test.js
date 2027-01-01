import test from "node:test";
import assert from "node:assert/strict";
import { streamSample, observeStream } from "./src/performance.js";
import { monitor } from "./src/quality.js";
import { processVideo } from "./src/effects.js";

const inbound = (n) => ({
  type: "inbound-rtp",
  kind: "video",
  ssrc: 1,
  timestamp: n * 1000,
  framesDecoded: n * 60,
  bytesReceived: n * 1000000,
  frameHeight: 2160,
});
test("shared samples handle discontinuities and retain units", () => {
  assert.deepEqual(
    streamSample(inbound(2), inbound(1), { currentRoundTripTime: 0.012 }),
    [60, 8, 2160, 12],
  );
  assert.equal(streamSample(inbound(2), inbound(2)), null);
  assert.equal(streamSample(inbound(2), { ...inbound(1), ssrc: 3 }), null);
});

test("one receiver poll serves both readouts and keeps 40 recent samples", async (t) => {
  let tick,
    polls = 0,
    reports = 0;
  t.mock.method(globalThis, "setInterval", (fn) => {
    tick = fn;
    return 0;
  });
  const connection = {
    session: {},
    stats: async () => new Map([[1, inbound(++polls)]]),
  };
  const stop = observeStream({}, connection, () => reports++);
  for (let i = 0; i < 50; i++) await tick();
  stop();
  await tick();
  assert.equal(polls, 50);
  assert.equal(reports, 50);
  assert.equal(connection.session.history.length, 40);
  assert.equal(connection.session.history.at(-1)[0], 60);
});

test("unchanged camera readouts still drive adaptation and late reports are ignored", async (t) => {
  let tick,
    updates = 0,
    samples = 0,
    calls = 0;
  t.mock.method(globalThis, "setInterval", (fn) => {
    tick = fn;
    return 0;
  });
  const peer = {
    getStats: async () =>
      new Map([
        [
          1,
          {
            type: "outbound-rtp",
            frameWidth: 1920,
            frameHeight: 1080,
            framesPerSecond: 60,
            timestamp: ++calls * 1000,
          },
        ],
      ]),
  };
  const stop = monitor(
    peer,
    () => null,
    () => updates++,
    () => samples++,
  );
  await tick();
  await tick();
  const late = tick();
  const overlap = tick();
  stop();
  await Promise.all([late, overlap]);
  assert.equal(calls, 3);
  assert.equal(updates, 1);
  assert.equal(samples, 2);
});

test("effects skip excess frames, reuse masks and cancel callbacks on close", async (t) => {
  let tick,
    canceled = 0,
    allocations = 0,
    draws = 0,
    stops = 0;
  const video = {
    videoWidth: 1920,
    videoHeight: 1080,
    readyState: 4,
    play: async () => {},
    requestVideoFrameCallback(fn) {
      tick = fn;
      return 123;
    },
    cancelVideoFrameCallback(id) {
      assert.equal(id, 123);
      canceled++;
    },
  };
  const document = {
    createElement(tag) {
      if (tag === "video") return video;
      return {
        captureStream: () => ({
          getTracks: () => [
            {
              stop() {
                stops++;
              },
            },
          ],
        }),
        getContext() {
          return {
            canvas: this,
            clearRect() {},
            drawImage(img) {
              if (img === video && this.canvas.width === 1920) draws++;
            },
            createImageData(width, height) {
              allocations++;
              return {
                width,
                height,
                data: new Uint8ClampedArray(width * height * 4),
              };
            },
            putImageData() {},
          };
        },
      };
    },
  };
  globalThis.document = document;
  t.after(() => delete globalThis.document);
  const models = {
    segment: {
      segmentForVideo(_, now, cb) {
        cb({
          confidenceMasks: [
            { width: 2, height: 2, getAsFloat32Array: () => [1, 1, 1, 1] },
          ],
        });
      },
    },
  };
  const processor = processVideo(
    {},
    { current: { look: "Natural", bg: "Blur" } },
    models,
    assert.fail,
  );
  await Promise.resolve();
  for (let i = 0; i < 60; i++) tick((i * 1000) / 60);
  assert.equal(draws, 30);
  assert.equal(allocations, 1);
  processor.close();
  assert.equal(canceled, 1);
  assert.equal(stops, 1);
});

import { bufferTime, median } from "./src/performance.js";
test("Measure jitter buffer delay per emitted frame in milliseconds", () => {
  const first = { ssrc: 4, jitterBufferDelay: 1, jitterBufferEmittedCount: 10 };
  const next = { ...first, jitterBufferDelay: 1.1, jitterBufferEmittedCount: 15 };
  assert.equal(bufferTime(next, first), 20);
  assert.equal(bufferTime(first, first), null);
});

test("Cover missing and invalid jitter buffer data", () => {
  const base = { ssrc: 2, jitterBufferDelay: 0, jitterBufferEmittedCount: 0 };
  assert.equal(bufferTime(null, base), null);
  assert.equal(bufferTime({ ...base, jitterBufferDelay: Infinity, jitterBufferEmittedCount: 2 }, base), null);
});

test("Check delay filtering at the ten-second cutoff", () => {
  assert.equal(median([NaN, Infinity, -1, 10000]), null);
  assert.equal(median([0, 9999, 10000]), 5000);
});

test("Keep sample history intact during median calculations", () => {
  const samples = Object.freeze([90, 20, 4]);
  assert.equal(median(samples), 20);
});

test("Cover invalid clocks and reversed receiver reports", () => {
  for (const timestamp of [Infinity, NaN, 900])
    assert.equal(streamSample({ ...inbound(2), timestamp }, inbound(1)), null);
});

test("Keep bitrate valid across a decoder reset", () => {
  const [fps, rate] = streamSample({ ...inbound(2), framesDecoded: 1 }, inbound(1));
  assert.ok(Number.isNaN(fps));
  assert.equal(rate, 8);
});

test("Keep frame rate valid across a receiver byte reset", () => {
  const [fps, rate] = streamSample({ ...inbound(2), bytesReceived: 0 }, inbound(1));
  assert.equal(fps, 60);
  assert.ok(Number.isNaN(rate));
});

test("Verify FPS and bitrate with uneven polling intervals", () => {
  const sample = streamSample({ ...inbound(2), timestamp: 1500 }, inbound(1));
  assert.deepEqual(sample.slice(0, 2), [120, 16]);
});

import { describe, lowerMode, requestMode } from "./src/quality.js";
test("Check unknown frame rates and real zero FPS separately", () => {
  for (const fps of [NaN, -1, undefined, Infinity])
    assert.equal(describe(1920, 1080, fps), "1920 × 1080 · 2.1 MP");
  assert.match(describe(1920, 1080, 0), /0 fps$/);
});

test("Check the complete adaptive fallback sequence and stop condition", () => {
  assert.deepEqual([-3, 2560, 1920, -2].map(lowerMode), [2560, 1920, -2, undefined]);
  assert.equal(lowerMode("constructor"), undefined);
});

test("Respect device frame limits in motion mode", () => {
  assert.equal(requestMode(-1, { frameRate: { max: 90 } }).frameRate.ideal, 90);
  assert.equal(requestMode(-1).frameRate.ideal, 120);
});

test("Handle partial native camera capabilities", () => {
  const mode = requestMode(0, { width: { max: 4096 } });
  assert.equal(mode.width.ideal, 4096);
  assert.equal(mode.height.ideal, 2160);
});

import { rotationFor, gravityAngle, slowSamples } from "./src/camera.js";
test("Keep square and uninitialized previews upright", () => {
  for (const width of [0, 720])
    assert.equal(rotationFor(width, 720, { portrait: false, angle: 90 }), 0);
});

test("Avoid flips for diagonal or missing motion readings", () => {
  assert.equal(gravityAngle(7, 7), null);
  assert.equal(gravityAngle(NaN, 9), null);
  assert.equal(gravityAngle(9, undefined), null);
});

test("Break slow-frame streaks at recovery and missing samples", () => {
  assert.equal(slowSamples(2, 21.9), 3);
  for (const fps of [22, 0, NaN, undefined])
    assert.equal(slowSamples(2, fps), 0);
});
