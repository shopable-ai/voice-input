package expo.modules.voiceoffline

import org.junit.Assert.assertEquals
import org.junit.Test

class MandarinModelTest {
  @Test fun punctuationAloneIsNotSpeech() {
    for (text in listOf("", "　", "。", " ？！… ", "...", "，\n、。")) {
      assertEquals("", mandarinSpeechText(text, "<|Speech|>"))
    }
  }

  @Test fun nonSpeechEventsCannotProduceText() {
    for (event in listOf("<|nospeech|>", "BGM", "<|Laughter|>", "Speech_Noise")) {
      assertEquals("", mandarinSpeechText("嗯。", event))
    }
  }

  @Test fun oneCharacterIsEnoughWithOrWithoutPunctuation() {
    for (text in listOf("不", "好。", "嗯？", "𠮷", "A", "0", "７。")) {
      assertEquals(text, mandarinSpeechText(text, ""))
      assertEquals(text, mandarinSpeechText(text, "SPEECH"))
    }
  }

  @Test fun keepsModelPunctuationNamesNumbersAndNegationVerbatim() {
    for (text in listOf(
      "核对 OpenAPI v3.1，别修改原件。",
      "周五下午3点05分前给林宁，不要迟到！",
      "十二份还是12份？",
      "先别发给林明",
    )) {
      assertEquals(text, mandarinSpeechText("  $text\n", "<|Speech|>"))
    }
  }
}
