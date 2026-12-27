import { lowerMode } from "./quality.js";
export const proControls = {
  zoom: ["Zoom"],
  exposureCompensation: ["Exposure"],
  focusDistance: ["Focus", "focusMode"],
  colorTemperature: ["White balance", "whiteBalanceMode"],
  iso: ["ISO", "exposureMode"],
  exposureTime: ["Shutter", "exposureMode"],
};
export function ranges(track) {
  const caps = track.getCapabilities?.() || {};
  const actual = track.getSettings();
  const controls = {};
  for (const [key, [, mode]] of Object.entries(proControls)) {
    const r = caps[key];
    if (!(r?.max > r?.min) || (mode && !caps[mode]?.includes("manual")))
      continue;
    controls[key] = {
      min: r.min,
      max: r.max,
      step: r.step || (r.max - r.min) / 100,
      value: actual[key] ?? r.min,
    };
  }
  return controls;
}
export async function adjust(track, key, value) {
  const r = ranges(track)[key];
  if (!r || !Number.isFinite(value) || value < r.min || value > r.max)
    return false;
  const mode = proControls[key][1];
  const constraints = track.getConstraints();
  const paired =
    mode === "exposureMode" ? (key === "iso" ? "exposureTime" : "iso") : null;
  const previous = constraints.advanced?.find((c) => paired && paired in c);
  const advanced = (constraints.advanced || []).filter(
    (c) => !(key in c) && !(mode && mode in c),
  );
  advanced.push({
    ...(previous ? { [paired]: previous[paired] } : {}),
    ...(mode ? { [mode]: "manual" } : {}),
    [key]: value,
  });
  await track.applyConstraints({ ...constraints, advanced });
  return Math.abs(track.getSettings()[key] - value) <= r.step;
}

// Wait for a sustained healthy interval before probing the next resolution.
export function autoStep(mode, streak, fps, sourceFps, reason) {
  const up = { "-2": 1920, 1920: 2560, 2560: -3 };
  if (!(fps > 0)) return { streak: 0 };
  const limited = reason === "bandwidth" || reason === "cpu";
  const goal = Math.min(60, sourceFps || 30);
  if (fps < Math.min(22, goal * 0.8) || (limited && fps < goal * 0.8)) {
    const n = Math.min(0, streak) - 1;
    return n <= -6 ? { streak: 0, next: lowerMode(mode) } : { streak: n };
  }
  if (!limited && fps >= goal * 0.93 && fps >= 24 && up[mode]) {
    const n = Math.max(0, streak) + 1;
    return n >= 35 ? { streak: 0, next: up[mode] } : { streak: n };
  }
  return { streak: 0 };
}
