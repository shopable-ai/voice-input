#include <assert.h>
#include "../internal/receiver/native_ax_darwin.m"

static void testFocusedWriteMethods(void) {
    assert(requiresWholeValueWrite(@"com.openai.codex"));
    assert(requiresWholeValueWrite(@"com.google.Chrome"));
    assert(requiresWholeValueWrite(@"com.google.Chrome.beta"));
    assert(requiresWholeValueWrite(@"com.apple.Safari"));
    assert(!requiresWholeValueWrite(@"com.apple.TextEdit"));
    assert(!requiresWholeValueWrite(@"com.apple.Notes"));
    assert(!requiresWholeValueWrite(nil));

    // Matching text with a stale selection or missing caret is still unproved.
    CFStringRef before = CFSTR("前后");
    CFStringRef expected = CFSTR("前🎙️后");
    CFRange expectedCaret = CFRangeMake(4, 0);
    CFRange staleSelection = CFRangeMake(1, 0);
    assert(!setterReadbackProves(kAXErrorSuccess, before, expected, expected, 4, true, NULL));
    assert(!setterReadbackProves(kAXErrorSuccess, before, expected, expected, 4, true, &staleSelection));
    assert(setterReadbackProves(kAXErrorSuccess, before, expected, expected, 4, true, &expectedCaret));
}

static void testUndoPreservesIndependentLineFeeds(void) {
    // UTF-16 range of the second voice write, including an emoji and its own LF.
    NativeField proof = {
        .applied = CFRetain(CFSTR("甲 🎉\n second🌊\n尾\n")),
        .undoReplacement = CFRetain(CFSTR("[原选区]")),
        .appliedRange = CFRangeMake(6, 9),
    };
    rebaseUndoText(&proof, CFSTR("甲 changed"), CFSTR("甲 changed\n"), 9);
    assert(sameText(proof.applied, CFSTR("甲 🎉\n second🌊\n尾\n")));
    rebaseUndoText(&proof, CFSTR("甲 🎉\n second🌊\n尾\n"), CFSTR("甲\n 🎉\n second🌊\n尾\n"), 1);
    assert(sameRange(proof.appliedRange, CFRangeMake(7, 9)));
    rebaseUndoText(&proof, CFSTR("甲\n 🎉\n second🌊\n尾\n"), CFSTR("甲\n 🎉\n sec\nond🌊\n尾\n"), 10);
    assert(sameRange(proof.appliedRange, CFRangeMake(7, 10)));
    rebaseUndoText(&proof, CFSTR("甲\n 🎉\n sec\nond🌊\n尾\n"), CFSTR("甲\n 🎉\n sec\nond🌊\n\n尾\n"), 17);
    assert(sameRange(proof.appliedRange, CFRangeMake(7, 10)));
    CFIndex start = -1;
    CFMutableStringRef inverse = expectedText(proof.applied, proof.appliedRange, proof.undoReplacement, &start);
    assert(start == 11);
    assert(sameText(inverse, CFSTR("甲\n 🎉\n [原选区]\n\n尾\n")));
    release(inverse);
    release(proof.applied);
    release(proof.undoReplacement);
}

int main(void) {
    CFIndex start = -1;
    CFStringRef original = CFSTR("甲 🌱 A-prefix  A-suffix\n");
    CFStringRef inserted = CFSTR("中 English 🎙️\n");
    CFMutableStringRef expected = expectedText(original, CFRangeMake(14, 0), inserted, &start);
    assert(start == 18);
    assert(readbackProves(original, expected, CFSTR("甲 🌱 A-prefix 中 English 🎙️\n A-suffix\n"), 0, NULL));
    assert(!readbackProves(original, expected, CFSTR("甲 🌱 A-prefix 中 English 🎙️\n"), 0, NULL));
    assert(!readbackProves(original, expected, CFSTR("甲 🌱 A-prefix 中 English 🎙️\n A-suffix"), 0, NULL));
    CFRelease(expected);

    original = CFSTR("前 🌊 [REPLACE] 後\n");
    expected = expectedText(original, CFRangeMake(5, 9), inserted, &start);
    assert(start == 9);
    assert(readbackProves(original, expected, CFSTR("前 🌊 中 English 🎙️\n 後\n"), 0, NULL));
    CFRelease(expected);

    // An AX range may not bisect a UTF-16 surrogate pair.
    assert(!expectedText(original, CFRangeMake(3, 0), inserted, &start));
    assert(!expectedText(original, CFRangeMake(0, 3), inserted, &start));

    original = CFSTR("same\n");
    CFRange unchanged = CFRangeMake(0, 4);
    CFRange collapsed = CFRangeMake(4, 0);
    expected = expectedText(original, unchanged, CFSTR("same"), &start);
    assert(!readbackProves(original, expected, original, 4, NULL));
    assert(!readbackProves(original, expected, original, 4, &unchanged));
    assert(readbackProves(original, expected, original, 4, &collapsed));
    assert(!setterReadbackProves(kAXErrorCannotComplete, original, expected, original, 4, false, &collapsed));
    CFRelease(expected);

    original = CFSTR("AB");
    expected = expectedText(original, CFRangeMake(1, 0), CFSTR("\n"), &start);
    assert(start == 1);
    CFRange lineFeedCaret = CFRangeMake(2, 0);
    assert(!setterReadbackProves(kAXErrorSuccess, original, expected, CFSTR("A\nB"), 2, true, NULL));
    assert(!setterReadbackProves(kAXErrorSuccess, original, expected, CFSTR("A\rB"), 2, true, &lineFeedCaret));
    assert(setterReadbackProves(kAXErrorCannotComplete, original, expected, CFSTR("A\nB"), 2, true, &lineFeedCaret));
    assert(!setterReadbackProves(kAXErrorAttributeUnsupported, original, expected, CFSTR("A\nB"), 2, true, &lineFeedCaret));
    assert(!setterReadbackProves(kAXErrorCannotComplete, original, expected, original, 2, true, &lineFeedCaret));
    CFRelease(expected);
    testFocusedWriteMethods();
    testUndoPreservesIndependentLineFeeds();
    return 0;
}
