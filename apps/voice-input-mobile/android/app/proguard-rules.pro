# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Add any project specific keep options here:

# Preserve module names in DEX so the packaged APK gate can check them directly.
-keepnames class expo.modules.audio.AudioModule
-keepnames class expo.modules.localization.LocalizationModule
-keepnames class expo.modules.sqlite.SQLiteModule
-keepnames class expo.modules.voicereceiver.VoiceReceiverNativeModule
-keepnames class expo.modules.voicerecording.VoiceRecordingNativeModule
-keepnames class expo.modules.voicetext.VoiceTextNativeModule
