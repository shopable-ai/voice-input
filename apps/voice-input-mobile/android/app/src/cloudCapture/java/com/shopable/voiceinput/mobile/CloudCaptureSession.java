package com.shopable.voiceinput.mobile;

/** Main-thread only. One unlocked opt-in permits at most one locked hold. */
final class CloudCaptureSession {
    static final long ARM_MS = 60_000, DWELL_MS = 250, LIMIT_MS = 10_000, DATA_TIMEOUT_MS = 500;
    enum Phase { OFF, ARMED, PRESSING, READING, RELEASED, CANCELLED, BLOCKED, PRIVACY_UNVERIFIED, EXPIRED }

    interface Input {
        boolean privacyVerified(); // Positive, current evidence before any recorder access.
        boolean safe(); // Recheck lock, visibility, permission and audio policy every time.
        void open();
        int readAndDiscard();
        void close(); // Must also release a partially opened recorder.
    }

    private final Input input;
    private Phase phase = Phase.OFF;
    private long armedAt, downAt, lastData;
    private boolean opened, received;

    CloudCaptureSession(Input input) { this.input = input; }
    Phase phase() { return phase; }
    boolean active() { return phase == Phase.PRESSING || phase == Phase.READING; }

    boolean checkPrivacy() {
        if (phase != Phase.OFF && phase != Phase.ARMED && !active()) return false;
        try {
            if (input.privacyVerified()) return true;
        } catch (RuntimeException unavailable) {
            // An unavailable privacy check cannot authorize this session.
        }
        end(Phase.PRIVACY_UNVERIFIED);
        return false;
    }

    void arm(long now, boolean unlockedOwner) {
        if (phase != Phase.OFF) return;
        if (!unlockedOwner) { end(Phase.BLOCKED); return; }
        if (!checkPrivacy()) return;
        armedAt = now;
        phase = Phase.ARMED;
    }

    void press(long now) {
        if (active()) { cancel(); return; }
        if (phase != Phase.ARMED) return;
        downAt = now;
        phase = Phase.PRESSING;
        poll(now);
    }

    private boolean withinLimits(long now) {
        if (now - armedAt >= ARM_MS || (active() && now - downAt >= LIMIT_MS)) {
            end(Phase.EXPIRED);
            return false;
        }
        if (opened && now - lastData >= DATA_TIMEOUT_MS) {
            end(Phase.BLOCKED);
            return false;
        }
        return true;
    }

    void poll(long now) {
        if (phase != Phase.ARMED && !active()) return;
        if (!withinLimits(now) || !checkPrivacy() || !active()) return;
        try {
            if (!input.safe()) { end(Phase.BLOCKED); return; }
            if (now - downAt < DWELL_MS) return;
            if (!opened) {
                opened = true;
                input.open();
                lastData = now;
                if (!checkPrivacy()) return;
                if (!input.safe()) { end(Phase.BLOCKED); return; }
            }
            int count = input.readAndDiscard();
            if (count < 0) { end(Phase.BLOCKED); return; }
            if (count > 0) {
                lastData = now;
                received = true;
                phase = Phase.READING;
            }
        } catch (RuntimeException unavailable) {
            end(Phase.BLOCKED);
        }
    }

    void release(long now) {
        if (!active() || !withinLimits(now) || !checkPrivacy()) return;
        try { end(received && input.safe() ? Phase.RELEASED : Phase.CANCELLED); }
        catch (RuntimeException unavailable) { end(Phase.BLOCKED); }
    }

    void cancel() { if (active()) end(Phase.CANCELLED); }
    void disarm() { if (active() || phase == Phase.ARMED) end(Phase.CANCELLED); }

    private void end(Phase result) {
        phase = result;
        if (!opened) return;
        opened = false;
        try { input.close(); }
        catch (RuntimeException unavailable) { phase = Phase.BLOCKED; }
    }
}
