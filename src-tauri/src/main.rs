#![cfg_attr(windows, windows_subsystem = "windows")]
mod drop_files;
mod preview;
mod store;

use base64::{Engine, prelude::BASE64_STANDARD};
use std::{env, fs, path::PathBuf, time::Duration};
use tauri::{
    Manager, WebviewWindowBuilder,
    ipc::{InvokeBody, Request, Response},
    webview::NewWindowResponse,
};
#[cfg(target_os = "linux")]
use webkit2gtk::{SettingsExt, WebViewExt};

#[cfg(target_os = "linux")]
#[tauri::command]
fn clipboard() -> Result<serde_json::Value, String> {
    let cb = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
    let text = cb.wait_for_text().unwrap_or_default();
    let image = cb
        .wait_for_image()
        .map(|pic| pic.save_to_bufferv("png", &[]))
        .transpose()
        .map_err(|e| e.to_string())?;
    Ok(
        serde_json::json!({"text":text.as_str(),"image":image.map(|bytes|BASE64_STANDARD.encode(bytes))}),
    )
}

#[cfg(windows)]
#[tauri::command]
fn clipboard() -> Result<serde_json::Value, String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    let text = cb.get_text().unwrap_or_default();
    let image = cb.get_image().ok().and_then(|img| {
        let mut bytes = Vec::new();
        let mut encoder = png::Encoder::new(&mut bytes, img.width as u32, img.height as u32);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder
            .write_header()
            .ok()?
            .write_image_data(&img.bytes)
            .ok()?;
        Some(BASE64_STANDARD.encode(bytes))
    });
    Ok(serde_json::json!({"text": text, "image": image}))
}

// Inspect the release redirect without fetching an installer or sending credentials.
#[tauri::command]
async fn latest_release(client: tauri::State<'_, reqwest::Client>) -> Result<String, String> {
    let response = client
        .head("https://github.com/KIFOKO/jmiro-2/releases/latest")
        .timeout(Duration::from_secs(6))
        .send()
        .await
        .map_err(|_| "network")?;
    response
        .headers()
        .get(reqwest::header::LOCATION).ok_or("release")?
        .to_str()
        .map(str::to_owned)
        .map_err(|_| "release".into())
}

// Only native clients send the protocol. Never forward a credential on redirects.
#[tauri::command]
async fn server_request(
    client: tauri::State<'_, reqwest::Client>,
    origin: String,
    body: String,
    token: String,
) -> Result<String, String> {
    let mut url = preview::web_url(&origin)?;
    url.set_path("/jmiro");
    let mut res = client
        .post(url)
        .header("content-type", "application/json")
        .header("x-jmiro", "1")
        .bearer_auth(token)
        .timeout(Duration::from_secs(
            if body.len() > 1_000_000 || body.contains("\"download\"") {
                90
            } else {
                5
            },
        ))
        .body(body)
        .send()
        .await
        .map_err(|_| "network")?;
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "network")? {
        if bytes.len() + chunk.len() > 38 * 1024 * 1024 {
            return Err("size".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).map_err(|_| "network".into())
}

#[tauri::command]
async fn open(url: String) -> Result<(), String> {
    let target = preview::web_url(&url)?;
    #[cfg(windows)]
    return open::that(target.as_str()).map_err(|e| e.to_string());
    #[cfg(target_os = "linux")]
    {
        let status = tokio::process::Command::new("xdg-open")
            .arg(target.as_str())
            .status()
            .await
            .map_err(|e| e.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err("Не удалось открыть ссылку".into())
        }
    }
}

#[tauri::command]
async fn convert(request: Request<'_>) -> Result<Response, String> {
    let ext = request
        .headers()
        .get("x-extension")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    if !matches!(
        ext,
        "doc" | "docx" | "ppt" | "pptx" | "odt" | "odp" | "rtf" | "txt"
    ) {
        return Err("Формат не поддерживается".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Нет файла".into());
    };
    office(ext, bytes).await.map(Response::new)
}

async fn office(ext: &str, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let input = dir.path().join(format!("source.{ext}"));
    tokio::fs::write(&input, bytes)
        .await
        .map_err(|e| e.to_string())?;
    let profile = url::Url::from_directory_path(dir.path().join("profile"))
        .map_err(|_| "Некорректный путь")?;
    #[cfg(target_os = "linux")]
    let bin = "libreoffice";
    #[cfg(windows)]
    let bin = PathBuf::from(env::var_os("ProgramFiles").ok_or("ProgramFiles")?)
        .join("LibreOffice/program/soffice.com");
    let mut cmd = tokio::process::Command::new(bin);
    cmd.kill_on_drop(true)
        .arg(format!("-env:UserInstallation={profile}"))
        .args([
            "--headless",
            "--norestore",
            "--convert-to",
            "pdf",
            "--outdir",
        ])
        .arg(dir.path())
        .arg(input);
    let output = tokio::time::timeout(Duration::from_secs(90), cmd.output())
        .await
        .map_err(|_| "LibreOffice не ответил за 90 с")?
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "Для импорта установите LibreOffice".to_string()
            } else {
                e.to_string()
            }
        })?;
    if !output.status.success() {
        return Err("Ошибка LibreOffice".into());
    }
    tokio::fs::read(dir.path().join("source.pdf"))
        .await
        .map_err(|_| "LibreOffice не смог преобразовать файл".into())
}

