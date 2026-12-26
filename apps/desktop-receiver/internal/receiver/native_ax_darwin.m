//go:build darwin && cgo

#include <ApplicationServices/ApplicationServices.h>
#include <Carbon/Carbon.h>
#import <AppKit/AppKit.h>
#include <stdbool.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "native_ax_darwin.h"

#define MAX_TEXT_UNITS (4 * 1024 * 1024)

struct NativeField {
    AXUIElementRef app;
    AXUIElementRef window;
    AXUIElementRef field;
    CFStringRef original;
    CFRange selection;
    unsigned long generation;
    AXObserverRef observer;
    CFRunLoopRef observerLoop;
    CFStringRef applied;
    CFStringRef undoReplacement;
    CFRange appliedRange;
};

static atomic_ulong inputGeneration = 1;
static _Atomic(CFRunLoopRef) focusLoop;

static void release(CFTypeRef value) {
    if (value) CFRelease(value);
}

static CFTypeRef copyAttribute(AXUIElementRef element, CFStringRef name, CFTypeID type) {
    CFTypeRef value = NULL;
    if (AXUIElementCopyAttributeValue(element, name, &value) == kAXErrorSuccess &&
        value && CFGetTypeID(value) == type) return value;
    release(value);
    return NULL;
}

static AXUIElementRef copyElement(AXUIElementRef element, CFStringRef name) {
    return (AXUIElementRef)copyAttribute(element, name, AXUIElementGetTypeID());
}

static AXUIElementRef frontApplication(void) {
    CFDictionaryRef session = CGSessionCopyCurrentDictionary();
    bool onConsole = session && CFDictionaryGetValue(session, kCGSessionOnConsoleKey) == kCFBooleanTrue &&
        CFDictionaryGetValue(session, CFSTR("CGSSessionScreenIsLocked")) != kCFBooleanTrue;
    release(session);
    if (!onConsole) return NULL;
    // Read the active process synchronously. NSWorkspace's cached application
    // can lag behind focus changes in the standalone receiver's background process.
    ProcessSerialNumber serial;
    pid_t pid = 0;
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    OSStatus status = GetFrontProcess(&serial);
    if (status == noErr) status = GetProcessPID(&serial, &pid);
#pragma clang diagnostic pop
    return status == noErr && pid > 0 ? AXUIElementCreateApplication(pid) : NULL;
}

static bool sameElement(AXUIElementRef a, AXUIElementRef b) {
    return a && b && CFEqual(a, b);
}

static bool sameRange(CFRange a, CFRange b) {
    return a.location == b.location && a.length == b.length;
}

static bool sameText(CFStringRef a, CFStringRef b) {
    if (!a || !b || CFStringGetLength(a) != CFStringGetLength(b)) return false;
    UniChar left[256], right[256];
    CFIndex length = CFStringGetLength(a);
    for (CFIndex offset = 0; offset < length;) {
        CFIndex count = MIN((CFIndex)(sizeof(left) / sizeof(left[0])), length - offset);
        CFRange range = CFRangeMake(offset, count);
        CFStringGetCharacters(a, range, left);
        CFStringGetCharacters(b, range, right);
        if (memcmp(left, right, count * sizeof(left[0])) != 0) return false;
        offset += count;
    }
    return true;
}

static bool stillFocused(NativeField *target) {
    AXUIElementRef app = frontApplication();
    bool sameApp = sameElement(app, target->app);
    release(app);
    if (!sameApp) return false;
    AXUIElementRef window = copyElement(target->app, kAXFocusedWindowAttribute);
    bool sameWindow = sameElement(window, target->window);
    release(window);
    if (!sameWindow) return false;
    AXUIElementRef field = copyElement(target->app, kAXFocusedUIElementAttribute);
    bool sameField = sameElement(field, target->field);
    release(field);
    return sameField;
}

static bool hasFocus(NativeField *target) {
    if (!target->generation) return stillFocused(target);
    return target->observer && target->observerLoop == atomic_load(&focusLoop) &&
        target->generation == atomic_load(&inputGeneration) && stillFocused(target) &&
        target->generation == atomic_load(&inputGeneration);
}

