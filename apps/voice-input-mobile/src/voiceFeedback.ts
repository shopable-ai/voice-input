import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';

export function useVoiceFeedback() {
  const success = useAudioPlayer(require('../assets/sounds/voice-success.mp3'));
  const failure = useAudioPlayer(require('../assets/sounds/voice-failure.mp3'));
  const generation = useRef(0);

  const stop = useCallback(() => {
    generation.current++;
    try { success.pause(); failure.pause(); } catch { /* The audio player may already be unavailable. */ }
  }, [success, failure]);
  useEffect(() => stop, [stop]);

  const play = useCallback((outcome: 'committed' | 'failed') => {
    stop();
    const current = generation.current;
    const player = outcome === 'committed' ? success : failure;
    void (async () => {
      if (Platform.OS !== 'web') {
        // The iOS capture stream sets a record-only session on start.
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
      }
      if (current !== generation.current) return;
      await player.seekTo(0);
      if (current === generation.current) player.play();
    })().catch(() => { /* The transcript remains the source of feedback when audio is unavailable. */ });
  }, [stop, success, failure]);

  return { play, stop };
}
