package com.shopable.voiceinput.mobile;

/** A stream keeps the role of its first contact until release or cancellation. */
final class CloudGesture {
    enum Action { IDLE, HOLD, SWIPE, RELEASE, CANCEL, ENTER }
    private Action mode = Action.IDLE;
    private int finger;
    private float startX, startY;

    Action start(int id, float x, float y, boolean ball, boolean lower) {
        finger = id;
        startX = x;
        startY = y;
        mode = ball ? Action.HOLD : lower ? Action.SWIPE : Action.IDLE;
        return mode;
    }

    Action track(int id, float x, float y, boolean inside, boolean up, float threshold) {
        if (mode == Action.IDLE) return mode;
        if (finger != id || (mode == Action.HOLD && !inside)) return cancel();
        float rise = startY - y;
        float drift = Math.abs(startX - x);
        if (mode == Action.SWIPE && (rise < -threshold / 2 || drift > threshold)) return cancel();
        if (!up) return mode;
        Action old = mode;
        mode = Action.IDLE;
        if (old == Action.HOLD) return Action.RELEASE;
        return rise >= threshold && rise > drift * 1.5f ? Action.ENTER : Action.IDLE;
    }

    Action cancel() {
        Action old = mode;
        mode = Action.IDLE;
        return old == Action.IDLE ? Action.IDLE : Action.CANCEL;
    }

    boolean active() { return mode != Action.IDLE; }
    boolean held() { return mode == Action.HOLD; }
}
