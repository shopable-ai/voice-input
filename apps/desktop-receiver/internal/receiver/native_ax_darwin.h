#pragma once
#include <stddef.h>

typedef struct NativeField NativeField;

enum { NATIVE_READY, NATIVE_FOCUS, NATIVE_UNAVAILABLE, NATIVE_PERMISSION };
enum { NATIVE_REJECTED, NATIVE_UNCERTAIN, NATIVE_PROVED };

NativeField *nativeCapture(char *label, size_t labelSize);
int nativeStatus(NativeField *target);
int nativeInsert(NativeField *target, const char *data, size_t size, long *start);
void nativeRelease(NativeField *target);
