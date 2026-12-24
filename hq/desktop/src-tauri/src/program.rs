//! What runs on this computer: Chatforce's code, "the program", and the Bun it runs on. They change more often than the
//! app and don't need a new one. The app brings one of each, so the first start needs no network; after that newer
//! programs come from the release that scripts/runtime.mjs makes.
//!
//! They run from ~/.chatforce/runtime: `<build>/` with the code, `bun-<version>/` with Bun. Never from the app itself, so
//! the app can be replaced while they run, an AppImage can go away, and Bun keeps the signature it came with. A build is
//! a number that only ever rises, and the highest that works is the one that runs.

use std::{
    collections::HashMap,
    env, fs,
    io::{self, Cursor, Read, Write},
    path::{Component, Path, PathBuf},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use minisign_verify::{PublicKey, Signature};
use semver::Version;
use serde::Deserialize;
use tauri::{AppHandle, Manager, Url, path::BaseDirectory};

use crate::{address, local::hex};

const BUN: &str = if cfg!(windows) { "bun.exe" } else { "bun" };
/// Far more than either of them needs. A download that goes on forever is stopped here.
const LIMIT: u64 = 300_000_000;

/// The code, and what to run it with.
pub struct Program {
    pub build: u64,
    pub bun: PathBuf,
    pub code: PathBuf,
}

/// runtime.json in every program: which one it is, and what it needs. It is signed along with the code.
#[derive(Deserialize, Clone, Debug)]
struct Info {
    build: u64,
    /// The oldest version of the app that can run it.
    app: Version,
    /// The version of Bun it wants, and for each kind of computer where that comes from.
    bun: String,
    #[serde(default)]
    buns: HashMap<String, Download>,
}

#[derive(Deserialize, Clone, Debug)]
struct Download {
    url: Url,
    sha256: String,
}

/// runtime.json of the release: the newest program there is. Only a pointer: what counts is what was signed.
#[derive(Deserialize, Debug)]
struct Newest {
    build: u64,
    app: Version,
    file: String,
    sha256: String,
    signature: String,
}

type Went<T> = Result<T, String>;

// ---------- the folders ----------

/// The one folder everything is in. An app made for working on it has its own, so it never touches your team.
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

/// Programs and Buns, in their folder.
struct Shelf(PathBuf);

impl Shelf {
    fn of(app: &AppHandle) -> Self {
        Self(root(app).join("runtime"))
    }

    fn code(&self, build: u64) -> PathBuf {
        self.0.join(build.to_string())
    }

    fn bun(&self, version: &str) -> PathBuf {
        self.0.join(format!("bun-{version}"))
    }

    fn info(&self, build: u64) -> Went<Info> {
        read(&self.code(build).join("runtime.json"))
    }

    /// The builds that are there, the newest first.
    fn builds(&self) -> Vec<u64> {
        let mut all: Vec<u64> = names(&self.0).iter().filter_map(|name| name.parse().ok()).filter(|b| self.code(*b).join("runtime.json").is_file()).collect();
        all.sort_unstable_by(|a, b| b.cmp(a));
        all
    }

    /// Builds that didn't get to work here while another one did.
    fn bad(&self) -> Vec<u64> {
        read(&self.0.join("bad.json")).unwrap_or_default()
    }

    /// Fills a folder on the side and moves it to its place when it's complete, so half a program is never run.
    fn put(&self, to: &Path, fill: impl FnOnce(&Path) -> io::Result<()>) -> io::Result<()> {
        private(&self.0)?;
        let work = self.0.join(format!(".{}-{}", to.file_name().unwrap_or_default().to_string_lossy(), std::process::id()));
        let _ = fs::remove_dir_all(&work);
        fs::create_dir(&work)?;
        let done = fill(&work).and_then(|()| {
            let _ = fs::remove_dir_all(to);
            rename(&work, to)
        });
        if done.is_err() {
            let _ = fs::remove_dir_all(&work);
        }
        done
    }

    fn put_code(&self, build: u64, archive: &[u8]) -> Went<()> {
        let to = self.code(build);
        self.put(&to, |work| untar(archive, work)).map_err(|e| no_room(&to, e))
    }

    fn put_bun(&self, version: &str, zip: &[u8]) -> Went<()> {
        let to = self.bun(version);
        self.put(&to, |work| unzip_bun(zip, &work.join(BUN))).map_err(|e| no_room(&to, e))
    }

    /// Keeps the build that runs, the one before it, which is known to work, and newer ones that wait for their turn.
    fn tidy(&self, runs: u64) {
        let builds = self.builds();
        let before = builds.iter().find(|b| **b < runs).copied().unwrap_or(runs);
        let kept: Vec<u64> = builds.into_iter().filter(|b| *b >= before).collect();
        let buns: Vec<String> = kept.iter().filter_map(|b| Some(format!("bun-{}", self.info(*b).ok()?.bun))).collect();
        for name in names(&self.0) {
            let old = name.parse().is_ok_and(|b: u64| !kept.contains(&b));
            if old || name.starts_with('.') || (name.starts_with("bun-") && !buns.contains(&name)) {
                let _ = fs::remove_dir_all(self.0.join(name));
            }
        }
    }
}

fn no_room(to: &Path, e: io::Error) -> String {
    format!("Chatforce can't be unpacked to {}: {e}", to.display())
}
fn names(folder: &Path) -> Vec<String> {
    fs::read_dir(folder).into_iter().flatten().flatten().map(|f| f.file_name().to_string_lossy().into_owned()).collect()
}
fn read<T: serde::de::DeserializeOwned>(file: &Path) -> Went<T> {
    let text = fs::read(file).map_err(|e| format!("{}: {e}", file.display()))?;
    serde_json::from_slice(&text).map_err(|e| format!("{}: {e}", file.display()))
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

// The bytes are written, not cloned from a file: macOS would clone "downloaded from the internet" along with them.
fn write(to: &Path, from: &mut impl Read, mode: u32) -> io::Result<()> {
    let mut out = fs::File::create(to)?;
    io::copy(from, &mut out)?;
    out.flush()?;
    #[cfg(unix)]
    fs::set_permissions(to, std::os::unix::fs::PermissionsExt::from_mode(mode & 0o755))?;
    #[cfg(not(unix))]
    let _ = mode;
    Ok(())
}

fn untar(archive: &[u8], to: &Path) -> io::Result<()> {
    let mut files = tar::Archive::new(flate2::read::GzDecoder::new(archive).take(LIMIT));
    for file in files.entries()? {
        let mut file = file?;
        let name = file.path()?.into_owned();
        if !file.header().entry_type().is_file() || name.components().any(|part| !matches!(part, Component::Normal(_))) {
            return Err(io::Error::other(format!("{} doesn't belong in it", name.display())));
        }
        let path = to.join(&name);
        fs::create_dir_all(path.parent().unwrap_or(to))?;
        let mode = file.header().mode()?;
        write(&path, &mut file, mode)?;
    }
    Ok(())
}

/// Bun as its makers pack it: one program in a folder.
fn unzip_bun(zip: &[u8], to: &Path) -> io::Result<()> {
    let mut zip = zip::ZipArchive::new(Cursor::new(zip)).map_err(io::Error::other)?;
    let name = zip.file_names().flatten().find(|name| name.rsplit('/').next() == Some(BUN)).map(|name| name.into_owned());
    let name = name.ok_or_else(|| io::Error::other("there is no Bun in it"))?;
    write(to, &mut zip.by_name(&name).map_err(io::Error::other)?.take(LIMIT), 0o755)
}

// ---------- the one that came with the app ----------

fn shipped(app: &AppHandle, name: &str) -> Went<PathBuf> {
    app.path().resolve(format!("runtime/{name}"), BaseDirectory::Resource).map_err(|e| e.to_string())
}
fn shipped_info(app: &AppHandle) -> Went<Info> {
    read(&shipped(app, "runtime.json")?).map_err(|_| "This app came without the part that runs on your computer.".into())
}
fn bytes(file: &Path) -> Went<Vec<u8>> {
    fs::read(file).map_err(|e| format!("{}: {e}", file.display()))
}

/// The newest program that is here, ready to run, without those in `not`. The error is about the newest of them.
pub fn choose(app: &AppHandle, not: &[u64]) -> Went<Program> {
    if cfg!(debug_assertions) {
        // The code as it is in the repository, or wherever a test keeps it.
        let code = env::var_os("CHATFORCE_CODE").map(PathBuf::from).unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.."));
        return Ok(Program { build: 0, bun: env::var_os("CHATFORCE_BUN").unwrap_or_else(|| "bun".into()).into(), code });
    }
    let (shelf, own) = (Shelf::of(app), shipped_info(app)?);
    let mut first = None;
    for build in order(shelf.builds(), own.build, &shelf.bad(), not) {
        match ready(app, &shelf, build, &own) {
            Ok(program) => return Ok(program),
            Err(why) => drop(first.get_or_insert(why)),
        }
    }
    Err(first.unwrap_or_else(|| "Chatforce doesn't start on this computer.".into()))
}

/// Which builds to try, in that order. One that is known to be bad comes last: better than none.
fn order(here: Vec<u64>, shipped: u64, bad: &[u64], not: &[u64]) -> Vec<u64> {
    let mut all = here;
    all.push(shipped);
    all.retain(|build| !not.contains(build));
    all.sort_unstable_by_key(|build| (bad.contains(build), std::cmp::Reverse(*build)));
    all.dedup();
    all
}

fn ready(app: &AppHandle, shelf: &Shelf, build: u64, own: &Info) -> Went<Program> {
    if shelf.info(build).is_err() {
        shelf.put_code(build, &bytes(&shipped(app, "runtime.tar.gz")?)?)?;
    }
    let info = shelf.info(build)?;
    let bun = shelf.bun(&info.bun).join(BUN);
    if !bun.is_file() {
        if info.bun != own.bun {
            return Err(format!("Bun {} isn't here.", info.bun));
        }
        shelf.put_bun(&own.bun, &bytes(&shipped(app, "bun.zip")?)?)?;
    }
    Ok(Program { build, bun, code: shelf.code(build) })
}

/// Throws a build away that didn't say a word: maybe its files are damaged. If the app has it, it is unpacked again.
pub fn forget(app: &AppHandle, build: u64) {
    if cfg!(debug_assertions) {
        return;
    }
    let shelf = Shelf::of(app);
    if let Ok(info) = shelf.info(build)
        && shipped_info(app).is_ok_and(|own| own.bun == info.bun)
    {
        let _ = fs::remove_dir_all(shelf.bun(&info.bun));
    }
    let _ = fs::remove_dir_all(shelf.code(build));
}

/// This build works, and those didn't. Only now is it sure that it was them and not this computer.
pub fn works(app: &AppHandle, build: u64, bad: &[u64]) {
    if cfg!(debug_assertions) {
        return;
    }
    let shelf = Shelf::of(app);
    if !bad.is_empty() {
        let mut all = shelf.bad();
        all.extend(bad);
        all.retain(|b| *b > build); // older ones are never tried again
        let _ = serde_json::to_vec(&all).map(|text| fs::write(shelf.0.join("bad.json"), text));
    }
    shelf.tidy(build);
}

/// Whether there is another one to try when these don't work.
pub fn others(app: &AppHandle, not: &[u64]) -> bool {
    !cfg!(debug_assertions) && shipped_info(app).is_ok_and(|own| !order(Shelf::of(app).builds(), own.build, &[], not).is_empty())
}

/// A build that is newer than the one that runs and waits to take over.
pub fn waits(app: &AppHandle, runs: u64) -> Option<u64> {
    let shelf = Shelf::of(app);
    let bad = shelf.bad();
    shelf.builds().into_iter().find(|build| *build > runs && !bad.contains(build))
}

// ---------- newer ones ----------

/// Looks for a newer program and gets it ready to run. True when there is one now.
pub async fn fetch(app: &AppHandle) -> Went<bool> {
    let config = &app.config().plugins.0;
    let text = |plugin: &str, name: &str| config.get(plugin).and_then(|c| c.get(name)).and_then(|v| v.as_str()).map(String::from).ok_or(format!("There is no {name} in tauri.conf.json."));
    let at: Url = text("runtime", "endpoint")?.parse().map_err(|e| format!("{e}"))?;
    let key = text("updater", "pubkey")?;

    let client = address::client().build().map_err(|e| e.to_string())?;
    let reply = client.get(at.clone()).send().await.and_then(|r| r.error_for_status()).map_err(|e| e.to_string())?;
    let newest: Newest = reply.json().await.map_err(|e| e.to_string())?;
    let (shelf, own) = (Shelf::of(app), shipped_info(app)?);
    let here = shelf.builds().first().copied().unwrap_or(0).max(own.build);
    // One that wants a newer app waits for that: it comes with the app's own update.
    if newest.build <= here || newest.app > app.package_info().version {
        return Ok(false);
    }
    let file = at.join(&newest.file).map_err(|e| e.to_string())?;
    let archive = download(&client, file, &newest.sha256).await?;
    signed(&archive, &newest.signature, &key)?;
    let info = info_in(&archive)?;
    // The pointer isn't signed. It must not be able to pass an old program off as a new one.
    if info.build != newest.build || info.app > app.package_info().version {
        return Err(format!("Build {} isn't what it says it is.", newest.build));
    }
    if info.bun != own.bun && !shelf.bun(&info.bun).join(BUN).is_file() {
        let target = target();
        let bun = info.buns.get(&target).ok_or(format!("There is no Bun for {target} in build {}.", info.build))?;
        let zip = download(&client, bun.url.clone(), &bun.sha256).await?;
        let version = info.bun.clone();
        let shelf = Shelf::of(app);
        tauri::async_runtime::spawn_blocking(move || shelf.put_bun(&version, &zip)).await.map_err(|e| e.to_string())??;
    }
    tauri::async_runtime::spawn_blocking(move || shelf.put_code(info.build, &archive)).await.map_err(|e| e.to_string())??;
    Ok(true)
}

/// The names of the kinds of computer in ../../program.json.
fn target() -> String {
    let system = if cfg!(target_os = "macos") {
        "apple-darwin"
    } else if cfg!(windows) {
        "pc-windows-msvc"
    } else {
        "unknown-linux-gnu"
    };
    format!("{}-{system}", env::consts::ARCH)
}

async fn download(client: &reqwest::Client, at: Url, sha256: &str) -> Went<Vec<u8>> {
    let mut reply = client.get(at.clone()).timeout(std::time::Duration::from_secs(30 * 60)).send().await.and_then(|r| r.error_for_status()).map_err(|e| e.to_string())?;
    let mut got = Vec::new();
    while let Some(chunk) = reply.chunk().await.map_err(|e| e.to_string())? {
        got.extend_from_slice(&chunk);
        if got.len() as u64 > LIMIT {
            return Err(format!("{at} is too big."));
        }
    }
    if hex(ring::digest::digest(&ring::digest::SHA256, &got).as_ref()) != sha256.to_ascii_lowercase() {
        return Err(format!("{at} isn't the file it should be."));
    }
    Ok(got)
}

/// Signed with the same key as the app's updates (the public half is in tauri.conf.json).
fn signed(data: &[u8], signature: &str, key: &str) -> Went<()> {
    let plain = |text: &str| STANDARD.decode(text.trim()).ok().and_then(|b| String::from_utf8(b).ok()).ok_or("It isn't signed.".to_string());
    let key = PublicKey::decode(&plain(key)?).map_err(|e| e.to_string())?;
    let signature = Signature::decode(&plain(signature)?).map_err(|e| e.to_string())?;
    key.verify(data, &signature, true).map_err(|e| e.to_string())
}

fn info_in(archive: &[u8]) -> Went<Info> {
    let mut files = tar::Archive::new(flate2::read::GzDecoder::new(archive).take(LIMIT));
    let files = files.entries().map_err(|e| e.to_string())?;
    for file in files {
        let file = file.map_err(|e| e.to_string())?;
        if file.path().is_ok_and(|name| name == Path::new("runtime.json")) {
            return serde_json::from_reader(file.take(1_000_000)).map_err(|e| e.to_string());
        }
    }
    Err("There is no runtime.json in it.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn archive(files: &[(&str, &str, u32)]) -> Vec<u8> {
        let mut tar = tar::Builder::new(flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast()));
        for (name, text, mode) in files {
            let mut head = tar::Header::new_ustar();
            head.set_size(text.len() as u64);
            head.set_mode(*mode);
            head.as_ustar_mut().unwrap().name[..name.len()].copy_from_slice(name.as_bytes());
            head.set_cksum();
            tar.append(&head, text.as_bytes()).unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap()
    }
    fn info(build: u64, bun: &str) -> String {
        format!(r#"{{"build":{build},"app":"1.0.1","bun":"{bun}"}}"#)
    }
    struct Temp(Shelf);
    impl Temp {
        fn new(name: &str) -> Self {
            let folder = env::temp_dir().join(format!("chatforce-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&folder);
            Self(Shelf(folder.join("home/runtime")))
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(self.0.0.join("../.."));
        }
    }

    #[test]
    fn it_is_unpacked_whole_or_not_at_all() {
        let temp = Temp::new("whole");
        let shelf = &temp.0;
        shelf.put_code(7, &archive(&[("runtime.json", &info(7, "1.4.5"), 0o644), ("workspace/bin/x.sh", "#!", 0o755)])).unwrap();
        assert_eq!(shelf.builds(), [7]);
        assert_eq!(shelf.info(7).unwrap().bun, "1.4.5");
        #[cfg(unix)]
        {
            let mode = |path: &Path| std::os::unix::fs::PermissionsExt::mode(&fs::metadata(path).unwrap().permissions()) & 0o777;
            assert_eq!((mode(&shelf.code(7).join("workspace/bin/x.sh")), mode(&shelf.code(7).join("runtime.json"))), (0o755, 0o644));
            assert_eq!(mode(&shelf.0), 0o700);
        }
        // Out of the folder, and cut off in the middle: nothing is left of either.
        assert!(shelf.put_code(8, &archive(&[("runtime.json", &info(8, "1.4.5"), 0o644), ("../../evil", "1", 0o644)])).is_err());
        let half = archive(&[("runtime.json", &info(8, "1.4.5"), 0o644), ("a", &"x".repeat(100_000), 0o644)]);
        assert!(shelf.put_code(8, &half[..half.len() / 2]).is_err());
        assert_eq!(names(&shelf.0), ["7"]);
        assert!(!shelf.0.join("../evil").exists());
    }

    #[test]
    fn the_highest_that_works_runs() {
        assert_eq!(order(vec![12, 9], 10, &[], &[]), [12, 10, 9]);
        assert_eq!(order(vec![12], 12, &[], &[]), [12]);
        // One that failed just now is out, one that failed before is the last resort.
        assert_eq!(order(vec![12, 10], 10, &[], &[12]), [10]);
        assert_eq!(order(vec![12, 11, 10], 10, &[12], &[]), [11, 10, 12]);
        assert_eq!(order(vec![], 10, &[10], &[]), [10]);
        assert_eq!(order(vec![], 10, &[], &[10]), [0u64; 0]);
    }

    #[test]
    fn the_one_before_is_kept() {
        let temp = Temp::new("tidy");
        let shelf = &temp.0;
        for (build, bun) in [(5, "1.4.3"), (7, "1.4.4"), (9, "1.4.5"), (11, "1.5.0")] {
            shelf.put_code(build, &archive(&[("runtime.json", &info(build, bun), 0o644)])).unwrap();
            fs::create_dir(shelf.bun(bun)).unwrap();
        }
        fs::create_dir(shelf.0.join(".13-99")).unwrap();
        shelf.tidy(9);
        let mut left = names(&shelf.0);
        left.sort();
        assert_eq!(left, ["11", "7", "9", "bun-1.4.4", "bun-1.4.5", "bun-1.5.0"]);
    }

    /// Made with `tauri signer`, as scripts/runtime.mjs does it, with a key that was thrown away.
    #[test]
    fn only_what_was_signed_with_the_key_is_taken() {
        let (key, signature) = ("dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEY3MDBDRTM2MzNEOEY4MzgKUldRNCtOZ3pOczRBOXh4YjJBVVQzQmRRc3VTOWF1Y0ZFMW04UUxUTW5xNE8zRnd0K0lwaXE4RjkK", "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRNCtOZ3pOczRBOTBwaEMvekM2aDcweXNheThDeExKRGtCZmhKeGdTdmg2V0lva0VSOUFLMEJqWnp4RGtPMi9hQUdXMkdacE5mbWRmMHR0L1k2cjBxMEZUUCtFVW9zRUFzPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MDkzOTE2CWZpbGU6c2lnLnR4dApLSnUwamQ1UGgvSGhtWEs5czhNU2dDSm9MeVZiVnNxRXRPRG4zeUN1R1FWRGhHazZMVmZpQ2JwYnJOOU5mcHhkbnNXTnhQRm9ZTE55NThzR0VUWWtBdz09Cg==");
        assert_eq!(signed(b"chatforce", signature, key), Ok(()));
        assert!(signed(b"chatforcE", signature, key).is_err());
        assert!(signed(b"chatforce", "", key).is_err());
        let other = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IERBOUU3MjMxN0ZBQjM2MDEKUldRQk5xdC9NWEtlMnBUakZFYVA5UzZxK0x6Z1FTd093N2FFRnVNbU04ZnU4ZkRuVWZzRzBkVWEK";
        assert!(signed(b"chatforce", signature, other).is_err());
    }

    #[test]
    fn what_a_program_says_about_itself() {
        let info = info_in(&archive(&[("runtime.json", r#"{"build":3,"app":"1.0.13","bun":"1.5.0","buns":{"x86_64-pc-windows-msvc":{"url":"https://example.com/bun.zip","sha256":"aa"}}}"#, 0o644)])).unwrap();
        assert_eq!((info.build, info.bun.as_str(), info.buns.len()), (3, "1.5.0", 1));
        assert!(info_in(&archive(&[("other", "{}", 0o644)])).is_err());
    }
}
