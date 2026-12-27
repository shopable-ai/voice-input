package com.shopable.voiceinput.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.media.AudioRecordingConfiguration;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.List;

/** Experimental source set only. No launcher, credentials, recognition, files or transport. */
public class CloudCaptureActivity extends Activity {
    private final CloudGesture gesture = new CloudGesture();
    private CloudMicrophone mic;
    private CloudCaptureSession session;
    private TextView label;
    private Button button;
    private AudioManager audio;
    private KeyguardManager lock;
    private boolean observing, enabled, wasLocked;
    final CloudCaptureSession.Phase phase() { return session.phase(); }
    private final Runnable tick = this::refresh;
    private final AudioManager.OnModeChangedListener mode = value -> {
        if (value != AudioManager.MODE_NORMAL) interrupt();
    };
    private final AudioManager.AudioRecordingCallback inputs = new AudioManager.AudioRecordingCallback() {
        @Override public void onRecordingConfigChanged(List<AudioRecordingConfiguration> recordings) {
            if (recordings.size() > 1) interrupt();
            else if (session.active()) refresh();
        }
    };
    private final BroadcastReceiver state = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (Intent.ACTION_USER_PRESENT.equals(intent.getAction())) session.disarm();
            interrupt();
        }
    };

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        audio = getSystemService(AudioManager.class);
        lock = getSystemService(KeyguardManager.class);
        mic = new CloudMicrophone(this, audio, lock);
        session = new CloudCaptureSession(mic);
        LinearLayout screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setGravity(Gravity.CENTER);
        screen.setBackgroundColor(0xff122238);
        label = new TextView(this);
        label.setTextSize(18);
        label.setGravity(Gravity.CENTER);
        label.setTextColor(0xffffffff);
        screen.addView(label);
        button = new Button(this);
        button.setFilterTouchesWhenObscured(true);
        GradientDrawable disc = new GradientDrawable();
        disc.setShape(GradientDrawable.OVAL);
        disc.setColor(0xffffdbac);
        button.setBackground(disc);
        button.setTextColor(0xff122238);
        int size = Math.round(132 * getResources().getDisplayMetrics().density);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(size, size);
        params.topMargin = size / 4;
        screen.addView(button, params);
        setContentView(screen);
        if (!session.checkPrivacy()) {
            showPrivacyBlock();
            return;
        }
        button.setOnClickListener(v -> enable());
        audio.addOnModeChangedListener(getMainExecutor(), mode);
        audio.registerAudioRecordingCallback(inputs, null);
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        filter.addAction(AudioManager.ACTION_MICROPHONE_MUTE_CHANGED);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(state, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(state, filter);
        observing = true;
    }

    private void showPrivacyBlock() {
        label.setText("无法确认系统麦克风访问开关的状态\n已停用锁屏收音");
        button.setText("已停用");
        button.setPressed(false);
        button.setEnabled(false);
    }

    private void enable() {
        if (enabled) return;
        if (!session.checkPrivacy()) { refresh(); return; }
        if (!mic.canEnable()) return;
        if (!mic.permitted()) {
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, 1);
            return; // Granting permission alone never arms the locked page.
        }
        session.arm(SystemClock.elapsedRealtime(), mic.canEnable());
        enabled = session.phase() == CloudCaptureSession.Phase.ARMED;
        if (!enabled) { refresh(); return; }
        setShowWhenLocked(true);
        button.setOnClickListener(null);
        button.setClickable(false);
        button.setOnTouchListener((v, event) -> touch(event));
        refresh();
    }

    private boolean inside(float x, float y) {
        float r = button.getWidth() / 2f;
        return r > 0 && (x-r)*(x-r) + (y-r)*(y-r) <= r*r;
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        if (mic == null) return true;
        int flags = MotionEvent.FLAG_WINDOW_IS_OBSCURED | MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED;
        if ((event.getFlags() & flags) != 0 || event.getPointerCount() != 1
                || !event.isFromSource(InputDevice.SOURCE_TOUCHSCREEN)
                || event.getToolType(0) != MotionEvent.TOOL_TYPE_FINGER
                || event.getActionMasked() == MotionEvent.ACTION_CANCEL || !hasWindowFocus()) {
            button.cancelPendingInputEvents();
            button.setPressed(false);
            if (enabled) interrupt();
            else {
                MotionEvent cancel = MotionEvent.obtain(event);
                cancel.setAction(MotionEvent.ACTION_CANCEL);
                try { super.dispatchTouchEvent(cancel); } finally { cancel.recycle(); }
            }
            return true;
        }
        return super.dispatchTouchEvent(event);
    }

    private boolean touch(MotionEvent event) {
        int id = event.getPointerId(0), action = event.getActionMasked();
        float x = event.getX(), y = event.getY();
        if (action == MotionEvent.ACTION_DOWN) {
            if (gesture.active()) interrupt();
            if (gesture.start(id, x, y, inside(x, y), false) == CloudGesture.Action.HOLD) {
                session.press(SystemClock.elapsedRealtime());
            }
        } else if (action == MotionEvent.ACTION_MOVE || action == MotionEvent.ACTION_UP) {
            for (int i = 0; i < event.getHistorySize(); ++i) {
                if (!inside(event.getHistoricalX(i), event.getHistoricalY(i))) { interrupt(); return true; }
            }
            CloudGesture.Action result = gesture.track(id, x, y, inside(x, y), action == MotionEvent.ACTION_UP, 1);
            if (result == CloudGesture.Action.RELEASE) session.release(SystemClock.elapsedRealtime());
            else if (result != CloudGesture.Action.HOLD) interrupt();
        } else interrupt();
        refresh();
        return true;
    }

    private void interrupt() {
        gesture.cancel();
        session.cancel();
        refresh();
    }

    private void refresh() {
        button.removeCallbacks(tick);
        if (!observing || !mic.resumed || !hasWindowFocus() || isFinishing()) return;
        if (session.phase() == CloudCaptureSession.Phase.OFF) {
            boolean allowed = mic.canEnable();
            label.setText(allowed ? "锁屏收音测试 · 本次有效 60 秒\n仅按住时读流，最长 10 秒\n不识别、不保存、不发送" : "需安全锁和首次解锁");
            button.setEnabled(allowed);
            button.setText(mic.permitted() ? "启用一次" : "授权麦克风");
            return;
        }
        boolean locked = lock.isDeviceLocked() && lock.isKeyguardLocked();
        if (wasLocked && !locked) session.disarm();
        wasLocked = locked;
        session.poll(SystemClock.elapsedRealtime());
        if (!session.active()) gesture.cancel();
        String message;
        switch (session.phase()) {
            case PRIVACY_UNVERIFIED: showPrivacyBlock(); return;
            case ARMED: message = locked ? "已锁定 · 按住测试" : "请锁屏后再点亮"; break;
            case PRESSING: message = "准备收音"; break;
            case READING: message = "正在收音 · 松手停止"; break;
            case RELEASED: message = "已停止 · 未保存"; break;
            case EXPIRED: message = "已超时 · 未保存"; break;
            case BLOCKED: message = "收音不可用 · 未保存"; break;
            default: message = "已取消 · 未保存";
        }
        label.setText(message + "\n仅测试，不识别、不发送");
        button.setText(session.active() ? "滑出取消" : session.phase() == CloudCaptureSession.Phase.ARMED ? "按住" : "已结束");
        button.setPressed(session.active());
        if (session.active() || session.phase() == CloudCaptureSession.Phase.ARMED) {
            button.postDelayed(tick, session.active() ? 25 : 250);
        }
    }

    @Override protected void onResume() { super.onResume(); mic.resumed = true; refresh(); }
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (mic == null) return;
        if (!focused) interrupt(); else refresh();
    }
    @Override protected void onPause() {
        mic.resumed = false;
        interrupt();
        super.onPause();
    }
    @Override protected void onDestroy() {
        session.disarm();
        button.removeCallbacks(tick);
        if (observing) {
            unregisterReceiver(state);
            audio.unregisterAudioRecordingCallback(inputs);
            audio.removeOnModeChangedListener(mode);
        }
        super.onDestroy();
    }
}
