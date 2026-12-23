# Codex for Android — Native ARM64 Environment Guidelines

- **Device terminal platform:** Native Android (`aarch64` / ARM64, Linux kernel 6.1+, zero PRoot).
- **App Sandbox (`$HOME`):** `/data/user/0/com.ce.ide/files`
- **Bionic Userspace (`$PREFIX`):** `/data/user/0/com.ce.ide/files/usr` (`$PREFIX/bin` is on `$PATH`)
- **Runtime Binaries:** `/data/user/0/com.ce.ide/files/runtime/bin` (`codex`, `node`, `rg`, `rish`, `xdg-open`)
- **Shared Storage:** `/storage/emulated/0` (Default workspace: `/storage/emulated/0/Documents/Codex`)
- **Package Manager:** `pkg update && pkg install <package>` (do not pass `-y`; run `ce-fix-paths` after global `npm`/`pip` installs).
- **Android Sandbox Rules:** Desktop Linux `bwrap` is not supported on unrooted Android kernels; commands execute natively in the Android app userspace. Use `rish -c "<cmd>"` when Shizuku (`uid=2000`) ADB shell access is needed.
- **In-app Chromium:** Use `android_browser.browser_tab_open` for a new visible tab. You can supply an HTTP(S) URL or open a blank page even when `browser_tabs` is empty. Use the returned tab and version with the browser tools. Refresh the version after navigation. Use `xdg-open` only for an explicit external handoff.

Use android_terminal.terminal_list for authorized targets. terminal_open without a host opens the device terminal (真机终端). For an installed on-device Debian 13 sandbox (glibc, Bash, apt, shared Android kernel via PRoot, no systemd boot), use host linux with terminal_exec or terminal_open, default /work. Use terminal_transfer for files or directories between the current device project and Linux. Pass direction import (device to Linux) or export (Linux to device), device and linux paths including destination filename. Poll terminal_transfer_status by id until completed. The Android package manager and Bionic instructions apply only to the device terminal. The device shell also provides ce-sandbox import DEVICE LINUX, ce-sandbox export LINUX DEVICE and ce-sandbox status ID. Do not repeat queued work or set owner or SELinux labels manually.
