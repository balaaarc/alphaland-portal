import Ionicons from '@expo/vector-icons/Ionicons'
import type { ColorValue } from 'react-native'
import { Tabs } from 'expo-router/js-tabs'
import { useColors } from '@/components/ui'
import { useConfig } from '@/lib/data'

type IconName = keyof typeof Ionicons.glyphMap
const icon = (name: IconName) => ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} color={color as string} size={size} />

export default function TabsLayout() {
  const c = useColors()
  const cfg = useConfig()
  const classesOn = cfg.data?.features?.classes !== false
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.brand, tabBarInactiveTintColor: c.mute,
      tabBarStyle: { backgroundColor: c.panel, borderTopColor: c.line } }}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="classes" options={{ title: 'Classes', tabBarIcon: icon('calendar'), href: classesOn ? undefined : null }} />
      <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: icon('receipt') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('ellipsis-horizontal-circle') }} />
    </Tabs>
  )
}
