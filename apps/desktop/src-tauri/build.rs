fn main() {
    // Track content changes even when restored source files predate Cargo outputs.
    let _ = option_env!("GIT_KHRONOS_BACKEND_INPUT_ID");
    println!("cargo:rerun-if-env-changed=GIT_KHRONOS_BACKEND_INPUT_ID");
    tauri_build::build()
}