static bool editable(const NativeField *target) {
    AXUIElementRef field = target->field;
    CFStringRef role = copyAttribute(field, kAXRoleAttribute, CFStringGetTypeID());
    bool textRole = role && (CFEqual(role, kAXTextAreaRole) || CFEqual(role, kAXTextFieldRole));
    release(role);
    if (!textRole) return false;

    // An application may omit subrole. A failed query is not proof that the field is safe.
    CFTypeRef subrole = NULL;
    AXError err = AXUIElementCopyAttributeValue(field, kAXSubroleAttribute, &subrole);
    bool safeSubrole = err == kAXErrorNoValue || err == kAXErrorAttributeUnsupported ||
        (err == kAXErrorSuccess && subrole && CFGetTypeID(subrole) == CFStringGetTypeID() &&
         !CFEqual(subrole, kAXSecureTextFieldSubrole));
    release(subrole);
    if (!safeSubrole) return false;

    CFBooleanRef enabled = copyAttribute(field, kAXEnabledAttribute, CFBooleanGetTypeID());
    CFBooleanRef isEditable = copyAttribute(field, CFSTR("AXEditable"), CFBooleanGetTypeID());
    bool explicitlyUnavailable = enabled == kCFBooleanFalse || isEditable == kCFBooleanFalse;
    release(enabled);
    release(isEditable);
    if (explicitlyUnavailable) return false;

    Boolean settable = false;
    return AXUIElementIsAttributeSettable(field, kAXSelectedTextAttribute, &settable) == kAXErrorSuccess && settable;
}

static bool acceptsPayload(AXUIElementRef field, CFStringRef text) {
    CFStringRef role = copyAttribute(field, kAXRoleAttribute, CFStringGetTypeID());
    bool multiline = role && CFEqual(role, kAXTextAreaRole);
    release(role);
    if (multiline) return true;
    // Native single-line controls can strip separators while still reporting a successful AX call.
    for (CFIndex i = 0; i < CFStringGetLength(text); i++) {
        UniChar c = CFStringGetCharacterAtIndex(text, i);
        if (c == '\n' || c == '\r' || c == 0x2028 || c == 0x2029) return false;
    }
    return true;
}

static bool readSelection(AXUIElementRef field, CFRange *selection) {
    CFTypeRef ranges = NULL;
    AXError err = AXUIElementCopyAttributeValue(field, kAXSelectedTextRangesAttribute, &ranges);
    bool hasPlural = err == kAXErrorSuccess;
    bool single = err == kAXErrorNoValue || err == kAXErrorAttributeUnsupported;
    CFRange pluralSelection;
    if (hasPlural && ranges && CFGetTypeID(ranges) == CFArrayGetTypeID() && CFArrayGetCount(ranges) == 1) {
        AXValueRef value = (AXValueRef)CFArrayGetValueAtIndex(ranges, 0);
        single = value && CFGetTypeID(value) == AXValueGetTypeID() &&
            AXValueGetValue(value, kAXValueTypeCFRange, &pluralSelection);
    }
    release(ranges);
    if (!single) return false;
    AXValueRef range = copyAttribute(field, kAXSelectedTextRangeAttribute, AXValueGetTypeID());
    bool valid = range && AXValueGetValue(range, kAXValueTypeCFRange, selection);
    release(range);
    return valid && (!hasPlural || sameRange(*selection, pluralSelection));
}

static CFStringRef copyValue(AXUIElementRef field) {
    CFStringRef value = copyAttribute(field, kAXValueAttribute, CFStringGetTypeID());
    if (value && CFStringGetLength(value) <= MAX_TEXT_UNITS) return value;
    release(value);
    return NULL;
}

static void stopObserving(NativeField *target) {
    if (target->observer && target->observerLoop) {
        CFRunLoopRemoveSource(target->observerLoop, AXObserverGetRunLoopSource(target->observer), kCFRunLoopCommonModes);
    }
    release(target->observer);
    release(target->observerLoop);
    target->observer = NULL;
    target->observerLoop = NULL;
}

