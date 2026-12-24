//! Chatforce on this computer. The app starts one program (workspace/tools/local.mjs) that runs everything else, and talks
//! to it over its standard input and output; ../../../../docs/local.md is the agreement between the two.
//!
//! Nothing may outlive the app by accident. The program ends when its input does, which is also what happens when the app
//! crashes. What it leaves behind is ended here, and on Windows by the system (see `job`).

use std::{
    fs,
    io::Write,
    process::Stdio,
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use ring::hmac;
use serde::Deserialize;
use serde_json::json;
use tauri::{AppHandle, Manager, Url, async_runtime::JoinHandle};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{Child, Command},
    sync::watch,
    time::{sleep, sleep_until, timeout},
};

use crate::{address, environments::random, program, user_env};

#[cfg(windows)]
pub const NO_WINDOW: u32 = windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;
/// It promises to be done in ten seconds.
const PATIENCE: Duration = Duration::from_secs(14);
/// For a program to be ready. One that takes longer doesn't work, and the one before it gets its turn.
const START: Duration = Duration::from_secs(60);
const SILENT: &str = "Chatforce doesn't start on this computer.";
const NEWER_MACOS: &str = "This computer needs macOS 13 or newer to run Chatforce.";

#[derive(Clone)]
pub enum State {
    Off,
    Starting,
    Ready(Arc<Run>),
    Failed(String),
}

/// The page of this computer, while it runs.
pub struct Run {
    pub home: Url,
    pub build: u64,
    secret: String,
    entered: Mutex<Vec<Instant>>,
}

impl Run {
    fn sign(&self, text: &str) -> String {
        hex(hmac::sign(&hmac::Key::new(hmac::HMAC_SHA256, self.secret.as_bytes()), text.as_bytes()).as_ref())
    }

    async fn ask(&self, path: &str, query: Option<&str>) -> Option<String> {
        let mut at = self.home.clone();
        at.set_path(path);
        at.set_query(query);
        let client = address::client().no_proxy().timeout(Duration::from_secs(5)).build().ok()?;
        client.get(at).send().await.ok()?.text().await.ok()
    }

    /// Whether the program that answers there is the one the app started, and not another one that took over the port.
    pub async fn is_ours(&self) -> bool {
        let nonce = random(16);
        let proof = self.sign(&format!("proof.{nonce}"));
        self.ask("/api/local/proof", Some(&format!("c={nonce}"))).await.is_some_and(|text| text.contains(&proof))
    }

    /// Whether no agent is at work. When it doesn't say, one may be.
    pub async fn is_idle(&self) -> bool {
        let answer = self.ask("/api/local/busy", None).await.and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
        answer.is_some_and(|answer| answer["busy"] == false)
    }

    /// The address that signs the window in. Good for one time and one minute.
    pub async fn enter(&self) -> Result<Url, String> {
        // A page that is refused asks to be let in again. If that doesn't help it must not go on forever.
        let often = {
            let mut entered = self.entered.lock().unwrap();
            entered.retain(|at| at.elapsed() < Duration::from_secs(30));
            entered.push(Instant::now());
            entered.len() > 5
        };
        if often {
            self.entered.lock().unwrap().clear();
            return Err("Chatforce can't sign you in on this computer.".into());
        }
        if !self.is_ours().await {
            return Err("Chatforce on this computer doesn't answer.".into());
        }
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
        let ticket = format!("{now}.{}", random(16));
        let mut at = self.home.clone();
        at.set_path("/api/local/enter");
        at.set_query(Some(&format!("t={ticket}.{}", self.sign(&format!("enter.{ticket}")))));
        Ok(at)
    }
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

type Task = (watch::Sender<bool>, JoinHandle<()>);

pub struct Local {
    state: watch::Sender<State>,
    task: Mutex<Option<Task>>,
    stopping: AtomicBool,
    again: AtomicBool,
}

impl Default for Local {
    fn default() -> Self {
        Self { state: watch::Sender::new(State::Off), task: Mutex::default(), stopping: AtomicBool::new(false), again: AtomicBool::new(false) }
    }
}

impl Local {
    pub fn now(&self) -> State {
        self.state.borrow().clone()
    }

    fn set(&self, app: &AppHandle, state: State) {
        self.state.send_replace(state);
        crate::tell_environments(app);
    }

    /// Runs it, unless it runs already. After it failed this tries again.
    pub fn start(&self, app: &AppHandle) {
        let mut task = self.task.lock().unwrap();
        if self.stopping.load(Ordering::SeqCst) {
            self.again.store(true, Ordering::SeqCst);
            return;
        }
        if !matches!(self.now(), State::Off | State::Failed(_)) {
            return;
        }
        let (stop, stopped) = watch::channel(false);
        self.set(app, State::Starting);
        *task = Some((stop, tauri::async_runtime::spawn(keep(app.clone(), stopped))));
    }

