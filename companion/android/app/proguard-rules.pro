# WebRTC and LiveKit call into Java from native code (JNI), so their classes keep their names.
-keep class livekit.org.webrtc.** { *; }
-keep class org.webrtc.** { *; }
-keep class io.livekit.android.** { *; }
-keep class livekit.** { *; }
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-dontwarn java.awt.**
-dontwarn org.slf4j.**
-dontwarn com.sun.jna.**
# The app's own code is small; keeping it makes crash reports readable.
-keep class ph.edu.wmsu.arenahub.companion.** { *; }
-dontwarn livekit.org.jni_zero.JniZeroJni
-keep class livekit.org.jni_zero.** { *; }
