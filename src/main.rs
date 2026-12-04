use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{NewWindowResponse, PermissionKind, PermissionResponse},
    Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_utils::config::BackgroundThrottlingPolicy;

fn copy_to_clipboard(text: &str) {
    #[cfg(target_os = "linux")]
    {
        use std::io::Write;
        use std::process::{Command, Stdio};
        if let Ok(mut child) = Command::new("wl-copy").stdin(Stdio::piped()).spawn() {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(text.as_bytes());
            }
        }
    }
}

fn is_internal_whatsapp_url(url: &tauri::Url) -> bool {
    match url.scheme() {
        "http" | "https" => url
            .host_str()
            .map(|h| {
                h == "whatsapp.com"
                    || h.ends_with(".whatsapp.com")
                    || h == "whatsapp.net"
                    || h.ends_with(".whatsapp.net")
            })
            .unwrap_or(false),
        _ => true,
    }
}

fn main() {
    // Enable zero-copy GPU DMA-BUF & multi-threaded Skia GPU painting on primary Intel Iris Xe (i915)
    #[cfg(target_os = "linux")]
    {
        for (key, val) in [
            ("DRI_PRIME", "0"),
            ("WEBKIT_SKIA_GPU_PAINTING_THREADS", "2"),
        ] {
            if std::env::var_os(key).is_none() {
                std::env::set_var(key, val);
            }
        }
    }

    let app_version = env!("CARGO_PKG_VERSION");
    let app_title = format!("WhatsApp v{}", app_version);

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // If already running, focus existing window instead of opening a second instance
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(move |app| {
            // Load tray icon
            let tray_icon = app
                .default_window_icon()
                .cloned()
                .unwrap_or_else(|| {
                    let icon_bytes = include_bytes!("../icons/32x32.png");
                    Image::from_bytes(icon_bytes).expect("Failed to load tray icon")
                });

            // Create main window dynamically with initialization script & background active settings
            let lock_script = include_str!("lock.js");
            let window = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::External("https://web.whatsapp.com".parse().expect("Valid URL")),
            )
            .title(&app_title)
            .inner_size(1150.0, 780.0)
            .min_inner_size(650.0, 500.0)
            .resizable(true)
            .user_agent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36")
            .background_throttling(BackgroundThrottlingPolicy::Throttle)
            .on_permission_request(|_wv, kind| match kind {
                PermissionKind::Notifications => PermissionResponse::Allow,
                _ => PermissionResponse::Allow,
            })
            .on_new_window(|url, _features| {
                if matches!(url.scheme(), "http" | "https" | "mailto" | "tel") {
                    copy_to_clipboard(url.as_str());
                    NewWindowResponse::Deny
                } else {
                    NewWindowResponse::Allow
                }
            })
            .on_navigation(|url| {
                if is_internal_whatsapp_url(url) {
                    true
                } else {
                    copy_to_clipboard(url.as_str());
                    false
                }
            })
            .on_document_title_changed(|_window, new_title| {
                if new_title.starts_with("__WA_NOTIF__:") {
                    let sender = new_title["__WA_NOTIF__:".len()..].trim();
                    let sender_display = if sender.is_empty() { "Biri" } else { sender };

                    // KDE Plasma native notification (Only sender name, no message body for privacy)
                    let icon_path = "/home/mustafao/.gemini/antigravity/scratch/whatsapp-desktop/icons/512x512.png";
                    let _ = std::process::Command::new("notify-send")
                        .arg("-a").arg("WhatsApp")
                        .arg("-i").arg(icon_path)
                        .arg("WhatsApp")
                        .arg(format!("Yeni mesaj: {}", sender_display))
                        .spawn();
                }
            })
            .initialization_script(lock_script)
            .build()?;

            // Tune WebKitGTK directly on Linux for maximum GPU acceleration, 2D canvas speed & image caching
            #[cfg(target_os = "linux")]
            {
                let _ = window.with_webview(|platform_webview| {
                    use std::cell::Cell;
                    use std::time::{Duration, Instant};
                    use webkit2gtk::{
                        CacheModel, HardwareAccelerationPolicy, SettingsExt, WebContextExt,
                        WebViewExt,
                    };

                    let wv = platform_webview.inner();

                    if let Some(settings) = wv.settings() {
                        settings.set_enable_webgl(true);
                        settings.set_enable_page_cache(true);
                        settings.set_enable_smooth_scrolling(true);
                        settings.set_enable_media_capabilities(true);
                        settings.set_hardware_acceleration_policy(
                            HardwareAccelerationPolicy::Always,
                        );
                    }

                    if let Some(ctx) = wv.context() {
                        ctx.set_cache_model(CacheModel::WebBrowser);
                    }

                    // Auto-recover if WebKitWebProcess crashes (rate-limited to avoid loops)
                    let last_reload = Cell::new(Instant::now() - Duration::from_secs(10));
                    wv.connect_web_process_terminated(move |wv, _reason| {
                        if last_reload.get().elapsed() >= Duration::from_secs(3) {
                            last_reload.set(Instant::now());
                            wv.reload();
                        }
                    });
                });
            }

            // Build Tray Context Menu
            let title_item = MenuItem::with_id(app, "info", &app_title, false, None::<&str>)?;
            let lock_item = MenuItem::with_id(app, "lock", "🔒 Uygulamayı Kilitle", true, None::<&str>)?;
            let pin_item = MenuItem::with_id(app, "change_pin", "🔑 PIN Ayarla / Değiştir", true, None::<&str>)?;
            let toggle_item = MenuItem::with_id(app, "toggle", "Göster / Gizle", true, None::<&str>)?;
            let reload_item = MenuItem::with_id(app, "reload", "Yeniden Yükle", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;
            let menu = Menu::with_items(
                app,
                &[&title_item, &lock_item, &pin_item, &toggle_item, &reload_item, &quit_item],
            )?;

            // Setup System Tray
            let _tray = TrayIconBuilder::new()
                .icon(tray_icon)
                .tooltip(&app_title)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "lock" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.eval("if (window.__waLock) window.__waLock();");
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "change_pin" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.eval("if (window.__waChangePin) window.__waChangePin();");
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "toggle" => {
                        if let Some(window) = app.get_webview_window("main") {
                            if window.is_visible().unwrap_or(false) {
                                let _ = window.hide();
                            } else {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                    }
                    "reload" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.eval("window.location.reload();");
                        }
                    }
                    "quit" => {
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
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            if window.is_visible().unwrap_or(false) {
                                let _ = window.hide();
                            } else {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Prevent window from closing, lock & hide to system tray instead
                api.prevent_close();
                if let Some(wv) = window.app_handle().get_webview_window(window.label()) {
                    let _ = wv.eval("if (window.__waLock) window.__waLock();");
                }
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
