use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ChangedFile {
    pub path: PathBuf,
    pub index: char,
    pub worktree: char,
}
#[derive(Clone, Debug, Default)]
pub struct GitStatus {
    pub branch: String,
    pub files: Vec<ChangedFile>,
}
#[derive(Debug, Clone)]
pub struct GitService {
    root: PathBuf,
}
impl GitService {
    pub fn new(workspace: &Path) -> io::Result<Self> {
        let output = Command::new("git").arg("-C").arg(workspace)
            .args(["rev-parse","--show-toplevel"]).output()?;
        if !output.status.success() {
            return Err(io::Error::new(io::ErrorKind::NotFound, "not a Git repository"));
        }
        let root = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(Self { root: PathBuf::from(root) })
    }

    fn git(&self, args: &[&str]) -> io::Result<Output> {
        let output = Command::new("git").arg("-C").arg(&self.root).args(args).output()?;
        if !output.status.success() {
            let error = String::from_utf8_lossy(&output.stderr);
            return Err(io::Error::other(error.trim().to_string()));
        }
        Ok(output)
    }
    pub fn root(&self) -> &Path { &self.root }
    pub fn status(&self) -> io::Result<GitStatus> {
        let branch = self.git(&["branch","--show-current"])?;
        let branch = String::from_utf8_lossy(&branch.stdout).trim().to_string();
        let data = self.git(&["status","--porcelain=v1","-z","--untracked-files=all"])?;
        let mut files = Vec::new();
        let mut chunks = data.stdout.split(|byte| *byte == 0).filter(|v| !v.is_empty());
        while let Some(record) = chunks.next() {
            if record.len() < 4 || record[2] != b' ' { continue; }
            let index = record[0] as char;
            let worktree = record[1] as char;
            // Under porcelain -z the first rename path is the destination.
            if index == 'R' || index == 'C' || worktree == 'R' || worktree == 'C' {
                chunks.next();
            }
            let path = PathBuf::from(String::from_utf8_lossy(&record[3..]).into_owned());
            files.push(ChangedFile { path, index, worktree });
        }
        Ok(GitStatus { branch, files })
    }
    fn checked_path(&self, path: &Path) -> io::Result<String> {
        use std::path::Component;
        if path.as_os_str().is_empty() || path.is_absolute()
          || path.components().any(|c| !matches!(c, Component::Normal(_))) {
            return Err(io::Error::new(io::ErrorKind::PermissionDenied, "invalid Git path"));
        }
        Ok(path.to_string_lossy().to_string())
    }
    pub fn stage(&self, path: &Path) -> io::Result<()> {
        let path = self.checked_path(path)?;
        self.git(&["add", "--", &path])?;
        Ok(())
    }
    pub fn unstage(&self, path: &Path) -> io::Result<()> {
        let path = self.checked_path(path)?;
        // Support unborn branches without a HEAD commit.
        if self.git(&["rev-parse","--verify","HEAD"]).is_ok() {
            self.git(&["reset","-q","HEAD","--",&path])?;
        } else {
            self.git(&["rm","--cached","-q","--",&path])?;
        }
        Ok(())
    }
    pub fn diff(&self, path: &Path, staged: bool) -> io::Result<String> {
        let path = self.checked_path(path)?;
        let args = if staged { vec!["diff","--cached","--",&path] }
          else { vec!["diff","--",&path] };
        let output = self.git(&args)?;
        Ok(String::from_utf8_lossy(&output.stdout).chars().take(100_000).collect())
    }
    pub fn commit(&self, message: &str) -> io::Result<String> {
        if message.trim().is_empty() { return Err(io::Error::new(io::ErrorKind::InvalidInput, "commit message required")); }
        let output = self.git(&["commit","-m",message.trim()])?;
        Ok(String::from_utf8_lossy(&output.stdout).chars().take(1000).collect())
    }
    pub fn push(&self) -> io::Result<String> {
        let output = self.git(&["push"])?;
        Ok(String::from_utf8_lossy(&output.stderr).chars().take(1000).collect())
    }
    pub fn pull(&self) -> io::Result<String> {
        let output = self.git(&["pull","--ff-only"])?;
        Ok(String::from_utf8_lossy(&output.stdout).chars().take(1000).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime,UNIX_EPOCH};
    #[test]
    fn native_target_artifacts_are_ignored_by_source_control() {
        let root = std::env::temp_dir().join(format!(
            "native-git-ignore-{}-{}",
            std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        ));
        fs::create_dir_all(root.join("tui/native/target/release")).unwrap();
        fs::write(root.join(".gitignore"), include_str!("../../../.gitignore")).unwrap();
        fs::write(root.join("tui/native/target/release/build.bin"), "build").unwrap();
        fs::write(root.join("main.rs"), "hello").unwrap();
        let init = Command::new("git").arg("-C").arg(&root).args(["init", "-q"]).status().unwrap();
        assert!(init.success());
        let status = GitService::new(&root).unwrap().status().unwrap();
        assert!(status.files.iter().any(|f| f.path == Path::new("main.rs")));
        assert!(!status.files.iter().any(|f| f.path.to_string_lossy().contains("target/")));
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn git_stage_unstage_diff_and_commit_change_actual_index() {
        let root = std::env::temp_dir().join(format!("native-git-{}-{}",
            std::process::id(),SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir_all(&root).unwrap();
        let run = |args: &[&str]| {
            let output=Command::new("git").arg("-C").arg(&root).args(args).output().unwrap();
            assert!(output.status.success(), "{:?}",String::from_utf8_lossy(&output.stderr));
        };
        run(&["init","-q"]);run(&["config","user.name","TUI CI"]);
        run(&["config","user.email","tui@example.invalid"]);
        fs::write(root.join("a.txt"),"before\n").unwrap();
        let service = GitService::new(&root).unwrap();
        service.stage(Path::new("a.txt")).unwrap();
        assert_eq!(service.status().unwrap().files[0].index,'A');
        service.commit("initial").unwrap();
        fs::write(root.join("a.txt"),"after\n").unwrap();
        assert!(service.diff(Path::new("a.txt"),false).unwrap().contains("+after"));
        service.stage(Path::new("a.txt")).unwrap();
        assert_eq!(service.status().unwrap().files[0].index,'M');
        assert!(service.diff(Path::new("a.txt"),true).unwrap().contains("+after"));
        service.unstage(Path::new("a.txt")).unwrap();
        assert_eq!(service.status().unwrap().files[0].worktree,'M');
        assert!(service.stage(Path::new("../a.txt")).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
