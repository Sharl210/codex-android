package com.ce.ide.core;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.AppOpsManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.PowerManager;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.File;
import java.io.IOException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** Opt-in, package-scoped changes using the device's existing superuser manager. */
public final class RootProtection {
    private enum Option {
        IDLE("rootIdle", null, "休眠白名单"),
        BACKGROUND("rootBackground", "RUN_ANY_IN_BACKGROUND", "允许后台运行"),
        SERVICES("rootServices", "RUN_IN_BACKGROUND", "允许后台服务");

        final String key;
        final String operation;
        final String title;

        Option(String key, String operation, String title) {
            this.key = key;
            this.operation = operation;
            this.title = title;
        }

        int read(Context context) {
            String pkg = context.getPackageName();
            if (this == IDLE) {
                return context.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(pkg)
                        ? AppOpsManager.MODE_ALLOWED : AppOpsManager.MODE_IGNORED;
            }
            AppOpsManager ops = context.getSystemService(AppOpsManager.class);
            String name = "android:" + operation.toLowerCase(Locale.ROOT);
            int uid = android.os.Process.myUid();
            return Build.VERSION.SDK_INT >= 29
                    ? ops.unsafeCheckOpRawNoThrow(name, uid, pkg)
                    : ops.checkOpNoThrow(name, uid, pkg);
        }
    }

    private static volatile boolean taskDenied;
    private static final AtomicBoolean busy = new AtomicBoolean();
    private static final String[] SU_PATHS = {
            "/system/bin/su", "/system/xbin/su", "/sbin/su", "/su/bin/su", "/vendor/bin/su"
    };

    private RootProtection() {}

    private static String su() {
        for (String path : SU_PATHS) {
            File file = new File(path);
            if (file.isFile() && file.canExecute()) return path;
        }
        return null;
    }

    public static boolean busy() { return busy.get(); }

    public static void describe(Context context, JSONObject data) throws JSONException {
        boolean tasks = BackgroundProtection.prefs(context).getBoolean("rootTasks",false);
        if (su() == null && !terminalEnabled(context) && !tasks) return;
        data.put("rootTasks",tasks);
        data.put("taskDenied",taskDenied);
        SharedPreferences prefs = BackgroundProtection.prefs(context);
        data.put("rootAvailable", true);
        data.put("rootTerminal", terminalFlag(context).isFile());
        for (Option option : Option.values()) {
            String key = option.key;
            boolean managed = prefs.getBoolean(key, false);
            try {
                boolean allowed = option.read(context) == AppOpsManager.MODE_ALLOWED;
                data.put(key, allowed && managed);
                data.put(key + "Allowed", allowed);
                data.put(key + "Changed", managed && !allowed);
            } catch (RuntimeException ignored) {
                data.put(key + "Unsupported", true);
            }
        }
    }

    private static File terminalFlag(Context context) {
        return new File(context.getNoBackupFilesDir(), "ce-root-terminal");
    }

    static void resetSwitch(Context context){
        if(!busy())new File(context.getNoBackupFilesDir(),"ce-mode-changing").delete();
    }
    static String activeShells(File dir){
        StringBuilder labels=new StringBuilder();
        File[] marks=dir.listFiles((d,n)->n.matches("ce-command-[0-9]+-[0-9]+"));
        if(marks==null)return "无法核实真机命令";
        for(File mark:marks){
            String[] id=mark.getName().split("-");
            File stat=new File("/proc/"+id[2]+"/stat");
            try(BufferedReader r=new BufferedReader(new java.io.FileReader(stat))){
                String line=r.readLine();
                String[] fields=line.substring(line.lastIndexOf(") ")+2).split(" ");
                if(fields[19].equals(id[3])&&!"Z".equals(fields[0])){
                    labels.append("真机命令 · PID ").append(id[2]).append('\n');continue;
                }
            }catch(Exception e){
                if(stat.exists()){labels.append("正在核对进程 ").append(id[2]).append('\n');continue;}
            }
            mark.delete();
        }
        return labels.toString();
    }
    public static boolean terminalEnabled(Context context) {
        return terminalFlag(context).isFile();
    }

