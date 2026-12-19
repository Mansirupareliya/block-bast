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

# expo-gl: native code looks up GLContext.flush() (and other members) by name
# over JNI. R8 renamed it, so opening a GLView (Hill Climb) killed the app in
# release builds.
-keep class expo.modules.gl.** { *; }

# Add any project specific keep options here:
