//! Development-only code generation, excluded from distributable binary targets.
use specta_typescript::Typescript;

fn main() {
    let directory = tempfile::tempdir().expect("create IPC export directory");
    let path = directory.path().join("native.ts");
    git_khronos_desktop::ipc_registry()
        // Existing JSON counters use numbers, not strings or JS bigint. The
        // renderer transport rejects unsafe integers before delivering payloads.
        .dangerously_cast_bigints_to_number()
        .export(Typescript::default(), &path)
        .expect("export the native IPC contract");
    let output = std::fs::read_to_string(path).expect("read the native IPC contract");
    print!("{output}");
}
