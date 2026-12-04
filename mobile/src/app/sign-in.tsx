import { useState } from 'react'
import { Image, KeyboardAvoidingView, Platform } from 'react-native'
import { Btn, Card, ErrorText, Input, Screen, T } from '@/components/ui'
import { configured, supabase } from '@/lib/supabase'

// Members sign in with a 6-digit code sent to the email the gym has on record (free, no SMS).
export default function SignIn() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const okEmail = /^\S+@\S+\.\S+$/.test(email.trim())

  const send = async () => {
    setBusy(true); setError(null)
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase() })
    if (error) setError(error); else setSent(true)
    setBusy(false)
  }
  const verify = async () => {
    setBusy(true); setError(null)
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' })
    if (error) setError(new Error('That code did not work. Check it, or ask for a new one.'))
    setBusy(false)
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <Image source={require('../../assets/wordmark.png')} style={{ width: '100%', height: 70, resizeMode: 'contain', marginVertical: 24 }} accessibilityLabel="AlphaLand Gym" />
        <Card title="Member sign-in">
          {!configured && <ErrorText error="This build is missing the gym's server address. Ask the gym for the latest app." />}
          {!sent ? (
            <>
              <T mute>Enter the email address the gym has for you. We'll send you a sign-in code.</T>
              <Input value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" accessibilityLabel="Email" />
              <Btn label="Send code" kind="primary" onPress={send} disabled={!okEmail} busy={busy} />
            </>
          ) : (
            <>
              <T mute>We sent a code to {email.trim()}. It can take a minute; check spam too.</T>
              <Input value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 10))} placeholder="Code from the email" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" accessibilityLabel="Sign-in code" />
              <Btn label="Sign in" kind="primary" onPress={verify} disabled={code.length < 6} busy={busy} />
              <Btn label="Use a different email" kind="ghost" onPress={() => { setSent(false); setCode('') }} />
            </>
          )}
          <ErrorText error={error} />
        </Card>
        <T mute center size={13}>No email on record? Ask the front desk to add it, then sign in here.</T>
      </Screen>
    </KeyboardAvoidingView>
  )
}