#[tauri::command]
fn finish_close(window: tauri::WebviewWindow) {
    let _ = window.destroy();
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(feature = "automation")]
    let profile = env::var_os("JMIRO_PROFILE").map(PathBuf::from);
    #[cfg(not(feature = "automation"))]
    let profile: Option<PathBuf> = None;
    let builder = if profile.is_some() {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
    };
    builder
        .manage(
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .expect("HTTP"),
        )
        .invoke_handler(tauri::generate_handler![
            latest_release,
            server_request,
            drop_files::read_drop,
            clipboard,
            open,
            convert,
            preview::preview,
            store::read_data,
            store::write_data,
            finish_close
        ])
        .setup(move |app| setup(app, profile))
        .run(tauri::generate_context!())
        .expect("Не удалось запустить Jmiro 2");
}

fn setup(app: &mut tauri::App, profile: Option<PathBuf>) -> Result<(), Box<dyn std::error::Error>> {
    let db = store::Store(
        profile
            .clone()
            .unwrap_or(app.path().app_data_dir()?.join("boards")),
    );
    if env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--import")) {
        let src = env::args_os().nth(2).ok_or("Укажите каталог экспорта")?;
        if let Err(e) = db.import(&PathBuf::from(src)) {
            eprintln!("Не удалось перенести доски: {e}");
            std::process::exit(1)
        }
        println!("Доски перенесены в {}", db.0.display());
        std::process::exit(0)
    }
    fs::create_dir_all(db.0.join("files"))?;
    app.manage(db);
    app.manage(drop_files::Drops::default());
    let builder = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
        .maximized(profile.is_none())
        .on_navigation(|url| {
            ((url.scheme() == "tauri" && url.host_str() == Some("localhost"))
                || (cfg!(windows)
                    && url.scheme() == "http"
                    && url.host_str() == Some("tauri.localhost")))
                && matches!(url.path(), "" | "/" | "/index.html")
        })
        .on_new_window(|_, _| NewWindowResponse::Deny);
    #[cfg(feature = "automation")]
    let builder = if let Some(dir) = profile {
        let script = if env::var_os("JMIRO_BENCH").is_some() {
            include_str!("../../tests/bench/workload.js")
        } else {
            ""
        };
        builder
            .inner_size(1440., 903.)
            .data_directory(dir.join("webview"))
            .initialization_script(format!(
                r#"
                function report(s){{ document.title="BENCH "+s }};
                addEventListener("error",e=>report("error "+e.message));
                addEventListener("unhandledrejection",e=>report("error "+e.reason));
                addEventListener("DOMContentLoaded",()=>{{ {script} }});
                "#
            ))
            .on_document_title_changed(|_, s| {
                if s.starts_with("BENCH ") {
                    println!("{s}")
                }
            })
    } else {
        builder
    };
    let window = builder.build()?;
    #[cfg(target_os = "linux")]
    window.with_webview(|view| {
        if let Some(settings) = view.inner().settings() {
            settings.set_enable_fullscreen(true);
            settings.set_enable_webgl(true);
        }
    })?;
    let win = window.clone();
    // Blur any open editor, flush the last snapshot, then destroy the window.
    const FLUSH: &str = "if (window.jmiroClose) window.jmiroClose(); else window.__TAURI_INTERNALS__.invoke('finish_close')";
    window.on_window_event(move |event| {
        // Wry forwards GTK widget coordinates, already in logical pixels.
        if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, position }) = event
        {
            let scale = if cfg!(windows) {
                win.scale_factor().unwrap_or(1.)
            } else {
                1.
            };
            drop_files::deliver(&win, paths, position.x / scale, position.y / scale);
        }
        if let tauri::WindowEvent::CloseRequested { api, .. } = event
            && win.eval(FLUSH).is_ok()
        {
            api.prevent_close();
        }
    });
    Ok(())
}
