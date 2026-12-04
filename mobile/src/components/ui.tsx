import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View, type TextInputProps, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// Gym brand: black and white with a yellow accent.
const light = { bg: '#F4F4F5', panel: '#FFFFFF', panel2: '#F4F4F5', ink: '#0A0A0A', mute: '#6B7280', line: '#E4E4E7', brand: '#EAB308', onBrand: '#0A0A0A', good: '#15803D', warn: '#B45309', bad: '#B91C1C' }
const dark = { bg: '#000000', panel: '#141414', panel2: '#1F1F1F', ink: '#FAFAFA', mute: '#A1A1AA', line: '#2A2A2A', brand: '#FACC15', onBrand: '#0A0A0A', good: '#4ADE80', warn: '#FBBF24', bad: '#F87171' }
export type Colors = typeof light

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light
}

export function Screen({ children, refreshing, onRefresh }: { children: ReactNode; refreshing?: boolean; onRefresh?: () => void }) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 32, gap: 12 }}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.brand} colors={[c.brand]} /> : undefined}
      keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  )
}

export function Card({ title, children, style }: { title?: string; children: ReactNode; style?: ViewStyle }) {
  const c = useColors()
  return (
    <View style={[s.card, { backgroundColor: c.panel, borderColor: c.line }, style]}>
      {title && <Text style={[s.cardTitle, { color: c.ink }]} accessibilityRole="header">{title}</Text>}
      {children}
    </View>
  )
}

export function T({ children, mute, size = 15, bold, color, center }: { children: ReactNode; mute?: boolean; size?: number; bold?: boolean; color?: string; center?: boolean }) {
  const c = useColors()
  return <Text style={{ color: color ?? (mute ? c.mute : c.ink), fontSize: size, fontWeight: bold ? '700' : '400', textAlign: center ? 'center' : undefined, lineHeight: size * 1.35 }}>{children}</Text>
}

export function Btn({ label, onPress, kind = 'plain', disabled, busy, small }: { label: string; onPress: () => void; kind?: 'primary' | 'plain' | 'ghost'; disabled?: boolean; busy?: boolean; small?: boolean }) {
  const c = useColors()
  const bg = kind === 'primary' ? c.brand : kind === 'plain' ? c.panel2 : 'transparent'
  const fg = kind === 'primary' ? c.onBrand : c.ink
  return (
    <Pressable onPress={onPress} disabled={disabled || busy} accessibilityRole="button" accessibilityState={{ disabled: disabled || busy }}
      style={({ pressed }) => [s.btn, small && s.btnSmall, { backgroundColor: bg, borderColor: kind === 'ghost' ? 'transparent' : kind === 'primary' ? c.brand : c.line, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: '600', fontSize: small ? 14 : 16 }}>{label}</Text>}
    </Pressable>
  )
}

export function Badge({ label }: { label: string }) {
  const c = useColors()
  const tone = ['active', 'attended', 'paid'].includes(label) ? c.good : ['expired', 'cancelled', 'no_show', 'void'].includes(label) ? c.bad : ['expiring', 'partial', 'frozen', 'issued'].includes(label) ? c.warn : c.mute
  return <Text style={[s.badge, { color: tone, borderColor: tone }]}>{label.replace(/_/g, ' ')}</Text>
}

export function ErrorText({ error }: { error: unknown }) {
  const c = useColors()
  if (!error) return null
  const msg = error instanceof Error ? error.message : String(error)
  const friendly = /network request failed|fetch/i.test(msg) ? 'No internet connection. Pull down to try again.' : msg
  return <Text style={{ color: c.bad, fontSize: 14 }} accessibilityRole="alert">{friendly}</Text>
}

export function Empty({ children }: { children: ReactNode }) {
  return <View style={{ paddingVertical: 12 }}><T mute center>{children}</T></View>
}

export function Input(props: TextInputProps) {
  const c = useColors()
  return <TextInput placeholderTextColor={c.mute} {...props} style={[s.input, { color: c.ink, borderColor: c.line, backgroundColor: c.panel2 }, props.style]} />
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, style]}>{children}</View>
}

export function Divider() {
  const c = useColors()
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line }} />
}

export function Chips<V extends string>({ value, options, onChange }: { value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  const c = useColors()
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="button" accessibilityState={{ selected: o.value === value }}
          style={[s.chip, { borderColor: o.value === value ? c.brand : c.line, backgroundColor: o.value === value ? c.brand : 'transparent' }]}>
          <Text style={{ color: o.value === value ? c.onBrand : c.ink, fontSize: 14 }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const s = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 10 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  btn: { minHeight: 48, borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  btnSmall: { minHeight: 40, paddingHorizontal: 12 },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1, fontSize: 12, overflow: 'hidden', textTransform: 'capitalize' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, minHeight: 40, justifyContent: 'center' },
})
