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
use webkit2gtk::{SettingsExt, WebViewExt};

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

#[tauri::command]
async fn open(url: String) -> Result<(), String> {
    let target = preview::web_url(&url)?;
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
    let mut cmd = tokio::process::Command::new("libreoffice");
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
        .invoke_handler(tauri::generate_handler![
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
            url.scheme() == "tauri"
                && url.host_str() == Some("localhost")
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
            drop_files::deliver(&win, paths, position.x, position.y);
        }
        if let tauri::WindowEvent::CloseRequested { api, .. } = event
            && win.eval(FLUSH).is_ok()
        {
            api.prevent_close();
        }
    });
    Ok(())
}
