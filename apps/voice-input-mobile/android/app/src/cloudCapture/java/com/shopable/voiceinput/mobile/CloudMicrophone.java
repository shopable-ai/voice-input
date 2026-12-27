package com.shopable.voiceinput.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioRecordingConfiguration;
import android.media.MediaRecorder;
import android.os.PowerManager;
import android.os.UserManager;
import android.view.View;
import java.util.Arrays;

/** API 31+ diagnostic input. Never exposes PCM, including when the system silences a client. */
final class CloudMicrophone implements CloudCaptureSession.Input {
    private final Activity host;
    private final AudioManager audio;
    private final KeyguardManager lock;
    private final short[] buffer = new short[1600];
    private AudioRecord recorder;
    boolean resumed;

    CloudMicrophone(Activity host, AudioManager audio, KeyguardManager lock) {
        this.host = host;
        this.audio = audio;
        this.lock = lock;
    }

    @Override public boolean privacyVerified() {
        // Public SDK through 37: supportsSensorToggle describes capability only.
        // isMicrophoneMute() can be false with mic access disabled. Probing with
        // AudioRecord can itself trigger SensorUseDialog, even before any PCM.
        return false;
    }

    private boolean visible() {
        View decor = host.getWindow().getDecorView();
        return resumed && !host.isFinishing() && host.hasWindowFocus() && decor.isShown()
                && decor.getWindowVisibility() == View.VISIBLE && !host.isInMultiWindowMode()
                && host.getSystemService(PowerManager.class).isInteractive()
                && host.getSystemService(UserManager.class).isUserUnlocked() && lock.isDeviceSecure();
    }

    boolean canEnable() {
        return privacyVerified() && visible() && !lock.isDeviceLocked() && !lock.isKeyguardLocked();
    }

    boolean permitted() {
        return host.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    @Override public boolean safe() {
        if (!privacyVerified() || !visible() || !lock.isDeviceLocked() || !lock.isKeyguardLocked() || !permitted()
                || audio.getMode() != AudioManager.MODE_NORMAL || audio.isMicrophoneMute()) return false;
        int clients = audio.getActiveRecordingConfigurations().size();
        if (recorder == null) return clients == 0;
        AudioRecordingConfiguration own = recorder.getActiveRecordingConfiguration();
        return clients <= 1 && recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING
                && (own == null || !own.isClientSilenced());
    }

    @Override public void open() {
        if (!privacyVerified()) throw new SecurityException("Microphone privacy state unverified");
        recorder = new AudioRecord.Builder().setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
                .setPrivacySensitive(true)
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(16000)
                        .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
                .setBufferSizeInBytes(16000).build();
        if (!privacyVerified() || recorder.getState() != AudioRecord.STATE_INITIALIZED || !visible() || !permitted()
                || !lock.isDeviceLocked() || !lock.isKeyguardLocked() || audio.isMicrophoneMute()
                || audio.getMode() != AudioManager.MODE_NORMAL || !audio.getActiveRecordingConfigurations().isEmpty()) {
            throw new IllegalStateException();
        }
        recorder.startRecording();
    }

    @Override public int readAndDiscard() {
        if (!privacyVerified()) return -1;
        // A just-started recorder may briefly have no configuration. The session bounds this wait.
        AudioRecordingConfiguration own = recorder.getActiveRecordingConfiguration();
        if (own == null) return 0;
        if (own.isClientSilenced()) return -1;
        try { return recorder.read(buffer, 0, buffer.length, AudioRecord.READ_NON_BLOCKING); }
        finally { Arrays.fill(buffer, (short) 0); }
    }

    @Override public void close() {
        AudioRecord old = recorder;
        recorder = null;
        Arrays.fill(buffer, (short) 0);
        if (old != null) old.release();
    }
}