void nativeRelease(NativeField *target) {
    stopObserving(target);
    release(target->original);
    release(target->applied);
    release(target->undoReplacement);
    release(target->field);
    release(target->window);
    release(target->app);
    free(target);
}

int nativeStatus(NativeField *target) {
    if (!AXIsProcessTrusted()) return NATIVE_PERMISSION;
    if (!hasFocus(target)) return NATIVE_FOCUS;
    CFRange selection;
    if (!editable(target) || !readSelection(target->field, &selection)) return NATIVE_UNAVAILABLE;
    CFStringRef value = copyValue(target->field);
    if (target->original && (!sameText(value, target->original) || !sameRange(selection, target->selection))) {
        release(value);
        return NATIVE_FOCUS;
    }
    bool valid = value && selection.location >= 0 && selection.length >= 0 &&
        selection.location <= CFStringGetLength(value) &&
        selection.length <= CFStringGetLength(value) - selection.location;
    release(value);
    if (!target->generation && selection.length != 0) return NATIVE_FOCUS;
    if (!valid) return NATIVE_UNAVAILABLE;
    return hasFocus(target) ? NATIVE_READY : NATIVE_FOCUS;
}

static int capture(NativeField *target, char *label, size_t labelSize) {
    target->window = copyElement(target->app, kAXFocusedWindowAttribute);
    target->field = copyElement(target->app, kAXFocusedUIElementAttribute);
    if (!target->field || !target->window) return NATIVE_UNAVAILABLE;
    int status = nativeStatus(target);
    if (status != NATIVE_READY) return status;
    if (target->generation) {
        // Observe changes and reversions during recording, including a caret move within this field.
        if (AXObserverAddNotification(target->observer, target->field, kAXSelectedTextChangedNotification, NULL) != kAXErrorSuccess ||
            AXObserverAddNotification(target->observer, target->field, kAXValueChangedNotification, NULL) != kAXErrorSuccess) {
            return NATIVE_UNAVAILABLE;
        }
        target->original = copyValue(target->field);
        if (!target->original || !readSelection(target->field, &target->selection)) return NATIVE_UNAVAILABLE;
    }
    CFStringRef title = copyAttribute(target->app, kAXTitleAttribute, CFStringGetTypeID());
    CFStringRef windowTitle = copyAttribute(target->window, kAXTitleAttribute, CFStringGetTypeID());
    CFStringRef fieldTitle = target->generation ? copyAttribute(target->field, kAXTitleAttribute, CFStringGetTypeID()) : NULL;
    if (target->generation && (!fieldTitle || !CFStringGetLength(fieldTitle))) {
        release(fieldTitle);
        fieldTitle = copyAttribute(target->field, kAXDescriptionAttribute, CFStringGetTypeID());
    }
    if (target->generation && (!fieldTitle || !CFStringGetLength(fieldTitle))) {
        release(fieldTitle);
        fieldTitle = copyAttribute(target->field, CFSTR("AXDOMIdentifier"), CFStringGetTypeID());
    }
    CFStringRef description = NULL;
    if (title && windowTitle && CFStringGetLength(windowTitle) > 0) {
        description = fieldTitle && CFStringGetLength(fieldTitle) > 0
            ? CFStringCreateWithFormat(NULL, NULL, CFSTR("%@ · %@ · %@"), title, windowTitle, fieldTitle)
            : CFStringCreateWithFormat(NULL, NULL, CFSTR("%@ · %@"), title, windowTitle);
    }
    CFStringRef displayed = description ? description : title;
    if (displayed && !CFStringGetCString(displayed, label, labelSize, kCFStringEncodingUTF8)) label[0] = 0;
    release(description);
    release(fieldTitle);
    release(windowTitle);
    release(title);
    return nativeStatus(target);
}

