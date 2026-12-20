# [XVO Cam](https://xvo-cam.vercel.app)

Stream your phone camera to a desktop browser. Open the site on your computer, scan the QR code on the same Wi-Fi, match the numbers and tap **Share camera**.

Switch cameras, adjust quality, rotate the picture or open a clean video window. Auto mode starts at 1080p and can step down to 720p. Actual resolution depends on the device and connection.

Video travels directly over WebRTC. PeerJS and Cloudflare STUN help devices connect. There's no microphone or recording. Keep the phone tab visible and the QR code private.

For local use with Node 22.12+, run `npm ci`, `npm run build` and `npm start`. Open http://127.0.0.1:4182. Local Wi-Fi pairing needs trusted PEM files in `XVO_CERT` and `XVO_KEY`. The hosted site handles HTTPS for you.
