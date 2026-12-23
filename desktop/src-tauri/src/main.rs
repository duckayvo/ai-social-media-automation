// AI Social Media Automation — bản Windows (không VPS).
// Vỏ Tauri: cửa sổ riêng + khay hệ thống. Backend Node đóng gói kèm (sidecar
// node.exe + resources/backend) chạy DESKTOP_MODE=true trên 127.0.0.1:47821,
// dữ liệu SQLite/media trong app-data. Đóng cửa sổ = thu xuống khay, lịch
// đăng vẫn chạy; "Thoát hẳn" mới dừng backend.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

const PORT: u16 = 47821;
/// Version vỏ app + code đóng gói trong bộ cài này. Override trong app-data
/// chỉ được chạy khi version mới hơn số này.
const SHELL_VERSION: &str = "0.9.1";
/// Backend thoát với mã này = yêu cầu khởi động lại (vừa cập nhật/quay lui).
const RESTART_EXIT_CODE: i32 = 42;

struct BackendState {
    child: Mutex<Option<Child>>,
    quit: AtomicBool,
    spawned_at: Mutex<Option<Instant>>,
    used_override: AtomicBool,
    fallback_done: AtomicBool,
    restart_count: Mutex<u32>,
}

fn parse_version(v: &str) -> (u32, u32, u32) {
    let mut parts = v.split('.').map(|n| n.parse::<u32>().unwrap_or(0));
    (parts.next().unwrap_or(0), parts.next().unwrap_or(0), parts.next().unwrap_or(0))
}

/// Đọc version trong app-override/version.json (backend ghi khi áp dụng cập nhật).
fn override_version(app_data_dir: &std::path::Path) -> Option<String> {
    let raw = std::fs::read_to_string(app_data_dir.join("app-override").join("version.json")).ok()?;
    let marker = "\"version\"";
    let start = raw.find(marker)? + marker.len();
    let rest = &raw[start..];
    let quote = rest.find('"')? + 1;
    let end = rest[quote..].find('"')? + quote;
    let version = rest[quote..end].to_string();
    if version.split('.').count() == 3 { Some(version) } else { None }
}

/// Override dùng chung node_modules đóng gói qua junction (không cần quyền
/// admin trên Windows), nên payload cập nhật chỉ gồm code, không gồm thư viện.
fn ensure_node_modules_junction(override_backend: &std::path::Path, bundled_backend: &std::path::Path) {
    let link = override_backend.join("node_modules");
    if link.exists() {
        return;
    }
    let target = bundled_backend.join("node_modules");
    if !target.exists() {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&target)
            .creation_flags(0x0800_0000)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(not(windows))]
    {
        let _ = std::os::unix::fs::symlink(&target, &link);
    }
}

fn spawn_backend(app: &tauri::AppHandle) -> Option<(Child, bool)> {
    let resource_dir = app.path().resource_dir().ok()?;
    let app_data_dir = app.path().app_data_dir().ok()?;
    let _ = std::fs::create_dir_all(&app_data_dir);
    // node.exe sidecar nằm cạnh file .exe của app sau khi cài (externalBin).
    let exe_dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let bundled_node = exe_dir.join("node.exe");
    let node = if bundled_node.exists() {
        bundled_node
    } else {
        std::path::PathBuf::from("node") // chạy dev
    };
    let bundled_backend = resource_dir.join("backend");
    let bundled_frontend = resource_dir.join("frontend-dist");
    // Cập nhật trong app: ưu tiên code trong app-data/app-override khi mới
    // hơn bản đóng gói. Dữ liệu/token/media trong app-data giữ nguyên.
    let override_dir = app_data_dir.join("app-override");
    let override_entry = override_dir.join("backend").join("dist").join("index.js");
    let use_override = override_entry.exists()
        && override_version(&app_data_dir)
            .map(|v| parse_version(&v) > parse_version(SHELL_VERSION))
            .unwrap_or(false);
    let (backend_dir, frontend_dist, init_sql, migrations_dir) = if use_override {
        ensure_node_modules_junction(&override_dir.join("backend"), &bundled_backend);
        let override_frontend = override_dir.join("frontend");
        let override_init = override_dir.join("backend").join("prisma").join("init.sql");
        (
            override_dir.join("backend"),
            if override_frontend.join("index.html").exists() { override_frontend } else { bundled_frontend.clone() },
            if override_init.exists() { override_init } else { bundled_backend.join("prisma").join("init.sql") },
            override_dir.join("backend").join("prisma").join("migrations"),
        )
    } else {
        (
            bundled_backend.clone(),
            bundled_frontend.clone(),
            bundled_backend.join("prisma").join("init.sql"),
            bundled_backend.join("prisma").join("migrations"),
        )
    };
    let backend_entry = backend_dir.join("dist").join("index.js");
    let mut cmd = Command::new(node);
    cmd.arg(&backend_entry)
        .env("DESKTOP_MODE", "true")
        .env("DESKTOP_PORT", PORT.to_string())
        .env("APP_DATA_DIR", &app_data_dir)
        .env("FRONTEND_DIST", &frontend_dist)
        .env("DESKTOP_INIT_SQL", &init_sql)
        .env("DESKTOP_MIGRATIONS_DIR", &migrations_dir)
        .env("SHELL_VERSION", SHELL_VERSION)
        .env("DESKTOP_SUPERVISED", "true")
        .env("BUNDLED_BACKEND_DIR", &bundled_backend)
        .env("BUNDLED_FRONTEND_DIST", &bundled_frontend)
        .current_dir(&backend_dir)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: không hiện cửa sổ console
    }
    cmd.spawn().ok().map(|child| (child, use_override))
}

