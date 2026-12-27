package com.shopable.voiceinput.mobile;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.UserManager;
import android.view.InputDevice;
import android.view.MotionEvent;

/** No React surface, draft, audio or network. Only this task can cover the keyguard. */
public final class CloudStandbyActivity extends Activity {
    private final CloudGesture gesture = new CloudGesture();
    private KeyguardManager keyguard;
    private PowerManager power;
    private CloudStandbyView page;
    private boolean resumed;
    private String label, status = "按住体验";
    private KeyguardManager.KeyguardDismissCallback pending;
    private long successUntil;
    private final Runnable timeout = this::cancelGesture;
    private final Runnable tick = this::update;
    private final BroadcastReceiver screenOff = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            page.setActive(false);
            pending = null;
            successUntil = 0;
            cancelGesture();
            status = "按住体验";
            page.removeCallbacks(tick);
        }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (!isTaskRoot() || !getSystemService(UserManager.class).isUserUnlocked()) {
            finish();
            return;
        }
        keyguard = getSystemService(KeyguardManager.class);
        power = getSystemService(PowerManager.class);
        setShowWhenLocked(true);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        page = new CloudStandbyView(this);
        setContentView(page);
        registerReceiver(screenOff, new IntentFilter(Intent.ACTION_SCREEN_OFF));
        page.setOnTouchListener((view, event) -> touch(event));
    }

    private String lockLabel() {
        if (!keyguard.isDeviceSecure()) return "未设安全锁";
        if (keyguard.isDeviceLocked()) return "已锁定";
        return keyguard.isKeyguardLocked() ? "系统已信任" : "未锁定";
    }

    private boolean interactive() {
        return resumed && !isFinishing() && hasWindowFocus() && power.isInteractive();
    }

    private void update() {
        if (page == null) return;
        page.removeCallbacks(tick);
        String current = lockLabel();
        if (!current.equals(label)) cancelGesture();
        label = current;
        if (interactive() && successUntil != 0) {
            if (SystemClock.elapsedRealtime() > successUntil) {
                successUntil = 0;
                status = "未确认解锁，请重试";
            } else if (!keyguard.isDeviceLocked() && !keyguard.isKeyguardLocked()) {
                successUntil = 0;
                startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                finishAndRemoveTask();
                return;
            }
        }
        page.setActive(interactive() && pending == null && successUntil == 0 && !power.isPowerSaveMode());
        page.show(label, status, gesture.held());
        if (interactive()) page.postDelayed(tick, successUntil != 0 ? 60 : gesture.active() ? 150 : 1000);
    }

    private void cancelGesture() {
        if (gesture.cancel() == CloudGesture.Action.CANCEL) {
            page.removeCallbacks(timeout);
            status = "已取消";
            page.show(lockLabel(), status, false);
        }
    }

    // The View may reject obscured events before OnTouchListener. Abort the old stream too.
    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        int obscured = MotionEvent.FLAG_WINDOW_IS_OBSCURED;
        if (Build.VERSION.SDK_INT >= 29) obscured |= MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED;
        if (!interactive() || pending != null || successUntil != 0 || (event.getFlags() & obscured) != 0
                || !event.isFromSource(InputDevice.SOURCE_TOUCHSCREEN) || event.getPointerCount() != 1
                || event.getActionMasked() == MotionEvent.ACTION_CANCEL) {
            cancelGesture();
            return true;
        }
        return super.dispatchTouchEvent(event);
    }

    private boolean touch(MotionEvent event) {
        int action = event.getActionMasked();
        int id = event.getPointerId(0);
        float x = event.getX(), y = event.getY();
        if (action == MotionEvent.ACTION_DOWN) {
            cancelGesture();
            label = lockLabel();
            gesture.start(id, x, y, page.insideBall(x, y), page.insideSwipeZone(x, y));
            if (gesture.active()) {
                status = gesture.held() ? "已按住 · 滑出取消" : "向上滑动";
                page.postDelayed(timeout, 10000);
                update();
            }
        } else if (gesture.active()) {
            if ((action != MotionEvent.ACTION_MOVE && action != MotionEvent.ACTION_UP)
                    || !label.equals(lockLabel())) {
                cancelGesture();
                return true;
            }
            float threshold = 64 * getResources().getDisplayMetrics().density;
            for (int i = 0; i <= event.getHistorySize(); i++) {
                boolean last = i == event.getHistorySize();
                float px = last ? x : event.getHistoricalX(i);
                float py = last ? y : event.getHistoricalY(i);
                CloudGesture.Action result = gesture.track(id, px, py, page.insideBall(px, py),
                        last && action == MotionEvent.ACTION_UP, threshold);
                if (gesture.active()) continue;
                page.removeCallbacks(timeout);
                if (result == CloudGesture.Action.ENTER) enterPhone();
                else if (result == CloudGesture.Action.RELEASE) status = "已松手";
                else status = result == CloudGesture.Action.CANCEL ? "已取消" : "按住体验";
                update();
                break;
            }
        }
        return true;
    }

    private void enterPhone() {
        if (!interactive()) return;
        if (!keyguard.isDeviceLocked() && !keyguard.isKeyguardLocked()) {
            successUntil = SystemClock.elapsedRealtime() + 2000;
            return;
        }
        status = "请在系统中验证";
        pending = new KeyguardManager.KeyguardDismissCallback() {
            @Override public void onDismissSucceeded() {
                if (pending != this) return;
                pending = null;
                successUntil = SystemClock.elapsedRealtime() + 2000;
                update();
            }
            @Override public void onDismissCancelled() { failed("已取消验证"); }
            @Override public void onDismissError() { failed("未解锁，请重试"); }
            private void failed(String message) {
                if (pending != this) return;
                pending = null;
                status = message;
                update();
            }
        };
        keyguard.requestDismissKeyguard(this, pending);
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        update();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused) cancelGesture();
        update();
    }

    @Override protected void onPause() {
        resumed = false;
        cancelGesture();
        if (page != null) {
            page.setActive(false);
            page.removeCallbacks(tick);
        }
        super.onPause();
    }

    @Override protected void onDestroy() {
        pending = null;
        if (page != null) unregisterReceiver(screenOff);
        super.onDestroy();
    }
}
