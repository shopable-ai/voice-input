package expo.modules.voicerecording

import android.media.AudioManager

internal fun feedbackPlaybackBlock(
  ringerMode: Int,
  releaseFailed: Boolean,
  isMediaMuted: () -> Boolean,
  outputBlock: () -> String?
): String? = when {
  // A completed JS stop request alone cannot prove the recorder released its input.
  releaseFailed -> "captureBusy"
  // In Vibrate, app feedback follows the media volume. Silent remains an explicit block.
  ringerMode != AudioManager.RINGER_MODE_NORMAL && ringerMode != AudioManager.RINGER_MODE_VIBRATE -> "ringerSilent"
  isMediaMuted() -> "mediaMuted"
  else -> outputBlock()
}
