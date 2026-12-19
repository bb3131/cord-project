import groovy.json.JsonSlurper
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val packageInfo = JsonSlurper().parse(rootProject.file("../client/package.json")) as Map<*, *>
val appVersionName = packageInfo["version"] as String
val versionParts = appVersionName.split(".").map { it.toIntOrNull() ?: 0 }
val appVersionCode = versionParts.getOrElse(0) { 1 } * 1_000_000 +
    versionParts.getOrElse(1) { 0 } * 1_000 +
    versionParts.getOrElse(2) { 0 }

android {
    namespace = "com.duckie.mobile"
    compileSdk = 36

    buildFeatures {
        buildConfig = true
    }

    defaultConfig {
        applicationId = "com.duckie.mobile"
        minSdk = 24
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersionName
    }

    // Sürüm imzası repo dışındaki ~/.duckie-android/signing.properties dosyasından okunur (anahtar asla repoya girmez).
    // Aynı anahtar korunmalı: değişirse telefonlar güncellemeyi kurmaz, uygulamayı silip yeniden kurmak gerekir.
    val signingFile = File(System.getProperty("user.home"), ".duckie-android/signing.properties")
    if (signingFile.exists()) {
        val signing = Properties().apply { signingFile.inputStream().use { load(it) } }
        signingConfigs.create("release") {
            storeFile = file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }

    buildTypes {
        getByName("release") {
            signingConfig = signingConfigs.findByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core:1.17.0")
    implementation("androidx.core:core-splashscreen:1.0.1")
}
