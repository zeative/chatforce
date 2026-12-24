//! Where your own programs are. An app started from the Dock or a menu doesn't get what your terminal has: macOS gives it
//! /usr/bin and little else, and then Claude Code, Codex and Git from Homebrew or npm aren't there. So your login shell is
//! asked, as T3 Code does it. That can take a while, so the last answer is kept and used when this one is late.

use std::{
    env,
    ffi::{OsStr, OsString},
    fs,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::process::Command;

/// Around what the shell prints for us, because its own start-up files may print too.
const MARK: &str = "__CHATFORCE_ENV__";
/// Taken over when the app itself doesn't have them: where the sign-ins of your programs are, and what they need to get
/// to the internet from your network.
const ALSO: [&str; 26] = [
    "SSH_AUTH_SOCK",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "CLAUDE_CONFIG_DIR",
    "CODEX_HOME",
    "GH_CONFIG_DIR",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "HOMEBREW_PREFIX",
    "HOMEBREW_CELLAR",
    "HOMEBREW_REPOSITORY",
    "PNPM_HOME",
    "JAVA_HOME",
    "ANDROID_HOME",
    "NODE_EXTRA_CA_CERTS",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
];

#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Found {
    path: String,
    vars: Vec<(String, String)>,
}

/// The PATH of your terminal, and what else of it the app is missing.
pub struct UserEnv {
    pub path: OsString,
    pub vars: Vec<(String, String)>,
}

pub async fn find(app: &AppHandle) -> UserEnv {
    let kept = app.path().app_config_dir().map(|dir| dir.join("shell.json")).unwrap_or_default();
    let before = fs::read(&kept).ok().and_then(|b| serde_json::from_slice::<Found>(&b).ok());
    let wait = Duration::from_secs(if before.is_some() { 1 } else { 10 });
    // It goes on by itself when it's late, so the next start knows.
    let asking = tauri::async_runtime::spawn(async move {
        let found = ask().await?;
        let _ = kept.parent().map(fs::create_dir_all);
        let _ = serde_json::to_vec(&found).map(|text| fs::write(&kept, text));
        Some(found)
    });
    let now = tokio::time::timeout(wait, asking).await.ok().and_then(Result::ok).flatten();
    let found = now.or(before).unwrap_or_default();
    let own = cleaned("PATH").unwrap_or_default();
    let mut vars: Vec<_> = found.vars.into_iter().filter(|(name, _)| env::var_os(name).is_none()).collect();
    // Programs fall back to plain ASCII without one of these, and an app on macOS has none.
    let speaks = |name: &str| env::var_os(name).is_some() || vars.iter().any(|(n, _)| n == name);
    if cfg!(target_os = "macos") && !["LANG", "LC_ALL", "LC_CTYPE"].into_iter().any(speaks) {
        vars.push(("LC_CTYPE".into(), "en_US.UTF-8".into()));
    }
    UserEnv { path: joined(&[found.path.as_ref(), registry().as_ref(), &own], &known()), vars }
}

/// One of the app's own variables as it is outside an AppImage.
fn cleaned(name: &str) -> Option<OsString> {
    #[cfg(target_os = "linux")]
    if let Some((_, value)) = crate::appimage::changes().into_iter().find(|(n, _)| n == name) {
        return value;
    }
    env::var_os(name)
}

/// Lists of folders behind each other, each folder once, and at the end the ones that are always worth a look.
fn joined(lists: &[&OsStr], known: &[PathBuf]) -> OsString {
    let mut all: Vec<PathBuf> = Vec::new();
    let more = known.iter().filter(|dir| dir.is_dir()).cloned();
    for dir in lists.iter().flat_map(env::split_paths).chain(more) {
        if !dir.as_os_str().is_empty() && !all.contains(&dir) {
            all.push(dir);
        }
    }
    env::join_paths(all).unwrap_or_default()
}

/// Where the installers of these programs put them.
fn known() -> Vec<PathBuf> {
    let under = |name: &str, dirs: &[&str]| env::var_os(name).map(|at| dirs.iter().map(|d| Path::new(&at).join(d)).collect::<Vec<_>>()).unwrap_or_default();
    if cfg!(windows) {
        [
            under("USERPROFILE", &[".local\\bin", ".bun\\bin", "scoop\\shims"]),
            under("APPDATA", &["npm"]),
            under("LOCALAPPDATA", &["Programs\\nodejs", "Volta\\bin", "pnpm", "Microsoft\\WinGet\\Links"]),
        ]
        .concat()
    } else {
        let brew = if cfg!(target_os = "macos") { "/opt/homebrew/bin" } else { "/home/linuxbrew/.linuxbrew/bin" };
        [vec![brew.into(), "/usr/local/bin".into()], under("HOME", &[".local/bin", ".bun/bin", ".opencode/bin", ".npm-global/bin"])].concat()
    }
}

/// The first shell that answers.
async fn ask() -> Option<Found> {
    for (shell, arguments) in shells() {
        let mut command = Command::new(&shell);
        command.args(arguments).stdin(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
        if let Ok(home) = env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }) {
            command.current_dir(home);
        }
        #[cfg(target_os = "linux")]
        crate::appimage::clean(&mut command);
        #[cfg(windows)]
        command.creation_flags(crate::local::NO_WINDOW);
        // In a session of its own it can't take over the terminal the app was started from, and stops there waiting for it.
        #[cfg(unix)]
        // SAFETY: setsid may be called between fork and exec, and touches nothing of ours.
        unsafe {
            command.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
        let answer = tokio::time::timeout(Duration::from_secs(20), command.output()).await;
        if let Ok(Ok(output)) = answer
            && let Some(found) = read(&String::from_utf8_lossy(&output.stdout))
        {
            return Some(found);
        }
        crate::local::note(&format!("{} didn't say its PATH", shell.to_string_lossy()));
    }
    None
}

