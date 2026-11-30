fn main() {
    //=-- The Datto installer needs admin rights (os error 740 otherwise), so the app itself
    //=-- must run elevated; child processes inherit the elevated token.
    let attrs = tauri_build::Attributes::new().windows_attributes(
        tauri_build::WindowsAttributes::new()
            .app_manifest(include_str!("windows-app-manifest.xml")),
    );
    tauri_build::try_build(attrs).expect("failed to run tauri-build");
}
