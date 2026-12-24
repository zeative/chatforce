//! The places Chatforce runs that this app knows: this computer, and others by their address. Each has its own page, and
//! the app alone knows the list: a page sees names and states, never an address, and what is typed about an environment is
//! typed into the app's own windows (ui/dialog.html).

use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, ipc::CapabilityBuilder, utils::url::UrlPattern};
use url::Url;

use crate::{
    address::{self, Meta},
    local::{Local, State},
};

/// The id of this computer.
pub const LOCAL: &str = "local";

#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Environment {
    pub id: String,
    /// Where it is. This computer has none: its port is only known while it runs.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<Url>,
    /// The id it gives itself, so the same one at another address is recognised.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub server: Option<String>,
    /// What you call it, once you gave it a name.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// What it calls itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub company: Option<String>,
    /// This computer only: whether Chatforce runs here. Off until it is opened once.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub on: bool,
}

impl Environment {
    pub fn is_local(&self) -> bool {
        self.id == LOCAL
    }

    pub fn label(&self) -> String {
        if self.is_local() {
            return "This computer".into();
        }
        let address = || self.url.as_ref().map(address::label);
        self.name.clone().or_else(|| self.company.clone()).or_else(address).unwrap_or_default()
    }

    /// Takes over what it says about itself.
    fn learn(&mut self, meta: &Meta) {
        // Without a company of its own it says "Chatforce", like every other: then its address tells more.
        self.company = Some(meta.company.trim().to_string()).filter(|c| !c.is_empty() && *c != meta.brand);
        if meta.id.is_some() {
            self.server = meta.id.clone();
        }
    }
}

/// Kept between starts, in the app's config folder. No secrets: the sign-ins are cookies of the web view.
#[derive(Default, Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    /// The one address that versions of the app before this list knew. Still written, for whoever goes back to one.
    hq: Option<Url>,
    /// What the window opens on. None after the open one was removed, while there are others to choose from.
    open: Option<String>,
    environments: Vec<Environment>,
}

impl Saved {
    /// The list is always whole after this: this computer first, and the one server of an older version in it.
    fn whole(mut self) -> Self {
        let before = self.hq.take().filter(|url| !self.environments.iter().any(|e| e.url.as_ref().is_some_and(|u| u.origin() == url.origin())));
        if !self.environments.iter().any(Environment::is_local) {
            // An update never starts agents on a computer that was only used to look at another one.
            self.environments.insert(0, Environment { id: LOCAL.into(), on: before.is_none(), ..Default::default() });
            self.open = Some(LOCAL.into());
        }
        if let Some(url) = before {
            let id = random(4);
            self.environments.push(Environment { id: id.clone(), url: Some(url), ..Default::default() });
            self.open = Some(id);
        }
        if !self.environments.iter().any(|e| Some(&e.id) == self.open.as_ref()) {
            self.open = (self.environments.len() == 1).then(|| LOCAL.into());
        }
        if self.open.as_deref() == Some(LOCAL) {
            self.environments.iter_mut().filter(|e| e.is_local()).for_each(|e| e.on = true);
        }
        let last = |e: &&Environment| Some(&e.id) == self.open.as_ref() && e.url.is_some();
        self.hq = self.environments.iter().find(last).or_else(|| self.environments.iter().find(|e| e.url.is_some())).and_then(|e| e.url.clone());
        self
    }

    /// Puts a place where Chatforce answered in the list and opens it. One that is there already keeps its row.
    fn add(&mut self, url: Url, meta: &Meta) -> String {
        let same = |e: &&mut Environment| {
            e.url.as_ref().is_some_and(|u| u.origin() == url.origin()) || (meta.id.is_some() && e.server == meta.id && !e.is_local())
        };
        let found = match self.environments.iter_mut().find(same) {
            Some(e) => e,
            None => {
                self.environments.push(Environment { id: random(4), ..Default::default() });
                self.environments.last_mut().expect("just added")
            }
        };
        found.url = Some(url);
        found.learn(meta);
        let id = found.id.clone();
        self.hq = None; // what it had may just have been replaced
        self.open = Some(id.clone());
        id
    }
}

