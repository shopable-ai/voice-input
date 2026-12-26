package expo.modules.voicerecording

import android.media.AudioManager

internal fun feedbackPlaybackBlock(
  ringerMode: Int,
  isMediaMuted: () -> Boolean,
  outputBlock: () -> String?
): String? = when {
  // In Vibrate, app feedback follows the media volume. Silent remains an explicit block.
  ringerMode != AudioManager.RINGER_MODE_NORMAL && ringerMode != AudioManager.RINGER_MODE_VIBRATE -> "ringerSilent"
  isMediaMuted() -> "mediaMuted"
  else -> outputBlock()
}
