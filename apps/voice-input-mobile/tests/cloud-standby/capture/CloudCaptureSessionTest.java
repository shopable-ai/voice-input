package com.shopable.voiceinput.mobile;

import static com.shopable.voiceinput.mobile.CloudCaptureSession.Phase.*;

public final class CloudCaptureSessionTest {
    private static final class FakeInput implements CloudCaptureSession.Input {
        boolean safe = true, failOpen, failRead, revokedOnOpen;
        boolean verified = true, failPrivacy, privacyLostOnOpen;
        int opens, reads, closes, samples = 400;
        public boolean privacyVerified() {
            if (failPrivacy) throw new SecurityException();
            return verified;
        }
        public boolean safe() { return safe; }
        public void open() {
            opens++;
            if (revokedOnOpen) safe = false;
            if (privacyLostOnOpen) verified = false;
            if (failOpen) throw new SecurityException();
        }
        public int readAndDiscard() {
            reads++;
            if (failRead) throw new IllegalStateException();
            return samples;
        }
        public void close() { closes++; }
    }

    private final FakeInput input = new FakeInput();
    private final CloudCaptureSession session = new CloudCaptureSession(input);
    private void verify(CloudCaptureSession.Phase phase, int opens, int closes) {
        if (session.phase() != phase || input.opens != opens || input.closes != closes)
            throw new AssertionError(session.phase() + " opens=" + input.opens + " closes=" + input.closes);
    }
    private void down() { session.arm(0, true); session.press(100); }
    private void hold() { down(); session.poll(350); }
    private void noResume(CloudCaptureSession.Phase phase) {
        noResume(phase, 1);
    }
    private void noResume(CloudCaptureSession.Phase phase, int attempts) {
        verify(phase, attempts, attempts);
        int reads = input.reads;
        input.safe = true;
        input.verified = true;
        input.failPrivacy = false;
        session.cancel(); session.arm(61000, true); session.press(61001); session.poll(61300); session.release(61400);
        verify(phase, attempts, attempts);
        if (reads != input.reads) throw new AssertionError("unexpected read after stop");
    }

    private static void privacyChecks() {
        CloudCaptureSessionTest t = new CloudCaptureSessionTest();
        t.input.verified = false;
        if (t.session.checkPrivacy()) throw new AssertionError("unknown privacy accepted");
        t.noResume(PRIVACY_UNVERIFIED, 0);

        t = new CloudCaptureSessionTest(); t.input.verified = false; t.hold(); t.noResume(PRIVACY_UNVERIFIED, 0);
        t = new CloudCaptureSessionTest(); t.input.failPrivacy = true; t.hold(); t.noResume(PRIVACY_UNVERIFIED, 0);
        t = new CloudCaptureSessionTest(); t.session.arm(0, true); t.input.verified = false;
        t.session.poll(50); t.noResume(PRIVACY_UNVERIFIED, 0);
        t = new CloudCaptureSessionTest(); t.down(); t.input.verified = false;
        t.session.poll(350); t.noResume(PRIVACY_UNVERIFIED, 0);

        t = new CloudCaptureSessionTest(); t.input.privacyLostOnOpen = true; t.hold();
        if (t.input.reads != 0) throw new AssertionError("read after loss during open");
        t.noResume(PRIVACY_UNVERIFIED);
        t = new CloudCaptureSessionTest(); t.hold(); t.input.failPrivacy = true; t.session.poll(375);
        if (t.input.reads != 1) throw new AssertionError("read after failing privacy check");
        t.noResume(PRIVACY_UNVERIFIED);
        t = new CloudCaptureSessionTest(); t.hold(); t.input.verified = false;
        t.session.release(375); t.noResume(PRIVACY_UNVERIFIED);
    }

