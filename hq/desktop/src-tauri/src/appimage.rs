//! An AppImage brings its own libraries and says so in the environment, which every program it starts inherits. Those of
//! the system then load the wrong ones and may not start at all: the browser for a link, and also the next version of the
//! app after an update, whose first step is the system's shell.

use std::{
    env,
    ffi::{OsStr, OsString},
    path::Path,
    process::{Command, Stdio},
};

/// Set for the AppImage itself, without a path in them that would give them away.
const OWN: [&str; 6] = ["APPDIR", "APPIMAGE", "ARGV0", "OWD", "GDK_BACKEND", "GTK_THEME"];

/// What has to change for the environment to be as it is outside: a new value, or none.
pub fn changes() -> Vec<(OsString, Option<OsString>)> {
    let Some(inside) = env::var_os("APPDIR").filter(|_| env::var_os("APPIMAGE").is_some()) else { return Vec::new() };
    env::vars_os()
        .filter_map(|(name, value)| {
            if OWN.iter().any(|own| name == *own) {
                return Some((name, None));
            }
            let left = without(&value, Path::new(&inside));
            (left.as_ref() != Some(&value)).then_some((name, left))
        })
        .collect()
}

/// A list of paths without those inside the AppImage. A value that names none of those stays as it is.
fn without(value: &OsStr, inside: &Path) -> Option<OsString> {
    if !env::split_paths(value).any(|path| path.starts_with(inside)) {
        return Some(value.to_owned());
    }
    let left = env::split_paths(value).filter(|path| !path.as_os_str().is_empty() && !path.starts_with(inside));
    env::join_paths(left).ok().filter(|left| !left.is_empty())
}

/// Starts a program as if from outside: Chatforce on this computer, and with it your Git, Claude Code and the others.
pub fn clean(command: &mut tokio::process::Command) {
    for (name, value) in changes() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
}

/// Opens a link with the program the system has for it. False when this isn't an AppImage: then nobody is in the way.
pub fn open(url: &str) -> bool {
    let changes = changes();
    if changes.is_empty() {
        return false;
    }
    let mut command = Command::new("xdg-open");
    for (name, value) in changes {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
    match command.arg(url).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() {
        // Somebody has to wait for it, or it stays around as a zombie.
        Ok(mut child) => drop(std::thread::spawn(move || child.wait())),
        Err(e) => eprintln!("xdg-open: {e}"),
    }
    true
}

/// The last thing before the app ends: what it may start after this is its own next version.
pub fn leave() {
    for (name, value) in changes() {
        // SAFETY: the event loop has ended and the windows are closed; nothing here reads the environment any more.
        unsafe {
            match value {
                Some(value) => env::set_var(name, value),
                None => env::remove_var(name),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_paths_inside_go() {
        let inside = Path::new("/tmp/.mount_Chatfo1");
        let left = |value: &str| without(OsStr::new(value), inside).map(|v| v.into_string().unwrap());
        assert_eq!(left("/tmp/.mount_Chatfo1/usr/lib/:/tmp/.mount_Chatfo1/lib64/:"), None);
        assert_eq!(left("/tmp/.mount_Chatfo1/usr/bin/:/usr/local/bin:/usr/bin").as_deref(), Some("/usr/local/bin:/usr/bin"));
        assert_eq!(left("/tmp/.mount_Chatfo1//usr/lib/gtk-3.0"), None);
        assert_eq!(left("unix:path=/run/user/1000/bus").as_deref(), Some("unix:path=/run/user/1000/bus"));
        assert_eq!(left("/usr/share::/tmp/.mount_Chatfo12/x").as_deref(), Some("/usr/share::/tmp/.mount_Chatfo12/x"));
        assert_eq!(left("").as_deref(), Some(""));
    }
}
