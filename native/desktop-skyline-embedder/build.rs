fn main() {
    #[cfg(target_os = "macos")]
    {
        // Allow Node-API `napi_*` symbols to resolve dynamically from the host Node.js / Electron binary.
        println!("cargo:rustc-cdylib-link-arg=-Wl,-undefined,dynamic_lookup");
    }
}
