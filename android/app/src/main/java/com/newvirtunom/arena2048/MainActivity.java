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
    private long lastBackExitMs = 0L;
    private final ExecutorService authExecutor = Executors.newSingleThreadExecutor();

    private void deliverNativeGoogleResult(String callbackId, String idToken, String errMsg) {
        runOnUiThread(() -> {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView == null) return;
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
        public void setSystemBarStyle(String bgHex, boolean isLight) {
            runOnUiThread(() -> {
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
            if (serverClientId == null || serverClientId.trim().isEmpty()) {
                deliverNativeGoogleResult(callbackId, null, "Missing Google Web Client ID");
                return;
            }
            runOnUiThread(() -> {
                try {
                    GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                        .setFilterByAuthorizedAccounts(false)
                        .setServerClientId(serverClientId.trim())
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

        // Harden embedded WebView & lock predictable 1:1 CSS viewport scaling across Android display/font sizes
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView wv = getBridge().getWebView();
            WebSettings settings = wv.getSettings();
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(true);
            settings.setTextZoom(100);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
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
