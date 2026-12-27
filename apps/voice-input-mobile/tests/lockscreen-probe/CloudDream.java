package dev.yulian.cloudprobe;

import android.service.dreams.DreamService;
import android.util.Log;

/** SE01 control. No audio code or activity launches on this surface. */
public final class CloudDream extends DreamService {
    @Override public void onAttachedToWindow() {
        super.onAttachedToWindow();
        setInteractive(false);
        setFullscreen(true);
        setContentView(new CloudView(this, true));
    }

    @Override public void onDreamingStarted() {
        super.onDreamingStarted();
        Log.i("CloudProbe", "dream-start");
    }

    @Override public void onDreamingStopped() {
        Log.i("CloudProbe", "dream-stop");
        super.onDreamingStopped();
    }
}
