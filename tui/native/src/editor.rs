use crate::workspace::Workspace;
use ropey::Rope;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct Document {
    pub path: PathBuf,
    pub text: Rope,
    pub row: usize,
    pub column: usize,
    pub dirty: bool,
    pub scroll: usize,
}

impl Document {
    pub fn open(workspace: &Workspace, path: impl AsRef<Path>) -> io::Result<Self> {
        let path = workspace.within(path)?;
        let metadata = fs::metadata(&path)?;
        if !metadata.is_file() || metadata.len() > 4 * 1024 * 1024 {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "file unavailable or too large"));
        }
        let bytes = fs::read(&path)?;
        if bytes.contains(&0) {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "binary files cannot be edited"));
        }
        let text = String::from_utf8(bytes)
            .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
        Ok(Self { path, text: Rope::from_str(&text), row: 0, column: 0, dirty: false, scroll: 0 })
    }

    pub fn line(&self, row: usize) -> String {
        if row >= self.text.len_lines() { return String::new(); }
        self.text.line(row).to_string().trim_end_matches(['\n', '\r']).to_string()
    }

    pub fn line_len(&self, row: usize) -> usize {
        self.line(row).chars().count()
    }

    pub fn cursor_index(&self) -> usize {
        let row = self.row.min(self.text.len_lines().saturating_sub(1));
        self.text.line_to_char(row) + self.column.min(self.line_len(row))
    }

    pub fn insert(&mut self, value: &str) {
        let index = self.cursor_index();
        self.text.insert(index, value);
        for ch in value.chars() {
            if ch == '\n' { self.row += 1; self.column = 0; }
            else { self.column += 1; }
        }
        self.dirty = true;
    }

    pub fn backspace(&mut self) {
        let index = self.cursor_index();
        if index == 0 { return; }
        self.text.remove(index - 1..index);
        self.dirty = true;
        if self.column > 0 { self.column -= 1; }
        else {
            self.row = self.row.saturating_sub(1);
            self.column = self.line_len(self.row);
        }
    }

    pub fn delete(&mut self) {
        let index = self.cursor_index();
        if index < self.text.len_chars() {
            self.text.remove(index..index + 1);
            self.dirty = true;
        }
    }

    pub fn move_cursor(&mut self, dx: isize, dy: isize) {
        let rows = self.text.len_lines();
        self.row = self.row.saturating_add_signed(dy).min(rows.saturating_sub(1));
        self.column = self.column.saturating_add_signed(dx).min(self.line_len(self.row));
    }

    pub fn save(&mut self) -> io::Result<()> {
        fs::write(&self.path, self.text.to_string())?;
        self.dirty = false;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rope_editing_supports_unicode_and_newlines() {
        let mut doc = Document {
            path: PathBuf::from("sample"), text: Rope::from_str("abc\nλz"), row: 0, column: 3,
            dirty: false, scroll: 0,
        };
        doc.insert("\nhello");
        assert_eq!(doc.text.to_string(), "abc\nhello\nλz");
        assert_eq!((doc.row, doc.column), (1, 5));
        doc.backspace();
        assert_eq!(doc.line(1), "hell");
        doc.move_cursor(0, 1);
        assert_eq!(doc.row, 2);
        assert_eq!(doc.line(2), "λz");
    }
}