NativeField *nativeCapture(char *label, size_t labelSize) {
    if (!AXIsProcessTrusted()) return NULL;
    NativeField *target = calloc(1, sizeof(*target));
    if (!target) return NULL;
    target->app = frontApplication();
    if (target->app) {
        AXUIElementSetMessagingTimeout(target->app, 0.2);
        if (capture(target, label, labelSize) == NATIVE_READY) return target;
    }
    nativeRelease(target);
    return NULL;
}

static CFMutableStringRef expectedText(CFStringRef before, CFRange selection, CFStringRef text, CFIndex *utf8Start) {
    CFIndex length = CFStringGetLength(before);
    if (selection.location < 0 || selection.length < 0 || selection.location > length ||
        selection.length > length - selection.location ||
        length - selection.length + CFStringGetLength(text) > MAX_TEXT_UNITS) return NULL;

    // AX ranges use UTF-16. Check both boundaries before converting the anchor to UTF-8.
    CFRange prefix = CFRangeMake(0, selection.location);
    if (CFStringGetBytes(before, prefix, kCFStringEncodingUTF8, 0, false, NULL, 0, utf8Start) != prefix.length) return NULL;
    CFIndex end = selection.location + selection.length;
    CFRange suffix = CFRangeMake(end, length - end);
    if (CFStringGetBytes(before, suffix, kCFStringEncodingUTF8, 0, false, NULL, 0, NULL) != suffix.length) return NULL;

    CFMutableStringRef expected = CFStringCreateMutableCopy(NULL, 0, before);
    if (expected) CFStringReplace(expected, selection, text);
    return expected;
}

static bool readbackProves(CFStringRef before, CFStringRef expected, CFStringRef after,
                           CFIndex expectedCaret, const CFRange *afterSelection) {
    if (!sameText(after, expected)) return false;
    // Identical replacement text proves nothing by itself. The original nonempty
    // selection must have collapsed at the end of the inserted text.
    return !sameText(before, expected) ||
        (afterSelection && sameRange(*afterSelection, CFRangeMake(expectedCaret, 0)));
}

static void setSelection(AXUIElementRef field, CFRange selection) {
    AXValueRef range = AXValueCreate(kAXValueTypeCFRange, &selection);
    if (range) AXUIElementSetAttributeValue(field, kAXSelectedTextRangeAttribute, range);
    release(range);
}

static bool setterReadbackProves(AXError setter, CFStringRef before, CFStringRef expected, CFStringRef after,
                                CFIndex caret, bool requireCaret, const CFRange *selection) {
    return (!requireCaret || (selection && sameRange(*selection, CFRangeMake(caret, 0)))) &&
        (setter == kAXErrorSuccess || (setter == kAXErrorCannotComplete && !sameText(before, expected))) &&
        readbackProves(before, expected, after, caret, selection);
}

static int validateWriteSnapshot(NativeField *target, CFStringRef text, CFRange selection, bool observed) {
    if (!AXIsProcessTrusted()) return NATIVE_REJECTED_PERMISSION;
    if (!editable(target) || !(observed ? hasFocus(target) : stillFocused(target))) return NATIVE_REJECTED_FOCUS;
    CFRange currentSelection;
    if (!readSelection(target->field, &currentSelection) || !sameRange(currentSelection, selection)) {
        return NATIVE_REJECTED_FOCUS;
    }
    CFStringRef current = copyValue(target->field);
    bool sameValue = sameText(current, text);
    release(current);
    if (!sameValue || !readSelection(target->field, &currentSelection) || !sameRange(currentSelection, selection) ||
        !(observed ? hasFocus(target) : stillFocused(target))) return NATIVE_REJECTED_FOCUS;
    return AXIsProcessTrusted() ? NATIVE_READY : NATIVE_REJECTED_PERMISSION;
}

#ifdef NATIVE_AX_TEST
static void (*beforeWriteValidation)(NativeField *target);
#endif

