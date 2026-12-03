plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "ph.edu.wmsu.arenahub.companion"
    compileSdk = 35
    buildFeatures { buildConfig = true }

    defaultConfig {
        applicationId = "ph.edu.wmsu.arenahub.companion"
        // Android 10+: needed for the screen-recording service type and app-op checks used here.
        minSdk = 29
        targetSdk = 35
        versionCode = 12
        versionName = "3.6.3"
        // Public builds require TLS. A separate, explicit LAN-test build may permit local HTTP.
        val allowLan = providers.gradleProperty("allowLanHttp").orNull == "true"
        manifestPlaceholders["allowLanHttp"] = allowLan.toString()
        buildConfigField("boolean", "ALLOW_LAN_HTTP", allowLan.toString())
        // WebRTC ships native code per CPU type. Phones are ARM. x86_64 runs only on the PC Android
        // emulator and adds 18 MB, so it is left out of the public app (-PemulatorAbi=true adds it back).
        val emulator = providers.gradleProperty("emulatorAbi").orNull == "true"
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") + (if (emulator) listOf("x86_64") else emptyList()) }
    }

    // Every signature scheme: some phone installers (Xiaomi MIUI/HyperOS) reject an app signed with v2 only
    // and report "App not installed as package appears to be invalid".
    signingConfigs {
        getByName("debug") {
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }
    // Native code is compressed in the APK and unpacked at install (extractNativeLibs=true). Uncompressed
    // libraries must be page-aligned for each phone, which some installers also reject as "invalid";
    // compressed ones are also a smaller download.
    packaging { jniLibs { useLegacyPackaging = true } }

    buildTypes {
        // The players' app is the debug build signed with the laptop's debug key (same key every build,
        // so a newer app installs over the old one). Shrinking keeps the download small enough for mobile data.
        debug {
            isDebuggable = false
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
        release {
            isMinifyEnabled = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

// Runtime uses the platform SDK. JVM tests use a real JSON implementation instead of SDK stubs.
dependencies {
    // Live screen sharing to match staff over WebRTC (https://github.com/livekit/client-sdk-android).
    implementation("io.livekit:livekit-android:2.30.0")
    // LiveKit uses coroutines internally but does not expose them; the sharing code calls its suspend functions.
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
