//! Existing, ordinary files on fixed NTFS drives only. No fallback to truncation.
use super::*;
use crate::repository_files::{
    locked_windows_parent_if_present, unsafe_windows_component, windows_creation_identity as id,
};
use std::io::{Read, Seek, Write};
use std::os::windows::{
    ffi::OsStrExt,
    fs::{MetadataExt, OpenOptionsExt},
    io::AsRawHandle,
};
use windows_sys::{
    Wdk::Storage::FileSystem::{FILE_EA_INFORMATION, FileEaInformation, NtQueryInformationFile},
    Win32::{Security::*, Storage::FileSystem::*, System::IO::IO_STATUS_BLOCK},
};

fn io<T>(result: std::io::Result<T>) -> Result<T, AppError> {
    result
        .map_err(|_| refused("Windows could not access the file exclusively or complete the save."))
}

pub(super) fn directory_id(path: &Path) -> Result<DirectoryId, AppError> {
    let dir = io(fs::OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path))?;
    let meta = io(dir.metadata())?;
    if !meta.is_dir() || meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(changed());
    }
    id(&dir)
}

#[derive(Clone, PartialEq, Eq)]
pub(super) struct Identity {
    parents: Vec<DirectoryId>,
    file: DirectoryId,
    modified: u64,
    security: Vec<u32>,
}
pub(super) fn read_only_reason(_: &Identity) -> Option<&'static str> {
    None
}

#[expect(
    unsafe_code,
    reason = "query local drive and filesystem type without touching file contents"
)]
fn require_local_ntfs(root: &Path, volume: &fs::File) -> Result<(), AppError> {
    use std::path::{Component, Prefix};
    let unsupported = || refused("Windows saves require a local fixed NTFS drive.");
    let Some(Component::Prefix(prefix)) = root.components().next() else {
        return Err(unsupported());
    };
    let Prefix::VerbatimDisk(letter) = prefix.kind() else {
        return Err(unsupported());
    };
    let drive = [u16::from(letter), 58, 92, 0];
    let mut name = [0u16; 32];
    let null = std::ptr::null_mut();
    const DRIVE_FIXED: u32 = 3;
    // SAFETY: NUL-terminated drive root, live directory handle and bounded
    // output in UTF-16 code units. Unused outputs are optional.
    let supported = unsafe {
        GetDriveTypeW(drive.as_ptr()) == DRIVE_FIXED
            && GetVolumeInformationByHandleW(
                volume.as_raw_handle(),
                std::ptr::null_mut(),
                0,
                null,
                null,
                null,
                name.as_mut_ptr(),
                name.len() as u32,
            ) != 0
    };
    if !supported || !name[..5].iter().copied().eq("NTFS\0".encode_utf16()) {
        return Err(unsupported());
    }
    Ok(())
}

struct Location {
    path: PathBuf,
    parents: Vec<fs::File>,
}
impl Location {
    fn new(root: &Path, file: &str) -> Result<Self, AppError> {
        if file
            .split(['/', '\\'])
            .any(|s| s.is_empty() || unsafe_windows_component(s.as_ref()))
            || io(root.canonicalize())?.as_os_str() != root.as_os_str()
        {
            return Err(changed());
        }
        let relative = Path::new(file);
        let (parent, parents) = locked_windows_parent_if_present(root, relative)?;
        let path = parent
            .ok_or_else(changed)?
            .join(relative.file_name().ok_or_else(changed)?);
        if !path.starts_with(root) {
            return Err(changed());
        }
        require_local_ntfs(root, parents.first().ok_or_else(changed)?)?;
        Ok(Self { path, parents })
    }
    fn capture(&self) -> Result<(Vec<u8>, Identity), AppError> {
        let mut input = io(fs::OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(&self.path))?;
        let security = properties(&input)?;
        if io(self.path.canonicalize())?.as_os_str() != self.path.as_os_str() {
            return Err(changed());
        }
        let identity = Identity {
            parents: self.parents.iter().map(id).collect::<Result<_, _>>()?,
            file: id(&input)?,
            modified: io(input.metadata())?.last_write_time(),
            security,
        };
        Ok((bounded(&mut input)?, identity))
    }
}
fn bounded(input: &mut fs::File) -> Result<Vec<u8>, AppError> {
    let mut bytes = Vec::new();
    io(input
        .take(MAX_WORKING_TEXT_BYTES as u64 + 1)
        .read_to_end(&mut bytes))?;
    if bytes.len() > MAX_WORKING_TEXT_BYTES {
        return Err(refused("The working file exceeds the editor limit."));
    }
    Ok(bytes)
}

