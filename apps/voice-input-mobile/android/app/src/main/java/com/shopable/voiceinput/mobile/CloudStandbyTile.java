package com.shopable.voiceinput.mobile;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.os.UserManager;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** A one-shot, user-added entry. No wake receiver and no persistent enablement. */
public final class CloudStandbyTile extends TileService {
    @Override public void onStartListening() {
        super.onStartListening();
        Tile tile = getQsTile();
        if (tile == null) return;
        tile.setState(getSystemService(UserManager.class).isUserUnlocked()
                ? Tile.STATE_INACTIVE : Tile.STATE_UNAVAILABLE);
        if (Build.VERSION.SDK_INT >= 29) tile.setSubtitle("不开麦");
        tile.updateTile();
    }

    @Override public void onClick() {
        super.onClick();
        // After the first unlock this tile can only show the public, silent page.
        // Never use unlockAndRun, nor route through the private launcher activity.
        if (!getSystemService(UserManager.class).isUserUnlocked()) return;
        Intent open = new Intent(this, CloudStandbyActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 0, open,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_ONE_SHOT));
        } else {
            startActivityAndCollapse(open);
        }
    }
}
