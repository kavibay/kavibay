//! One-click connection of local coding agents (Claude Code, Codex) to the
//! embedded MCP server.
//!
//! Each agent is configured through its own CLI (`claude mcp add`, `codex mcp
//! add`) rather than by editing its files: both rewrite those files while they
//! run, and the CLI knows its current format. The files are only read, to show
//! whether Kavibay is already there.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;
use tauri::State as TauriState;

use super::server::McpServerState;

/// The entry name in every client's configuration.
pub const ENTRY_NAME: &str = "kavibay";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum McpClientId {
    ClaudeCode,
    Codex,
}

impl McpClientId {
    const ALL: [McpClientId; 2] = [McpClientId::ClaudeCode, McpClientId::Codex];

    fn parse(id: &str) -> Result<Self, String> {
        match id {
            "claudeCode" => Ok(Self::ClaudeCode),
            "codex" => Ok(Self::Codex),
            other => Err(format!("unknown MCP client: {other}")),
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::ClaudeCode => "Claude Code",
            Self::Codex => "Codex",
        }
    }

    fn program(self) -> &'static str {
        match self {
            Self::ClaudeCode => "claude",
            Self::Codex => "codex",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum McpClientState {
    /// No CLI found on this computer.
    NotFound,
    /// Installed, no Kavibay entry.
    Available,
    /// A Kavibay entry exists but points at another address (old port).
    Outdated,
    /// Connected to this server's current address.
    Connected,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpClientInfo {
    pub id: McpClientId,
    pub name: &'static str,
    pub state: McpClientState,
}

fn env_path(name: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

fn home_dir() -> Option<PathBuf> {
    if cfg!(windows) {
        env_path("USERPROFILE").or_else(|| env_path("HOME"))
    } else {
        env_path("HOME")
    }
}

/// Executable names to try for `program`, in PATHEXT order on Windows.
fn candidate_names(program: &str) -> Vec<String> {
    if cfg!(windows) {
        let exts = std::env::var("PATHEXT").unwrap_or_else(|_| ".EXE;.CMD;.BAT".into());
        exts.split(';')
            .filter(|e| !e.is_empty())
            .map(|e| format!("{program}{}", e.to_ascii_lowercase()))
            .collect()
    } else {
        vec![program.to_string()]
    }
}

/// Find a CLI on PATH, then in the places its installers use. Kavibay starts
/// from Explorer or autostart, whose PATH can miss a folder an installer added
/// for terminals only.
fn find_program(program: &str) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    if let Some(home) = home_dir() {
        dirs.push(home.join(".local").join("bin"));
        dirs.push(home.join(".claude").join("local"));
    }
    if let Some(appdata) = env_path("APPDATA") {
        dirs.push(appdata.join("npm"));
    }
    let names = candidate_names(program);
    dirs.iter()
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|path| path.is_file())
}

/// Claude Code keeps user-scope servers in `.claude.json`, under
/// `CLAUDE_CONFIG_DIR` when set, else the home folder.
fn claude_config_path() -> Option<PathBuf> {
    env_path("CLAUDE_CONFIG_DIR")
        .or_else(home_dir)
        .map(|dir| dir.join(".claude.json"))
}

/// Codex keeps its servers in `config.toml` under `CODEX_HOME`, else `~/.codex`.
fn codex_config_path() -> Option<PathBuf> {
    env_path("CODEX_HOME")
        .or_else(|| home_dir().map(|h| h.join(".codex")))
        .map(|dir| dir.join("config.toml"))
}

/// The URL of the user-scope `kavibay` entry in Claude Code's config.
pub fn claude_entry_url(json: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(json).ok()?;
    value
        .get("mcpServers")?
        .get(ENTRY_NAME)?
        .get("url")?
        .as_str()
        .map(str::to_owned)
}

/// The URL of `[mcp_servers.kavibay]` in Codex's config. A plain line scan: the
/// table and its `url = "..."` key are what `codex mcp add` writes.
pub fn codex_entry_url(toml: &str) -> Option<String> {
    let header = format!("[mcp_servers.{ENTRY_NAME}]");
    let quoted_header = format!("[mcp_servers.\"{ENTRY_NAME}\"]");
    let mut in_entry = false;
    for line in toml.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            in_entry = line == header || line == quoted_header;
            continue;
        }
        if !in_entry {
            continue;
        }
        if let Some((key, value)) = line.split_once('=') {
            if key.trim() == "url" {
                let value = value.trim();
                let value = value.split('#').next().unwrap_or(value).trim();
                return Some(value.trim_matches(|c| c == '"' || c == '\'').to_owned());
            }
        }
    }
    None
}

/// Whether `entry` (if any) matches `url`.
pub fn state_for(found: bool, entry: Option<&str>, url: &str) -> McpClientState {
    match (found, entry) {
        (_, Some(e)) if e == url => McpClientState::Connected,
        (false, _) => McpClientState::NotFound,
        (true, Some(_)) => McpClientState::Outdated,
        (true, None) => McpClientState::Available,
    }
}

type EntryParser = fn(&str) -> Option<String>;

fn entry_url(id: McpClientId) -> Option<String> {
    let (path, parse): (Option<PathBuf>, EntryParser) = match id {
        McpClientId::ClaudeCode => (claude_config_path(), claude_entry_url),
        McpClientId::Codex => (codex_config_path(), codex_entry_url),
    };
    let text = std::fs::read_to_string(path?).ok()?;
    parse(&text)
}

