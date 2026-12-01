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
#![cfg_attr(all(not(debug_assertions), target_os = "windows"), windows_subsystem = "windows")]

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

use std::path::{Path, PathBuf};
use tauri::http::{header, Response, StatusCode};

/// The folder the executable sits in *is* the app.
///
/// Not the working directory: a shortcut's "start in", a double-click from
/// Explorer, a double-click in Finder and a `.\MGDMT.exe` from a terminal all
/// disagree about that, while `current_exe()` is the same in all of them.
fn app_dir() -> PathBuf {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    folder_for(&exe_dir)
}

/// Where the app folder is, given where the executable is.
///
/// Windows and Linux are literal: `MGDMT.exe` sits beside `app/`, `packs/` and
/// `index.html`, so its own directory is the answer. macOS is not — the
/// executable lives *inside* the bundle, at `MGDMT.app/Contents/MacOS/MGDMT`,
/// and the folder a person unzipped is three levels above that. Serving from
/// inside the bundle would find no `index.html` and the window would open
/// empty, which is the one failure this whole file has to avoid.
///
/// Deliberately a pure function with no `cfg`: this way the macOS branch is
/// exercised by the tests on whatever machine `cargo test` runs, which for this
/// project is Linux.
fn folder_for(exe_dir: &Path) -> PathBuf {
    if exe_dir.ends_with("Contents/MacOS") {
        if let Some(folder) = exe_dir.ancestors().nth(3) {
            return folder.to_path_buf();
        }
    }
    exe_dir.to_path_buf()
}

/// `MGDMT --selftest` answers one question and exits: can the window find the
/// folder it was unzipped into?
///
/// No webview, no window, no network — the same `app_dir()` the window calls,
/// checked against the same names the page needs. It exists because of macOS:
/// the bundle layout is decided by a packager nobody here can open by hand, so
/// CI runs this *inside* `MGDMT.app` on Apple hardware and a wrong layout fails
/// the build instead of reaching a person as a blank window.
fn selftest() -> ! {
    let dir = app_dir();
    let needed = ["index.html", "app.css", "app", "engine", "packs"];
    let mut missing = 0;
    println!("app folder: {}", dir.display());
    for name in needed {
        let present = dir.join(name).exists();
        if !present {
            missing += 1;
        }
        println!("  [{}] {}", if present { "ok" } else { "MISSING" }, name);
    }
    std::process::exit(if missing == 0 { 0 } else { 1 })
}

fn main() {
    if std::env::args().any(|argument| argument == "--selftest") {
        selftest();
    }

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

#[cfg(test)]
mod tests {
    use super::folder_for;
    use std::path::Path;

    #[test]
    fn a_macos_bundle_climbs_out_to_the_folder_holding_it() {
        assert_eq!(
            folder_for(Path::new("/Users/mustroomf/Goobable/MGDMT.app/Contents/MacOS")),
            Path::new("/Users/mustroomf/Goobable")
        );
    }

    #[test]
    fn the_bundle_itself_is_never_the_served_folder() {
        // The exact failure: serving out of Contents/MacOS finds no index.html and
        // the window opens empty.
        let inside = Path::new("/Applications/MGDMT.app/Contents/MacOS");
        assert!(!folder_for(inside).ends_with("MGDMT.app"));
        assert!(folder_for(inside).join("index.html").starts_with("/Applications"));
    }

    #[test]
    fn a_plain_folder_serves_itself() {
        assert_eq!(
            folder_for(Path::new("/home/x/Goobable")),
            Path::new("/home/x/Goobable")
        );
        assert_eq!(
            folder_for(Path::new(r"C:\Users\x\Goobable")),
            Path::new(r"C:\Users\x\Goobable")
        );
    }
}
