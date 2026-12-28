//! DPAPI in current-user scope. Never fall back to plaintext.
#[cfg(not(windows))]
pub(super) fn transform(_: &[u8], _: &str, _: bool) -> Option<Vec<u8>> {
    None
}

#[cfg(windows)]
pub(super) fn transform(input: &[u8], binding: &str, encrypt: bool) -> Option<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    fn blob(bytes: &[u8]) -> Option<CRYPT_INTEGER_BLOB> {
        Some(CRYPT_INTEGER_BLOB {
            cbData: bytes.len().try_into().ok()?,
            pbData: bytes.as_ptr().cast_mut(),
        })
    }
    let source = blob(input)?;
    let entropy = blob(binding.as_bytes())?;
    let mut output = CRYPT_INTEGER_BLOB::default();
    // SAFETY: the input buffers remain live and are read-only for this call.
    // On success DPAPI returns a buffer owned by us, released with LocalFree.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &source,
                null(),
                &entropy,
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &source,
                null_mut(),
                &entropy,
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 || output.pbData.is_null() {
            return None;
        }
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        Some(bytes)
    }
}
