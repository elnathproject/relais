plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Fixed signing key from the repository secrets (RELAIS_KEYSTORE_BASE64, decoded by the workflow into
// the file named by RELAIS_KEYSTORE, and RELAIS_KEYSTORE_PASSWORD). With the same key every new version
// installs over the previous one and keeps the setlists.
val releaseKeystore: String? = System.getenv("RELAIS_KEYSTORE")

android {
    namespace = "com.ciccarelli.relais"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.alessandrociccarelli.relais"
        minSdk = 26
        targetSdk = 34
        versionCode = 10
        versionName = "0.8.2"
    }

    // The interface of the app (index.html, app.js) lives in web/app/: the same files are the
    // conductor's editor of setlists in the web version, so the two can never drift apart.
    sourceSets {
        getByName("main") {
            assets.setSrcDirs(listOf("../web/app"))
        }
    }

    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = file(releaseKeystore)
                storePassword = System.getenv("RELAIS_KEYSTORE_PASSWORD")
                keyAlias = "relais"
                keyPassword = System.getenv("RELAIS_KEYSTORE_PASSWORD")
                storeType = "pkcs12"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (releaseKeystore != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.0")
}
