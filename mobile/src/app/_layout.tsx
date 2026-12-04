import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useColors } from '@/components/ui'
import { SessionProvider, useSession } from '@/lib/session'

export default function RootLayout() {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }))
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={qc}>
        <SessionProvider>
          <StatusBar style="auto" />
          <Routes />
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  )
}

function Routes() {
  const c = useColors()
  const { ready, session, memberId, checked } = useSession()
  if (!ready || (session && !checked)) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg }}><ActivityIndicator color={c.brand} size="large" /></View>
  }
  const member = Boolean(session && memberId)
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Protected guard={member}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="scan" options={{ presentation: 'modal' }} />
        <Stack.Screen name="invoice/[id]" options={{ headerShown: true, title: 'Invoice', headerStyle: { backgroundColor: c.panel }, headerTintColor: c.ink }} />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Protected guard={Boolean(session) && !memberId}>
        <Stack.Screen name="not-member" />
      </Stack.Protected>
    </Stack>
  )
}
