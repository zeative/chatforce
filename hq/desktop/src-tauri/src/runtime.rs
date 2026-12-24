//! What runs on this computer: Bun and Chatforce's code. They come inside the app as one archive (scripts/bundle.mjs) and
//! run from ~/.chatforce/runtime/<build>/. Never from the app itself, so an update can replace the app while they run, an
//! AppImage can go away, and Bun keeps the signature it came with.

use std::{
    env, fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

use serde::Deserialize;
use tauri::{AppHandle, Manager, path::BaseDirectory};

pub struct Runtime {
    pub bun: PathBuf,
    pub code: PathBuf,
}

#[derive(Deserialize)]
struct Info {
    build: String,
}

/// The one folder everything is in. A version made for working on the app has its own, so it never touches your team.
pub fn root(app: &AppHandle) -> PathBuf {
    let own = if cfg!(debug_assertions) { ".chatforce-dev" } else { ".chatforce" };
    env::var_os("CF_HOME").filter(|v| !v.is_empty()).map(PathBuf::from).unwrap_or_else(|| app.path().home_dir().unwrap_or_default().join(own))
}

/// A folder only you can look into. On Windows your own profile is that already.
pub fn private(folder: &Path) -> io::Result<()> {
    let mut make = fs::DirBuilder::new();
    make.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut make, 0o700);
    make.create(folder)
}

/// The root, for this user only. Also when it was there before and open to others, unless it is a folder you chose.
pub fn own(app: &AppHandle) -> io::Result<PathBuf> {
    let root = root(app);
    private(&root)?;
    #[cfg(unix)]
    if env::var_os("CF_HOME").is_none_or(|v| v.is_empty()) {
        fs::set_permissions(&root, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
    }
    Ok(root)
}

/// Where the program is, unpacked first when this build of it isn't there yet.
pub fn ready(app: &AppHandle) -> Result<Runtime, String> {
    if cfg!(debug_assertions) {
        // The code as it is in the repository, or wherever a test keeps it.
        let code = env::var_os("CHATFORCE_CODE").map(PathBuf::from).unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.."));
        return Ok(Runtime { bun: env::var_os("CHATFORCE_BUN").unwrap_or_else(|| "bun".into()).into(), code });
    }
    let folder = build(app)?;
    let bun = folder.join(if cfg!(windows) { "bun.exe" } else { "bun" });
    if !bun.is_file() {
        let archive = shipped(app, "runtime.tar.zst")?;
        unpack(&archive, &folder).map_err(|e| format!("Chatforce can't be unpacked to {}: {e}", folder.display()))?;
    }
    Ok(Runtime { bun, code: folder })
}

fn shipped(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    app.path().resolve(format!("runtime/{name}"), BaseDirectory::Resource).map_err(|e| e.to_string())
}

fn build(app: &AppHandle) -> Result<PathBuf, String> {
    let info = fs::read(shipped(app, "runtime.json")?).map_err(|_| "This app came without the part that runs on your computer.")?;
    let info: Info = serde_json::from_slice(&info).map_err(|e| e.to_string())?;
    Ok(root(app).join("runtime").join(info.build))
}

/// Unpacks next to where it belongs and moves it there when it's complete, so half a program is never run.
fn unpack(archive: &Path, to: &Path) -> io::Result<()> {
    let parent = to.parent().expect("a folder in runtime/");
    private(parent)?;
    let work = parent.join(format!(".{}-{}", to.file_name().unwrap_or_default().to_string_lossy(), std::process::id()));
    let _ = fs::remove_dir_all(&work);
    fs::create_dir(&work)?;
    let done = write(archive, &work).and_then(|()| {
        let _ = fs::remove_dir_all(to); // one without a Bun in it
        rename(&work, to)
    });
    if done.is_err() {
        let _ = fs::remove_dir_all(&work);
    }
    done
}

fn write(archive: &Path, to: &Path) -> io::Result<()> {
    let mut files = tar::Archive::new(zstd::Decoder::new(fs::File::open(archive)?)?);
    for file in files.entries()? {
        let mut file = file?;
        let name = file.path()?.into_owned();
        // The bytes are written, not cloned: macOS would clone "downloaded from the internet" along with them.
        let path = to.join(&name);
        if name.components().any(|part| !matches!(part, std::path::Component::Normal(_))) {
            return Err(io::Error::other("a name that leads out of the folder"));
        }
        fs::create_dir_all(path.parent().unwrap_or(to))?;
        let mut out = fs::File::create(&path)?;
        io::copy(&mut file, &mut out)?;
        out.flush()?;
        #[cfg(unix)]
        fs::set_permissions(&path, std::os::unix::fs::PermissionsExt::from_mode(file.header().mode()? & 0o755))?;
    }
    Ok(())
}

/// Windows doesn't let go of a new program while it is being scanned.
fn rename(from: &Path, to: &Path) -> io::Result<()> {
    let mut tries = 0;
    loop {
        match fs::rename(from, to) {
            Err(_) if cfg!(windows) && tries < 50 => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(200));
            }
            done => return done,
        }
    }
}

