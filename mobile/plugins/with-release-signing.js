// Signs release builds with the gym's own upload key when CI provides one (needed for Google Play).
// Without ANDROID_KEYSTORE_PATH the build falls back to the debug key, which is fine for test installs.
const { withAppBuildGradle } = require('expo/config-plugins')

const RELEASE_CONFIG = `
        release {
            if (System.getenv('ANDROID_KEYSTORE_PATH')) {
                storeFile file(System.getenv('ANDROID_KEYSTORE_PATH'))
                storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
                keyAlias System.getenv('ANDROID_KEY_ALIAS')
                keyPassword System.getenv('ANDROID_KEY_PASSWORD')
            }
        }`

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents
    if (g.includes("System.getenv('ANDROID_KEYSTORE_PATH')")) return cfg
    // Add a release signing config after the debug one.
    g = g.replace(/(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/, `$1${RELEASE_CONFIG}`)
    // Use it for release builds when a key is present.
    g = g.replace(/(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
      "$1signingConfig System.getenv('ANDROID_KEYSTORE_PATH') ? signingConfigs.release : signingConfigs.debug")
    if (!g.includes("signingConfigs.release : signingConfigs.debug")) throw new Error('with-release-signing: build.gradle layout changed; update the plugin')
    cfg.modResults.contents = g
    return cfg
  })
}
