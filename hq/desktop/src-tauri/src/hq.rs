//! Where your server is: what people type turned into an address that answers, and what its page may ask of the app.

use std::{
    collections::HashSet,
    fs,
    net::{Ipv4Addr, Ipv6Addr},
    path::PathBuf,
    sync::Mutex,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, ipc::CapabilityBuilder, utils::url::UrlPattern};
use url::{Host, Url};

/// Kept between starts, in the app's config folder.
#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    pub hq: Option<Url>,
    /// The update that was last installed while starting. The same one is not tried twice in a row: if it didn't take,
    /// the app would restart forever.
    pub tried: Option<String>,
}

#[derive(Default)]
pub struct Hq {
    saved: Mutex<Saved>,
    granted: Mutex<HashSet<String>>,
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("hq.json"))
}

impl Hq {
    pub fn load(app: &AppHandle) -> Self {
        let saved = file(app)
            .and_then(|f| fs::read(f).ok())
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        Self { saved: Mutex::new(saved), granted: Mutex::default() }
    }

    pub fn saved(&self) -> Saved {
        self.saved.lock().unwrap().clone()
    }

    pub fn save(&self, app: &AppHandle, change: impl FnOnce(&mut Saved)) {
        let mut saved = self.saved.lock().unwrap();
        change(&mut saved);
        if let (Some(f), Ok(text)) = (file(app), serde_json::to_vec_pretty(&*saved)) {
            let _ = f.parent().map(fs::create_dir_all);
            let _ = fs::write(f, text);
        }
    }

    /// Whether a page belongs to the server the app is connected to.
    pub fn owns(&self, page: &Url) -> bool {
        self.saved.lock().unwrap().hq.as_ref().is_some_and(|hq| hq.origin() == page.origin())
    }

    /// Lets the pages of this one address use what `ui/shell.js` offers, and nothing else of the app.
    pub fn grant(&self, app: &AppHandle, hq: &Url) {
        let origin = hq.origin().ascii_serialization();
        // add_capability panics on a pattern it can't read. Such a server opens as in a browser, without the app's
        // extras.
        if only(hq).parse::<UrlPattern>().is_err() || !self.granted.lock().unwrap().insert(origin.clone()) {
            return;
        }
        let mut capability = CapabilityBuilder::new(format!("hq-{}", origin.replace(|c: char| !c.is_ascii_alphanumeric(), "-")))
            .local(false)
            .remote(only(hq))
            .window("main");
        for permission in [
            "allow-about",
            "allow-autostart",
            "allow-badge",
            "allow-change-hq",
            "allow-check-update",
            "allow-install-update",
            "allow-allow-notifications",
            "allow-show-notification",
            "core:webview:allow-set-webview-zoom",
            "core:window:allow-start-dragging",
            "core:window:allow-internal-toggle-maximize",
            "core:window:allow-minimize",
            "core:window:allow-toggle-maximize",
            "core:window:allow-close",
        ] {
            capability = capability.permission(permission);
        }
        if let Err(e) = app.add_capability(capability) {
            eprintln!("The server's page can't use the app: {e}");
        }
    }
}

/// The pattern that matches the pages of this server and no others. In a pattern a colon starts a name, so those of an
/// IPv6 address are escaped; the ones after the scheme and before the port are read as they are.
fn only(hq: &Url) -> String {
    let origin = hq.origin().ascii_serialization();
    match (origin.find('['), origin.find(']')) {
        (Some(from), Some(to)) => format!("{}{}{}", &origin[..from], origin[from..to].replace(':', "\\:"), &origin[to..]),
        _ => origin,
    }
}

/// "192.168.1.20", "10.0.0.4", Tailscale's 100.64/10, "localhost", "nas", "nas.local", "[fd00::1]": places without a
/// public certificate, where plain http is the normal way in. Anywhere else http would send the password across the
/// internet in the open, so there it isn't an option. The phone app has the same rule (mobile/src/hq/address.ts).
fn is_local(host: &Host<&str>) -> bool {
    match host {
        Host::Domain(name) => {
            !name.contains('.')
                || [".local", ".lan", ".home", ".internal", ".localhost", ".home.arpa"].iter().any(|end| name.ends_with(end))
        }
        Host::Ipv4(ip) => v4(ip),
        Host::Ipv6(ip) => ip.to_ipv4_mapped().map_or_else(|| v6(ip), |ip| v4(&ip)),
    }
}
fn v4(ip: &Ipv4Addr) -> bool {
    let [a, b, ..] = ip.octets();
    ip.is_private() || ip.is_loopback() || ip.is_link_local() || (a == 100 && (64..128).contains(&b))
}
fn v6(ip: &Ipv6Addr) -> bool {
    ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local()
}
/// https anywhere, or plain http on your own network.
fn allowed(url: &Url) -> bool {
    match url.scheme() {
        "https" => url.host().is_some(),
        "http" => url.host().is_some_and(|h| is_local(&h)),
        _ => false,
    }
}

const BAD: &str = "That doesn't look like a server address.";

