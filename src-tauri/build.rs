fn main() {
  // NDK r27 links with 4 KiB pages by default. Android can also load the same
  // library on 16 KiB devices when both ELF page sizes are set at link time.
  if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
    println!("cargo:rustc-link-arg-cdylib=-Wl,-z,max-page-size=16384");
    println!("cargo:rustc-link-arg-cdylib=-Wl,-z,common-page-size=16384");
  }
  tauri_build::build()
}
