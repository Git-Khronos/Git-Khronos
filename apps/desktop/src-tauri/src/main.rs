fn main() {
    #[cfg(target_os = "linux")]
    if let Some(code) = git_khronos_desktop::update_authorization_terminal_entry() {
        std::process::exit(code);
    }
    if let Some(code) = git_khronos_git_core::authentication::helper_entry() {
        std::process::exit(code);
    }
    #[cfg(target_os = "linux")]
    if git_khronos_desktop::should_disable_wsl_compositing() {
        // SAFETY: on the UI path the helper checks above only read arguments and
        // environment. GTK, WebKit and application threads have not started.
        #[expect(unsafe_code)]
        unsafe {
            std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
        }
    }
    git_khronos_desktop::run_with_context(
        || tauri::generate_context!(),
        option_env!("GIT_KHRONOS_UPDATER_PUBLIC_KEY").unwrap_or(""),
        option_env!("GIT_KHRONOS_BUILD_INPUT_ID"),
    );
}
