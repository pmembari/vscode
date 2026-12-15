//! Kitty Graphics Protocol overlay for the four activity-bar slots.
 //! The image data comes from build.rs and is fully embedded in this executable.
 //! No browser, background renderer or font file is needed at runtime.
use crate::app::Panel;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::io::{self,Write};

pub const ICON_SIZE: usize=32;
pub const ICON_SOURCE: &str=env!("VSCODE_KITTY_ICON_SOURCE");

pub fn enabled()->bool {
    std::env::var("VSCODE_TUI_KITTY_GRAPHICS").ok().as_deref()==Some("1") ||
    std::env::var_os("KITTY_WINDOW_ID").is_some() ||
    std::env::var("TERM").ok().is_some_and(|term|term.contains("kitty"))
}

fn asset(panel:Panel, active:bool)->&'static [u8]{
    match (panel,active) {
        (Panel::Explorer,true)=>include_bytes!(concat!(env!("OUT_DIR"),"/files-active.png")),
        (Panel::Explorer,false)=>include_bytes!(concat!(env!("OUT_DIR"),"/files-normal.png")),
        (Panel::Search,true)=>include_bytes!(concat!(env!("OUT_DIR"),"/search-active.png")),
        (Panel::Search,false)=>include_bytes!(concat!(env!("OUT_DIR"),"/search-normal.png")),
        (Panel::Source,true)=>include_bytes!(concat!(env!("OUT_DIR"),"/source-control-active.png")),
        (Panel::Source,false)=>include_bytes!(concat!(env!("OUT_DIR"),"/source-control-normal.png")),
        (Panel::Terminal,true)=>include_bytes!(concat!(env!("OUT_DIR"),"/terminal-active.png")),
        (Panel::Terminal,false)=>include_bytes!(concat!(env!("OUT_DIR"),"/terminal-normal.png")),
    }
}
const SLOTS: [(Panel,u16,u32);4]=[
    (Panel::Explorer,4,78201),(Panel::Search,6,78202),
    (Panel::Source,8,78203),(Panel::Terminal,10,78204)
];

fn append_png(out:&mut Vec<u8>, id:u32, png:&[u8]) {
    let encoded=STANDARD.encode(png);
    let segments=encoded.as_bytes().chunks(4096).collect::<Vec<_>>();
    for (index,segment) in segments.iter().enumerate(){
        let more=if index+1<segments.len(){1}else{0};
        let prefix=if index==0 {
            format!("\x1b_Ga=T,f=100,i={id},q=2,C=1,c=3,r=2,m={more};")
        }else{
            format!("\x1b_Gm={more};")
        };
        out.extend_from_slice(prefix.as_bytes());
        out.extend_from_slice(segment);
        out.extend_from_slice(b"\x1b\\");
    }
}
pub fn protocol(active:Panel)->Vec<u8> {
    let mut out=b"\x1b7".to_vec(); // DEC save cursor
    for (panel,row,id) in SLOTS {
        out.extend_from_slice(format!("\x1b_Ga=d,d=i,i={id},q=2\x1b\\").as_bytes());
        // Activity rail is five cells wide; the icon spans three cells and
        // is anchored at column two, aligned to the center of the two-row slot.
        out.extend_from_slice(format!("\x1b[{row};2H").as_bytes());
        append_png(&mut out,id,asset(panel,panel==active));
    }
    out.extend_from_slice(b"\x1b8"); // DEC restore cursor
    out
}
pub fn cleanup_protocol()->Vec<u8> {
    let mut out=Vec::new();
    for (_,_,id) in SLOTS {
        out.extend_from_slice(format!("\x1b_Ga=d,d=i,i={id},q=2\x1b\\").as_bytes());
    }
    out
}
pub struct KittyIcons {available:bool}
impl KittyIcons {
    pub fn new()->Self{Self{available:enabled()}}
    pub fn draw(&self,active:Panel)->io::Result<()> {
        if !self.available{return Ok(());}
        let mut output=io::stdout().lock();
        output.write_all(&protocol(active))?;
        output.flush()
    }
    pub fn clear(&self)->io::Result<()> {
        if !self.available{return Ok(());}
        let mut output=io::stdout().lock();
        output.write_all(&cleanup_protocol())?;
        output.flush()
    }
}
impl Default for KittyIcons {
    fn default()->Self{Self::new()}
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn embedded_graphics_use_original_or_fallback_source() {
        assert!(matches!(ICON_SOURCE,"original"|"fallback"));
        for (panel,_,_) in SLOTS {
            assert!(asset(panel,true).starts_with(b"\x89PNG\r\n\x1a\n"));
            assert!(asset(panel,false).len()>80);
        }
    }
    #[test]
    fn four_graphical_icons_have_stable_kitty_ids_and_cursor_restore(){
        let stream=String::from_utf8(protocol(Panel::Source)).unwrap();
        assert_eq!(stream.matches("a=d,d=i").count(),4);
        assert_eq!(stream.matches("a=T,f=100").count(),4);
        assert!(stream.contains("\x1b[8;2H"));
        assert!(stream.starts_with("\x1b7") && stream.ends_with("\x1b8"));
        assert_eq!(cleanup_protocol().windows(5).filter(|x|*x==b"a=d,d").count(),4);
    }
}
