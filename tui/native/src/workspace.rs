use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub path: PathBuf,
    pub directory: bool,
}

#[derive(Debug, Clone)]
pub struct SearchHit {
    pub path: PathBuf,
    pub line: usize,
    pub column: usize,
    pub preview: String,
}

#[derive(Debug, Clone)]
pub struct Workspace {
    root: PathBuf,
}

impl Workspace {
    pub fn new(root: impl AsRef<Path>) -> io::Result<Self> {
        let root = root.as_ref().canonicalize()?;
        if !root.is_dir() {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "workspace must be a directory"));
        }
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn within(&self, relative: impl AsRef<Path>) -> io::Result<PathBuf> {
        let relative = relative.as_ref();
        if relative.is_absolute() ||
            relative.components().any(|c| !matches!(c, Component::Normal(_) | Component::CurDir)) {
            return Err(io::Error::new(io::ErrorKind::PermissionDenied, "path outside workspace"));
        }
        let full = self.root.join(relative).canonicalize()?;
        if !full.starts_with(&self.root) {
            return Err(io::Error::new(io::ErrorKind::PermissionDenied, "symlink outside workspace"));
        }
        Ok(full)
    }

    pub fn list(&self, dir: impl AsRef<Path>) -> io::Result<Vec<Entry>> {
        let full = self.within(dir)?;
        let mut entries = Vec::new();
        for entry in fs::read_dir(full)? {
            let entry = entry?;
            let ty = entry.file_type()?;
            if ty.is_symlink() { continue; }
            let name = entry.file_name().to_string_lossy().to_string();
            if name == ".git" || name == "node_modules" || name == "target" ||
                name == ".venv" || name == ".cache" { continue; }
            let entry_path = entry.path();
            let relative = entry_path.strip_prefix(&self.root)
                .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
            entries.push(Entry {
                name,
                path: relative.to_path_buf(),
                directory: ty.is_dir(),
            });
        }
        entries.sort_by(|a, b| b.directory.cmp(&a.directory).then_with(|| a.name.cmp(&b.name)));
        Ok(entries)
    }

    pub fn search(&self, needle: &str, max_results: usize) -> io::Result<Vec<SearchHit>> {
        let needle = needle.trim();
        if needle.is_empty() || max_results == 0 { return Ok(Vec::new()); }
        let mut hits = Vec::new();
        let lower_needle = needle.to_lowercase();
        let walker = ignore::WalkBuilder::new(&self.root)
            .hidden(true).follow_links(false).max_filesize(Some(1024 * 1024)).build();
        for entry in walker {
            let entry = match entry { Ok(e) => e, Err(_) => continue };
            if !entry.file_type().is_some_and(|ty| ty.is_file()) { continue; }
            let relative = match entry.path().strip_prefix(&self.root) { Ok(p) => p, Err(_) => continue };
            let bytes = match fs::read(entry.path()) { Ok(b) => b, Err(_) => continue };
            if bytes.contains(&0) { continue; }
            let text = String::from_utf8_lossy(&bytes);
            for (row, line) in text.lines().enumerate() {
                if let Some(column) = line.to_lowercase().find(&lower_needle) {
                    hits.push(SearchHit {
                        path: relative.to_path_buf(),
                        line: row,
                        column,
                        preview: line.trim().chars().take(180).collect(),
                    });
                    if hits.len() >= max_results { return Ok(hits); }
                }
            }
        }
        Ok(hits)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp() -> PathBuf {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("vscode-native-workspace-{}-{suffix}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn list_is_sorted_and_searches_actual_files() {
        let dir = temp();
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(dir.join("src/main.rs"), "fn main() { println!(\"needle\"); }\n").unwrap();
        fs::write(dir.join("note.txt"), "nothing\nneedle here\n").unwrap();
        let ws = Workspace::new(&dir).unwrap();
        assert_eq!(ws.list(".").unwrap()[0].name, "src");
        let matches = ws.search("needle", 5).unwrap();
        assert_eq!(matches.len(), 2);
        assert!(matches.iter().any(|hit| hit.path == Path::new("note.txt") && hit.line == 1));
        assert!(matches.iter().any(|hit| hit.path == Path::new("src/main.rs")));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_escape_paths_and_external_symlinks() {
        let dir = temp();
        let ws = Workspace::new(&dir).unwrap();
        assert!(ws.within("../").is_err());
        assert!(ws.within("/tmp").is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("/tmp", dir.join("external")).unwrap();
            assert!(ws.within("external").is_err());
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
