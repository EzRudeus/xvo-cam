import {
  cpSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { defineConfig } from "vite";

const resources = [
  [
    "image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite",
    "191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b",
  ],
  [
    "face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
    "b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f",
  ],
];
async function prepareVision() {
  const target = "public/vision";
  mkdirSync(target, { recursive: true });
  cpSync("node_modules/@mediapipe/tasks-vision/wasm", target, {
    recursive: true,
  });
  await Promise.all(
    resources.map(async ([path, expected]) => {
      const file = target + "/" + path.split("/").pop();
      const valid = (data) =>
        createHash("sha256").update(data).digest("hex") === expected;
      if (existsSync(file) && valid(readFileSync(file))) return;
      const response = await fetch(
        "https://storage.googleapis.com/mediapipe-models/" + path,
        { signal: AbortSignal.timeout(30000) },
      );
      if (!response.ok) throw Error("Model fetch failed: " + response.status);
      const data = Buffer.from(await response.arrayBuffer());
      if (!valid(data)) throw Error("Unexpected vision model contents");
      writeFileSync(file, data);
    }),
  );
}
export default defineConfig({
  plugins: [{ name: "local-vision-runtime", configResolved: prepareVision }],
});
