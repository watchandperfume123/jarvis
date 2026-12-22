plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val generatedWebAssets = layout.buildDirectory.dir("generated/webassets")

// Sync the root PWA files straight into the APK assets so there's a single source of truth.
val syncWebAssets by tasks.registering(Copy::class) {
    val repoRoot = rootProject.projectDir.parentFile
    into(generatedWebAssets.map { it.dir("www") })
    from(repoRoot) {
        include("index.html", "styles.css", "manifest.json", "sw.js", "js/**", "icons/**")
    }
}

android {
    namespace = "com.jarvis.mobile"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.jarvis.mobile"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    sourceSets {
        getByName("main") {
            assets.srcDir(generatedWebAssets)
        }
    }
}

tasks.named("preBuild") {
    dependsOn(syncWebAssets)
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")

    // Real offline wake-word engine with built-in "JARVIS" keyword (requires free Picovoice AccessKey)
    implementation("ai.picovoice:porcupine-android:4.0.2")
}