/// Bản override sập ngay khi khởi động: ghi nhận version hỏng, chuyển override
/// sang thư mục failed (không xoá), khôi phục bản prev nếu có.
fn rollback_failed_override(app: &tauri::AppHandle) {
    let Ok(app_data_dir) = app.path().app_data_dir() else { return };
    let override_dir = app_data_dir.join("app-override");
    if !override_dir.exists() {
        return;
    }
    if let Some(version) = override_version(&app_data_dir) {
        let updates_dir = app_data_dir.join("updates");
        let _ = std::fs::create_dir_all(&updates_dir);
        let _ = std::fs::write(
            updates_dir.join("last-failed.json"),
            format!("{{\"version\":\"{}\"}}", version),
        );
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let failed_dir = app_data_dir.join(format!("app-override-failed-{}", stamp));
    if std::fs::rename(&override_dir, &failed_dir).is_ok() {
        let prev_dir = app_data_dir.join("app-override-prev");
        if prev_dir.exists() {
            let _ = std::fs::rename(&prev_dir, &override_dir);
        }
    }
}

/// Giám sát backend: mã thoát 42 = khởi động lại (vừa cập nhật); sập nhanh
/// khi đang chạy override = tự quay lui bản trước rồi khởi động lại.
fn supervise_backend(app: tauri::AppHandle) {
    loop {
        std::thread::sleep(Duration::from_millis(500));
        let state = app.state::<BackendState>();
        if state.quit.load(Ordering::SeqCst) {
            return;
        }
        // Kiểm tra tiến trình con trong phạm vi khoá ngắn, thả khoá trước khi
        // khởi động lại để tránh tự khoá chính mình.
        let exited: Option<(i32, Duration)> = {
            let mut guard = state.child.lock().unwrap();
            match guard.as_mut() {
                Some(child) => match child.try_wait() {
                    Ok(Some(status)) => {
                        *guard = None;
                        let uptime = state
                            .spawned_at
                            .lock()
                            .unwrap()
                            .map(|t| t.elapsed())
                            .unwrap_or(Duration::from_secs(999));
                        Some((status.code().unwrap_or(-1), uptime))
                    }
                    _ => None,
                },
                None => None,
            }
        };
        let Some((code, uptime)) = exited else { continue };
        let should_restart = if code == RESTART_EXIT_CODE {
            let mut count = state.restart_count.lock().unwrap();
            *count += 1;
            *count <= 20
        } else if code != 0
            && uptime < Duration::from_secs(30)
            && state.used_override.load(Ordering::SeqCst)
            && !state.fallback_done.swap(true, Ordering::SeqCst)
        {
            rollback_failed_override(&app);
            true
        } else {
            false
        };
        if !should_restart {
            continue;
        }
        if let Some((child, used_override)) = spawn_backend(&app) {
            *state.child.lock().unwrap() = Some(child);
            *state.spawned_at.lock().unwrap() = Some(Instant::now());
            state.used_override.store(used_override, Ordering::SeqCst);
        }
    }
}

fn wait_backend_ready(timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if TcpStream::connect(("127.0.0.1", PORT)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    false
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app); // mở lần hai chỉ đưa cửa sổ cũ lên
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(BackendState {
            child: Mutex::new(None),
            quit: AtomicBool::new(false),
            spawned_at: Mutex::new(None),
            used_override: AtomicBool::new(false),
            fallback_done: AtomicBool::new(false),
            restart_count: Mutex::new(0),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            if let Some((child, used_override)) = spawn_backend(&handle) {
                let state = handle.state::<BackendState>();
                *state.child.lock().unwrap() = Some(child);
                *state.spawned_at.lock().unwrap() = Some(Instant::now());
                state.used_override.store(used_override, Ordering::SeqCst);
            }
            let supervisor_handle = handle.clone();
            std::thread::spawn(move || supervise_backend(supervisor_handle));
            let ready = wait_backend_ready(Duration::from_secs(30));
            if !ready {
                eprintln!("[desktop] backend chưa sẵn sàng sau 30 giây");
            }

            let url: tauri::Url = format!("http://localhost:{PORT}/").parse().unwrap();
            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::External(url),
            )
            .title("AI Social Media Automation")
            .inner_size(1280.0, 860.0)
            .min_inner_size(960.0, 640.0)
            .build()?;

            // Đóng cửa sổ = thu xuống khay hệ thống, lịch đăng vẫn chạy nền.
            let win = window.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = win.hide();
                }
            });

            // Khay hệ thống: Mở ứng dụng / Tự khởi động cùng Windows / Thoát hẳn.
            let open_item = MenuItem::with_id(app, "open", "Mở ứng dụng", true, None::<&str>)?;
            let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
            let autostart_item = CheckMenuItem::with_id(
                app,
                "autostart",
                "Tự khởi động cùng Windows",
                true,
                autostart_enabled,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Thoát hẳn", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &autostart_item, &quit_item])?;
            let autostart_check = autostart_item.clone();
            TrayIconBuilder::with_id("main-tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("AI Social Media Automation — đang chạy nền, lịch đăng hoạt động")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "open" => show_main(app),
                    "autostart" => {
                        let manager = app.autolaunch();
                        if manager.is_enabled().unwrap_or(false) {
                            let _ = manager.disable();
                            let _ = autostart_check.set_checked(false);
                        } else {
                            let _ = manager.enable();
                            let _ = autostart_check.set_checked(true);
                        }
                    }
                    "quit" => {
                        let state = app.state::<BackendState>();
                        state.quit.store(true, Ordering::SeqCst);
                        if let Some(mut child) = state.child.lock().unwrap().take() {
                            let _ = child.kill();
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("không khởi động được ứng dụng");
}
