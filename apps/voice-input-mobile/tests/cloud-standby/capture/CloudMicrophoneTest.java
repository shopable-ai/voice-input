package com.shopable.voiceinput.mobile;

/** Host JVM with the public android.jar. Calling any Android stub would fail this test. */
public final class CloudMicrophoneTest {
    public static void main(String[] args) {
        CloudMicrophone mic = new CloudMicrophone(null, null, null);
        CloudCaptureSession session = new CloudCaptureSession(mic);
        session.arm(0, true);
        session.press(100);
        session.poll(350);
        if (session.phase() != CloudCaptureSession.Phase.PRIVACY_UNVERIFIED || mic.canEnable() || mic.safe()) {
            throw new AssertionError("Android input accepted unverified privacy");
        }
        try {
            mic.open();
            throw new AssertionError("direct open accepted");
        } catch (SecurityException expected) {
            // A call to AudioRecord.Builder would instead throw the SDK stub exception.
        }
        if (mic.readAndDiscard() >= 0) throw new AssertionError("read accepted");
        mic.close();
        System.out.println("CloudMicrophone blocked before AudioRecord");
    }
}
