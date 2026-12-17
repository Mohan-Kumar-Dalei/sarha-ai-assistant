package com.sarha.phone;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;

/**
 * App ka apna update: GitHub Releases se Sara-Phone.txt (version + sha256) dekho, naya ho to poochho,
 * Sara-Phone.apk utaaro, sha256 milao, phir Android ka apna "Update" wala sawaal.
 * Android khud bhi dekhta hai ki naya APK usi chaabi se sign hua hai; warna lagta hi nahi.
 */
final class Updater {
    private static final String FROM = "https://github.com/Mohan-Kumar-Dalei/sarha-ai-assistant/releases/latest/download/";
    private static final long EVERY = 6 * 60 * 60_000L;
    private static final long LATER = 24 * 60 * 60_000L;

    private final Activity app;
    private final SharedPreferences prefs;
    private boolean busy;
    private long checked;
    private File waiting; // utar chuka hai, "install allowed" ka intezaar

    Updater(Activity app, SharedPreferences prefs) {
        this.app = app;
        this.prefs = prefs;
    }

    String version() {
        PackageInfo p = me();
        return p == null || p.versionName == null ? "" : p.versionName;
    }

    private PackageInfo me() {
        try {
            return app.getPackageManager().getPackageInfo(app.getPackageName(), 0);
        } catch (Exception e) {
            return null;
        }
    }

    private long code() {
        PackageInfo p = me();
        if (p == null) return Long.MAX_VALUE;
        return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
    }

    /** App saamne aayi: ijaazat mil gayi ho to ruka hua update lagao, warna kabhi-kabhi chupchaap dekho. */
    void onResume() {
        if (waiting != null) {
            File apk = waiting;
            waiting = null;
            if (app.getPackageManager().canRequestPackageInstalls()) install(apk);
            return;
        }
        long now = System.currentTimeMillis();
        if (now - checked > EVERY && now - prefs.getLong("updateLater", 0) > LATER) check(false);
    }

    /** asked: user ne khud button dabaya, to har jawab dikhao. */
    void check(boolean asked) {
        if (busy) return;
        busy = true;
        if (asked) say("Checking for updates…");
        new Thread(() -> {
            Release r = null;
            try (InputStream in = Release.open(FROM + "Sara-Phone.txt")) {
                r = Release.read(in);
            } catch (Exception ignored) {
            }
            Release found = r;
            onScreen(() -> {
                busy = false;
                if (found != null) checked = System.currentTimeMillis();
                if (found != null && found.code > code()) offer(found);
                else if (asked) say(found == null ? "Couldn't check for updates. Try again later." : "You have the latest version (" + version() + ")");
            });
        }).start();
    }

    private void offer(Release r) {
        new AlertDialog.Builder(app)
                .setTitle("Sara " + r.name + " is ready")
                .setMessage("You have " + version() + ". Your pairing with the PC stays as it is.")
                .setPositiveButton("Update", (d, w) -> download(r))
                .setNegativeButton("Later", (d, w) -> prefs.edit().putLong("updateLater", System.currentTimeMillis()).apply())
                .show();
    }

    private void download(Release r) {
        if (busy) return;
        busy = true;
        ProgressBar bar = new ProgressBar(app, null, android.R.attr.progressBarStyleHorizontal);
        bar.setPadding(64, 32, 64, 32);
        AlertDialog box = new AlertDialog.Builder(app).setTitle("Downloading Sara " + r.name).setView(bar).setCancelable(false).show();
        new Thread(() -> {
            File apk = new File(app.getCacheDir(), "Sara-Phone.apk");
            boolean ok = false;
            try (InputStream in = Release.open(FROM + "Sara-Phone.apk"); OutputStream out = Files.newOutputStream(apk.toPath())) {
                ok = r.save(in, out, (percent) -> app.runOnUiThread(() -> bar.setProgress(percent)));
            } catch (Exception ignored) {
            }
            if (!ok) apk.delete();
            boolean good = ok;
            onScreen(() -> {
                busy = false;
                box.dismiss();
                if (good) install(apk);
                else say("The download didn't finish correctly. Try again.");
            });
        }).start();
    }

    private void install(File apk) {
        if (!app.getPackageManager().canRequestPackageInstalls()) {
            new AlertDialog.Builder(app)
                    .setTitle("One permission needed")
                    .setMessage("Android asks once before Sara can update herself. Turn on \"Allow from this source\", then come back here.")
                    .setPositiveButton("Open settings", (d, w) -> {
                        waiting = apk;
                        try {
                            app.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + app.getPackageName())));
                        } catch (Exception e) {
                            waiting = null;
                            say("Couldn't open settings. Download the app from Sara's website.");
                        }
                    })
                    .setNegativeButton("Cancel", null)
                    .show();
            return;
        }
        if (busy) return;
        busy = true;
        new Thread(() -> {
            boolean ok = false;
            try {
                commit(apk);
                ok = true;
            } catch (Exception ignored) {
            }
            boolean sent = ok;
            onScreen(() -> {
                busy = false;
                if (!sent) say("Couldn't start the update. Try again.");
            });
        }).start();
    }

    private void commit(File apk) throws IOException {
        PackageInstaller installer = app.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(app.getPackageName()); // sirf yahi app
        params.setSize(apk.length());
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("sara", 0, apk.length())) {
                byte[] part = new byte[65536];
                for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
                session.fsync(out);
            }
            // Android is mein apna jawab bharta hai, isliye MUTABLE; pata pakka hai (sirf UpdateReceiver).
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            session.commit(PendingIntent.getBroadcast(app, id, new Intent(app, UpdateReceiver.class), flags).getIntentSender());
        } catch (IOException | RuntimeException e) {
            try {
                installer.abandonSession(id);
            } catch (RuntimeException ignored) {
            }
            throw e;
        }
    }

    private void onScreen(Runnable job) {
        app.runOnUiThread(() -> {
            if (!app.isFinishing() && !app.isDestroyed()) job.run();
        });
    }

    private void say(String text) {
        Toast.makeText(app, text, Toast.LENGTH_LONG).show();
    }
}
