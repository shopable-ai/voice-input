package com.shopable.voiceinput.mobile;

import static com.shopable.voiceinput.mobile.CloudGesture.Action.*;

/** SDK-independent tests of the two touch origins and stream cancellation. */
public final class CloudGestureTest {
    private static void expect(CloudGesture.Action expected, CloudGesture.Action actual) {
        if (expected != actual) throw new AssertionError(expected + " != " + actual);
    }

    public static void main(String[] args) {
        CloudGesture gesture = new CloudGesture();
        expect(HOLD, gesture.start(1, 100, 100, true, false));
        expect(RELEASE, gesture.track(1, 100, 100, true, true, 64));
        expect(IDLE, gesture.track(1, 100, 100, true, true, 64));
        gesture.start(1, 100, 100, true, false);
        expect(CANCEL, gesture.track(1, 100, 0, false, true, 64));
        gesture.start(1, 100, 100, true, false);
        expect(CANCEL, gesture.track(1, 100, 200, false, false, 64));
        expect(IDLE, gesture.track(1, 100, 100, true, true, 64));
        gesture.start(1, 100, 100, false, false);
        expect(IDLE, gesture.track(1, 100, 0, false, true, 64));
        expect(SWIPE, gesture.start(1, 100, 200, false, true));
        expect(IDLE, gesture.track(1, 100, 137, false, true, 64));
        gesture.start(1, 100, 200, false, true);
        expect(CANCEL, gesture.track(1, 190, 50, false, true, 64));
        gesture.start(1, 100, 200, false, true);
        expect(CANCEL, gesture.track(2, 100, 50, false, true, 64));
        gesture.start(1, 100, 200, false, true);
        expect(CANCEL, gesture.cancel());
        expect(IDLE, gesture.track(1, 100, 100, true, true, 64));
        gesture.start(1, 100, 200, false, true);
        expect(SWIPE, gesture.track(1, 100, 100, true, false, 64));
        expect(ENTER, gesture.track(1, 100, 50, false, true, 64));
        expect(IDLE, gesture.track(1, 100, 50, false, true, 64));
        // Exactly 64 dp is enough. Crossing the threshold then returning is not.
        gesture.start(1, 100, 200, false, true);
        expect(ENTER, gesture.track(1, 100, 136, false, true, 64));
        gesture.start(1, 100, 200, false, true);
        expect(SWIPE, gesture.track(1, 100, 100, false, false, 64));
        expect(IDLE, gesture.track(1, 100, 170, false, true, 64));
        // A diagonal at the slope boundary and an initial downstroke cannot enter.
        gesture.start(1, 100, 200, false, true);
        expect(IDLE, gesture.track(1, 150, 125, false, true, 64));
        gesture.start(1, 100, 200, false, true);
        expect(CANCEL, gesture.track(1, 100, 233, false, false, 64));
        expect(IDLE, gesture.track(1, 100, 50, false, true, 64));
        // Losing contact cancels the whole stream even if UP lands inside the ball.
        gesture.start(1, 100, 200, true, false);
        expect(CANCEL, gesture.track(2, 100, 200, true, false, 64));
        expect(IDLE, gesture.track(1, 100, 200, true, true, 64));
        gesture.start(1, 100, 200, true, false);
        expect(CANCEL, gesture.track(1, 100, 50, false, false, 64));
        expect(IDLE, gesture.track(1, 100, 200, true, true, 64));
        System.out.println("CloudGesture passed");
    }
}
