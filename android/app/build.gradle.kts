plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "dev.kurotech.voiceagent"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.kurotech.voiceagent"
        minSdk = 26 // nilai awal usulan (SRS Lampiran A); diverifikasi di HP target
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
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
    testImplementation("junit:junit:4.13.2")
    // implementasi org.json sungguhan untuk uji unit JVM (android.jar hanya berisi stub)
    testImplementation("org.json:json:20240303")
}
