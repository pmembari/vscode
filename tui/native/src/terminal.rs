use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize, PtySystem};
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::mpsc::{self, Receiver, TryRecvError};
use std::thread;

fn as_io(error: impl std::fmt::Display) -> io::Error { io::Error::other(error.to_string()) }

pub struct TerminalSession {
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
    writer: Box<dyn Write + Send>,
    incoming: Receiver<Vec<u8>>,
    parser: vt100::Parser,
    rows: u16,
    cols: u16,
}
impl TerminalSession {
    pub fn spawn(root: &Path, rows: u16, cols: u16) -> io::Result<Self> {
        let rows = rows.max(2);
        let cols = cols.max(10);
        let system = native_pty_system();
        let pair = system.openpty(PtySize {rows,cols,pixel_width:0,pixel_height:0}).map_err(as_io)?;
        let shell = std::env::var("SHELL").ok().filter(|v| v.starts_with('/') && Path::new(v).is_file())
            .unwrap_or_else(|| "/bin/sh".into());
        let mut command = CommandBuilder::new(shell);
        command.cwd(root);
        command.env("TERM","xterm-256color");
        let child = pair.slave.spawn_command(command).map_err(as_io)?;
        let mut reader = pair.master.try_clone_reader().map_err(as_io)?;
        let writer = pair.master.take_writer().map_err(as_io)?;
        drop(pair.slave);
        let (sender,incoming) = mpsc::sync_channel::<Vec<u8>>(64);
        thread::spawn(move || {
            let mut buffer=[0u8;8192];
            while let Ok(size) = reader.read(&mut buffer) {
                if size==0 || sender.send(buffer[..size].to_vec()).is_err() { break; }
            }
        });
        Ok(Self {
            master: pair.master, child, writer, incoming, parser: vt100::Parser::new(rows,cols,1000),rows,cols
        })
    }
    pub fn poll(&mut self) -> bool {
        let mut changed=false;
        for _ in 0..64 {
            match self.incoming.try_recv() {
                Ok(data)=>{self.parser.process(&data);changed=true;}
                Err(TryRecvError::Empty|TryRecvError::Disconnected)=>break,
            }
        }
        changed
    }
    pub fn write(&mut self, value: &[u8]) -> io::Result<()> {
        self.writer.write_all(value)?;
        self.writer.flush()
    }
    pub fn key(&mut self, event: crossterm::event::KeyEvent) -> io::Result<()> {
        use crossterm::event::{KeyCode,KeyModifiers};
        let ctrl=event.modifiers.contains(KeyModifiers::CONTROL);
        let alt=event.modifiers.contains(KeyModifiers::ALT);
        let seq: Vec<u8> = match event.code {
            KeyCode::Enter=>b"\r".to_vec(),
            KeyCode::Backspace=>b"\x7f".to_vec(),
            KeyCode::Tab=>b"\t".to_vec(),
            KeyCode::Esc=>b"\x1b".to_vec(),
            KeyCode::Up=>b"\x1b[A".to_vec(),
            KeyCode::Down=>b"\x1b[B".to_vec(),
            KeyCode::Right=>b"\x1b[C".to_vec(),
            KeyCode::Left=>b"\x1b[D".to_vec(),
            KeyCode::Home=>b"\x1b[H".to_vec(),
            KeyCode::End=>b"\x1b[F".to_vec(),
            KeyCode::Delete=>b"\x1b[3~".to_vec(),
            KeyCode::PageUp=>b"\x1b[5~".to_vec(),
            KeyCode::PageDown=>b"\x1b[6~".to_vec(),
            KeyCode::Char(c) if ctrl && c.is_ascii_alphabetic()=>vec![(c.to_ascii_lowercase() as u8)-b'a'+1],
            KeyCode::Char(' ') if ctrl=>vec![0],
            KeyCode::Char(c)=>{
                let mut out=Vec::new();
                if alt {out.push(0x1b);}
                out.extend(c.to_string().bytes());out
            }
            _=>Vec::new()
        };
        if !seq.is_empty() {self.write(&seq)?;}
        Ok(())
    }
    pub fn paste(&mut self, text: &str)->io::Result<()> {self.write(text.as_bytes())}
    pub fn resize(&mut self, rows: u16, cols: u16)->io::Result<()> {
        let rows=rows.max(2);let cols=cols.max(10);
        if self.rows==rows && self.cols==cols{return Ok(());}
        self.master.resize(PtySize { rows,cols,pixel_width:0,pixel_height:0 }).map_err(as_io)?;
        self.parser.screen_mut().set_size(rows,cols);
        self.rows=rows;self.cols=cols;Ok(())
    }
    pub fn rows(&self)->Vec<String> {
        let text=self.parser.screen().contents();
        let mut lines=text.lines().map(ToString::to_string).collect::<Vec<_>>();
        lines.resize(self.rows as usize,String::new());
        lines.truncate(self.rows as usize);
        lines
    }
    pub fn size(&self)->(u16,u16){(self.rows,self.cols)}
}
impl Drop for TerminalSession {
    fn drop(&mut self){let _=self.child.kill();}
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn native_pty_executes_real_shell_command() {
        let mut terminal=TerminalSession::spawn(Path::new("."),8,52).unwrap();
        terminal.write(b"printf '%s_%s' NATIVE READY\r").unwrap();
        let start=std::time::Instant::now();
        let mut found=false;
        while start.elapsed()<std::time::Duration::from_secs(3) {
            terminal.poll();
            if terminal.rows().join("\n").contains("NATIVE_READY"){found=true;break;}
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(found, "PTY shell did not execute command");
        terminal.resize(10,55).unwrap();
        assert_eq!(terminal.size(),(10,55));
    }
}
