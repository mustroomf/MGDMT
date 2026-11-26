fn main() {
    // The icon and the config are compiled *into* the binary — `tauri_build`
    // turns icons/icon.ico into a Windows resource and reads tauri.conf.json for
    // the window. Cargo only re-runs a build script when it was told what to
    // watch, and once a script prints any `rerun-if-changed` cargo stops using
    // its "anything in the package changed" default. Without these lines,
    // replacing the icon gives `cargo build --release` → "Finished" → the exe on
    // disk keeps its old mark, which looks exactly like cargo refusing to work.
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=capabilities");

    tauri_build::build()
}
