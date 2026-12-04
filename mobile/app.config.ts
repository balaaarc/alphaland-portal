import { existsSync } from 'node:fs'
import type { ConfigContext, ExpoConfig } from 'expo/config'

// Firebase (free) is only needed for phone reminders. Without google-services.json the app builds and
// works, and simply does not offer reminders. CI writes the file from the GOOGLE_SERVICES_JSON secret.
const googleServicesFile = existsSync('./google-services.json') ? './google-services.json' : undefined

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: config.name ?? 'AlphaLand Gym',
  slug: config.slug ?? 'alphaland-member',
  version: process.env.APP_VERSION ?? config.version,
  android: { ...config.android, googleServicesFile, versionCode: Number(process.env.APP_VERSION_CODE ?? 1) },
  extra: { ...config.extra, push: Boolean(googleServicesFile) },
})