static int writeAndReadback(NativeField *target, CFStringRef before, CFRange beforeSelection,
                            CFStringRef expected, CFStringRef text, CFIndex caret, bool requireCaret, bool observed) {
    AXUIElementRef field = target->field;
    bool repairCaret = requireCaret;
    requireCaret = requireCaret || target->generation != 0;
#ifdef NATIVE_AX_TEST
    if (beforeWriteValidation) beforeWriteValidation(target);
#endif
    int status = validateWriteSnapshot(target, before, beforeSelection, observed);
    if (status != NATIVE_READY) return status;
    // AX has no conditional setter. Keep the validation next to the one call
    // addressed to the captured element. A lost acknowledgement is ambiguous.
    AXError setter = AXUIElementSetAttributeValue(field, kAXSelectedTextAttribute, text);
    bool changed = !sameText(before, expected);
    if (setter != kAXErrorSuccess && !(target->generation && setter == kAXErrorCannotComplete && changed)) return NATIVE_UNCERTAIN;
    bool needsCaret = requireCaret || !changed;
    bool triedCaret = false;
    const struct timespec delay = { .tv_nsec = 20000000 };
    // A focused app can apply the setter asynchronously. Read through a lost
    // setter acknowledgement as well, without invoking the text setter again.
    int attempts = target->generation ? 7 : 1;
    for (int attempt = 0; attempt < attempts; attempt++) {
        if (attempt) nanosleep(&delay, NULL);
        CFStringRef after = copyValue(field);
        CFRange selected;
        const CFRange *selection = needsCaret && readSelection(field, &selected) ? &selected : NULL;
        // The receiver's own selection change cannot prove an identical text replacement.
        // Repair only a readable stale caret after the changed text has been observed.
        if (changed && !triedCaret && repairCaret && selection &&
            !sameRange(*selection, CFRangeMake(caret, 0)) && sameText(after, expected) &&
            validateWriteSnapshot(target, expected, *selection, false) == NATIVE_READY) {
            triedCaret = true;
            setSelection(field, CFRangeMake(caret, 0));
            release(after);
            after = copyValue(field);
            selection = needsCaret && readSelection(field, &selected) ? &selected : NULL;
        }
        bool proved = setterReadbackProves(setter, before, expected, after, caret, requireCaret, selection);
        release(after);
        if (proved) return NATIVE_PROVED;
    }
    return NATIVE_UNCERTAIN;
}

static int insert(NativeField *target, CFStringRef text, bool lineFeed, long *start) {
    if (!AXIsProcessTrusted()) return NATIVE_REJECTED_PERMISSION;
    if (!hasFocus(target) || !editable(target)) return NATIVE_REJECTED_FOCUS;
    AXUIElementRef field = target->field;
    int result = NATIVE_REJECTED_FOCUS;
    CFRange selection;
    CFStringRef before = copyValue(field);
    CFMutableStringRef expected = NULL;
    CFStringRef replaced = NULL;
    CFIndex utf8Start = 0;
    if (!before || !readSelection(field, &selection)) goto done;
    if (target->original) {
        if (!sameText(before, target->original) || !sameRange(selection, target->selection)) goto done;
    } else if (selection.length != 0) goto done;

    result = NATIVE_REJECTED;
    if (!text || (target->generation && !acceptsPayload(field, text))) goto done;
    if (lineFeed && selection.length != 0) {
        result = NATIVE_REJECTED_SELECTION;
        goto done;
    }
    expected = expectedText(before, selection, text, &utf8Start);
    if (!expected) goto done;
    if (target->original && !lineFeed) {
        replaced = CFStringCreateWithSubstring(NULL, before, selection);
        if (!replaced) goto done;
    }

    CFIndex insertedLength = CFStringGetLength(text);
    result = writeAndReadback(target, before, selection, expected, text,
                              selection.location + insertedLength, lineFeed, true);
    if (result != NATIVE_PROVED) goto done;
    if (target->original) {
        target->applied = CFRetain(expected);
        target->appliedRange = CFRangeMake(selection.location, insertedLength);
        if (!lineFeed) {
            target->undoReplacement = CFRetain(replaced);
            release(target->original);
            target->original = NULL;
        }
    }
    *start = utf8Start;
    result = NATIVE_PROVED;

done:
    stopObserving(target);
    release(replaced);
    release(expected);
    release(before);
    return result;
}

