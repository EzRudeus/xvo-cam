const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
const click = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
(async () => {
  const b = await chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  try {
    const d = await b.newPage({ viewport: { width: 1280, height: 800 } }),
      p = await b.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
      });
    const errors = [];
    for (const page of [d, p])
      page.on("pageerror", (e) => errors.push(e.message));
    await d.goto("https://xvo-cam.vercel.app/");
    await click(d, "Pair phone");
    const img = require("pngjs").PNG.sync.read(
      await d.locator("dialog img").screenshot(),
    );
    const url = require("jsqr")(
      new Uint8ClampedArray(img.data),
      img.width,
      img.height,
    ).data;
    assert.equal(new URL(url).origin, new URL(d.url()).origin);
    await p.goto(url);
    await p.locator("strong").waitFor();
    assert.equal(
      await p.locator("strong").innerText(),
      await d.locator("dialog strong").innerText(),
    );
    console.log("QR and code match");
    await click(d, "Approve phone");
    await p.getByLabel("Stream quality").selectOption("854");
    await click(p, "Share camera");
    await d.waitForFunction(
      () => document.querySelector("video").videoWidth > 0,
    );
    assert.equal(
      await d
        .locator("video")
        .evaluate((v) => v.srcObject.getAudioTracks().length),
      0,
    );
    await d
      .locator(".metrics")
      .getByText(/Sent .*Decoded .*Est. video delay/)
      .waitFor();
    console.log(await d.locator(".metrics").innerText());
    const [out] = await Promise.all([
      d.waitForEvent("popup"),
      click(d, "Open output"),
    ]);
    await out.waitForFunction(
      () => document.querySelector("video")?.videoWidth > 0,
    );
    assert.equal(await out.locator("body").innerText(), "");
    await click(d, "Mirror");
    await click(d, /Rotate/);
    await click(d, "Fill frame");
    await out.waitForFunction(() =>
      document.querySelector("video").style.transform.includes("90deg"),
    );
    console.log("Clean output and framing passed");
    await click(p, "Take & send photo");
    await d.locator(".receivedPhoto img").waitFor();
    await click(d, "Dismiss");
    await p.getByLabel("Stream quality").selectOption("-1");
    await p.waitForFunction(
      () => document.querySelector("select").value === "-1",
    );
    await click(p, "Flip camera");
    await p.waitForFunction(
      () =>
        document.querySelector("video").readyState >= 2 &&
        !document.querySelector("select").disabled,
    );
    await click(d, "Pause");
    await p.getByText("Paused by desktop").waitFor();
    await click(d, "Play");
    await p.getByText(/Live · No microphone/).waitFor();
    await click(p, "Stop sharing");
    await d.getByText("Offline").waitFor();
    assert(out.isClosed());
    assert.deepEqual(errors, []);
    console.log("Switch, pause, resume and disconnect passed");
  } finally {
    await b.close();
  }
})();
