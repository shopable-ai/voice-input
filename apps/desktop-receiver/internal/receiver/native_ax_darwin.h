#pragma once
#include <stddef.h>

typedef struct NativeField NativeField;

enum { NATIVE_READY, NATIVE_FOCUS, NATIVE_UNAVAILABLE, NATIVE_PERMISSION, NATIVE_UNSAFE_FOCUSED_TARGET };
enum { NATIVE_REJECTED, NATIVE_UNCERTAIN, NATIVE_PROVED, NATIVE_REJECTED_FOCUS, NATIVE_REJECTED_PERMISSION,
       NATIVE_REJECTED_SELECTION, NATIVE_REJECTED_ANCHOR };

NativeField *nativeCapture(char *label, size_t labelSize);
NativeField *nativeCaptureFocused(char *label, size_t labelSize, int *status);
int nativeStatus(NativeField *target);
int nativeInsert(NativeField *target, const char *data, size_t size, long *start);
int nativeInsertLineFeed(NativeField *target, long *start);
void nativeRebaseUndoAfterNewline(NativeField *target, NativeField *newline);
int nativeUndo(NativeField *target);
void nativeRelease(NativeField *target);
void nativeObserveFocus(void);