fn info(id: McpClientId, url: &str) -> McpClientInfo {
    let found = find_program(id.program()).is_some();
    McpClientInfo {
        id,
        name: id.name(),
        state: state_for(found, entry_url(id).as_deref(), url),
    }
}

/// The CLI calls that put this server into a client's user-wide config.
pub fn add_args(id: McpClientId, url: &str) -> Vec<String> {
    let args: &[&str] = match id {
        McpClientId::ClaudeCode => &[
            "mcp",
            "add",
            "--scope",
            "user",
            "--transport",
            "http",
            ENTRY_NAME,
            url,
        ],
        McpClientId::Codex => &["mcp", "add", ENTRY_NAME, "--url", url],
    };
    args.iter().map(|s| s.to_string()).collect()
}

fn remove_args(id: McpClientId) -> Vec<String> {
    let args: &[&str] = match id {
        McpClientId::ClaudeCode => &["mcp", "remove", "--scope", "user", ENTRY_NAME],
        McpClientId::Codex => &["mcp", "remove", ENTRY_NAME],
    };
    args.iter().map(|s| s.to_string()).collect()
}

/// Run a CLI without a console window. npm installs `.cmd` shims; Rust's std
/// starts those through `cmd.exe` itself, with its argument escaping.
fn run(program: &Path, args: &[String]) -> Result<std::process::Output, String> {
    let mut command = Command::new(program);
    command.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
        .stdin(std::process::Stdio::null())
        .output()
        .map_err(|e| format!("could not start {}: {e}", program.display()))
}

fn connect_blocking(id: McpClientId, url: &str) -> Result<McpClientInfo, String> {
    let program = find_program(id.program())
        .ok_or_else(|| format!("{} was not found on this computer.", id.name()))?;
    // Replace an old entry (another port, an earlier token): `add` refuses a
    // name that exists. A failed remove just means there was none.
    if entry_url(id).is_some() {
        let _ = run(&program, &remove_args(id));
    }
    let output = run(&program, &add_args(id, url))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail = if stderr.trim().is_empty() {
            stdout
        } else {
            stderr
        };
        return Err(format!(
            "{} could not add Kavibay: {}",
            id.name(),
            detail.trim()
        ));
    }
    Ok(info(id, url))
}

fn server_url(state: &McpServerState) -> String {
    state
        .status()
        .url
        .unwrap_or_else(|| format!("http://127.0.0.1:{}/mcp", state.config().port))
}

/// Which coding agents are installed and whether they already reach Kavibay.
#[tauri::command]
pub async fn mcp_clients_detect(
    state: TauriState<'_, McpServerState>,
) -> Result<Vec<McpClientInfo>, String> {
    let url = server_url(&state);
    tauri::async_runtime::spawn_blocking(move || {
        McpClientId::ALL.iter().map(|&id| info(id, &url)).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// Add (or update) the Kavibay entry in one client's user-wide config.
///
/// Refused while a token is required: only its digest is stored, so there is
/// no token to write, and making a new one would cut off every other client.
#[tauri::command]
pub async fn mcp_client_connect(
    state: TauriState<'_, McpServerState>,
    client: String,
) -> Result<McpClientInfo, String> {
    let id = McpClientId::parse(&client)?;
    if state.status().token_required {
        return Err("One-click connect works without a token. Turn the token off in MCP settings, or copy the setup prompt.".into());
    }
    let url = server_url(&state);
    tauri::async_runtime::spawn_blocking(move || connect_blocking(id, &url))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    const URL: &str = "http://127.0.0.1:43127/mcp";

    #[test]
    fn reads_claude_code_user_entry() {
        let json = r#"{"numStartups":3,"mcpServers":{"kavibay":{"type":"http","url":"http://127.0.0.1:43127/mcp"}},"projects":{"C:/x":{"mcpServers":{}}}}"#;
        assert_eq!(claude_entry_url(json).as_deref(), Some(URL));
        assert_eq!(claude_entry_url(r#"{"projects":{}}"#), None);
        assert_eq!(claude_entry_url("not json"), None);
    }

    #[test]
    fn reads_codex_entry_only_from_its_table() {
        let toml = "model = \"gpt\"\n\n[mcp_servers.other]\nurl = \"http://elsewhere\"\n\n[mcp_servers.kavibay]\nurl = \"http://127.0.0.1:43127/mcp\" # added\n\n[profiles.x]\nurl = \"nope\"\n";
        assert_eq!(codex_entry_url(toml).as_deref(), Some(URL));
        assert_eq!(codex_entry_url("[mcp_servers.other]\nurl = \"x\"\n"), None);
    }

    #[test]
    fn state_prefers_a_matching_entry() {
        assert_eq!(state_for(true, Some(URL), URL), McpClientState::Connected);
        assert_eq!(
            state_for(true, Some("http://127.0.0.1:1/mcp"), URL),
            McpClientState::Outdated
        );
        assert_eq!(state_for(true, None, URL), McpClientState::Available);
        assert_eq!(state_for(false, None, URL), McpClientState::NotFound);
    }

    #[test]
    fn add_args_match_the_documented_commands() {
        assert_eq!(
            add_args(McpClientId::ClaudeCode, URL).join(" "),
            format!("mcp add --scope user --transport http kavibay {URL}")
        );
        assert_eq!(
            add_args(McpClientId::Codex, URL).join(" "),
            format!("mcp add kavibay --url {URL}")
        );
        assert_eq!(
            McpClientId::parse("claudeCode").unwrap(),
            McpClientId::ClaudeCode
        );
        assert!(McpClientId::parse("cursor").is_err());
    }
}
