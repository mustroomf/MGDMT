//! Answering HTTP out of a folder.
//!
//! The shell is a window plus a file server: every request the page makes —
//! `index.html`, `app/boot.js?b=b2`, the 63 pack YAMLs — lands here, and the
//! answer is a file read from the directory the exe sits in. That keeps one
//! origin (`http://goobable.localhost`), so module scripts, `fetch` and
//! `localStorage` behave exactly as they do when the same folder is served by
//! `node dev/serve.mjs`.
//!
//! One request is not a file read: `packs/index.json` is generated from the
//! directory on every request. The browser cannot list a folder, and a copy on
//! disk goes stale the moment a pack is dropped beside it — which is exactly
//! what broke the clone-and-double-click path between b73 and b80, when the
//! committed file went away and the exe had nothing to read.
//!
//! Nothing in this file knows about tauri, which is on purpose: it is the part
//! that has to be right, and `cargo test` on it needs no webview, no window, no
//! network.

use std::path::{Component, Path, PathBuf};

/// Resolve a request path to a file under `app_dir`.
///
/// `None` means "this request may not be answered" (a path trying to leave the
/// folder, or one carrying an escape); the caller turns that into a 404.
///
/// Two things are deliberate:
///   * the query and fragment are cut **before** decoding, so `app/boot.js?b=b2`
///     is a file named `boot.js` and not `boot.js?b=b2`;
///   * the path is percent-decoded **once**. Decoding twice is how `%252e%252e`
///     becomes `..` after the check that was supposed to catch it.
pub fn resolve(app_dir: &Path, uri_path: &str) -> Option<PathBuf> {
    let without_query = uri_path.split(['?', '#']).next().unwrap_or("");
    let decoded = percent_decode(without_query)?;

    let mut out = app_dir.to_path_buf();
    for segment in decoded.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        // `..` in any spelling, and anything that could be read as a path rather
        // than a name: a backslash (a separator on the target platform), a NUL,
        // a drive letter's colon.
        if segment == ".." || segment.contains('\\') || segment.contains('\0') || segment.contains(':') {
            return None;
        }
        out.push(segment);
    }

    // Belt as well as braces: if the join ever produced a parent component, the
    // request does not get answered.
    if out.components().any(|part| matches!(part, Component::ParentDir)) {
        return None;
    }
    Some(out)
}

/// One pass of `%XX` decoding. `None` on a malformed escape — a request we
/// cannot read is a request we do not answer.
fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%' {
            let hex = bytes.get(at + 1..at + 3)?;
            let value = u8::from_str_radix(std::str::from_utf8(hex).ok()?, 16).ok()?;
            out.push(value);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// The content type for a file name. Unknown extensions are octets, never a
/// guess: a wrong `text/html` turns a data file into markup.
pub fn mime_for(path: &Path) -> &'static str {
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match extension.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "yaml" | "yml" => "text/yaml; charset=utf-8",
        "txt" | "md" => "text/plain; charset=utf-8",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

/// The generated answer for `packs/index.json`.
///
/// A directory with a `manifest.json` is a pack; hidden directories and files
/// are not. The list is sorted, and the shape matches `dev/packs-index.mjs`
/// byte for byte (`JSON.stringify(_, null, 2)` plus a newline), so the exe, the
/// dev server and the committed file cannot disagree about what a pack list
/// looks like.
pub fn packs_index(app_dir: &Path) -> String {
    let mut ids: Vec<String> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(app_dir.join("packs")) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() || !path.join("manifest.json").is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if name.starts_with('.') {
                continue;
            }
            ids.push(name.to_string());
        }
    }
    ids.sort();

    let mut body = String::from("{\n  \"packs\": [");
    if ids.is_empty() {
        body.push_str("]\n}\n");
        return body;
    }
    body.push('\n');
    for (index, id) in ids.iter().enumerate() {
        body.push_str("    \"");
        body.push_str(&json_escape(id));
        body.push('"');
        if index + 1 < ids.len() {
            body.push(',');
        }
        body.push('\n');
    }
    body.push_str("  ]\n}\n");
    body
}

/// A pack id is a directory name; quote it for JSON without pulling in a crate.
fn json_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

