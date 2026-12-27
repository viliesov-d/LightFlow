plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val source = rootProject.file("../src")
val directory = layout.buildDirectory.dir("generated/directory")
val packDirectory by tasks.registering(Exec::class) {
    val script = rootProject.file("../scripts/android-directory.mjs")
    inputs.files(script, source, rootProject.file("../web-data"))
    outputs.dir(directory)
    commandLine("node", script.absolutePath, directory.get().asFile.absolutePath)
}

android {
    namespace = "ua.lightflow.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "ua.lightflow.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 3
        versionName = "2.0.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true }
    sourceSets["main"].assets.srcDir(directory)
}
tasks.named("preBuild").configure { dependsOn(packDirectory) }

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.04.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    androidTestImplementation(platform("androidx.compose:compose-bom:2025.04.01"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
}
