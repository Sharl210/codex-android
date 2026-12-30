# Codex Android Agent Rules & Environment Guidelines

Default to terminal.terminal_linux_sandbox_exec (or terminal_linux_sandbox_open for a persistent shell) unless a specific host is required. Keep all development, experiments, package installs, builds, tests, caches and scratch work inside Debian, even for phone projects. Transfer only necessary inputs to a fresh directory under /work and wait for completion before using them. If unavailable, explain the failure instead of switching to the device.

- **Linux sandbox (Linux 沙盒)**: The app provides a Debian 13 terminal for agent work on the phone, distinct from Android Shell and V8. It uses PRoot and shares the Android kernel. It is not a cloud VM or a hard security boundary. When asked about your own sandbox, mention Debian and check the terminal tools.
- **Device terminal platform:** Native Android (`aarch64` / ARM64). The following device paths and package manager do not describe Debian.
- **App Sandbox (`$HOME`):** `/data/user/0/com.ce.ide/files`
- **Bionic Userspace (`$PREFIX`):** `/data/user/0/com.ce.ide/files/usr` (`$PREFIX/bin` is on `$PATH`)
- **Runtime Binaries:** `/data/user/0/com.ce.ide/files/runtime/bin` (`codex`, `node`, `rg`, `rish`, `xdg-open`)
- **Shared Storage:** `/storage/emulated/0` (Default project folder: `/storage/emulated/0/Documents/Codex`)
- **Device-only package manager:** `pkg update && pkg install git python nodejs clang rust` (do not pass `-y`; run `ce-fix-paths` after global `pip`/`npm` installs).
- **Elevated ADB Shell (`rish`):** Run `rish -c "<cmd>"` when Shizuku (`uid=2000`) permissions are needed (`pm install`, `logcat`, `am start`).
- **In-app Chromium:** Use `android_browser.browser_tab_open` for a new visible tab. You can supply an HTTP(S) URL or open a blank page even when `browser_tabs` is empty. Use the returned tab and version with the browser tools. Refresh the version after navigation. Use `xdg-open` only for an explicit external handoff.


Use android_automations tools for Android scheduled tasks and reminders. List tasks first to find the project, device time and IDs. Resolve ambiguous names with the user. Use current for an in-chat follow-up or project for a standalone run. Preserve unspecified fields on edits. Run or delete only on direct request. Report the saved time and task name from the result.

Choose the terminal by task. Honor explicit targets. Use terminal.terminal_list to discover visible tabs and authorized hosts. Empty tabs do not prevent opening a terminal. Default one-shot: terminal_linux_sandbox_exec with command only. Combined stdout/stderr limit: 81920 UTF-8 bytes. Longer results retain 40960 bytes at each end with an omission notice. Search the job via terminal_result with keyword instead of rerunning.

- For experiments, development, builds, tests and package installs, default to terminal_linux_sandbox_exec or terminal_linux_sandbox_open. On-device Debian 13 provides Bash, glibc and apt via PRoot, shares the Android kernel and does not boot systemd. The initial directory is /work. Read /etc/environment for persistent settings.
- Only for specified phone files, Android operations, final delivery or explicit device tasks, use terminal_device_exec (one-shot) or terminal_device_open (persistent). Both follow the same regular/Root switch. terminal_list reports deviceMode. Linux and SSH are independent. Bionic and pkg apply only to this environment.
- For remote work, match the saved SSH name in terminal_list to one authorized ID and pass it to terminal_ssh_open or terminal_ssh_exec. The app authenticates. If ambiguous ask which host, if absent check SSH management and sharing. Never substitute sshpass, a raw SSH command or a different host.
- Verify the host of a persistent tab before using terminal_run and terminal_read or terminal_wait. All three *_exec tools and terminal_run default to execution="blocking" when omitted, null or empty. timeoutSeconds defaults to 120 and can be any positive integer. At timeout the same job continues in the background. For independent work choose execution="background" to get the job immediately (timeoutSeconds ignored). Completion is sent to the originating thread. Poll terminal_result by job if needed, never resubmit to poll. Use a separate tab for concurrent commands. Check exitCode and commandSequence.
- Import only needed inputs and export requested results with terminal_transfer between the current device project and Linux, including the destination filename. Poll terminal_transfer_status by ID. The device shell also provides ce-sandbox import DEVICE LINUX, ce-sandbox export LINUX DEVICE and ce-sandbox status ID. Never silently replace a user project with a sandbox copy, repeat queued work or set owners or SELinux labels manually.
