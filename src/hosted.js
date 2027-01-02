import { phoneOrigin } from "./desktop.js";
// The QR secret stays in the URL fragment. Only its hash is used for discovery.
export function hostedSignal(sender, fragment) {
  let node,
    channel,
    approved = false,
    authenticated = false;
  const id = sender
    ? fragment
    : btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))))
        .replaceAll("+", "-")
        .replaceAll("/", "_");
  const enc = new TextEncoder();
  const hex = (bytes) =>
    Array.from(new Uint8Array(bytes), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  const digest = async (text) =>
    hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
  const emit = (data) => socket.onmessage?.({ data: JSON.stringify(data) });
  const timer = setTimeout(
    () => fail("Pairing expired. Scan a new code."),
    300000,
  );
  const connecting = setTimeout(
    () => fail("Pairing timed out. Check Wi-Fi and try a new QR code."),
    30000,
  );
  function fail(message) {
    if (socket.readyState !== 3) {
      emit({ error: message });
      socket.close();
      socket.onclose?.();
    }
  }
  const socket = {
    readyState: 0,
    close() {
      if (this.readyState === 3) return;
      clearTimeout(connecting);
      this.readyState = 3;
      clearTimeout(timer);
      channel?.close();
      node?.destroy();
    },
    send(value) {
      if (!authenticated || !channel?.open) return;
      if (!sender && value === "approve") {
        approved = true;
        clearTimeout(timer);
        channel.send({ approved: true });
        return;
      }
      if (approved) channel.send({ signal: value });
    },
  };
  async function start() {
    const { Peer } = await import("peerjs");
    const address = "xvocam-" + (await digest("address:" + id)).slice(0, 40);
    if (socket.readyState === 3) return;
    node = new Peer(sender ? crypto.randomUUID() : address, {
      secure: true,
      config: { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] },
    });
    node.on("error", () =>
      fail(
        "Could not reach the other device. Check Wi-Fi and scan a fresh code.",
      ),
    );
    node.on("open", () => {
      if (sender)
        attach(
          node.connect(address, { reliable: true, serialization: "json" }),
        );
      else {
        clearTimeout(connecting);
        emit({ url: phoneOrigin + "/phone#" + id });
      }
    });
    node.on("connection", (conn) => {
      if (!sender && !channel) attach(conn);
      else conn.close();
    });
    function attach(conn) {
      channel = conn;
      const pair = sender ? node.id : conn.peer;
      const pass = (role) => digest(role + ":" + id + ":" + pair);
      conn.on("close", () => fail("Device disconnected. Pair again."));
      conn.on("error", () => fail("Pairing connection lost."));
      conn.on("open", async () => {
        conn.send({ proof: await pass(sender ? "phone" : "desk") });
      });
      conn.on("data", async (m) => {
        if (!authenticated) {
          if (m?.proof !== (await pass(sender ? "desk" : "phone")))
            return fail("Invalid QR code.");
          const code = String(
            100000 + (parseInt((await pass("match")).slice(0, 8), 16) % 900000),
          );
          clearTimeout(connecting);
          authenticated = true;
          socket.readyState = 1;
          emit({ code });
          return;
        }
        if (sender && m?.approved === true) {
          approved = true;
          clearTimeout(timer);
          emit({ approved: true });
        } else if (
          approved &&
          typeof m?.signal === "string" &&
          m.signal.length < 65536
        )
          socket.onmessage?.({ data: m.signal });
      });
    }
  }
  start().catch(() =>
    fail(
      "Could not start secure pairing. Open the HTTPS site in Chrome or Safari.",
    ),
  );
  return socket;
}
