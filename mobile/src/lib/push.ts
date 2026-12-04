// Phone reminders through Firebase Cloud Messaging (free). The phone's FCM token is saved in
// push_subscriptions (kind 'fcm'); the server's health function sends the queue.
// Push is only offered in builds made with a google-services.json (see mobile/README.md).
import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import { q, supabase } from './supabase'

const KEY = 'alphaland.pushToken'

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
})

export function pushAvailable(): boolean {
  return Platform.OS === 'android' && Device.isDevice && Constants.expoConfig?.extra?.push === true
}

export async function savedToken(): Promise<string | null> {
  return AsyncStorage.getItem(KEY)
}

export async function enablePush(memberId: string): Promise<void> {
  if (!pushAvailable()) throw new Error('Reminders are not set up in this version of the app yet.')
  await Notifications.setNotificationChannelAsync('reminders', { name: 'Gym reminders', importance: Notifications.AndroidImportance.DEFAULT })
  let perm = await Notifications.getPermissionsAsync()
  if (!perm.granted) perm = await Notifications.requestPermissionsAsync()
  if (!perm.granted) throw new Error('Notifications are turned off for this app. Turn them on in the phone settings to get reminders.')
  const { data: token } = await Notifications.getDevicePushTokenAsync()
  if (typeof token !== 'string') throw new Error('Could not get a notification token from this phone.')
  await q(supabase.from('push_subscriptions').upsert(
    { member_id: memberId, kind: 'fcm', endpoint: token, keys: null, user_agent: `${Device.brand ?? ''} ${Device.modelName ?? ''}`.trim().slice(0, 200) },
    { onConflict: 'endpoint' },
  ))
  await AsyncStorage.setItem(KEY, token)
}

export async function disablePush(): Promise<void> {
  const token = await savedToken()
  if (token) await q(supabase.from('push_subscriptions').delete().eq('endpoint', token))
  await AsyncStorage.removeItem(KEY)
}
