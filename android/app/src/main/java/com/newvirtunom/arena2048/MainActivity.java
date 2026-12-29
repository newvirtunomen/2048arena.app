package com.newvirtunom.arena2048;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private long lastBackExitMs = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);

        // Android 15/16 (API 35/36) compliant Edge-to-Edge inset handling
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#181614"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        WindowInsetsControllerCompat insetsCtrl = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsCtrl != null) {
            insetsCtrl.setAppearanceLightStatusBars(false);
            insetsCtrl.setAppearanceLightNavigationBars(false);
        }

        // Harden embedded WebView for Google Play security & offline localStorage reliability
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebSettings settings = getBridge().getWebView().getSettings();
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setAllowFileAccessFromFileURLs(false);
            settings.setAllowUniversalAccessFromFileURLs(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            settings.setSupportZoom(false);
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
}