/// Throws this build away, for when it turned out not to run. The next start unpacks it again.
pub fn forget(app: &AppHandle) {
    if !cfg!(debug_assertions)
        && let Ok(folder) = build(app)
    {
        let _ = fs::remove_dir_all(folder);
    }
}

/// Removes the builds of earlier versions. Only once this one runs: then none of theirs does any more.
pub fn tidy(app: &AppHandle) {
    let Ok(keep) = build(app) else { return };
    if cfg!(debug_assertions) || !keep.is_dir() {
        return;
    }
    for old in fs::read_dir(root(app).join("runtime")).into_iter().flatten().flatten() {
        if old.path() != keep {
            let _ = fs::remove_dir_all(old.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn archive(at: &Path, files: &[(&str, &str, u32)]) {
        let mut tar = tar::Builder::new(zstd::Encoder::new(fs::File::create(at).unwrap(), 1).unwrap());
        for (name, text, mode) in files {
            let mut head = tar::Header::new_ustar();
            head.set_size(text.len() as u64);
            head.set_mode(*mode);
            head.as_ustar_mut().unwrap().name[..name.len()].copy_from_slice(name.as_bytes());
            head.set_cksum();
            tar.append(&head, text.as_bytes()).unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap();
    }

    #[test]
    fn it_is_unpacked_whole_or_not_at_all() {
        let root = env::temp_dir().join(format!("chatforce-runtime-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let (good, to) = (root.join("good"), root.join("home/runtime/abc"));
        archive(&good, &[("bun", "#!", 0o755), ("hq/public/app.js", "1", 0o644)]);
        unpack(&good, &to).unwrap();
        assert_eq!(fs::read_to_string(to.join("hq/public/app.js")).unwrap(), "1");
        #[cfg(unix)]
        {
            let mode = |path: &Path| std::os::unix::fs::PermissionsExt::mode(&fs::metadata(path).unwrap().permissions()) & 0o777;
            assert_eq!((mode(&to.join("bun")), mode(&to.join("hq/public/app.js"))), (0o755, 0o644));
            assert_eq!(mode(&root.join("home")), 0o700);
        }
        // Out of the folder, and cut off in the middle: nothing is left of either.
        let (bad, bad_to) = (root.join("bad"), root.join("home/runtime/def"));
        archive(&bad, &[("bun", "#!", 0o755), ("../../evil", "1", 0o644)]);
        assert!(unpack(&bad, &bad_to).is_err());
        let half = fs::read(&good).unwrap();
        fs::write(&bad, &half[..half.len() / 2]).unwrap();
        assert!(unpack(&bad, &bad_to).is_err());
        assert_eq!(fs::read_dir(root.join("home/runtime")).unwrap().count(), 1);
        assert!(!root.join("home/evil").exists());
        fs::remove_dir_all(root).unwrap();
    }
}
