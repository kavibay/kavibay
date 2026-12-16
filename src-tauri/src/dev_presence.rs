//! A dev build and the installed Kavibay, side by side.
//!
//! Both watch the keyboard for the Ctrl double tap (`ctrl_double_tap`), and
//! nothing in that hook can tell which of two instances the tap was meant for —
//! so with both running, one tap would open both cockpits. The rule is that the
//! dev build wins while it runs: that is the one being tested, and the installed
//! copy is only there so the machine still has a working Kavibay when the dev
//! build is stopped.
//!
//! The dev build announces itself by creating a named mutex, and the installed
//! build looks for it on every double tap and steps back when it exists. A
//! named kernel object rather than a file or a port because Windows removes it
//! with the last handle, which a process holds until it exits — a dev build that
//! is killed from the terminal, or crashes, cannot leave a stale "dev is running"
//! behind and silence the installed copy for good. `Local\` keeps it to this
//! logon session, which is also the scope of the keyboard hook.
//!
//! The lookup runs once per double tap, not per keystroke, and costs one
//! `OpenMutexW`. Release builds never create the mutex, so two installed copies
//! (which single instancing prevents anyway) could never silence each other.
//!
//! The global shortcuts (Ctrl+Space, Shift+Ctrl+Space, the quick-action
//! combination) need more than stepping back, because Windows lets only one
//! process hold a combination. The installed copy checks for the mutex once a
//! second and, while a dev build runs, unregisters the ones it holds; when the
//! dev build exits it takes them back. The dev build keeps retrying until the
//! combinations are free — the quick-action one already retries on its own in
//! `quick_action::register_shortcut`, so only the two cockpit ones are retried
//! here.

/// Name of the mutex a running dev build holds.
#[cfg(windows)]
const DEV_BUILD_MUTEX: windows::core::PCWSTR = windows::core::w!("Local\\Kavibay.DevBuildRunning");

/// Mark this process as a running dev build, for as long as it lives.
///
/// The handle is deliberately never closed: closing it would end the
/// announcement, and the process exit closes it anyway. A failure only means
/// the installed copy keeps answering the double tap too, so it is logged and
/// nothing more.
#[cfg(all(windows, debug_assertions))]
pub fn announce() {
    use windows::Win32::System::Threading::CreateMutexW;
    // SAFETY: no security attributes, not taken as owner, a static name.
    match unsafe { CreateMutexW(None, false, DEV_BUILD_MUTEX) } {
        Ok(_handle) => {}
        Err(error) => eprintln!("[dev] could not announce the dev build: {error}"),
    }
}

/// Elsewhere there is nothing to announce.
#[cfg(not(all(windows, debug_assertions)))]
pub fn announce() {}

/// Whether this instance should leave the Ctrl double tap to a dev build.
///
/// Always false in a dev build itself: it is the one that answers.
#[cfg(all(windows, not(debug_assertions)))]
pub fn yields_to_dev_build() -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE};
    // SAFETY: a static name; the handle is closed straight away.
    match unsafe { OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, false, DEV_BUILD_MUTEX) } {
        Ok(handle) => {
            // SAFETY: a handle OpenMutexW just returned.
            let _ = unsafe { CloseHandle(handle) };
            true
        }
        Err(_) => false,
    }
}

#[cfg(not(all(windows, not(debug_assertions))))]
pub fn yields_to_dev_build() -> bool {
    false
}

/// The cockpit shortcuts `run()` registers at startup.
#[cfg(windows)]
const COCKPIT_SHORTCUTS: [&str; 2] = ["Ctrl+Space", "Shift+Ctrl+Space"];

/// How often the installed copy looks for a dev build, and the dev build for
/// free shortcuts. A second is far below anyone's patience after `tauri dev`
/// has compiled, and one `OpenMutexW` per second costs nothing.
#[cfg(windows)]
const POLL: std::time::Duration = std::time::Duration::from_secs(1);

/// Installed copy: hand the global shortcuts to a dev build while one runs.
#[cfg(all(windows, not(debug_assertions)))]
pub fn share_shortcuts_with_dev_build(app: tauri::AppHandle) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

    std::thread::spawn(move || {
        // What this copy let go of, to take back exactly that and nothing more.
        let mut handed_over: Option<Vec<Shortcut>> = None;
        loop {
            std::thread::sleep(POLL);
            let dev_running = yields_to_dev_build();
            match (&handed_over, dev_running) {
                (None, true) => {
                    let mut texts: Vec<String> = COCKPIT_SHORTCUTS
                        .iter()
                        .map(|text| text.to_string())
                        .collect();
                    texts.push(crate::quick_action::configured_shortcut(&app));
                    let mut released = Vec::new();
                    for text in &texts {
                        let Ok(shortcut) = text.parse::<Shortcut>() else {
                            continue;
                        };
                        if app.global_shortcut().is_registered(shortcut)
                            && app.global_shortcut().unregister(shortcut).is_ok()
                        {
                            released.push(shortcut);
                        }
                    }
                    crate::shortcut_log(format!(
                        "dev build running: handed over {} shortcut(s)",
                        released.len()
                    ));
                    handed_over = Some(released);
                }
                (Some(_), false) => {
                    for shortcut in handed_over.take().unwrap_or_default() {
                        if let Err(error) = app.global_shortcut().register(shortcut) {
                            eprintln!("[shortcut] could not take back {shortcut:?}: {error}");
                        }
                    }
                    crate::shortcut_log("dev build gone: shortcuts taken back".to_string());
                }
                _ => {}
            }
        }
    });
}

/// Dev build: claim the cockpit shortcuts once the installed copy lets go.
///
/// `run()` has already tried once; whatever it got stays, and the rest is
/// retried until it is free. No deadline, for the reason
/// `quick_action::register_shortcut` gives: the holder may let go much later.
#[cfg(all(windows, debug_assertions))]
pub fn share_shortcuts_with_dev_build(app: tauri::AppHandle) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

    std::thread::spawn(move || loop {
        let missing: Vec<Shortcut> = COCKPIT_SHORTCUTS
            .iter()
            .filter_map(|text| text.parse::<Shortcut>().ok())
            .filter(|shortcut| !app.global_shortcut().is_registered(*shortcut))
            .collect();
        if missing.is_empty() {
            return;
        }
        std::thread::sleep(POLL);
        for shortcut in missing {
            if app.global_shortcut().register(shortcut).is_ok() {
                crate::shortcut_log(format!("{shortcut:?} registered by the dev build"));
            }
        }
    });
}

/// Elsewhere shortcuts are not shared.
#[cfg(not(windows))]
pub fn share_shortcuts_with_dev_build(_app: tauri::AppHandle) {}
