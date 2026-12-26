#include <jni.h>
#include <stdlib.h>
#include "_cgo_export.h"

struct save_callback {
    JNIEnv *env;
    jobject target;
    jmethodID save;
};

int saveReceiverPending(void *opaque, void *bytes, int size) {
    struct save_callback *callback = opaque;
    JNIEnv *env = callback->env;
    jbyteArray data = (*env)->NewByteArray(env, size);
    if (data == NULL) return 0;
    (*env)->SetByteArrayRegion(env, data, 0, size, bytes);
    jboolean ok = (*env)->ExceptionCheck(env) ? JNI_FALSE :
        (*env)->CallBooleanMethod(env, callback->target, callback->save, data);
    (*env)->DeleteLocalRef(env, data);
    // Leave a Java exception pending for the Kotlin caller and withhold finish.
    return (*env)->ExceptionCheck(env) ? 0 : ok;
}

JNIEXPORT jboolean JNICALL Java_expo_modules_voicereceiver_ReceiverBridge_begin(
        JNIEnv *env, jobject self, jstring key) {
    const char *chars = (*env)->GetStringUTFChars(env, key, NULL);
    if (chars == NULL) return JNI_FALSE;
    int ok = ReceiverBegin((char *)chars);
    (*env)->ReleaseStringUTFChars(env, key, chars);
    return ok;
}

JNIEXPORT jboolean JNICALL Java_expo_modules_voicereceiver_ReceiverBridge_cancel(
        JNIEnv *env, jobject self, jstring key) {
    const char *chars = (*env)->GetStringUTFChars(env, key, NULL);
    if (chars == NULL) return JNI_FALSE;
    int ok = ReceiverCancel((char *)chars);
    (*env)->ReleaseStringUTFChars(env, key, chars);
    return ok;
}

JNIEXPORT void JNICALL Java_expo_modules_voicereceiver_ReceiverBridge_end(
        JNIEnv *env, jobject self, jstring key) {
    const char *chars = (*env)->GetStringUTFChars(env, key, NULL);
    if (chars == NULL) return;
    ReceiverEnd((char *)chars);
    (*env)->ReleaseStringUTFChars(env, key, chars);
}

JNIEXPORT jbyteArray JNICALL Java_expo_modules_voicereceiver_ReceiverBridge_call(
        JNIEnv *env, jobject self, jstring key, jstring operation, jbyteArray input, jobject save) {
    const char *key_chars = (*env)->GetStringUTFChars(env, key, NULL);
    if (key_chars == NULL) return NULL;
    const char *op_chars = (*env)->GetStringUTFChars(env, operation, NULL);
    if (op_chars == NULL) {
        (*env)->ReleaseStringUTFChars(env, key, key_chars);
        return NULL;
    }
    struct save_callback callback = { .env = env, .target = save, .save = NULL };
    if (save != NULL) {
        jclass klass = (*env)->GetObjectClass(env, save);
        if (klass != NULL) {
            callback.save = (*env)->GetMethodID(env, klass, "savePending", "([B)Z");
            (*env)->DeleteLocalRef(env, klass);
        }
    }
    jbyteArray output = NULL;
    if (!(*env)->ExceptionCheck(env) && (save == NULL || callback.save != NULL)) {
        jsize size = (*env)->GetArrayLength(env, input);
        jbyte *bytes = (*env)->GetByteArrayElements(env, input, NULL);
        if (bytes != NULL) {
            int written = 0;
            void *result = ReceiverRun((char *)key_chars, (char *)op_chars, bytes, size,
                save == NULL ? NULL : &callback, &written);
            (*env)->ReleaseByteArrayElements(env, input, bytes, JNI_ABORT);
            if (!(*env)->ExceptionCheck(env)) {
                output = (*env)->NewByteArray(env, written);
                if (output != NULL) (*env)->SetByteArrayRegion(env, output, 0, written, result);
            }
            free(result);
        }
    }
    (*env)->ReleaseStringUTFChars(env, operation, op_chars);
    (*env)->ReleaseStringUTFChars(env, key, key_chars);
    return output;
}
