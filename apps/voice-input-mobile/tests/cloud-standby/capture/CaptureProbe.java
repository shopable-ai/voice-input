package com.shopable.voiceinput.mobile;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.UserManager;
import android.view.WindowManager;
import java.io.FileDescriptor;
import java.io.PrintWriter;

/** Blank ranchu AVD only. Never ship this entry point or diagnostics. */
public final class CaptureProbe extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if ("ranchu".equals(Build.HARDWARE) && getSystemService(UserManager.class).isUserUnlocked()) {
            startActivity(new Intent(this, Screen.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        }
        finish();
    }

    public static final class Screen extends CloudCaptureActivity {
        @Override public void dump(String prefix, FileDescriptor fd, PrintWriter out, String[] args) {
            out.println(prefix + "SE01d phase=" + phase() + " secureWindow="
                    + ((getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0));
        }
    }
}
