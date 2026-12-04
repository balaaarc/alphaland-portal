import { useEffect, useState, type FormEvent } from 'react'
import { Brand, Button, ErrorBox, Field, Input, Notice } from '../components/ui'
import { useAuth } from '../lib/auth'
import { rpc, supabase } from '../lib/supabase'

// Invite and password-reset links land here with a session; remember that
// before Supabase clears the URL so we can ask for a new password.
export const arrivedToSetPassword = /type=(invite|recovery)/.test(window.location.hash)

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4 sm:p-8">
      <div className="grid w-full max-w-5xl items-stretch gap-6 lg:grid-cols-[1.25fr_1fr]">
        <div className="glass animate-rise relative hidden overflow-hidden rounded-3xl lg:block">
          <img src="/brand-banner.jpg" alt="AlphaLand Unisex Gym" className="absolute inset-0 h-full w-full object-cover object-left" />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-8 text-white">
            <div className="font-display text-5xl leading-none font-extrabold uppercase italic">Train hard.<br /><span className="text-brand-gradient pr-1">Run smarter.</span></div>
            <p className="mt-3 max-w-sm text-sm text-white/70">Members, check-ins, payments and the whole gym, in one place.</p>
          </div>
        </div>
        <div className="w-full">
          <img src="/brand-banner.jpg" alt="AlphaLand Unisex Gym" className="glass mb-5 aspect-[3/1] w-full rounded-2xl object-cover lg:hidden" />
          <div className="mb-5 hidden lg:block"><Brand /></div>
          <div className="glass animate-rise rounded-3xl p-6 sm:p-8">{children}</div>
          <p className="mt-4 text-center text-xs text-mute">AlphaLand Unisex Gym · Sokkanathanpet, Pondicherry</p>
        </div>
      </div>
    </div>
  )
}

export default function Login() {
  const [member, setMember] = useState(() => new URLSearchParams(window.location.search).has('checkin') || window.location.pathname.startsWith('/me'))
  if (member) return <MemberLogin onStaff={() => setMember(false)} />
  return <StaffLogin onMember={() => setMember(true)} />
}

// Members sign in without a password: a one-time code or link by email.
function MemberLogin({ onStaff }: { onStaff: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  async function send(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: window.location.origin + '/me' + window.location.search } })
    if (error) setError(error); else setSent(true)
    setBusy(false)
  }
  async function verify(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' })
    if (error) setError(new Error('That code did not work. Check it, or ask for a new one.'))
    setBusy(false)
  }
  return (
    <Shell>
      <h1 className="mb-1 font-display text-3xl font-bold uppercase italic">Member sign in</h1>
      <p className="mb-4 text-sm text-mute">Use the email you gave at the front desk.</p>
      {!sent ? (
        <form onSubmit={send} className="space-y-3">
          <Field label="Email"><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
          <ErrorBox error={error} />
          <Button variant="primary" className="w-full" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in code'}</Button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-3">
          <Notice tone="good">We sent an email to {email}. Tap the link in it, or type the code here.</Notice>
          <Field label="Code"><Input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
          <ErrorBox error={error} />
          <Button variant="primary" className="w-full" disabled={busy || code.length < 6}>Sign in</Button>
          <button type="button" className="w-full text-center text-sm text-mute hover:text-ink" onClick={() => setSent(false)}>Use another email</button>
        </form>
      )}
      <button type="button" className="mt-4 w-full text-center text-sm text-mute hover:text-ink" onClick={onStaff}>Staff sign in</button>
    </Shell>
  )
}

function StaffLogin({ onMember }: { onMember: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [resetSent, setResetSent] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setError(new Error(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message))
    setBusy(false)
  }

  async function reset() {
    if (!email) { setError(new Error('Type your email first.')); return }
    setBusy(true); setError(null)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    if (error) setError(error); else setResetSent(true)
    setBusy(false)
  }

  return (
    <Shell>
      <h1 className="mb-5 font-display text-3xl font-bold uppercase italic">Staff sign in</h1>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Email"><Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
        <ErrorBox error={error} />
        {resetSent && <Notice tone="good">Check your email for a link to set a new password.</Notice>}
        <Button variant="primary" className="w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        <button type="button" className="w-full text-center text-sm text-mute hover:text-ink" onClick={reset}>Forgot password?</button>
      </form>
      <button type="button" className="glass mt-4 h-11 w-full rounded-xl text-sm font-semibold transition hover:bg-panel2" onClick={onMember}>I'm a member</button>
    </Shell>
  )
}