    /// Ends it and everything it runs. Agents at work go back in the queue.
    pub async fn stop(&self, app: &AppHandle) {
        let task = {
            let mut task = self.task.lock().unwrap();
            if task.is_some() {
                self.stopping.store(true, Ordering::SeqCst);
            }
            task.take()
        };
        let Some((stop, task)) = task else { return };
        let _ = stop.send(true);
        let _ = task.await;
        self.set(app, State::Off);
        self.stopping.store(false, Ordering::SeqCst);
        if self.again.swap(false, Ordering::SeqCst) {
            self.start(app);
        }
    }

    /// Waits until it can be opened, or can't.
    pub async fn settled(&self) -> Result<Arc<Run>, String> {
        let mut state = self.state.subscribe();
        loop {
            match &*state.borrow_and_update() {
                State::Ready(run) => return Ok(run.clone()),
                State::Failed(why) => return Err(why.clone()),
                State::Off if !self.stopping.load(Ordering::SeqCst) && !self.again.load(Ordering::SeqCst) => return Err("Chatforce is off on this computer.".into()),
                State::Off | State::Starting => {}
            }
            if state.changed().await.is_err() {
                return Err("Chatforce is off on this computer.".into());
            }
        }
    }
}

/// What it says on its output.
#[derive(Deserialize)]
#[serde(tag = "state", rename_all = "lowercase")]
enum Said {
    Starting,
    Ready { url: Url },
    Failed { error: String },
}

/// How a run of it ended.
enum End {
    /// Because the app wanted it to.
    Stopped,
    /// Nothing can run here now, for this reason.
    Refused(String),
    /// This build didn't get ready. Another one may.
    Unready(u64, String),
    /// By itself, after it was ready. Another try may go better.
    Fell(String),
}

/// Runs it until the app stops it, and starts it again when it falls over. The newest program goes first; when that
/// doesn't get ready, the one before it does.
async fn keep(app: AppHandle, mut stop: watch::Receiver<bool>) {
    let local = app.state::<Local>();
    let (mut falls, mut bad, mut first) = (0, Vec::new(), None);
    loop {
        let began = Instant::now();
        match once(&app, &local, &mut stop, &bad).await {
            End::Stopped => return note("stopped"),
            End::Refused(why) => {
                note(&format!("can't run: {why}"));
                return local.set(&app, State::Failed(why));
            }
            End::Unready(build, why) => {
                note(&format!("build {build} didn't get ready: {why}"));
                let why = first.get_or_insert(why).clone();
                bad.push(build);
                local.set(&app, State::Starting);
                if program::others(&app, &bad) {
                    continue;
                }
                // Not one of them works, so it isn't them.
                bad.clear();
                falls += 1;
                if falls >= 3 {
                    return local.set(&app, State::Failed(why));
                }
            }
            End::Fell(how) => {
                note(&format!("ended by itself: {how}"));
                falls = if began.elapsed() > Duration::from_secs(120) { 1 } else { falls + 1 };
                if falls > 3 {
                    return local.set(&app, State::Failed("Chatforce keeps stopping on this computer.".into()));
                }
                local.set(&app, State::Starting);
            }
        }
        tokio::select! {
            () = sleep(Duration::from_secs(1 << falls)) => {}
            _ = stop.wait_for(|stop| *stop) => return,
        }
    }
}

async fn once(app: &AppHandle, local: &Local, stop: &mut watch::Receiver<bool>, bad: &[u64]) -> End {
    if old_macos().await {
        return End::Refused(NEWER_MACOS.into());
    }
    let root = match program::own(app).and_then(|root| program::private(&root.join("logs")).map(|()| root)) {
        Ok(root) => root,
        Err(e) => return End::Refused(format!("Chatforce can't write to {}: {e}", program::root(app).display())),
    };
    let choosing = {
        let (app, bad) = (app.clone(), bad.to_vec());
        tauri::async_runtime::spawn_blocking(move || program::choose(&app, &bad))
    };
    let (program, user) = tokio::join!(choosing, user_env::find(app));
    let program = match program {
        Ok(Ok(program)) => program,
        Ok(Err(why)) => return End::Refused(why),
        Err(e) => return End::Refused(e.to_string()),
    };
    let build = program.build;
    if *stop.borrow() {
        return End::Stopped;
    }

    let log = open_log(&root);
    let mut command = Command::new(&program.bun);
    command.arg(program.code.join("workspace/tools/local.mjs")).current_dir(&root);
    #[cfg(target_os = "linux")]
    crate::appimage::clean(&mut command);
    command.envs(user.vars).env("PATH", &user.path).env("CF_HOME", &root);
    command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(log.map_or_else(Stdio::null, Stdio::from));
    #[cfg(unix)]
    command.process_group(0);
    #[cfg(windows)]
    command.creation_flags(NO_WINDOW);

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(e) => {
            note(&format!("{}: {e}", program.bun.display()));
            program::forget(app, build);
            return End::Unready(build, SILENT.into());
        }
    };
    note(&format!("started build {build} with {} and PATH {}", program.bun.display(), user.path.to_string_lossy()));
    let family = Family::of(&child);
    let mut input = child.stdin.take();
    let mut lines = BufReader::new(child.stdout.take().expect("a pipe")).lines();
    // It starts nothing before it has read this, so everything it starts is in the family.
    let secret = random(32);
    let hello = json!({ "secret": secret, "path": user.path.to_string_lossy(), "version": app.package_info().version.to_string() });
    if let Some(input) = &mut input {
        let _ = input.write_all(format!("{hello}\n").as_bytes()).await;
        let _ = input.flush().await;
    }

