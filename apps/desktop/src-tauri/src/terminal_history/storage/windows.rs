//! User-scoped encrypted output. Pin and checkout hashes bind a record to its
//! original destination. No plaintext temporary file or machine-wide fallback.
use super::{AppError, MAX_BYTES, refused};
use std::fs::{self, File, OpenOptions};
use std::io::ErrorKind;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Component, Path, Prefix};
use windows_sys::Win32::Foundation::LocalFree;
use windows_sys::Win32::Security::Cryptography::{
    CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_SHARE_READ, FILE_SHARE_WRITE,
};

pub(super) fn no_follow(options: &mut OpenOptions) {
    options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
}

pub(super) fn check_file(meta: &fs::Metadata) -> Result<(), AppError> {
    if !meta.is_file()
        || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
        || meta.len() > MAX_BYTES
    {
        return Err(refused());
    }
    Ok(())
}

// Keep directory handles without delete sharing for the full operation.
// Use an exclusive sibling lock so enumeration never sees the lock file.
pub(super) fn lock(
    dir: &Path,
    checkout: &Path,
    create: bool,
) -> Result<Option<Vec<File>>, AppError> {
    if !matches!(dir.components().next(), Some(Component::Prefix(prefix))
        if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
    {
        return Err(refused());
    }
    let checkout = checkout.canonicalize().map_err(|_| refused())?;
    let mut handles = Vec::new();
    for path in dir.ancestors().collect::<Vec<_>>().into_iter().rev() {
        let open = || {
            OpenOptions::new()
                .access_mode(0)
                .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
                .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
                .open(path)
        };
        let handle = match open() {
            Ok(handle) => handle,
            Err(e) if e.kind() == ErrorKind::NotFound => {
                if !create {
                    return Ok(None);
                }
                fs::create_dir(path).map_err(|_| refused())?;
                open().map_err(|_| refused())?
            }
            Err(_) => return Err(refused()),
        };
        let meta = handle.metadata().map_err(|_| refused())?;
        if !meta.is_dir()
            || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
            || path
                .canonicalize()
                .map_err(|_| refused())?
                .as_os_str()
                .eq_ignore_ascii_case(checkout.as_os_str())
        {
            return Err(refused());
        }
        handles.push(handle);
    }
    let lock = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(dir.with_extension("lock"))
        .map_err(|_| refused())?;
    check_file(&lock.metadata().map_err(|_| refused())?)?;
    handles.push(lock);
    Ok(Some(handles))
}

pub(super) fn encrypt(path: &Path, bytes: &[u8]) -> Result<Vec<u8>, AppError> {
    transform(path, bytes, true)
}

pub(super) fn decrypt(path: &Path, bytes: &[u8]) -> Result<Vec<u8>, AppError> {
    transform(path, bytes, false)
}

fn transform(path: &Path, bytes: &[u8], protect: bool) -> Result<Vec<u8>, AppError> {
    use std::ptr::{null, null_mut};
    let scope = path
        .parent()
        .and_then(Path::file_name)
        .and_then(|v| v.to_str())
        .ok_or_else(refused)?;
    let pin = path
        .file_stem()
        .and_then(|v| v.to_str())
        .ok_or_else(refused)?;
    let binding = format!("git-khronos:terminal-history-v1:{scope}:{pin}");
    let blob = |value: &[u8]| CRYPT_INTEGER_BLOB {
        cbData: value.len() as u32,
        pbData: value.as_ptr().cast_mut(),
    };
    let input = blob(bytes);
    let entropy = blob(binding.as_bytes());
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };
    // SAFETY: Both bounded input slices outlive the synchronous call and are
    // input-only. On success DPAPI owns the allocation until LocalFree below.
    #[expect(unsafe_code)]
    unsafe {
        let ok = if protect {
            CryptProtectData(
                &input,
                null(),
                &entropy,
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                &entropy,
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 || output.pbData.is_null() {
            return Err(refused());
        }
        let result = if (1..=MAX_BYTES).contains(&u64::from(output.cbData)) {
            Ok(std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec())
        } else {
            Err(refused())
        };
        LocalFree(output.pbData.cast());
        result
    }
}
