# JNI accesses the recognition config and result fields by name.
-keep class com.k2fsa.sherpa.onnx.** { *; }
-keepnames class expo.modules.voiceoffline.VoiceOfflineNativeModule
