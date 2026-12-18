import { createServer as httpServer } from "node:http";
import { WebSocketServer } from "ws";
import { createServer } from "node:https";
import { networkInterfaces } from "node:os";
import { randomBytes, randomInt, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import forge from "node-forge";

export function addresses() {
  return Object.entries(networkInterfaces())
    .flatMap(([name, entries]) =>
      entries
        .filter(
          (e) =>
            e.family === "IPv4" &&
            !e.internal &&
            /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(e.address),
        )
        .map((e) => ({ name, ip: e.address })),
    )
    .sort(
      (a, b) => Number(/wi-?fi/i.test(b.name)) - Number(/wi-?fi/i.test(a.name)),
    );
}

function tls(ip) {
  if (process.env.XVO_CERT && process.env.XVO_KEY)
    return {
      cert: readFileSync(process.env.XVO_CERT),
      key: readFileSync(process.env.XVO_KEY),
    };
  const p = forge.pki,
    keys = p.rsa.generateKeyPair(2048),
    cert = p.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01" + randomBytes(15).toString("hex");
  cert.validity.notBefore = new Date(Date.now() - 60000);
  cert.validity.notAfter = new Date(Date.now() + 86400000);
  cert.setSubject([{ name: "commonName", value: ip }]);
  cert.setIssuer(cert.subject.attributes);
  cert.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "subjectAltName", altNames: [{ type: 7, ip }] },
    { name: "extKeyUsage", serverAuth: true },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return {
    key: p.privateKeyToPem(keys.privateKey),
    cert: p.certificateToPem(cert),
  };
}

const send = (s, data) => {
  if (s?.readyState === 1) s.send(JSON.stringify(data));
};
export function attachPairing(server, serve, port) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536 });
  let active = false;
  server.on("upgrade", (req, socket, head) => {
    if (
      active ||
      !["/pair", "/pair-usb"].includes(req.url) ||
      !["127.0.0.1", "localhost"].some(
        (host) =>
          req.headers.origin === "http://" + host + ":" + port &&
          req.headers.host === host + ":" + port,
      )
    )
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (desk) => {
      active = true;
      let lan,
        phone,
        paired = false,
        ended = false,
        token = randomBytes(24).toString("base64url");
      const timer = setTimeout(
        () => end("Pairing expired. Start again."),
        300000,
      );
      function end(message) {
        if (ended) return;
        ended = true;
        active = false;
        clearTimeout(timer);
        clearInterval(ping);
        send(desk, { error: message });
        desk.close();
        phone?.close();
        lan?.close();
        lan?.closeAllConnections();
      }
      const ping = setInterval(() => {
        for (const s of [desk, phone])
          if (s) {
            if (s.waiting) {
              s.terminate();
              return end("Connection lost.");
            }
            s.waiting = true;
            s.ping();
          }
      }, 8000);
      desk.on("pong", () => (desk.waiting = false));
      desk.on("close", () => end("Desktop disconnected"));
      desk.on("error", () => end("Desktop disconnected"));
      try {
        const usb = req.url === "/pair-usb";
        const ip = usb ? "127.0.0.1" : process.env.XVO_IP || addresses()[0]?.ip;
        if (!usb && !addresses().some((a) => a.ip === ip))
          return end("Connect the computer to a private Wi-Fi network.");
        const keys = usb ? {} : tls(ip),
          lanPort = Number(process.env.XVO_PORT || 4443);
        const origin = usb
          ? "http://localhost:" + lanPort
          : "https://" + ip + ":" + lanPort;
        lan = (usb ? httpServer : createServer)(keys, (req, res) => {
          if (
            req.headers.host !== new URL(origin).host ||
            !(
              req.url === "/phone" ||
              req.url === "/xvo.svg" ||
              /^\/assets\/[\w.-]+$/.test(req.url)
            )
          ) {
            res.writeHead(404);
            return res.end();
          }
          if (req.url === "/phone") req.url = "/";
          serve(req, res);
        });
        lan.on("error", () => end("Phone port unavailable. Check XVO_PORT."));
        lan.on("upgrade", (r, s, h) => {
          if (
            phone ||
            r.headers.origin !== origin ||
            r.url !== "/join/" + token
          )
            return s.destroy();
          sockets.handleUpgrade(r, s, h, (client) => {
            phone = client;
            token = null;
            client.on("pong", () => (client.waiting = false));
            client.on("close", () => end("Phone disconnected"));
            client.on("error", () => end("Phone disconnected"));
            const code = String(randomInt(100000, 1000000));
            send(desk, { code });
            send(client, { code });
            client.on("message", (msg) => {
              if (paired && desk.readyState === 1) desk.send(msg.toString());
            });
          });
        });
        desk.on("message", (msg) => {
          if (!paired && msg.toString() === "switch")
            return end("Switching mode");
          if (!phone) return;
          if (!paired) {
            if (msg.toString() !== "approve") return;
            paired = true;
            clearTimeout(timer);
            send(phone, { approved: true });
            return;
          }
          if (phone.readyState === 1) phone.send(msg.toString());
        });
        lan.listen(lanPort, ip, () =>
          send(desk, {
            url: origin + "/phone#" + token,
            usb,
            fingerprint: usb
              ? null
              : new X509Certificate(keys.cert).fingerprint256,
            temporary: !usb && !process.env.XVO_CERT,
          }),
        );
      } catch {
        end(
          "Could not start phone HTTPS. Check the certificate and network settings.",
        );
      }
    });
  });
}
