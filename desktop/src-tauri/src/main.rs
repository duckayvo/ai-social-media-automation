// AI Social Media Automation — bản Windows (không VPS).
// Vỏ Tauri: cửa sổ riêng + khay hệ thống. Backend Node đóng gói kèm (sidecar
// node.exe + resources/backend) chạy DESKTOP_MODE=true trên 127.0.0.1:47821,
// dữ liệu SQLite/media trong app-data. Đóng cửa sổ = thu xuống khay, lịch
// đăng vẫn chạy; "Thoát hẳn" mới dừng backend.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

const PORT: u16 = 47821;

struct Backend(Mutex<Option<Child>>);

fn spawn_backend(app: &tauri::AppHandle) -> Option<Child> {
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
    let backend_entry = resource_dir.join("backend").join("dist").join("index.js");
    let mut cmd = Command::new(node);
    cmd.arg(&backend_entry)
        .env("DESKTOP_MODE", "true")
        .env("DESKTOP_PORT", PORT.to_string())
        .env("APP_DATA_DIR", &app_data_dir)
        .env("FRONTEND_DIST", resource_dir.join("frontend-dist"))
        .env(
            "DESKTOP_INIT_SQL",
            resource_dir.join("backend").join("prisma").join("init.sql"),
        )
        .current_dir(resource_dir.join("backend"))
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: không hiện cửa sổ console
    }
    cmd.spawn().ok()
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
        .manage(Backend(Mutex::new(None)))
        .setup(|app| {
            let handle = app.handle().clone();
            let child = spawn_backend(&handle);
            *handle.state::<Backend>().0.lock().unwrap() = child;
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
                        if let Some(mut child) =
                            app.state::<Backend>().0.lock().unwrap().take()
                        {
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
