# Native.register and JNA look up classes and methods by their original names.
-keep class com.sun.jna.** { *; }
-keep class org.vosk.** { *; }
-keep interface expo.modules.voiceoffline.VoskWaveform { *; }
-keepnames class expo.modules.voiceoffline.VoiceOfflineNativeModule
# JNA ships desktop window helpers. This module uses only the Vosk C API.
-dontwarn java.awt.Component
-dontwarn java.awt.GraphicsEnvironment
-dontwarn java.awt.HeadlessException
-dontwarn java.awt.Window