    public static boolean request(Activity host, String key, boolean on, Runnable refresh) {
        if ("rootTasks".equals(key)) {
            if (!on) {
                BackgroundProtection.prefs(host).edit().putBoolean(key,false).apply();
                refresh.run();
            } else if (host.hasWindowFocus() && busy.compareAndSet(false,true)) {
                Runnable done = () -> {
                    busy.set(false);
                    if (!host.isFinishing() && !host.isDestroyed()) refresh.run();
                };
                com.ce.ide.theme.AppDialogs.builder(host)
                    .setTitle("开启任务期间保护？")
                    .setMessage("聊天、自动化或 SSH 运行时保持 CPU 唤醒，并通过 ROOT 为 Codex 申请短期休眠豁免。任务结束后停止续期，可能增加耗电。不会开启 ROOT 终端。")
                    .setNegativeButton(android.R.string.cancel, (d, which) -> done.run())
                    .setOnCancelListener(d -> done.run())
                    .setPositiveButton("验证并开启", (d, which) -> new Thread(() -> {
                        try {
                            if (!"0".equals(execute("/system/bin/id -u").trim())) throw new IOException();
                            taskDenied = false;
                            BackgroundProtection.prefs(host).edit().putBoolean(key,true).apply();
                        } catch (Exception denied) {
                            taskDenied = true;
                            host.runOnUiThread(() -> Toast.makeText(host,"未获得 ROOT 权限",Toast.LENGTH_LONG).show());
                        } finally { host.runOnUiThread(done); }
                    },"TaskGrant").start()).show();
            } else refresh.run();
            return true;
        }
        if ("rootTerminal".equals(key)) {
            if (!host.hasWindowFocus() || !busy.compareAndSet(false, true)) {
                refresh.run();
                return true;
            }
            File guard=new File(host.getNoBackupFilesDir(),"ce-mode-changing");
            Runnable done = () -> {
                guard.delete();
                busy.set(false);
                if (!host.isFinishing() && !host.isDestroyed()) refresh.run();
            };
            try{
                if(!guard.createNewFile()&&!guard.isFile())throw new IOException();
            }catch(IOException failure){
                Toast.makeText(host,"暂时无法切换真机权限",Toast.LENGTH_LONG).show();
                done.run();return true;
            }
            String running=com.ce.ide.ui.terminal.TerminalPanel.localTasks()+activeShells(guard.getParentFile());
            if(!running.isEmpty()){
                done.run();
                com.ce.ide.theme.AppDialogs.builder(host).setTitle("请先结束真机任务")
                    .setMessage(running+"\n当前权限保持不变，SSH 会话不受影响。")
                    .setPositiveButton(android.R.string.ok,null).show();
                return true;
            }
            if (!on) {
                File flag = terminalFlag(host);
                if (!flag.delete() && flag.exists()) {
                    Toast.makeText(host, "未能关闭 ROOT 终端", Toast.LENGTH_LONG).show();
                } else {
                    Toast.makeText(host, "已切换为常规真机终端", Toast.LENGTH_LONG).show();
                }
                done.run();
                return true;
            }
            com.ce.ide.theme.AppDialogs.builder(host)
                    .setTitle("默认使用 ROOT 终端？")
                    .setMessage("新终端和聊天模型的 Shell 命令将能读写系统和其他应用的数据，错误命令可能损坏设备。仅在信任当前项目和模型时开启。定时任务仍为只读。")
                    .setNegativeButton(android.R.string.cancel, (d, which) -> done.run())
                    .setOnCancelListener(d -> done.run())
                    .setPositiveButton("验证并开启", (d, which) -> new Thread(() -> {
                        try {
                            if (!"0".equals(execute("/system/bin/id -u").trim())) throw new IOException();
                            File flag = terminalFlag(host);
                            if (!flag.createNewFile() && !flag.isFile()) throw new IOException();
                        } catch (Exception denied) {
                            host.runOnUiThread(() -> Toast.makeText(host, "未获得 ROOT 权限", Toast.LENGTH_LONG).show());
                        } finally {
                            host.runOnUiThread(done);
                        }
                    }, "TerminalGrant").start()).show();
            return true;
        }
        for (Option option : Option.values()) {
            if (!option.key.equals(key)) continue;
            if (!host.hasWindowFocus() || su() == null || !busy.compareAndSet(false, true)) {
                refresh.run();
                return true;
            }
            Runnable done = () -> {
                busy.set(false);
                if (!host.isFinishing() && !host.isDestroyed()) refresh.run();
            };
            try {
                com.ce.ide.theme.AppDialogs.builder(host)
                        .setTitle((on ? "开启" : "关闭") + "「" + option.title + "」？")
                        .setMessage(on
                                ? "如需授权，将通过 ROOT 调整 Codex 的后台权限，可能增加耗电。"
                                : "仅恢复此开关改动过的设置，系统原有授权会保留。")
                        .setNegativeButton(android.R.string.cancel, (dialog, which) -> done.run())
                        .setOnCancelListener(dialog -> done.run())
                        .setPositiveButton(android.R.string.ok, (dialog, which) -> {
                            new Thread(() -> {
                                boolean success;
                                try {
                                    apply(host.getApplicationContext(), option, on);
                                    success = true;
                                } catch (Exception error) {
                                    success = false;
                                }
                                String message = success ? null : "未能更改，请检查 ROOT 授权和系统限制";
                                host.runOnUiThread(() -> {
                                    done.run();
                                    if (message != null) Toast.makeText(host, message, Toast.LENGTH_LONG).show();
                                });
                            }, "RootOption").start();
                        }).show();
            } catch (RuntimeException error) {
                done.run();
            }
            return true;
        }
        return false;
    }