/// Read the file and answer. `(status, content-type, body)`.
///
/// A missing file is a 404 whose body is `not found: <path>`: an empty 200 shows
/// a recipient a blank window with nothing to act on, which is the difference
/// between "one file is broken" and "the tool is broken".
pub fn respond(app_dir: &Path, uri_path: &str) -> (u16, &'static str, Vec<u8>) {
    // The pack list is the one answer that is computed rather than read. A
    // committed copy is still useful to plain static servers (that is what
    // `dev/packs-index.mjs` is for), but the exe cannot rely on it: a fresh clone
    // may not have one, and a stale one would hide a pack that is right there.
    let path_only = uri_path
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim_start_matches('/');
    if path_only == "packs/index.json" {
        return (
            200,
            "application/json; charset=utf-8",
            packs_index(app_dir).into_bytes(),
        );
    }

    // The window cannot work without `index.html`, and the two ways that happens both
    // arrive as `not found: /index.html`, which is the app failing to find *itself* rather
    // than one broken file. Replacing that one 404 with an explanation is the difference
    // between a support conversation and a sentence the person can act on.
    if (path_only.is_empty() || path_only == "index.html") && !app_dir.join("index.html").exists() {
        return no_app_folder(app_dir);
    }

    let not_found = || {
        (
            404,
            "text/plain; charset=utf-8",
            format!("not found: {uri_path}").into_bytes(),
        )
    };

    let Some(file) = resolve(app_dir, uri_path) else {
        return not_found();
    };
    match std::fs::read(&file) {
        Ok(body) => (200, mime_for(&file), body),
        Err(_) => not_found(),
    }
}

/// What the window shows when it cannot find the folder it lives in.
///
/// Three ways to get here, and they look identical from the outside:
///   * the launcher was run **from inside the archive** — Explorer extracts the executable
///     alone into `%Temp%\Temp1_<name>.zip\`, so its sibling folders were never there;
///   * the bundle was **moved away** from `app/`, `packs/` and `index.html`;
///   * macOS is running it from an **App Translocation** shadow, because the download is
///     still quarantined and the shadow has no siblings either.
///
/// The path it looked in separates the first two from the third without anybody having to
/// ask a question, so it is printed. This used to be `not found: /index.html`, which is
/// accurate and useless.
fn no_app_folder(app_dir: &Path) -> (u16, &'static str, Vec<u8>) {
    // Windows and macOS differ only in what the thing is called.
    let launcher = if cfg!(target_os = "macos") { "MGDMT.app" } else { "MGDMT.exe" };
    app_folder_page(app_dir, launcher)
}

