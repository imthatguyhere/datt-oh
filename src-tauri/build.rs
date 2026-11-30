fn main() {
    println!("cargo:rerun-if-changed=windows-app-manifest.xml");

    //=-- The Datto installer needs admin rights (os error 740 otherwise), so release builds request
    //=-- elevation at launch and the spawned installer inherits it. Debug builds (`tauri dev`) keep
    //=-- the default non-elevated manifest so the UI can be developed without an admin terminal;
    //=-- running the installer from such a build fails with os error 740, by design.
    if std::env::var("PROFILE").as_deref() == Ok("release") {
        let attrs = tauri_build::Attributes::new().windows_attributes(
            tauri_build::WindowsAttributes::new()
                .app_manifest(include_str!("windows-app-manifest.xml")),
        );
        tauri_build::try_build(attrs).expect("failed to run tauri-build");
    } else {
        tauri_build::build();
    }
}
