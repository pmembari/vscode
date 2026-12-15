// Native, build-time icon generator. Original Codicon font is optional: it
// comes from the existing VS Code npm dependency, never from a runtime server.
// A tiny pixel-drawn fallback is bundled for standalone Cargo builds/CI.
use fontdue::{Font, FontSettings};
use std::env;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const SIZE: usize = 32;
const NAMES: [&str; 4] = ["files", "search", "source-control", "terminal"];
const NORMAL: [u8; 3] = [157,165,175];
const ACTIVE: [u8; 3] = [255,255,255];

fn find_font(dir: &Path) -> Option<PathBuf> {
    let candidate = env::var_os("VSCODE_CODICON_FONT").map(PathBuf::from);
    let list=[
        candidate,
        Some(dir.join("../node_modules/@vscode/codicons/dist/codicon.ttf")),
        Some(dir.join("../../node_modules/@vscode/codicons/dist/codicon.ttf")),
    ];
    list.into_iter().flatten().find(|p| p.is_file())
}
fn codepoints(dir:&Path) -> Option<Vec<char>> {
    let lib=fs::read_to_string(dir.join("../../src/vs/base/common/codiconsLibrary.ts")).ok()?;
    let mut chars=Vec::new();
    for name in NAMES {
        let marker=format!("register('{}',",name);
        let text=lib.split(&marker).nth(1)?.trim_start();
        let numeric=text.split(|c:char|c==')'||c==','||c.is_whitespace()).next()?;
        let number=if let Some(hex)=numeric.strip_prefix("0x"){
            u32::from_str_radix(hex,16).ok()?
        } else {numeric.parse::<u32>().ok()?};
        chars.push(char::from_u32(number)?);
    }
    Some(chars)
}
fn line(data:&mut [u8], mut x0:i32, mut y0:i32, x1:i32, y1:i32) {
    let dx=(x1-x0).abs();let sx=if x0<x1{1}else{-1};
    let dy=-(y1-y0).abs();let sy=if y0<y1{1}else{-1};
    let mut error=dx+dy;
    loop {
        for ox in -1..=1 {
            for oy in -1..=1 {
                let x=x0+ox;let y=y0+oy;
                if x>=0 && y>=0 && x<SIZE as i32 && y<SIZE as i32 {
                    let i=4*(y as usize*SIZE+x as usize);
                    data[i+3]=255;
                }
            }
        }
        if x0==x1 && y0==y1 {break;}
        let e2=2*error;
        if e2>=dy{error+=dy;x0+=sx;}
        if e2<=dx{error+=dx;y0+=sy;}
    }
}
fn fallback(index:usize, color:[u8;3])->Vec<u8>{
    let mut image=vec![0u8;SIZE*SIZE*4];
    match index {
        0 => { // Explorer: stacked pages
            for (x,y,xx,yy) in [(7,9,7,26),(7,26,21,26),(11,5,21,5),
                (21,5,26,10),(26,10,26,23),(11,5,11,23),(11,23,26,23)] {
                line(&mut image,x,y,xx,yy);
            }
        }
        1 => { // Search
            for angle in 0..96 {
                let t=std::f32::consts::TAU*angle as f32/96.;
                let x=14+(8.*t.cos()) as i32;
                let y=14+(8.*t.sin()) as i32;
                line(&mut image,x,y,x,y);
            }
            line(&mut image,20,20,28,28);
        }
        2 => { // Source Control
            line(&mut image,10,7,10,25);
            line(&mut image,10,16,24,9);
            for (cx,cy) in [(10,6),(10,26),(24,8)] {
                for angle in 0..48 {
                    let t=std::f32::consts::TAU*angle as f32/48.;
                    let x=cx+(3.*t.cos()) as i32;
                    let y=cy+(3.*t.sin()) as i32;
                    line(&mut image,x,y,x,y);
                }
            }
        }
        _ => { // Terminal
            for (x,y,xx,yy) in [(5,7,27,7),(27,7,27,26),(27,26,5,26),
                (5,26,5,7),(10,12,16,17),(16,17,10,22),(19,22,24,22)] {
                line(&mut image,x,y,xx,yy);
            }
        }
    }
    for pixel in image.chunks_exact_mut(4){
        pixel[0]=color[0];pixel[1]=color[1];pixel[2]=color[2];
    }
    image
}
fn from_font(font:&Font,glyph:char,color:[u8;3])->Vec<u8>{
    let (metrics,alpha)=font.rasterize(glyph,28.0);
    let mut image=vec![0u8;SIZE*SIZE*4];
    let xoff=SIZE.saturating_sub(metrics.width)/2;
    let yoff=SIZE.saturating_sub(metrics.height)/2;
    for y in 0..metrics.height.min(SIZE){
        for x in 0..metrics.width.min(SIZE) {
            let tx=x+xoff;let ty=y+yoff;
            if tx>=SIZE||ty>=SIZE{continue;}
            let i=(ty*SIZE+tx)*4;
            image[i..i+3].copy_from_slice(&color);
            image[i+3]=alpha[y*metrics.width+x];
        }
    }
    image
}
fn png_bytes(rgba:&[u8])->io::Result<Vec<u8>> {
    let mut out=Vec::new();
    {
        let mut encoder=png::Encoder::new(&mut out,SIZE as u32,SIZE as u32);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer=encoder.write_header().map_err(io::Error::other)?;
        writer.write_image_data(rgba).map_err(io::Error::other)?;
    }
    Ok(out)
}
fn main()->io::Result<()> {
    let dir=PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    println!("cargo:rerun-if-env-changed=VSCODE_CODICON_FONT");
    let font_path=find_font(&dir);
    if let Some(path)=&font_path {println!("cargo:rerun-if-changed={}",path.display());}
    let parsed=codepoints(&dir);
    let font=font_path.and_then(|path|fs::read(path).ok())
        .and_then(|bytes|Font::from_bytes(bytes,FontSettings::default()).ok());
    let original=font.is_some() && parsed.is_some();
    println!("cargo:rustc-env=VSCODE_KITTY_ICON_SOURCE={}",if original{"original"}else{"fallback"});
    let out=PathBuf::from(env::var("OUT_DIR").unwrap());
    for (i,name) in NAMES.iter().enumerate(){
        for (shade,color) in [("active",ACTIVE),("normal",NORMAL)] {
            let picture=match (font.as_ref(),parsed.as_ref()){
                (Some(font),Some(chars))=>from_font(font,chars[i],color),
                _=>fallback(i,color),
            };
            fs::write(out.join(format!("{name}-{shade}.png")),png_bytes(&picture)?)?;
        }
    }
    Ok(())
}
