import static android.media.AudioManager.RINGER_MODE_NORMAL;
import static android.media.AudioManager.RINGER_MODE_SILENT;
import static android.media.AudioManager.RINGER_MODE_VIBRATE;
import static expo.modules.voicerecording.FeedbackAudioPolicyKt.feedbackPlaybackBlock;

import java.util.Objects;

public class AndroidFeedbackAudioPolicyTest {
  public static void main(String[] args) {
    for (int ringerMode : new int[] { RINGER_MODE_NORMAL, RINGER_MODE_VIBRATE }) {
      expect("captureBusy", feedbackPlaybackBlock(ringerMode, true, () -> {
        throw new AssertionError("Unconfirmed microphone release must block before the media check");
      }, () -> null));
      expect(null, feedbackPlaybackBlock(ringerMode, false, () -> false, () -> null));
      expect("mediaMuted", feedbackPlaybackBlock(ringerMode, false, () -> true, () -> {
        throw new AssertionError("Muted media must skip the route query");
      }));
      expect("noOutput", feedbackPlaybackBlock(ringerMode, false, () -> false, () -> "noOutput"));
      expect("captureRoute", feedbackPlaybackBlock(ringerMode, false, () -> false, () -> "captureRoute"));
    }
    expect("ringerSilent", feedbackPlaybackBlock(RINGER_MODE_SILENT, false, () -> {
      throw new AssertionError("Silent mode must block before the media check");
    }, () -> null));
    System.out.println("Android feedback playback policy passed");
  }

  private static void expect(String expected, String result) {
    if (!Objects.equals(expected, result)) {
      throw new AssertionError("Expected " + expected + ", got " + result);
    }
  }
}