export function SetPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [error, setError] = useState<unknown>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pw.length < 10) return setError(new Error('Use at least 10 characters.'))
    if (pw !== pw2) return setError(new Error('The two passwords do not match.'))
    const { error } = await supabase.auth.updateUser({ password: pw })
    if (error) setError(error); else onDone()
  }
  return (
    <Shell>
      <h1 className="mb-5 font-display text-3xl font-bold uppercase italic">Set your password</h1>
      <form onSubmit={submit} className="space-y-3">
        <Field label="New password" hint="At least 10 characters."><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label="Repeat it"><Input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
        <ErrorBox error={error} />
        <Button variant="primary" className="w-full">Save password</Button>
      </form>
    </Shell>
  )
}

/** Owner, partner and manager logins need an authenticator app code. */
export function MfaGate() {
  const { refresh, signOut } = useAuth()
  const [factorId, setFactorId] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [secret, setSecret] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    ;(async () => {
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (error) return setError(error)
      const verified = data.totp.find((f) => f.status === 'verified')
      if (verified) return setFactorId(verified.id)
      // Clear half-finished enrolments, then start a fresh one.
      for (const f of data.all.filter((f) => f.status === 'unverified')) await supabase.auth.mfa.unenroll({ factorId: f.id })
      const en = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'AlphaLand ' + new Date().toISOString().slice(0, 10) })
      if (en.error) return setError(en.error)
      setFactorId(en.data.id); setQr(en.data.totp.qr_code); setSecret(en.data.totp.secret)
    })()
  }, [])

  async function verify(e: FormEvent) {
    e.preventDefault()
    if (!factorId) return
    setBusy(true); setError(null)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
    setBusy(false)
    if (error) setError(new Error('That code did not work. Check the time on your phone and try the newest code.'))
    else await refresh()
  }

  return (
    <Shell>
      <h1 className="mb-2 font-display text-3xl font-bold uppercase italic">Two-step verification</h1>
      {qr ? (
        <div className="mb-3 space-y-2 text-sm text-mute">
          <p>Scan this with Google Authenticator or Microsoft Authenticator, then type the 6-digit code.</p>
          <img src={qr} alt="Authenticator QR code" className="mx-auto w-44 rounded bg-white p-2" />
          {secret && <p className="break-all text-center text-xs">Or enter this key: <code>{secret}</code></p>}
        </div>
      ) : (
        <p className="mb-3 text-sm text-mute">Open your authenticator app and type the 6-digit code for AlphaLand.</p>
      )}
      <form onSubmit={verify} className="space-y-3">
        <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <ErrorBox error={error} />
        <Button variant="primary" className="w-full" disabled={busy || code.length !== 6}>Verify</Button>
        <button type="button" className="w-full text-center text-sm text-mute hover:text-ink" onClick={signOut}>Sign out</button>
      </form>
    </Shell>
  )
}

export function NotStaff() {
  const { signOut, refresh } = useAuth()
  const [checking, setChecking] = useState(true)
  // A member signing in for the first time: link the login to their record by email.
  useEffect(() => {
    rpc<{ linked: boolean }>('claim_membership').then((r) => (r.linked ? refresh() : setChecking(false))).catch(() => setChecking(false))
  }, [refresh])
  if (checking) return <Shell><p className="text-center text-mute">Signing you in…</p></Shell>
  return (
    <Shell>
      <h1 className="mb-2 font-display text-3xl font-bold uppercase italic">Account not found</h1>
      <p className="mb-4 text-sm text-mute">
        This email is not on a member or staff record yet. Members: ask the front desk to add this email to your membership, then sign in again.
        Staff: ask the owner to add you under Staff.
      </p>
      <Button className="w-full" onClick={signOut}>Sign out</Button>
    </Shell>
  )
}

export function NotConfigured() {
  return (
    <Shell>
      <h1 className="mb-2 font-display text-3xl font-bold uppercase italic">Setup needed</h1>
      <p className="text-sm text-mute">Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY for this site, then deploy again. See docs/SETUP.md.</p>
    </Shell>
  )
}
