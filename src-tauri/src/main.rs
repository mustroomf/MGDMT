//! The shell.
//!
//! There is no application code in this program. It registers one URI scheme,
//! answers every request under it by reading a file from the directory the exe
//! sits in, and shows a window on that scheme's `index.html`. Everything else —
//! the engine, the screens, the packs — is loose on disk, which is what lets the
//! recipient edit a YAML file and press F5.
//!
//! Two things here are frozen, because changing either orphans every character
//! the recipient has made:
//!   * the URI scheme name, `goobable` (it becomes the web origin
//!     `http://goobable.localhost`, and `localStorage` is keyed by origin);
//!   * the tauri `identifier` in `tauri.conf.json`, which decides where the
//!     webview keeps that storage on Windows.

// No console window in a release build. Debug keeps it, because that is where
// the log goes when something is wrong.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod serve;

// The icon reaches Windows by two different routes, and they are rebuilt by two
// different parts of the toolchain:
//
//   icons/icon.ico      → the PE resource Explorer and the taskbar read, compiled
//                         by `tauri_build` from build.rs;
//   icons/128x128.png   → the window's default icon, baked in by
//                         `generate_context!` when THIS crate compiles.
//
// Neither is tracked by rustc: re-running the build script does not recompile
// this file, so replacing the artwork can leave a freshly built exe showing the
// previous mark. These two constants exist only to make rustc depend on the
// files — nothing reads them, and if the compiler ever elides them they have
// still done their job.
#[allow(dead_code)]
const ICONS_COMPILED_IN: (&[u8], &[u8]) = (
    include_bytes!("../icons/icon.ico"),
    include_bytes!("../icons/128x128.png"),
);

use std::path::PathBuf;
use tauri::http::{header, Response, StatusCode};

/// The folder the exe sits in *is* the app.
///
/// Not the working directory: a shortcut's "start in", a double-click from
/// Explorer and a `.\MGDMT.exe` from a terminal all disagree about that,
/// while `current_exe()` is the same in all three.
fn app_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."))
}

fn main() {
    let dir = app_dir();

    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("goobable", move |_app, request, responder| {
            let dir = dir.clone();
            let path = request.uri().path().to_string();

            // One thread per request: reading 60-odd small files off a local disk
            // is microseconds, and doing it off the UI thread means a slow disk
            // cannot freeze the window.
            std::thread::spawn(move || {
                let (status, content_type, body) = serve::respond(&dir, &path);
                let response = Response::builder()
                    .status(StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR))
                    .header(header::CONTENT_TYPE, content_type)
                    // A `git pull` must show up on the next F5. Without this the
                    // webview serves yesterday's `app/screens/*.js` and the report
                    // is "the update did nothing".
                    .header(header::CACHE_CONTROL, "no-store")
                    .body(body)
                    .unwrap_or_else(|_| Response::new(Vec::new()));
                responder.respond(response);
            });
        })
        .run(tauri::generate_context!())
        .expect("the Goobable window could not start");
}
