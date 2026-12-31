use serde::Deserialize;
use std::{
    collections::HashSet,
    fs,
    io::{self, BufRead, BufReader, Write},
    path::{Path, PathBuf},
};
use tauri::{
    State,
    ipc::{InvokeBody, Request, Response},
};

pub struct Store(pub PathBuf);

fn invalid() -> io::Error {
    io::Error::other("Некорректный формат данных Jmiro")
}

fn filename(key: &str) -> io::Result<&str> {
    key.strip_prefix("file:")
        .filter(|s| {
            !s.is_empty() && s.len() <= 64 && s.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')
        })
        .ok_or_else(invalid)
}

#[derive(Deserialize)]
struct Archive {
    version: u32,
    workspace: Workspace,
}
#[derive(Deserialize)]
struct Workspace {
    active: String,
    boards: Vec<Board>,
    #[serde(rename = "light")]
    _light: bool,
}
#[derive(Deserialize)]
struct Board {
    id: String,
    #[serde(rename = "name")]
    _name: String,
    #[serde(rename = "icon")]
    _icon: String,
    cam: Camera,
    blocks: Vec<Block>,
}
#[derive(Deserialize)]
struct Camera {
    x: f64,
    y: f64,
    z: f64,
}
#[derive(Deserialize)]
struct Block {
    id: String,
    kind: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    src: Option<String>,
    thumb: Option<String>,
    url: Option<String>,
}

fn validate(bytes: &[u8]) -> io::Result<HashSet<String>> {
    let a: Archive = serde_json::from_slice(bytes)?;
    let mut ids = HashSet::new();
    let mut used = HashSet::new();
    for b in a.workspace.boards {
        if b.id.is_empty()
            || !ids.insert(b.id)
            || !(0.001..=100.0).contains(&b.cam.z)
            || !b.cam.x.is_finite()
            || !b.cam.y.is_finite()
        {
            return Err(invalid());
        }
        let mut blocks = HashSet::new();
        for item in b.blocks {
            if item.id.is_empty()
                || !blocks.insert(item.id)
                || item.kind.is_empty()
                || ![item.x, item.y, item.w, item.h]
                    .iter()
                    .all(|v| v.is_finite())
            {
                return Err(invalid());
            }
            if item.kind == "link" {
                crate::preview::web_url(item.url.as_deref().unwrap_or_default())
                    .map_err(|_| invalid())?;
            }
            for key in [item.src, item.thumb].into_iter().flatten() {
                if key.starts_with("file:") {
                    used.insert(filename(&key)?.to_owned());
                }
            }
        }
    }
    if a.version != 1 || !ids.contains(&a.workspace.active) {
        return Err(invalid());
    }
    Ok(used)
}

// Never overwrite the original file in place, even on a full disk.
fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().ok_or_else(invalid)?)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}

impl Store {
    fn load(&self) -> io::Result<Vec<u8>> {
        let file = self.0.join("workspace.json");
        if !file.try_exists()? {
            return Ok(Vec::new());
        }
        let bytes = fs::read(file)?;
        let used = validate(&bytes)?;
        let files = self.0.join("files");
        for name in &used {
            if !files.join(name).is_file() {
                return Err(io::Error::other(format!("Нет вложения {name}")));
            }
        }
        // Undo is session-local. Only collect after a complete, validated startup.
        for entry in fs::read_dir(files)?.flatten() {
            if let Some(name) = entry.file_name().to_str()
                && !used.contains(name)
                && filename(&format!("file:{name}")).is_ok()
            {
                let _ = fs::remove_file(entry.path());
            }
        }
        Ok(bytes)
    }

    pub fn import(&self, source: &Path) -> io::Result<()> {
        if self.0.try_exists()? {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "Хранилище уже существует",
            ));
        }
        let bytes = fs::read(source.join("workspace.json"))?;
        let used = validate(&bytes)?;
        let parent = self.0.parent().ok_or_else(invalid)?;
        fs::create_dir_all(parent)?;
        let stage = tempfile::tempdir_in(parent)?;
        let files = stage.path().join("files");
        fs::create_dir(&files)?;
        for name in used {
            let path = source.join("files").join(&name);
            if !path.symlink_metadata()?.is_file() {
                return Err(invalid());
            }
            let mut reader = BufReader::new(fs::File::open(&path)?);
            let mut header = String::new();
            if reader.read_line(&mut header)? > 256
                || !header.ends_with('\n')
                || reader.fill_buf()?.is_empty()
            {
                return Err(invalid());
            }
            fs::copy(path, files.join(name))?;
        }
        write_atomic(&stage.path().join("workspace.json"), &bytes)?;
        fs::rename(stage.path(), &self.0)
    }
}

#[tauri::command]
pub async fn read_data(key: String, store: State<'_, Store>) -> Result<Response, String> {
    let root = store.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if key == "workspace" {
            Store(root).load()
        } else {
            fs::read(root.join("files").join(filename(&key)?))
        }
    })
    .await
    .map_err(|e| e.to_string())?
    .map(Response::new)
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn write_data(request: Request<'_>, store: State<'_, Store>) -> Result<(), String> {
    let key = request
        .headers()
        .get("x-key")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing key")?;
    let path = if key == "workspace" {
        store.0.join("workspace.json")
    } else {
        store
            .0
            .join("files")
            .join(filename(key).map_err(|e| e.to_string())?)
    };
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary".into());
    };
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || write_atomic(&path, &bytes))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migration_is_all_or_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store(dir.path().join("data"));
        let src = dir.path().join("export");
        fs::create_dir_all(src.join("files")).unwrap();
        let json=br#"{"version":1,"workspace":{"light":true,"active":"b","boards":[{"id":"b","name":"","icon":"","cam":{"x":0,"y":0,"z":1},"blocks":[{"id":"i","kind":"image","x":0,"y":0,"w":1,"h":1,"src":"file:aa"}]}]}}"#;
        fs::write(src.join("workspace.json"), json).unwrap();
        assert!(db.import(&src).is_err());
        assert!(!db.0.exists());
        fs::write(src.join("files/aa"), b"image/png\nabc").unwrap();
        db.import(&src).unwrap();
        assert!(db.import(&src).is_err());
        assert_eq!(json.as_slice(), db.load().unwrap());
        assert_eq!(fs::read(db.0.join("files/aa")).unwrap(), b"image/png\nabc");
        assert!(filename("file:../../b").is_err());
        assert!(validate(&json.map(|c| if c == b'1' { b'2' } else { c })).is_err());
    }
}
