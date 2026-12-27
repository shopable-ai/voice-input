package dev.yulian.cloudprobe;

import android.Manifest;
import android.app.*;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.*;

/** AVD-only probe of lock state, input and the AudioRecord API. No ASR or stored audio. */
public final class ProbeActivity extends Activity {
    private HoldProbe probe;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (!"ranchu".equals(Build.HARDWARE)) {
            finish();
            return;
        }
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        CloudView scene = new CloudView(this, false);
        probe = new HoldProbe(scene, "activity");
        setContentView(scene);
        if (!keyguard.isDeviceLocked() && allowed(Manifest.permission.POST_NOTIFICATIONS)) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel("entry", "云海入口",
                    NotificationManager.IMPORTANCE_DEFAULT));
            Intent open = new Intent(this, ProbeActivity.class).setAction("cloud.notification");
            nm.notify(1, new Notification.Builder(this, "entry")
                    .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                    .setContentTitle("打开云海").setContentText("进入后按住语音球测试")
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE))
                    .build());
        }
        probe.log("create action=" + getIntent().getAction());
    }

    private boolean allowed(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    @Override protected void onResume() {
        super.onResume();
        if (probe != null) probe.resume();
    }

    @Override protected void onPause() {
        if (probe != null) probe.pause();
        super.onPause();
    }
}
