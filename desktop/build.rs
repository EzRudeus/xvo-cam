use std::{env, fs, path::Path};

fn embed(root: &Path, dir: &Path, code: &mut String) {
    for item in fs::read_dir(dir).expect("Build the studio with npm run build:desktop first") {
        let file = item.unwrap().path();
        if file.is_symlink() {
            continue;
        }
        if file.is_dir() {
            embed(root, &file, code);
            continue;
        }
        let url = format!(
            "/{}",
            file.strip_prefix(root)
                .unwrap()
                .to_str()
                .unwrap()
                .replace('\\', "/")
        );
        code.push_str(&format!("{url:?} => Some(include_bytes!({:?})),\n", file));
    }
}
fn main() {
    println!("cargo:rerun-if-changed=dist");
    let root = Path::new("dist")
        .canonicalize()
        .expect("Run npm run build:desktop before cargo build");
    assert!(root.join("index.html").exists());
    let mut code = String::from("fn asset(path:&str)->Option<&'static [u8]>{match path {\n");
    embed(&root, &root, &mut code);
    code.push_str("_ => None }}");
    fs::write(
        Path::new(&env::var("OUT_DIR").unwrap()).join("assets.rs"),
        code,
    )
    .unwrap();
}