int nativeInsert(NativeField *target, const char *data, size_t size, long *start) {
    CFStringRef text = CFStringCreateWithBytes(NULL, (const UInt8 *)data, size, kCFStringEncodingUTF8, false);
    int result = insert(target, text, false, start);
    release(text);
    return result;
}

int nativeInsertLineFeed(NativeField *target, long *start) {
    return insert(target, CFSTR("\n"), true, start);
}

static void rebaseUndoText(NativeField *target, CFStringRef before, CFStringRef after, CFIndex caret) {
    if (!target->undoReplacement || !sameText(target->applied, before) || !after) return;
    CFRange range = target->appliedRange;
    if (caret <= range.location) {
        range.location++;
    } else if (caret < range.location + range.length) {
        // An independent LF inside the voice range survives its inverse.
        CFMutableStringRef replacement = CFStringCreateMutableCopy(NULL, 0, target->undoReplacement);
        if (!replacement) return;
        CFStringAppend(replacement, CFSTR("\n"));
        release(target->undoReplacement);
        target->undoReplacement = replacement;
        range.length++;
    }
    release(target->applied);
    target->applied = CFRetain(after);
    target->appliedRange = range;
}

void nativeRebaseUndoAfterNewline(NativeField *target, NativeField *newline) {
    if (!sameElement(target->app, newline->app) || !sameElement(target->window, newline->window) ||
        !sameElement(target->field, newline->field)) return;
    rebaseUndoText(target, newline->original, newline->applied, newline->appliedRange.location);
}

int nativeUndo(NativeField *target) {
    if (!AXIsProcessTrusted()) return NATIVE_REJECTED_PERMISSION;
    if (!stillFocused(target) || !editable(target)) return NATIVE_REJECTED_FOCUS;
    AXUIElementRef field = target->field;
    CFStringRef before = copyValue(field);
    CFStringRef current = NULL;
    CFMutableStringRef expected = NULL;
    CFRange previous, selected;
    CFRange range = target->appliedRange;
    CFStringRef replacement = target->undoReplacement;
    CFIndex start;
    int result = NATIVE_REJECTED_ANCHOR;
    if (!replacement || !sameText(before, target->applied) || !readSelection(field, &previous)) goto done;
    expected = expectedText(before, range, replacement, &start);
    if (!expected || !acceptsPayload(field, replacement)) goto done;

    result = NATIVE_REJECTED_FOCUS;
    if (!stillFocused(target) || !editable(target)) goto done;
    bool identical = sameText(before, expected);
    if (!sameRange(previous, range)) {
        Boolean settable = false;
        if (AXUIElementIsAttributeSettable(field, kAXSelectedTextRangeAttribute, &settable) != kAXErrorSuccess ||
            !settable) {
            result = NATIVE_REJECTED_ANCHOR;
            goto done;
        }
        if (!stillFocused(target)) goto done;
        setSelection(field, range);
    }
    current = copyValue(field);
    if (!sameText(current, before)) {
        result = NATIVE_REJECTED_ANCHOR;
        goto done;
    }
    if (!readSelection(field, &selected) || !sameRange(selected, range)) {
        result = NATIVE_REJECTED_ANCHOR;
        goto done;
    }
    if (!stillFocused(target)) goto done;
    if (!AXIsProcessTrusted()) {
        result = NATIVE_REJECTED_PERMISSION;
        goto done;
    }
    result = identical ? NATIVE_PROVED : writeAndReadback(target, before, selected, expected, replacement,
                                                         range.location + CFStringGetLength(replacement), false, false);

done:
    release(expected);
    release(current);
    release(before);
    return result;
}

static void focusChanged(AXObserverRef observer, AXUIElementRef element, CFStringRef name, void *data) {
    atomic_fetch_add(&inputGeneration, 1);
}

