//go:build darwin && cgo

#include <ApplicationServices/ApplicationServices.h>
#import <AppKit/AppKit.h>
#include <stdbool.h>
#include <stdlib.h>
#include "native_ax_darwin.h"

#define MAX_TEXT_UNITS (4 * 1024 * 1024)

struct NativeField {
    AXUIElementRef app;
    AXUIElementRef window;
    AXUIElementRef field;
};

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
    bool onConsole = session && CFDictionaryGetValue(session, kCGSessionOnConsoleKey) == kCFBooleanTrue;
    release(session);
    if (!onConsole) return NULL;
    @autoreleasepool {
        NSRunningApplication *front = [[NSWorkspace sharedWorkspace] frontmostApplication];
        return front && front.processIdentifier > 0 ? AXUIElementCreateApplication(front.processIdentifier) : NULL;
    }
}

static bool sameElement(AXUIElementRef a, AXUIElementRef b) {
    return a && b && CFEqual(a, b);
}

static bool hasFocus(NativeField *target) {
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

static bool editable(AXUIElementRef field) {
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

    Boolean settable = false;
    return AXUIElementIsAttributeSettable(field, kAXSelectedTextAttribute, &settable) == kAXErrorSuccess && settable;
}

static bool readSelection(AXUIElementRef field, CFRange *selection) {
    CFTypeRef ranges = NULL;
    AXError err = AXUIElementCopyAttributeValue(field, kAXSelectedTextRangesAttribute, &ranges);
    bool single = err == kAXErrorNoValue || err == kAXErrorAttributeUnsupported ||
        (err == kAXErrorSuccess && ranges && CFGetTypeID(ranges) == CFArrayGetTypeID() &&
         CFArrayGetCount(ranges) == 1);
    release(ranges);
    if (!single) return false;
    AXValueRef range = copyAttribute(field, kAXSelectedTextRangeAttribute, AXValueGetTypeID());
    bool valid = range && AXValueGetValue(range, kAXValueTypeCFRange, selection);
    release(range);
    return valid;
}

static CFStringRef copyValue(AXUIElementRef field) {
    CFStringRef value = copyAttribute(field, kAXValueAttribute, CFStringGetTypeID());
    if (value && CFStringGetLength(value) <= MAX_TEXT_UNITS) return value;
    release(value);
    return NULL;
}

void nativeRelease(NativeField *target) {
    release(target->field);
    release(target->window);
    release(target->app);
    free(target);
}

int nativeStatus(NativeField *target) {
    if (!AXIsProcessTrusted()) return NATIVE_PERMISSION;
    if (!hasFocus(target)) return NATIVE_FOCUS;
    CFRange selection;
    if (!editable(target->field) || !readSelection(target->field, &selection)) return NATIVE_UNAVAILABLE;
    if (selection.length != 0) return NATIVE_FOCUS;
    CFStringRef value = copyValue(target->field);
    bool valid = value && selection.location >= 0 && selection.location <= CFStringGetLength(value);
    release(value);
    return valid ? NATIVE_READY : NATIVE_UNAVAILABLE;
}

NativeField *nativeCapture(char *label, size_t labelSize) {
    if (!AXIsProcessTrusted()) return NULL;
    NativeField *target = calloc(1, sizeof(*target));
    if (!target) return NULL;
    target->app = frontApplication();
    if (target->app) {
        AXUIElementSetMessagingTimeout(target->app, 0.2);
        target->window = copyElement(target->app, kAXFocusedWindowAttribute);
        target->field = copyElement(target->app, kAXFocusedUIElementAttribute);
    }
    if (!target->field || !target->window || nativeStatus(target) != NATIVE_READY) {
        nativeRelease(target);
        return NULL;
    }
    CFStringRef title = copyAttribute(target->app, kAXTitleAttribute, CFStringGetTypeID());
    CFStringRef windowTitle = copyAttribute(target->window, kAXTitleAttribute, CFStringGetTypeID());
    CFStringRef description = title && windowTitle && CFStringGetLength(windowTitle) > 0
        ? CFStringCreateWithFormat(NULL, NULL, CFSTR("%@ · %@"), title, windowTitle) : NULL;
    CFStringRef displayed = description ? description : title;
    if (displayed && !CFStringGetCString(displayed, label, labelSize, kCFStringEncodingUTF8)) label[0] = 0;
    release(description);
    release(windowTitle);
    release(title);
    return target;
}

int nativeInsert(NativeField *target, const char *data, size_t size, long *start) {
    if (!AXIsProcessTrusted() || !hasFocus(target) || !editable(target->field)) return NATIVE_REJECTED;
    AXUIElementRef field = target->field;
    int result = NATIVE_REJECTED;
    CFRange selection, currentSelection;
    CFStringRef before = copyValue(field);
    CFStringRef text = CFStringCreateWithBytes(NULL, (const UInt8 *)data, size, kCFStringEncodingUTF8, false);
    CFMutableStringRef expected = NULL;
    CFStringRef current = NULL, after = NULL;
    CFIndex utf8Start = 0;
    if (!before || !text || !readSelection(field, &selection) || selection.length != 0 ||
        selection.location < 0 || selection.location > CFStringGetLength(before) ||
        CFStringGetLength(before) + CFStringGetLength(text) > MAX_TEXT_UNITS) goto done;

    // AX ranges use UTF-16. The v1 receipt range is in UTF-8 bytes.
    CFRange prefix = CFRangeMake(0, selection.location);
    if (CFStringGetBytes(before, prefix, kCFStringEncodingUTF8, 0, false, NULL, 0, &utf8Start) != prefix.length) goto done;
    expected = CFStringCreateMutableCopy(NULL, 0, before);
    if (!expected) goto done;
    CFStringInsert(expected, selection.location, text);

    current = copyValue(field);
    if (!current || !CFEqual(current, before) || !AXIsProcessTrusted() || !hasFocus(target) ||
        !readSelection(field, &currentSelection) || currentSelection.location != selection.location ||
        currentSelection.length != 0) goto done;

    // The mutation is addressed to the retained AX element. No activation,
    // pasteboard, synthetic keystrokes or whole-field replacement is involved.
    result = NATIVE_UNCERTAIN;
    if (AXUIElementSetAttributeValue(field, kAXSelectedTextAttribute, text) != kAXErrorSuccess) goto done;
    after = copyValue(field);
    if (!after || !CFEqual(after, expected)) goto done;
    *start = utf8Start;
    result = NATIVE_PROVED;

done:
    release(after);
    release(current);
    release(expected);
    release(text);
    release(before);
    return result;
}
