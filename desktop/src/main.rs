use std::{env, process::Command};
use tiny_http::{Header, Method, Request, Response, Server};
include!(concat!(env!("OUT_DIR"), "/assets.rs"));

fn serve(req: Request, host: &str) -> std::io::Result<()> {
    if !req
        .headers()
        .iter()
        .any(|h| h.field.equiv("Host") && h.value.as_str() == host)
    {
        return req.respond(Response::empty(403));
    }
    if !matches!(req.method(), Method::Get | Method::Head) {
        return req.respond(Response::empty(405));
    }
    let path = req.url().split('?').next().unwrap();
    let path = match path {
        "/" | "/privacy" => "/index.html",
        p => p,
    };
    let Some(data) = asset(path) else {
        return req.respond(Response::empty(404));
    };
    let mime = match path.rsplit('.').next().unwrap() {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript",
        "css" => "text/css",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    };
    let mut r = Response::from_data(data);
    for (k, v) in [
        ("Content-Type", mime),
        ("Permissions-Policy", "camera=(), microphone=()"),
        ("X-Content-Type-Options", "nosniff"),
        ("X-Frame-Options", "DENY"),
        ("Cache-Control", "no-store"),
    ] {
        r.add_header(Header::from_bytes(k, v).unwrap());
    }
    req.respond(r)
}
fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let server = Server::http("127.0.0.1:0")?;
    let host = server.server_addr().to_string();
    let url = format!("http://{host}/");
    println!("XVO Cam • {url}\nKeep this window open while sharing. Press Ctrl+C to quit.");
    if !env::args().any(|a| a == "--no-open") {
        #[cfg(target_os = "windows")]
        let mut cmd = {
            let mut c = Command::new("rundll32.exe");
            c.arg("url.dll,FileProtocolHandler");
            c
        };
        #[cfg(target_os = "macos")]
        let mut cmd = Command::new("open");
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        let mut cmd = Command::new("xdg-open");
        if cmd.arg(&url).spawn().is_err() {
            eprintln!("Open the address above in your browser.");
        }
    }
    for req in server.incoming_requests() {
        let _ = serve(req, &host);
    }
    Ok(())
}
