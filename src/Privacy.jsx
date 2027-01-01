import React, { useEffect, useRef } from "react";
import { ShieldCheck } from "lucide-react";
import "./privacy.css";

function Policy() {
  return (
    <article className="policy">
      <small>XVO CAM / TRUST &amp; SAFETY</small>
      <h1>Terms &amp; Privacy</h1>
      <p className="summary">
        No app to install. No automatic media downloads. Your phone streams
        video directly to the paired browser. XVO Cam doesn’t upload your
        video, photos or recordings to its servers.
      </p>
      <h2 id="privacy"><ShieldCheck /> Privacy policy</h2>
      <h3>What stays on your devices?</h3>
      <p>
        Your phone shares video after you choose Share camera and allow camera
        access. XVO Cam doesn’t request microphone or location access. Photos
        are sent to the viewer only when you choose Take &amp; send photo.
        Video effects and face tracking run in the viewing browser.
      </p>
      <h3>Who can save a copy?</h3>
      <p>
        The viewer can record or share the feed. XVO Cam holds recordings and
        received photos in browser memory until you dismiss them or close the
        page. Choose Save to keep a file on the viewing device. Disconnecting
        doesn’t delete saved files or copies made by other apps. To delete a
        saved file, remove it from your device and any synced storage.
      </p>
      <h3>What goes online?</h3>
      <p>
        Your browser loads and may cache website files, including models for
        optional effects. Vercel hosts the site. PeerJS helps pair devices and
        Cloudflare STUN helps them find a network path. These services may
        process IP addresses, connection identifiers and request times.
        Paired devices may also see each other’s network addresses. WebRTC
        encrypts the media in transit.
      </p>
      <h3>How can I protect my camera?</h3>
      <p>
        Keep the QR code private. Check that the numbers match on both devices
        before approving. PC camera controls are off by default. You can turn
        them off again under Camera controls on the phone. Tap Stop sharing to
        end the stream and use your browser’s site settings to revoke camera
        permission. Background effects can fail or briefly show the original
        scene.
      </p>
      <h2 id="terms">Terms of service</h2>
      <p>
        Only pair devices you’re authorized to use. Get permission from people
        on camera before streaming, recording or sharing their images. Follow
        applicable laws and respect other people’s privacy.
      </p>
      <p>
        Don’t use XVO Cam for covert surveillance, to access someone else’s
        session or to interfere with the service. You’re responsible for the
        recordings you make and where you share them.
      </p>
      <p>
        Video quality and availability depend on your devices, browser and
        network. Keep a separate copy of anything you need. XVO Cam can’t
        recover unsaved recordings. If you share output with another service,
        its own terms and privacy policy apply.
      </p>
    </article>
  );
}

export function PrivacyPage() {
  useEffect(() => {
    document.title = "Terms & Privacy · XVO Cam";
    if (["#privacy", "#terms"].includes(location.hash))
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <main className="privacyPage">
      <a href="/">← Camera studio</a>
      <nav aria-label="On this page">
        <a href="#privacy">Privacy policy</a>
        <a href="#terms">Terms of service</a>
      </nav>
      <Policy />
      <a href="#top">Back to top ↑</a>
    </main>
  );
}

export function PhonePrivacy() {
  const ref = useRef(null);
  return (
    <div className="phonePrivacy">
      <small>No app install or automatic media downloads.</small>
      <button aria-haspopup="dialog" onClick={() => ref.current.showModal()}>Terms &amp; Privacy</button>
      <dialog ref={ref} aria-label="Terms and privacy">
        <button onClick={() => ref.current.close()}>Close</button>
        <Policy />
      </dialog>
    </div>
  );
}