    let mut said = Vec::new();
    let mut ready = false;
    let mut hear = |line: String, ready: &mut bool| match serde_json::from_str::<Said>(&line) {
        Ok(Said::Ready { url }) if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") => {
            *ready = true;
            note(&format!("build {build} is ready at {url}"));
            local.set(app, State::Ready(Arc::new(Run { home: url.clone(), build, secret: secret.clone(), entered: Mutex::default() })));
            crate::local_moved(app, &url);
            let (app, bad) = (app.clone(), bad.to_vec());
            tauri::async_runtime::spawn_blocking(move || program::works(&app, build, &bad));
        }
        Ok(what) => said.push(what),
        Err(_) => note(&line),
    };

    let mut talking = true;
    let mut stopping = false;
    let mut until = tokio::time::Instant::now() + START;
    let status = loop {
        tokio::select! {
            line = lines.next_line(), if talking => match line {
                Ok(Some(line)) => hear(line, &mut ready),
                _ => talking = false,
            },
            status = child.wait() => break status,
            _ = stop.wait_for(|stop| *stop), if !stopping => {
                drop(input.take());
                stopping = true;
                until = tokio::time::Instant::now() + PATIENCE;
            }
            () = sleep_until(until), if stopping || !ready => {
                note(if stopping { "it doesn't stop, so it is ended" } else { "it isn't ready after a minute, so it is ended" });
                family.end();
                let _ = child.start_kill();
                until = tokio::time::Instant::now() + PATIENCE;
            }
        }
    };
    // The last thing it said can still be on its way.
    while let Ok(Ok(Some(line))) = timeout(Duration::from_millis(300), lines.next_line()).await {
        hear(line, &mut ready);
    }
    family.end();
    if stopping {
        return End::Stopped;
    }
    let how = status.as_ref().map_or_else(ToString::to_string, ToString::to_string);
    if status.is_ok_and(|s| s.code() == Some(75)) {
        return End::Refused("Chatforce is already running on this computer.".into());
    }
    if ready {
        return End::Fell(how);
    }
    note(&how);
    if said.is_empty() {
        program::forget(app, build); // not a word: maybe its files are damaged, and there are good ones in the app
    }
    let why = said.into_iter().rev().find_map(|what| if let Said::Failed { error } = what { Some(error) } else { None });
    End::Unready(build, why.unwrap_or_else(|| SILENT.into()))
}

/// Bun needs macOS 13. The app itself runs on 12, for whoever only opens other computers with it.
async fn old_macos() -> bool {
    if !cfg!(target_os = "macos") {
        return false;
    }
    let Ok(answer) = Command::new("/usr/bin/sw_vers").arg("-productVersion").output().await else { return false };
    String::from_utf8_lossy(&answer.stdout).split('.').next().and_then(|v| v.trim().parse::<u32>().ok()).is_some_and(|v| v < 13)
}

// ---------- what it started ----------

/// Everything the program starts, so it can be ended together when the program itself no longer can do that.
struct Family {
    #[cfg(unix)]
    leader: Option<i32>,
    #[cfg(windows)]
    job: Option<job::Job>,
}

impl Family {
    fn of(child: &Child) -> Self {
        Self {
            #[cfg(unix)]
            leader: child.id().map(|id| id as i32),
            #[cfg(windows)]
            job: child.raw_handle().and_then(|process| job::Job::with(process).map_err(|e| note(&format!("no job: {e}"))).ok()),
        }
    }

