pluginManagement {
    repositories {
        google()
        mduckieCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mduckieCentral()
    }
}

rootProject.name = "DuckieAndroid"
include(":app")
