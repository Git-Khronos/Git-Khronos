fn main() {
    // Let Cargo track package source bytes even across backdated checkout restores.
    // Tracking this at compile time also invalidates a backdated build script.
    let _ = option_env!("GIT_KHRONOS_CORE_INPUT_ID");
    println!("cargo:rerun-if-env-changed=GIT_KHRONOS_CORE_INPUT_ID");
}
