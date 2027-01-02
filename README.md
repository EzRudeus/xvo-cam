# [XVO Cam](https://xvo-cam.vercel.app)

Stream your phone camera to a desktop browser. Open the site on your computer, scan the QR code on the same Wi-Fi, match the numbers and tap **Share camera**.

Switch cameras, adjust quality, rotate the picture or open a clean video window. Auto requests 3840 × 2160 at 60 fps and can step down through 1440p, 1080p and 720p after sustained low frame rates. Fixed presets request 60 fps. Keep Mirror and Fill frame off for the full phone view. Compare Camera and Sending on your phone with the decoded frame rate on the desktop. Actual resolution depends on the device and connection.

Video travels directly over WebRTC. PeerJS and Cloudflare STUN help devices connect. Microphone access is disabled. Recording is optional on the viewing device. Keep the phone tab visible and the QR code private.

For local use with Node 22.12+, run `npm ci`, `npm run build` and `npm start`. Open http://127.0.0.1:4182. Local Wi-Fi pairing needs trusted PEM files in `XVO_CERT` and `XVO_KEY`. The hosted site handles HTTPS for you.

## Download XVO Cam Desktop

[Windows x64](https://raw.githubusercontent.com/EzRudeus/xvo-cam/24d304a796c808180a7e9d1d3df0d3d5169e8406/xvo-cam-windows-x64.exe) · [Linux x64](https://raw.githubusercontent.com/EzRudeus/xvo-cam/24d304a796c808180a7e9d1d3df0d3d5169e8406/xvo-cam-linux-x64) · [SHA256 checksums](https://raw.githubusercontent.com/EzRudeus/xvo-cam/24d304a796c808180a7e9d1d3df0d3d5169e8406/SHA256SUMS)

Portable XVO Cam 1.0 for Windows and Linux x64. The Rust app includes the studio interface and runs on loopback. Launch the executable, keep its console open and use the browser window to pair a phone. Press Ctrl+C when finished. Internet access is required for pairing. This release is unsigned.

Linux users should run chmod +x xvo-cam-linux-x64 before launching. Verify downloads against SHA256SUMS.

Build from source with Node 22.12+, npm and stable Rust. Run `npm ci`, `npm run build:desktop` and `cargo build --release --locked --manifest-path desktop/Cargo.toml`. The executable is in `desktop/target/release`. Pass `--no-open` to skip browser launch.

## Studio controls

Add up to four independent cameras on the hosted site. Pair each phone separately. Each camera has its own output window for OBS, recording and effects. Choose a frame shape before opening its window. Use Fit for the full image and Fill frame to crop. The local pairing server supports one pairing port by default.

On the phone, open Camera controls to choose a browser-exposed lens or allow the paired PC to change quality and supported manual settings. Access is off by default. Stop sharing to end the session. Brief video interruptions trigger automatic recovery while the pairing channel survives. If that channel closes, pair again.

Auto steps down under sustained load and probes higher resolutions after stable delivery. Battery saver requests 480p at 24 fps. Low latency requests a minimal receiver buffer where supported. The graphs show received frame rate, bitrate, frame height and network round-trip time.

Recording uses the viewing browser’s memory and captures the video with effects before rotation, mirroring and framing. Use short clips. Choose Save recording before closing the tab or removing a camera. No audio is included.

Color and lighting adjustments apply to the whole frame. Softening is a spatial blur. Face follow and background effects load MediaPipe models from the site on demand (fetched from Google Storage and checked during the build) and process frames on the viewing device. Green screen replaces the background for chroma keying. Effects target up to 1080p30 and can use significant CPU. The original feed can appear during switches or failures. Do not rely on effects to protect private surroundings.
