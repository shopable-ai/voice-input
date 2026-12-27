package dev.yulian.cloudprobe;

import android.Manifest;
import android.app.KeyguardManager;
import android.content.pm.PackageManager;
import android.media.*;
import android.os.*;
import android.util.Log;
import android.view.MotionEvent;
import java.util.Arrays;

/** One in-memory recording probe, bound to a single visible surface. */
final class HoldProbe {
    private final CloudView scene;
    private final KeyguardManager keyguard;
    private final String surface;
    private boolean resumed;
    private AudioRecord mic;
    private int samples;
    private boolean nonzero;
    private long started;
    private final short[] scratch = new short[1600];
    private final Runnable poll = this::sample;

    HoldProbe(CloudView scene, String surface) {
        this.scene = scene;
        this.surface = surface;
        keyguard = scene.getContext().getSystemService(KeyguardManager.class);
        scene.setOnTouchListener((v, event) -> touch(event));
        scene.getViewTreeObserver().addOnWindowFocusChangeListener(focused -> {
            if (!focused) stop("focus-lost");
            else if (mic == null) standby();
            log("focus=" + focused);
        });
    }

    void resume() {
        resumed = true;
        standby();
        log("resume");
    }

    void pause() {
        resumed = false;
        stop("pause");
    }

    void log(String event) {
        Log.i("CloudProbe", surface + " " + event + " secure=" + keyguard.isDeviceSecure()
                + " locked=" + keyguard.isDeviceLocked() + " keyguard=" + keyguard.isKeyguardLocked());
    }

    private boolean eligible() {
        return resumed && scene.hasWindowFocus() && scene.isShown()
                && scene.getContext().getSystemService(PowerManager.class).isInteractive()
                && keyguard.isDeviceSecure() && keyguard.isDeviceLocked();
    }

    private void standby() {
        boolean locked = keyguard.isDeviceLocked();
        scene.show(locked, false, locked ? "按住测试麦克风" : "请先锁屏，再点亮屏幕");
    }

    private boolean touch(MotionEvent e) {
        boolean inside = scene.inside(e.getX(), e.getY());
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                log("down hit=" + inside + " focused=" + scene.hasWindowFocus()
                        + " visible=" + scene.isShown() + " interactive="
                        + scene.getContext().getSystemService(PowerManager.class).isInteractive());
                if (!inside || mic != null) return false;
                if (!eligible()) {
                    scene.show(keyguard.isDeviceLocked(), false, "当前状态无法测试");
                    return true;
                }
                if (scene.getContext().checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                        != PackageManager.PERMISSION_GRANTED) {
                    log("denied");
                    scene.show(true, false, "请解锁后授权麦克风");
                    return true;
                }
                start();
                break;
            case MotionEvent.ACTION_MOVE:
                if (!inside) stop("slide");
                break;
            case MotionEvent.ACTION_UP:
                stop(inside ? "release" : "slide");
                break;
            default:
                stop("interrupted");
        }
        return true;
    }

    private void start() {
        samples = 0;
        nonzero = false;
        try {
            mic = new AudioRecord.Builder().setAudioSource(MediaRecorder.AudioSource.MIC)
                    .setAudioFormat(new AudioFormat.Builder().setSampleRate(16000)
                            .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                    .setBufferSizeInBytes(16000).build();
            mic.startRecording();
            if (mic.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                stop("error");
                return;
            }
            started = SystemClock.elapsedRealtime();
            log("recording");
            scene.show(true, true, "松开停止 · 滑出取消");
            sample();
        } catch (RuntimeException ex) {
            log("unavailable=" + ex.getClass().getSimpleName());
            stop("error");
            scene.show(keyguard.isDeviceLocked(), false, "麦克风不可用");
        }
    }

    // Nonblocking reads. Discard every buffer after counting, including synthetic silence.
    private void sample() {
        if (mic == null) return;
        if (!eligible() || SystemClock.elapsedRealtime() - started >= 10000) {
            stop("interrupted");
            return;
        }
        int n = mic.read(scratch, 0, scratch.length, AudioRecord.READ_NON_BLOCKING);
        if (n < 0) {
            stop("error");
            return;
        }
        if (samples == 0 && n > 0) {
            AudioRecordingConfiguration config = mic.getActiveRecordingConfiguration();
            log("first-read=" + n + " silenced=" + (config == null ? "unknown" : config.isClientSilenced()));
        }
        samples += n;
        for (int i = 0; i < n; i++) nonzero |= scratch[i] != 0;
        Arrays.fill(scratch, (short)0);
        scene.postDelayed(poll, 25);
    }

    private void stop(String reason) {
        if (mic == null) return;
        scene.removeCallbacks(poll);
        mic.release();
        mic = null;
        log("released reason=" + reason + " samples=" + samples + " nonzero=" + nonzero);
        String message = "release".equals(reason) ? "测试结束 · 未保存" : "已取消 · 未保存";
        scene.show(keyguard.isDeviceLocked(), false, "error".equals(reason) ? "麦克风不可用" : message);
    }
}
