plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val source = rootProject.file("../src")
val directory = layout.buildDirectory.dir("generated/directory")
val packDirectory by tasks.registering {
    val towns = source.resolve("settlements.mjs")
    val addresses = source.resolve("address-directory.json")
    inputs.files(towns, addresses)
    outputs.dir(directory)
    doLast {
        val target = directory.get().asFile.apply { mkdirs() }
        val json = towns.readText().substringAfter("export const settlements = ").trim().removeSuffix(";")
        require(json.startsWith("[") && json.endsWith("]"))
        target.resolve("towns.json").writeText(json)
        addresses.copyTo(target.resolve(addresses.name), overwrite = true)
    }
}

android {
    namespace = "ua.lightflow.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "ua.lightflow.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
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