/// Random hex, two characters for each byte.
pub fn random(bytes: usize) -> String {
    use ring::rand::{SecureRandom, SystemRandom};
    let mut out = vec![0; bytes];
    SystemRandom::new().fill(&mut out).expect("the system's random numbers");
    crate::local::hex(&out)
}

/// What pages get to know about an environment.
#[derive(Clone, PartialEq, Serialize)]
pub struct Row {
    id: String,
    name: String,
    local: bool,
    current: bool,
    /// "online", "offline", "starting", "off" or "failed"; nothing before it was looked at.
    state: Option<&'static str>,
}

#[derive(Default)]
struct Seen {
    state: HashMap<String, bool>,
    at: Option<Instant>,
}

pub struct Environments {
    saved: Mutex<Saved>,
    seen: Mutex<Seen>,
    granted: Mutex<HashSet<String>>,
    /// Whose page the window shows. Nothing while it shows one of the app's own.
    shown: Mutex<Option<(String, Url)>>,
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("hq.json"))
}

impl Environments {
    pub fn load(app: &AppHandle) -> Self {
        let saved: Saved = file(app).and_then(|f| fs::read(f).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let this = Self { saved: Mutex::new(saved), seen: Mutex::default(), granted: Mutex::default(), shown: Mutex::default() };
        this.change(app, |_| ());
        this
    }

    fn change<T>(&self, app: &AppHandle, change: impl FnOnce(&mut Saved) -> T) -> T {
        let mut saved = self.saved.lock().unwrap();
        let out = change(&mut saved);
        *saved = std::mem::take(&mut *saved).whole();
        if let (Some(f), Ok(text)) = (file(app), serde_json::to_vec_pretty(&*saved)) {
            let _ = f.parent().map(fs::create_dir_all);
            // In one step, so a computer that loses its power has the old list or the new one.
            let new = f.with_extension("new");
            if let Err(e) = fs::write(&new, text).and_then(|()| fs::rename(&new, &f)) {
                eprintln!("{}: {e}", f.display());
            }
        }
        out
    }

    pub fn current(&self) -> Option<Environment> {
        let saved = self.saved.lock().unwrap();
        saved.environments.iter().find(|e| Some(&e.id) == saved.open.as_ref()).cloned()
    }

    pub fn get(&self, id: &str) -> Option<Environment> {
        self.saved.lock().unwrap().environments.iter().find(|e| e.id == id).cloned()
    }

    pub fn count(&self) -> usize {
        self.saved.lock().unwrap().environments.len()
    }

    /// Whether Chatforce is meant to run on this computer.
    pub fn local_on(&self) -> bool {
        self.get(LOCAL).is_some_and(|e| e.on)
    }

    /// Makes one the current one. False when it isn't in the list.
    pub fn choose(&self, app: &AppHandle, id: &str) -> bool {
        self.change(app, |saved| {
            let known = saved.environments.iter().any(|e| e.id == id);
            if known {
                saved.open = Some(id.to_string());
            }
            known
        })
    }

    pub fn add(&self, app: &AppHandle, url: Url, meta: &Meta) {
        let id = self.change(app, |saved| saved.add(url, meta));
        self.seen.lock().unwrap().state.insert(id, true);
    }

    /// An empty name is the one it has by itself.
    pub fn rename(&self, app: &AppHandle, id: &str, name: &str) {
        let name = Some(name.trim().chars().take(60).collect::<String>()).filter(|n| !n.is_empty());
        self.edit(app, id, |e| e.name = name);
    }

    /// Chatforce doesn't run on this computer until it is opened again.
    pub fn local_off(&self, app: &AppHandle) {
        self.change(app, |saved| {
            saved.environments.iter_mut().filter(|e| e.is_local()).for_each(|e| e.on = false);
            saved.open = saved.open.take().filter(|open| open != LOCAL);
        });
    }

    fn edit(&self, app: &AppHandle, id: &str, change: impl FnOnce(&mut Environment)) {
        self.change(app, |saved| saved.environments.iter_mut().find(|e| e.id == id).map(change));
    }

    pub fn remove(&self, app: &AppHandle, id: &str) {
        self.change(app, |saved| {
            let gone = saved.environments.iter().position(|e| e.id == id && !e.is_local()).map(|at| saved.environments.remove(at));
            // Or it would be back at once.
            if gone.is_some_and(|e| e.url == saved.hq) {
                saved.hq = None;
            }
        });
    }

    // ---------- what the window shows ----------

    pub fn show(&self, id: &str, home: Option<&Url>) {
        *self.shown.lock().unwrap() = home.map(|home| (id.to_string(), home.clone()));
    }

    /// Whose page is in the window, and where it lives.
    pub fn shown(&self) -> Option<(String, Url)> {
        self.shown.lock().unwrap().clone()
    }

    /// Whether a page belongs to the environment that is open.
    pub fn owns(&self, page: &Url) -> bool {
        self.shown().is_some_and(|(_, home)| home.origin() == page.origin())
    }

    // ---------- states ----------

    pub fn rows(&self, app: &AppHandle) -> Vec<Row> {
        let saved = self.saved.lock().unwrap();
        let seen = self.seen.lock().unwrap();
        let state = |e: &Environment| match app.state::<Local>().now() {
            _ if !e.is_local() => seen.state.get(&e.id).map(|online| if *online { "online" } else { "offline" }),
            State::Off => Some("off"),
            State::Starting => Some("starting"),
            State::Ready(_) => Some("online"),
            State::Failed(_) => Some("failed"),
        };
        let row = |e: &Environment| Row { id: e.id.clone(), name: e.label(), local: e.is_local(), current: Some(&e.id) == saved.open.as_ref(), state: state(e) };
        saved.environments.iter().map(row).collect()
    }

    /// Notes whether one could be reached.
    pub fn saw(&self, app: &AppHandle, id: &str, meta: Option<&Meta>) {
        self.seen.lock().unwrap().state.insert(id.to_string(), meta.is_some());
        if let Some(meta) = meta {
            let known = self.get(id);
            let mut now = known.clone();
            if let Some(e) = &mut now {
                e.learn(meta);
            }
            if known != now {
                self.edit(app, id, |e| e.learn(meta));
            }
        }
    }

    /// Looks at all the others again, at most every ten seconds. True when it did.
    pub async fn look(&self, app: &AppHandle) -> bool {
        {
            let mut seen = self.seen.lock().unwrap();
            if seen.at.is_some_and(|at| at.elapsed() < Duration::from_secs(10)) {
                return false;
            }
            seen.at = Some(Instant::now());
        }
        let others = self.saved.lock().unwrap().environments.clone();
        let asked: Vec<_> = others
            .into_iter()
            .filter_map(|e| Some((e.id, e.url?)))
            .map(|(id, url)| (id, tauri::async_runtime::spawn(async move { address::find(&url).await })))
            .collect();
        for (id, answer) in asked {
            let meta = answer.await.ok().and_then(Result::ok).map(|(_, meta)| meta);
            self.saw(app, &id, meta.as_ref());
        }
        true
    }

    // ---------- what its page may do ----------

    /// Lets the pages of this one address use what `ui/shell.js` offers, and nothing else of the app.
    pub fn grant(&self, app: &AppHandle, home: &Url) {
        let origin = home.origin().ascii_serialization();
        // add_capability panics on a pattern it can't read. Such a server opens as in a browser, without the app's
        // extras.
        if address::only(home).parse::<UrlPattern>().is_err() || !self.granted.lock().unwrap().insert(origin.clone()) {
            return;
        }
        let mut capability = CapabilityBuilder::new(format!("hq-{}", origin.replace(|c: char| !c.is_ascii_alphanumeric(), "-")))
            .local(false)
            .remote(address::only(home))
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
            "allow-environments",
            "allow-open-environment",
            "allow-environment-dialog",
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
            eprintln!("This page can't use the app: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> Saved {
        serde_json::from_str::<Saved>(text).unwrap().whole()
    }
    fn meta(company: &str, id: Option<&str>) -> Meta {
        Meta { brand: "Chatforce".into(), company: company.into(), id: id.map(Into::into) }
    }

    #[test]
    fn a_new_install_is_this_computer() {
        for saved in [Saved::default().whole(), read("{}"), read(r#"{"hq":null,"tried":"1.0.3"}"#)] {
            assert_eq!(saved.environments.len(), 1);
            assert!(saved.environments[0].is_local() && saved.environments[0].on);
            assert_eq!(saved.open.as_deref(), Some(LOCAL));
            assert_eq!(saved.hq, None);
        }
    }

    #[test]
    fn the_server_of_an_older_version_stays_open_and_this_computer_off() {
        let saved = read(r#"{"hq":"https://chat.example.com/","tried":"1.0.3"}"#);
        assert_eq!(saved.environments.len(), 2);
        assert!(saved.environments[0].is_local() && !saved.environments[0].on);
        assert_eq!(saved.open.as_ref(), Some(&saved.environments[1].id));
        assert_eq!(saved.environments[1].label(), "chat.example.com");
        // An older version still finds it, and nothing changes the second time.
        assert_eq!(saved.hq.as_ref().unwrap().as_str(), "https://chat.example.com/");
        let again = read(&serde_json::to_string(&saved).unwrap());
        assert_eq!(again.environments, saved.environments);
        assert_eq!(again.open, saved.open);
    }

    #[test]
    fn the_same_place_is_there_once() {
        let mut saved = Saved::default().whole();
        let at = |url: &str| Url::parse(url).unwrap();
        let acme = saved.add(at("https://chat.example.com/"), &meta("Acme", Some("aa")));
        assert_eq!(saved.environments[1].label(), "Acme");
        // The same address, and the same server at another address.
        assert_eq!(saved.add(at("https://chat.example.com/"), &meta("Acme", None)), acme);
        assert_eq!(saved.add(at("https://acme.example.com/"), &meta("Acme", Some("aa"))), acme);
        assert_eq!(saved.environments.len(), 2);
        assert_eq!(saved.environments[1].url, Some(at("https://acme.example.com/")));
        // Another server without an id is another one.
        assert_ne!(saved.add(at("http://nas:3000/"), &meta("Chatforce", None)), acme);
        assert_eq!(saved.environments[2].label(), "nas:3000");
    }

    #[test]
    fn this_computer_is_on_once_it_was_opened() {
        let mut saved = read(r#"{"hq":"https://chat.example.com/"}"#);
        saved.open = Some(LOCAL.into());
        let mut saved = saved.whole();
        assert!(saved.environments[0].on);
        // It stays on while another one is open, and goes on without one when that is removed.
        saved.open = Some(saved.environments[1].id.clone());
        assert!(saved.clone().whole().environments[0].on);
        saved.environments.truncate(1);
        (saved.environments[0].on, saved.hq) = (false, None);
        let saved = saved.whole();
        assert_eq!((saved.open.as_deref(), saved.environments[0].on), (Some(LOCAL), true));
    }

    #[test]
    fn what_is_open_is_in_the_list() {
        let with = |open: &str, others: &str| read(&format!(r#"{{"open":{open},"environments":[{{"id":"local","on":true}}{others}]}}"#));
        assert_eq!(with(r#""gone""#, "").open.as_deref(), Some(LOCAL));
        // Which of several is for you to say.
        assert_eq!(with(r#""gone""#, r#",{"id":"b","url":"https://b.example.com/"}"#).open, None);
        assert_eq!(with(r#""b""#, r#",{"id":"b","url":"https://b.example.com/"}"#).open.as_deref(), Some("b"));
        assert_eq!(with(r#""local""#, r#",{"id":"b","url":"https://b.example.com/"}"#).hq.unwrap().as_str(), "https://b.example.com/");
    }
}
