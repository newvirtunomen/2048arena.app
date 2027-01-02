package com.newvirtunom.arena2048;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.BridgeActivity;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String ALLOWED_GOOGLE_CLIENT_ID =
        "521499278184-p3elqp2moaekn5qvcpuqtr9k5dt6hmfd.apps.googleusercontent.com";

    private long lastBackExitMs = 0L;
    private final ExecutorService authExecutor = Executors.newSingleThreadExecutor();

    private boolean isTrustedAppOrigin(WebView webView) {
        if (webView == null) return false;
        String url = webView.getUrl();
        if (url == null) return false;
        return url.equals("https://localhost")
            || url.startsWith("https://localhost/")
            || url.startsWith("capacitor://localhost/")
            || url.equals("capacitor://localhost");
    }

    private void deliverNativeGoogleResult(String callbackId, String idToken, String errMsg) {
        runOnUiThread(() -> {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView == null || !isTrustedAppOrigin(webView)) return;
            String js = "window.__onNativeGoogleAuthResult && window.__onNativeGoogleAuthResult("
                + JSONObject.quote(callbackId == null ? "" : callbackId) + ","
                + (idToken != null ? JSONObject.quote(idToken) : "null") + ","
                + (errMsg != null ? JSONObject.quote(errMsg) : "null") + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    private class NativeAuthBridge {
        @JavascriptInterface
        public boolean isNativeGoogleAuthAvailable() {
            return true;
        }

        @JavascriptInterface
        public boolean isPlayStoreBuild() {
            return BuildConfig.IS_PLAY_STORE;
        }

        @JavascriptInterface
        public void setSystemBarStyle(String bgHex, boolean isLight) {
            runOnUiThread(() -> {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null || !isTrustedAppOrigin(webView)) return;
                try {
                    int color = Color.parseColor(bgHex != null && bgHex.startsWith("#") ? bgHex : "#181614");
                    View contentView = findViewById(android.R.id.content);
                    if (contentView != null) contentView.setBackgroundColor(color);
                    WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                    if (ctrl != null) {
                        ctrl.setAppearanceLightStatusBars(isLight);
                        ctrl.setAppearanceLightNavigationBars(isLight);
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void signInWithGoogle(String serverClientId, String callbackId) {
            String trimmedId = serverClientId == null ? "" : serverClientId.trim();
            if (!ALLOWED_GOOGLE_CLIENT_ID.equals(trimmedId)) {
                deliverNativeGoogleResult(callbackId, null, "Untrusted Google Web Client ID");
                return;
            }
            runOnUiThread(() -> {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null || !isTrustedAppOrigin(webView)) {
                    return;
                }
                try {
                    GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                        .setFilterByAuthorizedAccounts(false)
                        .setServerClientId(ALLOWED_GOOGLE_CLIENT_ID)
                        .setAutoSelectEnabled(false)
                        .build();
                    GetCredentialRequest request = new GetCredentialRequest.Builder()
                        .addCredentialOption(googleIdOption)
                        .build();
                    CredentialManager cm = CredentialManager.create(MainActivity.this);
                    cm.getCredentialAsync(
                        MainActivity.this,
                        request,
                        null,
                        authExecutor,
                        new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                            @Override
                            public void onResult(GetCredentialResponse result) {
                                Credential cred = result.getCredential();
                                if (cred instanceof CustomCredential
                                    && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(cred.getType())) {
                                    try {
                                        GoogleIdTokenCredential gCred = GoogleIdTokenCredential.createFrom(cred.getData());
                                        deliverNativeGoogleResult(callbackId, gCred.getIdToken(), null);
                                    } catch (Exception e) {
                                        deliverNativeGoogleResult(callbackId, null, e.getMessage());
                                    }
                                } else {
                                    deliverNativeGoogleResult(callbackId, null, "Unexpected credential type");
                                }
                            }

                            @Override
                            public void onError(@NonNull GetCredentialException e) {
                                deliverNativeGoogleResult(callbackId, null, e.getMessage());
                            }
                        }
                    );
                } catch (Exception e) {
                    deliverNativeGoogleResult(callbackId, null, e.getMessage());
                }
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);

        // Android 15/16 (API 35/36) compliant Edge-to-Edge + IME keyboard inset handling
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#f6f2ea"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout()
                    | WindowInsetsCompat.Type.ime()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        WindowInsetsControllerCompat insetsCtrl = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsCtrl != null) {
            insetsCtrl.setAppearanceLightStatusBars(true);
            insetsCtrl.setAppearanceLightNavigationBars(true);
        }

        // Harden embedded WebView & respect Android accessibility font scaling (clamped 90%-135%)
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView wv = getBridge().getWebView();
            WebSettings settings = wv.getSettings();
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(true);
            float sysScale = getResources().getConfiguration().fontScale;
            int clampedZoom = Math.max(90, Math.min(135, Math.round(sysScale * 100f)));
            settings.setTextZoom(clampedZoom);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setAllowFileAccessFromFileURLs(false);
            settings.setAllowUniversalAccessFromFileURLs(false);
            settings.setBuiltInZoomControls(true);
            settings.setDisplayZoomControls(false);
            settings.setSupportZoom(true);
            wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
            wv.addJavascriptInterface(new NativeAuthBridge(), "ArenaNativeAuth");
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){ try { return typeof window.__handleAndroidBack === 'function' ? String(window.__handleAndroidBack()) : 'exit'; } catch(e) { return 'exit'; } })()",
                    result -> {
                        if (result != null && (result.contains("handled") || result.contains("true"))) {
                            return;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastBackExitMs < 2000L) {
                            finish();
                        } else {
                            lastBackExitMs = now;
                            Toast.makeText(MainActivity.this, "Press back again to exit / 再按一次退出 2048 Arena", Toast.LENGTH_SHORT).show();
                        }
                    }
                );
            }
        });
    }

    @Override
    public void onPause() {
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.evaluateJavascript(
                    "(function(){ try { if (typeof window.__onAndroidPause === 'function') window.__onAndroidPause(); } catch(e) {} })()",
                    null
                );
            }
        } catch (Exception ignored) {
        }
        super.onPause();
    }

    @Override
    public void onDestroy() {
        authExecutor.shutdownNow();
        super.onDestroy();
    }
}
