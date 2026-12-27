package dev.yulian.cloudprobe;

import android.os.Build;
import android.service.dreams.DreamService;
import android.view.MotionEvent;

/** Explicitly selected interactive alternative. Touch outside the orb to exit. */
public final class VoiceDream extends DreamService {
    private HoldProbe probe;
    private CloudView view;

    @Override public void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (!"ranchu".equals(Build.HARDWARE)) {
            finish();
            return;
        }
        setInteractive(true);
        setFullscreen(true);
        view = new CloudView(this, false);
        probe = new HoldProbe(view, "dream");
        setContentView(view);
    }

    @Override public void onDreamingStarted() {
        super.onDreamingStarted();
        if (probe != null) probe.resume();
    }

    @Override public void onDreamingStopped() {
        if (probe != null) {
            probe.pause();
            probe.log("stopped");
        }
        super.onDreamingStopped();
    }

    @Override public void onDetachedFromWindow() {
        if (probe != null) probe.pause();
        super.onDetachedFromWindow();
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        if (probe == null || !isInteractive()) return super.dispatchTouchEvent(event);
        // Keep the dream open on rejected presses so the reason is visible.
        if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
            boolean hit = view.inside(event.getX() - view.getX(), event.getY() - view.getY());
            probe.log("window-down hit=" + hit + " flags=" + event.getFlags());
            if (!view.onFilterTouchEventForSecurity(event)) {
                view.show(true, false, "触摸被遮挡 · 请退出屏保");
                return true;
            }
            if (!hit) {
                finish();
                return true;
            }
        }
        boolean consumed = super.dispatchTouchEvent(event);
        if (!consumed && event.getActionMasked() == MotionEvent.ACTION_DOWN) {
            probe.log("unhandled");
        }
        return true;
    }
}
