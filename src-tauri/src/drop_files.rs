use std::{collections::HashMap, path::PathBuf, sync::Mutex};
use tauri::{Manager, State, WebviewWindow, ipc::Response};

#[derive(Default)]
pub struct Drops(Mutex<(u64, HashMap<u64, PathBuf>)>);

// Only paths delivered by the OS can be read. The webview gets single-use
// handles, never a command to read arbitrary local paths.
#[tauri::command]
pub async fn read_drop(id: u64, drops: State<'_, Drops>) -> Result<Response, String> {
    let path = drops.0.lock().unwrap().1.remove(&id).ok_or("Нет файла")?;
    if !tokio::fs::metadata(&path).await.is_ok_and(|m| m.is_file()) {
        return Err("Перетащите файл, а не папку".into());
    }
    let mut bytes = tokio::fs::read(&path).await.map_err(|e| e.to_string())?;
    // Use the same MIME header as stored attachments. Some GTK content
    // types (including PNG) need sample bytes to disambiguate the extension.
    #[cfg(windows)]
    let mime = mime_guess::from_path(&path).first_or_octet_stream();
    #[cfg(target_os = "linux")]
    let (mime, _) = gtk::gio::content_type_guess(Some(&path), &bytes[..bytes.len().min(4096)]);
    bytes.splice(..0, format!("{mime}\n").bytes());
    Ok(Response::new(bytes))
}

pub fn deliver(window: &WebviewWindow, paths: &[PathBuf], x: f64, y: f64) {
    let drops = window.state::<Drops>();
    let mut pending = drops.0.lock().unwrap();
    let (serial, files) = &mut *pending;
    let mut items = Vec::new();
    for path in paths {
        let Some(name) = path.file_name() else {
            continue;
        };
        if !path.is_absolute() {
            continue;
        }
        *serial += 1;
        files.insert(*serial, path.clone());
        items.push(serde_json::json!({"id": *serial, "name": name.to_string_lossy()}));
    }
    let last = *serial;
    drop(pending);
    if items.is_empty() {
        return;
    }
    let payload = serde_json::json!({"files":items,"x":x,"y":y});
    let _ = window.eval(format!("window.jmiroDrop?.({payload})"));
    // Clean up any unclaimed handles (e.g. dropped over a dialog).
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(30 * 60)).await;
        app.state::<Drops>()
            .0
            .lock()
            .unwrap()
            .1
            .retain(|id, _| *id > last);
    });
}
