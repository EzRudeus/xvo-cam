# XVO Cam

[Open XVO Cam](https://xvo-cam.vercel.app/) on your computer, click Pair phone and scan the QR code. Match the numbers on both devices, approve the phone, then tap Share camera. Keep the phone page visible.

Use Open output for a video-only window. Share that window in Discord or Meet. For apps that need a webcam, capture the window in OBS Studio and start [OBS Virtual Camera](https://obsproject.com/kb/virtual-camera-guide). Use your computer mic for audio.

## Privacy and connection

Camera video travels directly between browsers over WebRTC. The hosted version uses PeerJS Cloud for signaling and Cloudflare STUN for connection discovery. They can see connection metadata. There is no recording, tracking model or media relay. Keep the QR code private. It expires in five minutes.

Use the same private Wi-Fi. Guest networks, strict firewalls and client isolation may block video. Actual resolution depends on the phone and network. Keep the output window visible during capture.

## Local setup

Use Node 22.12+ and run npm ci, npm run build and npm start. Open http://127.0.0.1:4182. The local bridge uses HTTPS on port 4443. Supply trusted PEM files via XVO_CERT and XVO_KEY for the computer's LAN address. Android USB mode uses Chrome port forwarding from localhost:4443 to the same computer port. The hosted site needs no local certificate.

npm test checks the production QR flow in Chrome with a simulated camera. It also checks output framing, camera switching, pause and disconnect.
