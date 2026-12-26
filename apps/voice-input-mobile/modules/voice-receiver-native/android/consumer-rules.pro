-keep class expo.modules.voicereceiver.ReceiverBridge { *; }
-keep interface expo.modules.voicereceiver.ReceiverPendingSave { *; }
-keepclassmembers class * implements expo.modules.voicereceiver.ReceiverPendingSave {
    boolean savePending(byte[]);
}
