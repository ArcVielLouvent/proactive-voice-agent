plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Alamat server bawaan; ganti saat build dengan -PserverUrl=http://10.0.2.2:8080 untuk server lokal.
val serverUrl = (project.findProperty("serverUrl") as String?) ?: "https://proactive-voice-agent.armandalfarizy84.workers.dev"

android {
    namespace = "dev.kurotech.voiceagent"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.kurotech.voiceagent"
        minSdk = 26 // nilai awal usulan (SRS Lampiran A); diverifikasi di HP target
        targetSdk = 35
        versionCode = 2
        versionName = "0.2.0"
        buildConfigField("String", "SERVER_URL", "\"$serverUrl\"")
    }
    buildFeatures { buildConfig = true }
    // Kunci tanda tangan tetap (dari secret CI) agar APK bisa diperbarui dan SHA-1 untuk Google Sign-In tidak berubah.
    signingConfigs {
        getByName("debug") {
            System.getenv("DEBUG_KEYSTORE")?.takeIf { it.isNotEmpty() }?.let {
                storeFile = file(it)
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }
    buildTypes {
        release { isMinifyEnabled = false }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("com.google.android.gms:play-services-auth:21.3.0")
    testImplementation("junit:junit:4.13.2")
    // implementasi org.json sungguhan untuk uji unit JVM (android.jar hanya berisi stub)
    testImplementation("org.json:json:20240303")
}