/// The addresses worth trying, best first. Spaces, a missing https://, capitals, a trailing slash and a whole page
/// address ("https://chat.example.com/#/commands") are all fine.
pub fn candidates(typed: &str) -> Result<Vec<Url>, String> {
    let text: String = typed.chars().filter(|c| !c.is_whitespace()).collect();
    if text.is_empty() {
        return Err("Type the address you open Chatforce at.".into());
    }
    let (scheme, rest) = match text.split_once("://") {
        Some((scheme, rest)) => (Some(scheme.to_ascii_lowercase()), rest),
        None => (None, text.as_str()),
    };
    let base = |scheme: &str| -> Result<Url, String> {
        let url = Url::parse(&format!("{scheme}://{rest}")).map_err(|_| BAD.to_string())?;
        Url::parse(&url.origin().ascii_serialization()).map_err(|_| BAD.to_string())
    };
    match scheme.as_deref() {
        Some("https") => Ok(vec![base("https")?]),
        Some("http") => {
            let url = base("http")?;
            if allowed(&url) { Ok(vec![url]) } else { Err(format!("{} has to be opened with https.", label(&url))) }
        }
        Some(_) => Err(BAD.into()),
        None => {
            let https = base("https")?;
            // One word is a machine on the network or a typo of a real address; either way http answers first there.
            if https.host().is_some_and(|h| is_local(&h)) { Ok(vec![base("http")?, https]) } else { Ok(vec![https]) }
        }
    }
}

/// The address the way people write it: "chat.example.com", "nas:3000".
pub fn label(url: &Url) -> String {
    let host = url.host_str().unwrap_or_default();
    url.port().map_or_else(|| host.to_string(), |port| format!("{host}:{port}"))
}

/// What /api/meta says; only used to tell a Chatforce server from any other.
#[derive(Deserialize)]
struct Meta {
    #[allow(dead_code)]
    brand: String,
    #[allow(dead_code)]
    company: String,
}

#[allow(deprecated)] // the updater brings this provider along; a second one would only make the app bigger
fn client() -> Result<reqwest::Client, reqwest::Error> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder().timeout(Duration::from_secs(8)).build()
}

/// Asks an address whether it is a Chatforce server. The answer is where it really lives, after any redirect.
pub async fn find(hq: &Url) -> Result<Url, String> {
    let away = || format!("Can't reach {}.", label(hq));
    let meta = hq.join("/api/meta").map_err(|_| BAD.to_string())?;
    let reply = client().map_err(|e| e.to_string())?.get(meta).send().await.map_err(|_| away())?;
    let home = Url::parse(&reply.url().origin().ascii_serialization()).map_err(|_| away())?;
    if !allowed(&home) {
        return Err(format!("{} has to be opened with https.", label(&home)));
    }
    if reply.status().is_server_error() {
        return Err(away());
    }
    reply.json::<Meta>().await.map_err(|_| format!("There's no Chatforce server at {}.", label(hq)))?;
    Ok(home)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tries(typed: &str) -> Vec<String> {
        candidates(typed).unwrap().iter().map(|u| u.origin().ascii_serialization()).collect()
    }

    #[test]
    fn what_people_type() {
        assert_eq!(tries("chat.example.com"), ["https://chat.example.com"]);
        assert_eq!(tries("  Chat.Example.com/ "), ["https://chat.example.com"]);
        assert_eq!(tries("https://chat.example.com/#/commands"), ["https://chat.example.com"]);
        assert_eq!(tries("https://someone@chat.example.com:8443/x?y"), ["https://chat.example.com:8443"]);
        assert_eq!(tries("localhost:3000"), ["http://localhost:3000", "https://localhost:3000"]);
        assert_eq!(tries("192.168.1.20:3000"), ["http://192.168.1.20:3000", "https://192.168.1.20:3000"]);
        assert_eq!(tries("nas"), ["http://nas", "https://nas"]);
        assert_eq!(tries("http://nas.local:3000"), ["http://nas.local:3000"]);
        assert_eq!(tries("100.101.102.103"), ["http://100.101.102.103", "https://100.101.102.103"]);
        assert_eq!(tries("[fd00::1]:3000"), ["http://[fd00::1]:3000", "https://[fd00::1]:3000"]);
    }

    #[test]
    fn plain_http_stays_on_your_network() {
        for typed in ["http://chat.example.com", "http://8.8.8.8", "http://100.128.0.1", "http://172.32.0.1", "http://[2001:db8::1]"] {
            assert!(candidates(typed).unwrap_err().contains("https"), "{typed}");
        }
        for page in ["http://chat.example.com", "http://1.1.1.1", "ftp://nas", "file:///etc/passwd", "javascript:alert(1)"] {
            assert!(!allowed(&Url::parse(page).unwrap()), "{page}");
        }
    }

    #[test]
    fn not_an_address() {
        for typed in ["", "   ", "ftp://nas", "javascript:alert(1)", "https://", "a b://c", "chat.example.com:99999"] {
            assert!(candidates(typed).is_err(), "{typed}");
        }
    }

    /// add_capability panics on an address it can't read, so every address that can be typed has to be one it can.
    #[test]
    fn only_hq_itself_is_let_in() {
        for typed in ["chat.example.com", "localhost:3000", "192.168.1.20:3000", "nas", "[fd00::1]:3000", "https://bücher.example", "https://a_b.example.com:8443"] {
            for hq in candidates(typed).unwrap() {
                let pattern: UrlPattern = only(&hq).parse().unwrap_or_else(|e| panic!("{hq}: {e}"));
                let page = |path: &str| hq.join(path).unwrap();
                assert!(pattern.test(&page("/")) && pattern.test(&page("/api/x?y=1#/commands")), "{hq}");
                for other in ["https://example.com", "https://chat.example.com.evil.net", "http://localhost:3001", "https://evil.net/chat.example.com", "https://xchat.example.com", "http://[fd00::2]:3000"] {
                    assert!(!pattern.test(&Url::parse(other).unwrap()), "{other} for {hq}");
                }
            }
        }
    }

    #[test]
    fn labels() {
        assert_eq!(label(&Url::parse("https://chat.example.com/x").unwrap()), "chat.example.com");
        assert_eq!(label(&Url::parse("http://nas:3000").unwrap()), "nas:3000");
    }
}