/// The page itself, with the launcher named — split out so the tests can check both
/// platforms' wording on whichever one `cargo test` happens to run.
fn app_folder_page(app_dir: &Path, launcher: &str) -> (u16, &'static str, Vec<u8>) {
    let here = app_dir.display().to_string();
    let lower = here.to_lowercase();
    let advice = if lower.contains("apptranslocation") {
        "<p>macOS is running this copy from a temporary location, because the folder was\
         downloaded and has not been approved yet. Quit the app, then run this in Terminal in\
         the folder you unzipped:</p>\
         <p><code>xattr -dr com.apple.quarantine MGDMT.app</code></p>\
         <p>and open it again. It runs from where it sits after that.</p>"
    } else if lower.contains(".zip") {
        "<p><strong>This is running from inside the zip.</strong> Opening the executable\
         straight out of the archive copies <em>only that file</em> to a temporary folder, so the\
         folders the window needs are not beside it.</p>\
         <p>Right-click the download → <strong>Extract All</strong> → then run it from the folder\
         that appears. That folder is the install.</p>"
    } else {
        "<p><strong>It has to stay in the folder it came from</strong> — the one with\
         <code>app/</code>, <code>packs/</code> and <code>index.html</code> in it. This window\
         reads every file it shows from the folder beside the launcher, so a launcher on its own\
         has nothing to display.</p>\
         <p>Put it back, or extract the download again and run it from there.</p>"
    };
    let html = format!(
        "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>Goobable</title>\
         <style>body{{margin:0;padding:56px 24px;background:#35363a;color:#f5f3ee;\
         font:16px/1.65 system-ui,-apple-system,'Segoe UI',sans-serif}}\
         main{{max-width:620px;margin:0 auto}}h1{{font-size:22px;margin:0 0 6px}}\
         p{{color:#c9c6bf;margin:0 0 14px}}strong{{color:#f5f3ee}}\
         code{{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13.5px;color:#f5f3ee;\
         background:#3f4045;border:1px solid #141518;padding:1px 5px}}\
         .box{{border:1px solid #141518;background:#3f4045;padding:12px 14px;margin:0 0 16px}}\
         .path{{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;color:#d9a752;\
         word-break:break-all}}</style></head><body><main>\
         <h1>This window could not find its files</h1>\
         <div class=\"box\"><p style=\"margin:0\">{launcher} looked in:<br>\
         <span class=\"path\">{here}</span></p></div>\
         {advice}\
         <p>If that does not explain it, this prints exactly what is missing:</p>\
         <p><code>MGDMT.app/Contents/MacOS/mgdmt --selftest</code> (macOS) or\
         <code>MGDMT.exe --selftest</code> (Windows)</p>\
         </main></body></html>",
        launcher = launcher,
        here = here,
        advice = advice
    );
    // 200, not 404: this is the page the window is supposed to show, and a webview given a
    // non-200 for the main document may replace it with its own error screen.
    (200, "text/html; charset=utf-8", html.into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_query_and_fragment() {
        let dir = Path::new("/app");
        assert_eq!(resolve(dir, "/app/boot.js?b=b2"), Some(dir.join("app/boot.js")));
        assert_eq!(resolve(dir, "/index.html#/c/x"), Some(dir.join("index.html")));
    }

    #[test]
    fn refuses_to_leave_the_app_directory() {
        let dir = Path::new("/app");
        for bad in ["/../etc/passwd", "/%2e%2e%2fetc/passwd", "/app/../../etc/passwd", "/a%2f..%2fb"] {
            assert_eq!(resolve(dir, bad), None, "{bad} must not resolve");
        }
    }

    #[test]
    fn an_absolute_looking_path_is_still_inside_the_folder() {
        // `/etc/passwd` cannot escape: the leading slash is the URL's, and the
        // join happens under the app directory. It 404s because no such file is
        // in the folder — which is the outcome the client sees either way.
        let dir = Path::new("/app");
        assert_eq!(resolve(dir, "/etc/passwd"), Some(dir.join("etc/passwd")));
        assert_eq!(respond(dir, "/etc/passwd").0, 404);
    }

    #[test]
    fn handles_spaces_and_non_ascii() {
        let dir = Path::new("/app");
        assert_eq!(resolve(dir, "/packs/%E6%B5%8B%E8%AF%95.yaml"), Some(dir.join("packs/测试.yaml")));
        assert_eq!(resolve(dir, "/my%20folder/a.css"), Some(dir.join("my folder/a.css")));
    }

    #[test]
    fn a_double_encoded_escape_stays_a_file_name() {
        // Decoded once, `%252e%252e%252f` is the literal name `%2e%2e%2f`, not
        // `../`. It resolves inside the folder and then 404s.
        let dir = Path::new("/app");
        assert_eq!(resolve(dir, "/%252e%252e%252fetc"), Some(dir.join("%2e%2e%2fetc")));
    }

    #[test]
    fn mime_covers_what_the_app_ships() {
        assert_eq!(mime_for(Path::new("a/b.js")), "text/javascript; charset=utf-8");
        assert_eq!(mime_for(Path::new("a/b.mjs")), "text/javascript; charset=utf-8");
        assert_eq!(mime_for(Path::new("a/b.yaml")), "text/yaml; charset=utf-8");
        assert_eq!(mime_for(Path::new("a/b.css")), "text/css; charset=utf-8");
        assert_eq!(mime_for(Path::new("a/b.png")), "image/png");
        assert_eq!(mime_for(Path::new("a/b.woff2")), "font/woff2");
        assert_eq!(mime_for(Path::new("a/b.bin")), "application/octet-stream");
    }

    #[test]
    fn a_missing_file_is_a_named_404() {
        let (status, ctype, body) = respond(Path::new("/nonexistent-app-dir"), "/packs/missing.yaml");
        assert_eq!(status, 404);
        assert_eq!(ctype, "text/plain; charset=utf-8");
        assert_eq!(String::from_utf8(body).unwrap(), "not found: /packs/missing.yaml");
    }

    #[test]
    fn the_pack_index_is_generated_from_the_directory() {
        let dir = std::env::temp_dir().join(format!("goobable-index-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for pack in ["srd-5.2.1", "2024PHB", ".hidden", "not-a-pack"] {
            std::fs::create_dir_all(dir.join("packs").join(pack)).unwrap();
        }
        std::fs::write(dir.join("packs/srd-5.2.1/manifest.json"), b"{}").unwrap();
        std::fs::write(dir.join("packs/2024PHB/manifest.json"), b"{}").unwrap();
        std::fs::write(dir.join("packs/.hidden/manifest.json"), b"{}").unwrap();
        std::fs::write(dir.join("packs/not-a-pack/readme.txt"), b"x").unwrap();

        let (status, ctype, body) = respond(&dir, "/packs/index.json?b=b80");
        assert_eq!(status, 200);
        assert_eq!(ctype, "application/json; charset=utf-8");
        assert_eq!(
            String::from_utf8(body).unwrap(),
            "{\n  \"packs\": [\n    \"2024PHB\",\n    \"srd-5.2.1\"\n  ]\n}\n"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_committed_index_is_ignored_in_favour_of_the_scan() {
        let dir = std::env::temp_dir().join(format!("goobable-index-stale-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("packs/real")).unwrap();
        std::fs::write(dir.join("packs/real/manifest.json"), b"{}").unwrap();
        std::fs::write(dir.join("packs/index.json"), br#"{"packs":["stale"]}"#).unwrap();

        let (status, _ctype, body) = respond(&dir, "/packs/index.json");
        let body = String::from_utf8(body).unwrap();
        assert_eq!(status, 200);
        assert!(body.contains("\"real\""), "{body}");
        assert!(!body.contains("stale"), "{body}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_empty_folder_answers_an_empty_index() {
        let dir = std::env::temp_dir().join(format!("goobable-index-empty-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let (status, _ctype, body) = respond(&dir, "/packs/index.json");
        assert_eq!(status, 200);
        assert_eq!(String::from_utf8(body).unwrap(), "{\n  \"packs\": []\n}\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_existing_file_is_served_with_its_type() {
        let dir = std::env::temp_dir().join("goobable-serve-test");
        std::fs::create_dir_all(dir.join("packs")).unwrap();
        std::fs::write(dir.join("packs/sample.yaml"), b"name: sample\n").unwrap();

        let (status, ctype, body) = respond(&dir, "/packs/sample.yaml?cache=no");
        assert_eq!(status, 200);
        assert_eq!(ctype, "text/yaml; charset=utf-8");
        assert_eq!(body, b"name: sample\n");
    }

    #[test]
    fn a_malformed_escape_is_not_answered() {
        assert_eq!(resolve(Path::new("/app"), "/packs/%zz.yaml"), None);
        assert_eq!(resolve(Path::new("/app"), "/packs/%e6.yaml"), None);
    }

    #[test]
    fn a_window_that_cannot_find_itself_explains_itself() {
        let (status, ctype, body) = respond(Path::new("/nonexistent-app-dir"), "/index.html");
        // 200, so the webview renders this instead of its own error screen.
        assert_eq!(status, 200);
        assert_eq!(ctype, "text/html; charset=utf-8");
        let text = String::from_utf8(body).unwrap();
        assert!(text.contains("could not find its files"));
        assert!(text.contains("/nonexistent-app-dir"), "the path is the diagnosis");
        assert!(text.contains("stay in the folder it came from"));
    }

    #[test]
    fn running_it_out_of_the_zip_is_named_as_the_cause() {
        // What Explorer does when an executable is opened straight from the archive.
        let temp = Path::new("C:/Users/x/AppData/Local/Temp/Temp1_MGDMT-latest.zip/MGDMT");
        let (status, _ctype, body) = app_folder_page(temp, "MGDMT.exe");
        assert_eq!(status, 200);
        let text = String::from_utf8(body).unwrap();
        assert!(text.contains("running from inside the zip"));
        assert!(text.contains("Extract All"));
        // The moved-bundle paragraph would be the wrong advice: nothing was moved.
        assert!(!text.contains("stay in the folder it came from"));
    }

    #[test]
    fn translocation_is_named_as_the_cause_when_it_is_the_cause() {
        let shadow = Path::new("/private/var/folders/xy/AppTranslocation/ABCD-1234/d");
        let (status, _ctype, body) = respond(shadow, "/");
        assert_eq!(status, 200);
        let text = String::from_utf8(body).unwrap();
        assert!(text.contains("temporary location"));
        assert!(text.contains("xattr -dr com.apple.quarantine"));
        assert!(!text.contains("stay in the folder it came from"));
    }

    #[test]
    fn the_page_names_the_launcher_of_the_platform_it_runs_on() {
        let dir = Path::new("/nonexistent-app-dir");
        let windows = String::from_utf8(app_folder_page(dir, "MGDMT.exe").2).unwrap();
        let macos = String::from_utf8(app_folder_page(dir, "MGDMT.app").2).unwrap();
        assert!(windows.contains("MGDMT.exe looked in"));
        assert!(macos.contains("MGDMT.app looked in"));
        // Neither page should tell the other platform's user what to do.
        assert!(!windows.contains("xattr"));
    }

    #[test]
    fn a_missing_module_is_still_a_plain_404() {
        let (status, ctype, body) = respond(Path::new("/nonexistent-app-dir"), "/app/boot.js");
        assert_eq!(status, 404);
        assert_eq!(ctype, "text/plain; charset=utf-8");
        assert_eq!(String::from_utf8(body).unwrap(), "not found: /app/boot.js");
    }

    #[test]
    fn a_working_folder_serves_the_app_not_the_explanation() {
        let dir = std::env::temp_dir().join("mgdmt-serve-index-ok");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("index.html"), "<p>app</p>").unwrap();
        let (status, ctype, body) = respond(&dir, "/index.html");
        assert_eq!(status, 200);
        assert_eq!(ctype, "text/html; charset=utf-8");
        assert_eq!(String::from_utf8(body).unwrap(), "<p>app</p>");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