static bool requiresWholeValueWrite(NSString *bundleID) {
    // These backends previously relied on AXValue. Mac4g showed that its setter
    // could overwrite an intervening edit or write to the field after focus left.
    return [bundleID isEqualToString:@"com.openai.codex"] ||
        [bundleID isEqualToString:@"com.apple.Safari"] ||
        [bundleID isEqualToString:@"com.google.Chrome"] || [bundleID hasPrefix:@"com.google.Chrome."];
}

NativeField *nativeCaptureFocused(char *label, size_t labelSize, int *status) {
    *status = NATIVE_PERMISSION;
    if (!AXIsProcessTrusted()) return NULL;
    *status = NATIVE_UNAVAILABLE;
    CFRunLoopRef loop = atomic_load(&focusLoop);
    if (!loop) return NULL;
    NativeField *target = calloc(1, sizeof(*target));
    if (!target) return NULL;
    target->app = frontApplication();
    if (!target->app) {
        *status = NATIVE_FOCUS;
        nativeRelease(target);
        return NULL;
    }
    AXUIElementSetMessagingTimeout(target->app, 0.2);
    target->generation = atomic_load(&inputGeneration);
    pid_t pid;
    if (AXUIElementGetPid(target->app, &pid) != kAXErrorSuccess) {
        nativeRelease(target);
        return NULL;
    }
    @autoreleasepool {
        if (requiresWholeValueWrite([NSRunningApplication runningApplicationWithProcessIdentifier:pid].bundleIdentifier)) {
            *status = NATIVE_UNSAFE_FOCUSED_TARGET;
            nativeRelease(target);
            return NULL;
        }
    }
    if (AXObserverCreate(pid, focusChanged, &target->observer) != kAXErrorSuccess ||
        AXObserverAddNotification(target->observer, target->app, kAXFocusedUIElementChangedNotification, NULL) != kAXErrorSuccess ||
        AXObserverAddNotification(target->observer, target->app, kAXFocusedWindowChangedNotification, NULL) != kAXErrorSuccess) {
        nativeRelease(target);
        return NULL;
    }
    AXObserverAddNotification(target->observer, target->app, kAXApplicationDeactivatedNotification, NULL);
    target->observerLoop = (CFRunLoopRef)CFRetain(loop);
    CFRunLoopAddSource(loop, AXObserverGetRunLoopSource(target->observer), kCFRunLoopCommonModes);
    *status = capture(target, label, labelSize);
    if (*status != NATIVE_READY) {
        nativeRelease(target);
        return NULL;
    }
    return target;
}

static void keepObserverLoop(void *unused) {}

void nativeObserveFocus(void) {
    @autoreleasepool {
        CFRunLoopRef loop = CFRunLoopGetCurrent();
        CFRunLoopSourceContext context = { .perform = keepObserverLoop };
        CFRunLoopSourceRef source = CFRunLoopSourceCreate(NULL, 0, &context);
        if (!source) return;
        NSNotificationCenter *center = NSWorkspace.sharedWorkspace.notificationCenter;
        void (^invalidate)(NSNotification *) = ^(NSNotification *notification) { atomic_fetch_add(&inputGeneration, 1); };
        id activation = [center addObserverForName:NSWorkspaceDidActivateApplicationNotification object:nil queue:nil usingBlock:invalidate];
        id session = [center addObserverForName:NSWorkspaceSessionDidResignActiveNotification object:nil queue:nil usingBlock:invalidate];
        id sleep = [center addObserverForName:NSWorkspaceScreensDidSleepNotification object:nil queue:nil usingBlock:invalidate];
        CFRunLoopAddSource(loop, source, kCFRunLoopCommonModes);
        atomic_store(&focusLoop, (CFRunLoopRef)CFRetain(loop));
        CFRunLoopRun();
        atomic_store(&focusLoop, NULL);
        atomic_fetch_add(&inputGeneration, 1);
        [center removeObserver:activation];
        [center removeObserver:session];
        [center removeObserver:sleep];
        CFRunLoopRemoveSource(loop, source, kCFRunLoopCommonModes);
        CFRelease(source);
    }
}