#[cfg(windows)]
fn shells() -> Vec<(OsString, Vec<String>)> {
    let print = format!(
        "try {{ [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) }} catch {{}}; Write-Output '{MARK}'; Write-Output \"PATH=$env:Path\"; Write-Output '{MARK}'"
    );
    let run = |shell: &str| (shell.into(), ["-NoLogo", "-NonInteractive", "-Command", &print].map(String::from).to_vec());
    vec![run("pwsh.exe"), run("powershell.exe")]
}

#[cfg(unix)]
fn shells() -> Vec<(OsString, Vec<String>)> {
    // These words mean the same in bash, zsh, fish and the others.
    let print = format!("printf '\\n%s\\n' {MARK}; printenv; printf '\\n%s\\n' {MARK}");
    let mut shells: Vec<OsString> = Vec::new();
    let fallback = if cfg!(target_os = "macos") { "/bin/zsh" } else { "/bin/bash" };
    for shell in [env::var_os("SHELL"), account_shell(), Some(fallback.into())].into_iter().flatten() {
        if Path::new(&shell).is_file() && !shells.contains(&shell) {
            shells.push(shell);
        }
    }
    shells.into_iter().map(|shell| (shell, vec!["-ilc".to_string(), print.clone()])).collect()
}

/// The shell your account is set to. An app doesn't always get SHELL.
#[cfg(unix)]
fn account_shell() -> Option<OsString> {
    use std::{ffi::CStr, os::unix::ffi::OsStringExt};
    // SAFETY: called once at a time (from `ask`), and what it points to is copied before anything else can ask again.
    unsafe {
        let account = libc::getpwuid(libc::getuid());
        if account.is_null() || (*account).pw_shell.is_null() {
            return None;
        }
        Some(OsString::from_vec(CStr::from_ptr((*account).pw_shell).to_bytes().to_vec())).filter(|shell| !shell.is_empty())
    }
}

fn read(printed: &str) -> Option<Found> {
    let ours = printed.split(MARK).nth(1)?;
    let value = |name: &str| ours.lines().find_map(|line| line.strip_prefix(name)?.strip_prefix('=')).map(|v| v.trim_end_matches('\r').to_string());
    let path = value("PATH").filter(|path| !path.is_empty())?;
    let vars = ALSO.iter().filter_map(|name| Some((name.to_string(), value(name).filter(|v| !v.is_empty())?))).collect();
    Some(Found { path, vars })
}

/// What Windows gives a program that is started now. An app that was started by the installer of its own update has the
/// one from before.
#[cfg(windows)]
fn registry() -> OsString {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::System::Registry::{HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW};
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let read = |root: HKEY, key: &str| {
        let mut value = vec![0u16; 32 * 1024];
        let mut bytes = (value.len() * 2) as u32;
        // SAFETY: both names end in a zero, and `bytes` is the size of `value`.
        let went = unsafe { RegGetValueW(root, wide(key).as_ptr(), wide("Path").as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), value.as_mut_ptr().cast(), &mut bytes) };
        let length = if went == 0 { (bytes as usize / 2).saturating_sub(1) } else { 0 };
        OsString::from_wide(&value[..length])
    };
    joined(&[&read(HKEY_LOCAL_MACHINE, "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"), &read(HKEY_CURRENT_USER, "Environment")], &[])
}
#[cfg(not(windows))]
fn registry() -> OsString {
    OsString::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_what_the_shell_prints_for_us_counts() {
        let printed = format!("Welcome!\nPATH=/wrong\n\n{MARK}\nHOME=/home/a\nPATH=/opt/homebrew/bin:/usr/bin\nLANG=de_DE.UTF-8\nSECRET=1\nHTTPS_PROXY=\n\n{MARK}\nbye\n");
        let found = read(&printed).unwrap();
        assert_eq!(found.path, "/opt/homebrew/bin:/usr/bin");
        assert_eq!(found.vars, [("LANG".to_string(), "de_DE.UTF-8".to_string())]);
        assert_eq!(read("PATH=/usr/bin\n"), None);
        assert_eq!(read(&format!("{MARK}\nPATH=\n{MARK}")), None);
        assert_eq!(read(&format!("{MARK}\r\nPATH=C:\\a;C:\\b\r\n{MARK}\r\n")).unwrap().path, "C:\\a;C:\\b");
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_is_there_once_and_the_shell_comes_first() {
        let dirs = [PathBuf::from("/usr"), PathBuf::from("/nowhere/bin")];
        assert_eq!(joined(&["/a/bin:/usr/bin".as_ref(), "".as_ref(), "/usr/bin::/bin".as_ref()], &dirs), "/a/bin:/usr/bin:/bin:/usr");
    }

    #[cfg(unix)]
    #[test]
    fn this_computers_shell_answers() {
        let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        assert!(runtime.block_on(ask()).unwrap().path.contains("/bin"));
    }
}
