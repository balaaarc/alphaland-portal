import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Location from 'expo-location'
import { useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Btn, Card, Screen, T, useColors } from '@/components/ui'
import { gymQrToken } from '@/lib/format'
import { rpc } from '@/lib/supabase'

type Result = { ok: boolean; reason?: string; already?: boolean }

// Self check-in: scan the QR printed at the gym entrance. The server checks the code and, if the gym set
// its location, that the phone is close enough.
export default function Scan() {
  const c = useColors()
  const qc = useQueryClient()
  const [perm, requestPerm] = useCameraPermissions()
  const [result, setResult] = useState<Result | null>(null)
  const [working, setWorking] = useState(false)
  const busy = useRef(false)

  const onCode = async (raw: string) => {
    if (busy.current || result) return
    const token = gymQrToken(raw)
    if (!token) return // a different QR (for example a member card): keep scanning
    busy.current = true
    setWorking(true)
    try {
      let lat: number | null = null
      let lng: number | null = null
      const lp = await Location.requestForegroundPermissionsAsync()
      if (lp.granted) {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null)
        if (pos) { lat = pos.coords.latitude; lng = pos.coords.longitude }
      }
      const r = await rpc<Result>('self_check_in', { p_token: token, p_lat: lat, p_lng: lng })
      setResult(r)
      qc.invalidateQueries({ queryKey: ['me'] })
    } catch (e) {
      setResult({ ok: false, reason: e instanceof Error ? e.message : String(e) })
    } finally {
      setWorking(false)
      busy.current = false
    }
  }

  if (result) {
    return (
      <Screen>
        <Card style={{ alignItems: 'center', borderColor: result.ok ? c.good : c.bad, borderWidth: 1 }}>
          <T size={24} bold center color={result.ok ? c.good : c.bad}>{result.ok ? (result.already ? 'Already checked in' : 'Welcome! Have a great workout.') : 'Could not check you in'}</T>
          {result.reason && <T center>{result.reason}</T>}
        </Card>
        {!result.ok && <Btn label="Scan again" onPress={() => setResult(null)} />}
        <Btn label="Done" kind="primary" onPress={() => router.back()} />
      </Screen>
    )
  }
  if (!perm) return <View style={{ flex: 1, backgroundColor: c.bg }} />
  if (!perm.granted) {
    return (
      <Screen>
        <Card title="Camera needed">
          <T>The app uses the camera only to read the gym's check-in QR code.</T>
          <Btn label="Allow camera" kind="primary" onPress={requestPerm} />
          <Btn label="Cancel" kind="ghost" onPress={() => router.back()} />
        </Card>
      </Screen>
    )
  }
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={working ? undefined : (e) => onCode(e.data)} />
      <View style={styles.frame} pointerEvents="none" />
      <View style={styles.bottom}>
        <T color="#FFFFFF" center bold>{working ? 'Checking you in…' : 'Point the camera at the gym\'s check-in QR code'}</T>
        <Btn label="Cancel" onPress={() => router.back()} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { position: 'absolute', top: '25%', alignSelf: 'center', width: 240, height: 240, borderWidth: 3, borderColor: '#FACC15', borderRadius: 20 },
  bottom: { position: 'absolute', left: 16, right: 16, bottom: 40, gap: 12 },
})