    fn end(&self) {
        #[cfg(unix)]
        if let Some(leader) = self.leader {
            // SAFETY: only sends a signal, to the group that was made for this program. An empty group is an error we ignore.
            unsafe { libc::kill(-leader, libc::SIGKILL) };
        }
        #[cfg(windows)]
        if let Some(job) = &self.job {
            job.end();
        }
    }
}

/// Windows doesn't end what a program started when that program ends, but it does so for the members of a job when nobody
/// holds the job any more. The program holds it too, not only the app: when the app crashes there is still time to put the
/// agents' work back in the queue, and when the program is gone as well, so is all the rest.
#[cfg(windows)]
mod job {
    use std::{ffi::c_void, io, mem::size_of, os::windows::io::RawHandle, ptr};
    use windows_sys::Win32::{
        Foundation::{CloseHandle, DUPLICATE_SAME_ACCESS, DuplicateHandle, HANDLE},
        System::{
            JobObjects::{
                AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
                JobObjectExtendedLimitInformation, SetInformationJobObject, TerminateJobObject,
            },
            Threading::GetCurrentProcess,
        },
    };

    pub struct Job(HANDLE);
    // SAFETY: a handle is a number that any thread may use.
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    impl Job {
        pub fn with(process: RawHandle) -> io::Result<Self> {
            let process = process as HANDLE;
            // SAFETY: the process was just started and is not waited for yet, so its handle is good; every pointer is to
            // something that lives until the call returns.
            unsafe {
                let job = Job(CreateJobObjectW(ptr::null(), ptr::null()));
                if job.0.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let size = size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32;
                if SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, (&raw const limits).cast::<c_void>(), size) == 0
                    || AssignProcessToJobObject(job.0, process) == 0
                {
                    return Err(io::Error::last_os_error());
                }
                let mut theirs: HANDLE = ptr::null_mut();
                if DuplicateHandle(GetCurrentProcess(), job.0, process, &mut theirs, 0, 0, DUPLICATE_SAME_ACCESS) == 0 {
                    return Err(io::Error::last_os_error());
                }
                Ok(job)
            }
        }

        pub fn end(&self) {
            // SAFETY: the handle is ours until this is dropped.
            unsafe { TerminateJobObject(self.0, 1) };
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: nothing uses it after this.
                unsafe { CloseHandle(self.0) };
            }
        }
    }
}

// ---------- the log ----------

static LOG: OnceLock<fs::File> = OnceLock::new();

/// ~/.chatforce/logs/desktop.log: what the app did, and what the program prints before it has a log of its own.
fn open_log(root: &std::path::Path) -> Option<fs::File> {
    let path = root.join("logs/desktop.log");
    if LOG.get().is_none() {
        if fs::metadata(&path).is_ok_and(|m| m.len() > 1_000_000) {
            let _ = fs::rename(&path, path.with_extension("old.log"));
        }
        if let Ok(file) = fs::OpenOptions::new().create(true).append(true).open(&path) {
            let _ = LOG.set(file);
        }
    }
    LOG.get()?.try_clone().ok()
}

pub fn note(text: &str) {
    eprintln!("local: {text}");
    if let Some(mut log) = LOG.get() {
        let now = time::OffsetDateTime::now_utc().format(&time::format_description::well_known::Rfc3339).unwrap_or_default();
        let _ = log.write_all(format!("{now} {text}\n").as_bytes());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_it_says() {
        assert!(matches!(serde_json::from_str(r#"{"state":"ready","url":"http://127.0.0.1:43117"}"#), Ok(Said::Ready { url }) if url.port() == Some(43117)));
        assert!(matches!(serde_json::from_str(r#"{"state":"failed","error":"No."}"#), Ok(Said::Failed { error }) if error == "No."));
        assert!(matches!(serde_json::from_str(r#"{"state":"starting","more":1}"#), Ok(Said::Starting)));
        assert!(serde_json::from_str::<Said>("hello").is_err());
    }

    /// The same as `createHmac("sha256", secret).update(text).digest("hex")` on the other side.
    #[test]
    fn tickets_are_signed_the_way_the_server_reads_them() {
        let run = Run { home: "http://127.0.0.1:43117".parse().unwrap(), build: 1, secret: "ab".repeat(32), entered: Mutex::default() };
        assert_eq!(run.sign("proof.00"), "3b9f347eb64d0387eb8ee4f70944e869691eb64af7a8cb102277392ae08ea88d");
    }
}
