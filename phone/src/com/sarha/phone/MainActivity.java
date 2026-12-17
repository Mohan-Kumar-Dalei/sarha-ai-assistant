package com.sarha.phone;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;

import org.json.JSONObject;

/**
 * Sara phone app: Sara ka page (PC se, ngrok ke HTTPS link par) ek WebView mein.
 * Chaabi cookie mein jaati hai; mic sirf Sara ke apne link ko milta hai.
 * Pairing: PC USB se app ke apne folder mein pair.json rakhta hai (doosre apps wahan nahi likh sakte).
 */
public class MainActivity extends Activity {
    private static final int MIC = 7;

    private Updater updater;
    private WebView web;
    private PermissionRequest waiting;
    private String home = "";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.parseColor("#03111a"));
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        updater = new Updater(this, prefs());
        takePairFile();
        if (prefs().getString("url", "").isEmpty() || prefs().getString("key", "").isEmpty()) showPairing("");
        else openSarha();
    }

    private SharedPreferences prefs() {
        return getSharedPreferences("sarha", MODE_PRIVATE);
    }

    /** PC ne USB se pair.json rakha ho to le lo aur mita do. */
    private void takePairFile() {
        File dir = getExternalFilesDir(null);
        if (dir == null) return;
        File f = new File(dir, "pair.json");
        if (!f.exists()) return;
        try {
            JSONObject j = new JSONObject(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
            String url = clean(j.optString("url"));
            String key = j.optString("key").trim();
            if (!url.isEmpty() && key.length() >= 40) prefs().edit().putString("url", url).putString("key", key).apply();
        } catch (Exception ignored) {
        } finally {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private static String clean(String url) {
        url = url == null ? "" : url.trim();
        while (url.endsWith("/")) url = url.substring(0, url.length() - 1);
        return url.startsWith("https://") ? url : "";
    }

    private void openSarha() {
        home = prefs().getString("url", "");
        String key = prefs().getString("key", "");
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setCookie(home, "sarha_key=" + key + "; Path=/; Secure; HttpOnly; SameSite=Strict");
        cookies.flush();

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#03111a"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString("SarhaPhone/" + updater.version() + " (Android; Mobile)"); // ngrok ka browser-warning page na aaye; CallApp version dekhta hai
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        cookies.setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (ours(u)) return false;
                if ("sara-app".equals(u.getScheme())) { // call screen ka "App update" button
                    if ("update".equals(u.getHost())) updater.check(true);
                    return true;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u)); // bahar ke link phone ke browser mein
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse res) {
                if (req.isForMainFrame() && res.getStatusCode() == 403) showPairing("This phone is not paired with Sara any more. Pair it again from your PC.");
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) showOffline();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest req) {
                runOnUiThread(() -> answer(req));
            }
        });
        setContentView(web);
        web.loadUrl(home + "/");
    }

    private boolean ours(Uri u) {
        Uri h = Uri.parse(home);
        return "https".equals(u.getScheme()) && h.getHost() != null && h.getHost().equals(u.getHost());
    }

    private static String androidFor(String resource) {
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) return Manifest.permission.RECORD_AUDIO;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) return Manifest.permission.CAMERA;
        return null;
    }

    /** Sirf Sara ke link ko, sirf mic aur camera. */
    private void answer(PermissionRequest req) {
        if (!ours(req.getOrigin())) {
            req.deny();
            return;
        }
        List<String> missing = new ArrayList<>();
        for (String r : req.getResources()) {
            String p = androidFor(r);
            if (p == null) {
                req.deny();
                return;
            }
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
        }
        if (missing.isEmpty()) {
            req.grant(req.getResources());
        } else {
            if (waiting != null) waiting.deny();
            waiting = req;
            requestPermissions(missing.toArray(new String[0]), MIC);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code != MIC || waiting == null) return;
        boolean all = results.length > 0;
        for (int r : results) if (r != PackageManager.PERMISSION_GRANTED) all = false;
        if (all) waiting.grant(waiting.getResources());
        else waiting.deny();
        waiting = null;
    }

    private LinearLayout page() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(64, 64, 64, 64);
        box.setBackgroundColor(Color.parseColor("#03111a"));
        TextView title = new TextView(this);
        title.setText("SARA");
        title.setTextColor(Color.parseColor("#8ff0ff"));
        title.setTextSize(34);
        title.setLetterSpacing(0.3f);
        title.setGravity(Gravity.CENTER);
        box.addView(title);
        return box;
    }

    private TextView note(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(Color.parseColor("#b9d7e2"));
        t.setTextSize(15);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, 32, 0, 32);
        return t;
    }

    private Button button(String text, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(text);
        b.setOnClickListener(click);
        return b;
    }

    private void addUpdate(LinearLayout box) {
        box.addView(button("Check for app update", v -> updater.check(true)));
        box.addView(note("App version " + updater.version()));
    }

    private void showOffline() {
        LinearLayout box = page();
        box.addView(note("Can't reach Sara right now.\nMake sure Sara is open on your PC, Phone access is on, and you have internet."));
        box.addView(button("Try again", v -> openSarha()));
        addUpdate(box);
        setContentView(box);
    }

    /** Haath se pair karna (USB na ho to): link aur chaabi. */
    private void showPairing(String why) {
        LinearLayout box = page();
        box.addView(note(why.isEmpty() ? "Pair this phone with Sara.\nConnect it to your PC with USB and ask Sara's helper to pair it, or enter the link and key." : why));
        EditText url = new EditText(this);
        url.setHint("https://…ngrok-free.app");
        url.setText(prefs().getString("url", ""));
        url.setSingleLine(true);
        url.setTextColor(Color.WHITE);
        url.setHintTextColor(Color.GRAY);
        EditText key = new EditText(this);
        key.setHint("Key");
        key.setSingleLine(true);
        key.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        key.setTextColor(Color.WHITE);
        key.setHintTextColor(Color.GRAY);
        box.addView(url, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        box.addView(key, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        box.addView(button("Connect", v -> {
            String u = clean(url.getText().toString());
            String k = key.getText().toString().trim();
            if (u.isEmpty() || k.length() < 40) return;
            prefs().edit().putString("url", u).putString("key", k).apply();
            openSarha();
        }));
        box.addView(button("Check for USB pairing", v -> {
            takePairFile();
            if (!prefs().getString("key", "").isEmpty()) openSarha();
        }));
        addUpdate(box);
        setContentView(box);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        updater.onResume();
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else moveTaskToBack(true); // band nahi, peeche
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