    private static void apply(Context context, Option option, boolean enable) throws Exception {
        SharedPreferences prefs = BackgroundProtection.prefs(context);
        String key = option.key;
        String original = key + ".original";
        String uidKey = key + ".uid";
        int before = option.read(context);
        if (enable && before == AppOpsManager.MODE_ALLOWED) {
            prefs.edit().putBoolean(key, true).apply();
            return;
        }
        if (!enable && (!prefs.contains(original) || before != AppOpsManager.MODE_ALLOWED)) {
            prefs.edit().remove(key).remove(original).remove(uidKey).apply();
            return;
        }

        int target = enable ? AppOpsManager.MODE_ALLOWED : prefs.getInt(original, -1);
        String pkg = context.getPackageName();
        if (!"com.ce.ide".equals(pkg)) throw new IOException();
        String command;
        boolean uidScope = false;
        if (option == Option.IDLE) {
            command = "/system/bin/dumpsys deviceidle whitelist " + (enable ? "+" : "-") + pkg;
        } else {
            // UserHandle.PER_USER_RANGE is hidden from the public SDK.
            int user = android.os.Process.myUid() / 100000;
            String[] modes = {"allow", "ignore", "deny", "default", "foreground"};
            if (before < 0 || before >= modes.length || target < 0 || target >= modes.length) {
                throw new IOException();
            }
            String args = " --user " + user + " " + pkg + " " + option.operation;
            String output = execute("/system/bin/cmd appops get" + args);
            Matcher match = Pattern.compile("(?m)^(Uid mode: )?" + option.operation
                    + ": (allow|ignore|deny|default|foreground)\\b").matcher(output);
            if (enable) {
                if (!match.find() || !modes[before].equals(match.group(2))) throw new IOException();
                uidScope = match.group(1) != null;
            } else {
                uidScope = prefs.getBoolean(uidKey, false);
                if (match.find() && (match.group(1) != null) != uidScope) throw new IOException();
            }
            if (uidScope) {
                String[] owners = context.getPackageManager().getPackagesForUid(android.os.Process.myUid());
                if (owners == null || owners.length != 1 || !pkg.equals(owners[0])) throw new IOException();
            }
            command = "/system/bin/cmd appops set" + (uidScope ? " --uid" : "") + args + " " + modes[target];
        }
        if (enable && !prefs.edit().putInt(original, before).putBoolean(uidKey, uidScope).commit()) {
            throw new IOException();
        }
        try {
            execute(command);
        } finally {
            int current = option.read(context);
            if (current == target) {
                SharedPreferences.Editor change = prefs.edit().putBoolean(key, enable);
                if (!enable) change.remove(original).remove(uidKey);
                change.apply();
            } else if (enable) {
                prefs.edit().remove(key).remove(original).remove(uidKey).apply();
            }
        }
        if (option.read(context) != target) throw new IOException();
    }

    static boolean exemptTask(Context context) throws Exception {
        String pkg = context.getPackageName();
        if (!pkg.matches("[A-Za-z0-9_.]+")) throw new IOException();
        String result = execute("/system/bin/cmd deviceidle tempwhitelist -u "
                + (android.os.Process.myUid() / 100000) + " -d 90000 " + pkg);
        return result.contains("Added") && result.contains(pkg);
    }

    private static String execute(String command) throws Exception {
        String executable = su();
        if (executable == null) throw new IOException();
        Process process = new ProcessBuilder(executable, "-c", command)
                .redirectErrorStream(true).start();
        try {
            process.getOutputStream().close();
            if (!process.waitFor(60, TimeUnit.SECONDS) || process.exitValue() != 0) throw new IOException();
            StringBuilder result = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
                String line;
                while ((line = reader.readLine()) != null) result.append(line).append('\n');
            }
            return result.toString();
        } finally {
            if (process.isAlive()) process.destroyForcibly();
        }
    }
}