#[expect(
    unsafe_code,
    reason = "inspect supported metadata on a synchronous Windows file handle"
)]
fn properties(file: &fs::File) -> Result<Vec<u32>, AppError> {
    let meta = io(file.metadata())?;
    let unsupported = || {
        refused(
            "Only ordinary files with one link, inherited permissions and no extra streams or attributes can be saved.",
        )
    };
    if !meta.is_file()
        || meta.file_attributes() & !(FILE_ATTRIBUTE_NORMAL | FILE_ATTRIBUTE_ARCHIVE) != 0
    {
        return Err(unsupported());
    }
    let h = file.as_raw_handle();
    let mut standard = FILE_STANDARD_INFO::default();
    let mut streams = [0u64; 32];
    let mut ea = FILE_EA_INFORMATION::default();
    let mut status = IO_STATUS_BLOCK::default();
    let mut security = vec![0u32; 16384];
    let mut length = 0;
    // SAFETY: each output is aligned and sized for its class, with byte counts
    // matching the allocated buffers. The synchronous handle outlives every call.
    let ok = unsafe {
        GetFileInformationByHandleEx(
            h,
            FileStandardInfo,
            (&raw mut standard).cast(),
            size_of_val(&standard) as u32,
        ) != 0
            && GetFileInformationByHandleEx(
                h,
                FileStreamInfo,
                streams.as_mut_ptr().cast(),
                size_of_val(&streams) as u32,
            ) != 0
            && NtQueryInformationFile(
                h,
                &mut status,
                (&raw mut ea).cast(),
                size_of_val(&ea) as u32,
                FileEaInformation,
            ) == 0
            && GetKernelObjectSecurity(
                h,
                OWNER_SECURITY_INFORMATION | GROUP_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
                security.as_mut_ptr().cast(),
                size_of_val(security.as_slice()) as u32,
                &mut length,
            ) != 0
    };
    // SAFETY: the initialized, aligned stream buffer covers the fixed header.
    let stream = unsafe { &*streams.as_ptr().cast::<FILE_STREAM_INFO>() };
    if !ok
        || standard.NumberOfLinks != 1
        || standard.DeletePending
        || ea.EaSize != 0
        || stream.NextEntryOffset != 0
        || stream.StreamNameLength != 14
        || length == 0
    {
        return Err(unsupported());
    }
    // SAFETY: seven UTF-16 units following the header fit in the stream buffer.
    let name = unsafe {
        std::slice::from_raw_parts(
            streams
                .as_ptr()
                .cast::<u8>()
                .add(std::mem::offset_of!(FILE_STREAM_INFO, StreamName))
                .cast::<u16>(),
            7,
        )
    };
    if !name.iter().copied().eq("::$DATA".encode_utf16()) {
        return Err(unsupported());
    }
    security.truncate((length as usize).div_ceil(4));
    Ok(security)
}

pub(super) fn read(
    root: &Path,
    file: &str,
    cancellation: &CancellationToken,
) -> Result<(Vec<u8>, Identity), AppError> {
    check_cancel(cancellation)?;
    Location::new(root, file)?.capture()
}

#[expect(
    unsafe_code,
    reason = "rename or discard only the exclusively held prepared file"
)]
fn finish(file: &fs::File, path: Option<&Path>) -> Result<(), AppError> {
    let h = file.as_raw_handle();
    let Some(path) = path else {
        let disposition = FILE_DISPOSITION_INFO { DeleteFile: true };
        // SAFETY: live handle and matching fixed-size disposition record.
        if unsafe {
            SetFileInformationByHandle(
                h,
                FileDispositionInfo,
                (&raw const disposition).cast(),
                size_of_val(&disposition) as u32,
            )
        } == 0
        {
            return Err(refused("Windows could not remove the temporary edit."));
        }
        return Ok(());
    };
    let wide: Vec<_> = path.as_os_str().encode_wide().collect();
    if wide.len() > 32767 {
        return Err(changed());
    }
    let bytes = wide.len() * 2;
    let size = size_of::<FILE_RENAME_INFO>() + bytes;
    let mut buffer = vec![0u64; size.div_ceil(8)];
    let record = buffer.as_mut_ptr().cast::<FILE_RENAME_INFO>();
    // SAFETY: the aligned, zeroed record includes space for the complete
    // UTF-16 path and stays alive through the synchronous rename.
    let result = unsafe {
        (*record).Anonymous.ReplaceIfExists = true;
        (*record).FileNameLength = bytes as u32;
        std::ptr::copy_nonoverlapping(
            wide.as_ptr(),
            (&raw mut (*record).FileName).cast::<u16>(),
            wide.len(),
        );
        SetFileInformationByHandle(h, FileRenameInfo, record.cast(), size as u32)
    };
    if result == 0 {
        return Err(refused("Windows refused the atomic file replacement."));
    }
    Ok(())
}

pub(super) fn replace(
    edit: &WorkingFileEdit,
    bytes: &[u8],
    cancel: &CancellationToken,
) -> Result<(WorkingFileWriteStatus, Option<String>), AppError> {
    let location = Location::new(&edit.root, &edit.file)?;
    let verify = |location: &Location| {
        let (current, identity) = location.capture()?;
        if current != edit.bytes || identity != edit.identity {
            return Err(changed());
        }
        check_cancel(cancel)
    };
    verify(&location)?;
    if bytes == edit.bytes {
        return Ok((WorkingFileWriteStatus::Unchanged, None));
    }
    let mut random = [0u8; 16];
    getrandom::fill(&mut random).map_err(|_| changed())?;
    let name = format!(".git-khronos-edit-{:032x}", u128::from_le_bytes(random));
    let mut prepared = io(fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .access_mode(FILE_GENERIC_READ | FILE_GENERIC_WRITE | DELETE)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(location.path.with_file_name(&name)))?;
    let result = (|| {
        if properties(&prepared)? != edit.identity.security {
            return Err(refused(
                "The original file has different permissions from its replacement.",
            ));
        }
        io(prepared.write_all(bytes))?;
        io(prepared.sync_all())?;
        io(prepared.rewind())?;
        if bounded(&mut prepared)? != bytes || properties(&prepared)? != edit.identity.security {
            return Err(changed());
        }
        edit.verify_context(cancel)?;
        verify(&Location::new(&edit.root, &edit.file)?)?;
        finish(&prepared, Some(&location.path))
    })();
    if let Err(error) = result {
        finish(&prepared, None)
            .map_err(|_| refused(&format!("Check the remaining temporary edit {name}.")))?;
        return Err(error);
    }
    Ok((WorkingFileWriteStatus::Saved, None))
}