    private static void deadlines() {
        CloudCaptureSessionTest t = new CloudCaptureSessionTest();
        t.session.arm(0, true); t.session.press(59750); t.session.poll(59999); t.verify(PRESSING, 0, 0);
        t.session.poll(60000); t.noResume(EXPIRED, 0);
        t = new CloudCaptureSessionTest(); t.session.arm(0, true); t.session.press(59749);
        t.session.poll(59999); t.verify(READING, 1, 0); t.session.release(60000); t.noResume(EXPIRED);

        for (boolean release : new boolean[] { false, true }) {
            t = new CloudCaptureSessionTest(); t.hold();
            for (int now = 750; now < 10100; now += 400) t.session.poll(now);
            t.session.poll(10099); t.verify(READING, 1, 0);
            int reads = t.input.reads;
            if (release) t.session.release(10100); else t.session.poll(10100);
            if (t.input.reads != reads) throw new AssertionError("read past hold limit");
            t.noResume(EXPIRED);
        }

        t = new CloudCaptureSessionTest(); t.input.samples = 0; t.hold(); t.session.poll(849);
        t.verify(PRESSING, 1, 0); t.input.samples = 400; t.session.poll(850);
        if (t.input.reads != 2) throw new AssertionError("read after data timeout");
        t.noResume(BLOCKED);
        t = new CloudCaptureSessionTest(); t.hold(); t.session.release(849); t.noResume(RELEASED);
        t = new CloudCaptureSessionTest(); t.hold(); t.session.release(850); t.noResume(BLOCKED);
    }

    public static void main(String[] args) {
        privacyChecks();
        deadlines();
        CloudCaptureSessionTest t = new CloudCaptureSessionTest();
        t.session.press(0); t.verify(OFF, 0, 0);
        t.session.arm(0, false); t.session.press(100); t.verify(BLOCKED, 0, 0);
        t = new CloudCaptureSessionTest(); t.session.arm(0, true); t.session.press(60000); t.verify(EXPIRED, 0, 0);
        t = new CloudCaptureSessionTest(); t.input.safe = false; t.hold(); t.verify(BLOCKED, 0, 0);
        t = new CloudCaptureSessionTest(); t.down(); t.session.poll(349); t.verify(PRESSING, 0, 0);
        t.session.release(349); t.verify(CANCELLED, 0, 0);
        t = new CloudCaptureSessionTest(); t.down(); t.input.safe = false; t.session.poll(350); t.verify(BLOCKED, 0, 0);
        t = new CloudCaptureSessionTest(); t.hold(); t.verify(READING, 1, 0); t.session.release(450); t.noResume(RELEASED);
        t = new CloudCaptureSessionTest(); t.hold(); t.session.cancel(); t.noResume(CANCELLED);
        t = new CloudCaptureSessionTest(); t.session.arm(0, true); t.session.disarm(); t.noResume(CANCELLED, 0);
        t = new CloudCaptureSessionTest(); t.down(); t.session.cancel(); t.noResume(CANCELLED, 0);
        t = new CloudCaptureSessionTest(); t.hold(); t.session.disarm(); t.noResume(CANCELLED);
        t = new CloudCaptureSessionTest(); t.hold(); t.session.press(375); t.noResume(CANCELLED);
        t = new CloudCaptureSessionTest(); t.hold(); t.input.safe = false; t.session.poll(375); t.noResume(BLOCKED);
        t = new CloudCaptureSessionTest(); t.hold(); t.session.poll(10100); t.noResume(EXPIRED);
        t = new CloudCaptureSessionTest(); t.input.failOpen = true; t.hold(); t.noResume(BLOCKED);
        t = new CloudCaptureSessionTest(); t.input.revokedOnOpen = true; t.hold(); t.noResume(BLOCKED);
        if (t.input.reads != 0) throw new AssertionError("read while revoked");
        t = new CloudCaptureSessionTest(); t.input.failRead = true; t.hold(); t.noResume(BLOCKED);
        t = new CloudCaptureSessionTest(); t.input.samples = -1; t.hold(); t.noResume(BLOCKED);
        t = new CloudCaptureSessionTest(); t.input.samples = 0; t.hold(); t.session.poll(850); t.noResume(BLOCKED);
        System.out.println("CloudCaptureSession passed");
    }
}
