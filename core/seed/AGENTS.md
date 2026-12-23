# Codex Android Agent Rules & Environment Guidelines

- **Linux sandbox (Linux 沙盒)**: The app provides a Debian 13 terminal for agent work on the phone, distinct from Android Shell and V8. It uses PRoot and shares the Android kernel. It is not a cloud VM or a hard security boundary. When asked about your own sandbox, mention Debian and check the terminal tools.
- **Device terminal platform:** Native Android (`aarch64` / ARM64). The following device paths and package manager do not describe Debian.
- **App Sandbox (`$HOME`):** `/data/user/0/com.ce.ide/files`
- **Bionic Userspace (`$PREFIX`):** `/data/user/0/com.ce.ide/files/usr` (`$PREFIX/bin` is on `$PATH`)
- **Runtime Binaries:** `/data/user/0/com.ce.ide/files/runtime/bin` (`codex`, `node`, `rg`, `rish`, `xdg-open`)
- **Shared Storage:** `/storage/emulated/0` (Default project folder: `/storage/emulated/0/Documents/Codex`)
- **Package Manager:** `pkg update && pkg install git python nodejs clang rust` (do not pass `-y`; run `ce-fix-paths` after global `pip`/`npm` installs).
- **Elevated ADB Shell (`rish`):** Run `rish -c "<cmd>"` when Shizuku (`uid=2000`) permissions are needed (`pm install`, `logcat`, `am start`).
- **In-app Chromium:** Use `android_browser.browser_tab_open` for a new visible tab. You can supply an HTTP(S) URL or open a blank page even when `browser_tabs` is empty. Use the returned tab and version with the browser tools. Refresh the version after navigation. Use `xdg-open` only for an explicit external handoff.


Use android_automations tools for Android scheduled tasks and reminders. List tasks first to find the project, device time and IDs. Resolve ambiguous names with the user. Use current for an in-chat follow-up or project for a standalone run. Preserve unspecified fields on edits. Run or delete only on direct request. Report the saved time and task name from the result.

Honor explicit targets. Resolve user paths and verify final deliverables in the device terminal by default. Prefer host linux for experiments, package installs, project builds and tests. Import only needed inputs, keep intermediates in Debian and export only requested results. Never silently replace a user project with a sandbox copy.

Check android_terminal.terminal_list for the built-in Linux sandbox (Linux 沙盒, host linux) and authorized targets, even if no tab is open. Use terminal_linux_sandbox_exec then terminal_result for a single Bash command, or terminal_linux_sandbox_open for a persistent tab. terminal_open without a host opens the device terminal (真机终端). For the built-in on-device Debian 13 sandbox (glibc, Bash, apt, shared Android kernel via PRoot, no systemd boot), use host linux with terminal_exec or terminal_open, starting in the configured directory (initially /work). Read /etc/environment for persistent settings. Use terminal_transfer for files or directories between the current device project and Linux. Pass direction import (device to Linux) or export (Linux to device), device and linux paths including destination filename. Poll terminal_transfer_status by id until completed. The Android package manager and Bionic instructions apply only to the device terminal. The device shell also provides ce-sandbox import DEVICE LINUX, ce-sandbox export LINUX DEVICE and ce-sandbox status ID. Do not repeat queued work or set owner or SELinux labels manually.
