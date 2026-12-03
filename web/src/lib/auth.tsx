import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { rpc, supabase } from './supabase'

export type Whoami = {
  user_id: string | null
  aal: string | null
  mfa_required: boolean
  staff: { id: string; name: string; role: string; role_name: string } | null
  member: { id: string; name: string; code: string } | null
  stakeholder: { id: string; name: string } | null
  permissions: string[]
}

type AuthState = {
  session: Session | null
  me: Whoami | null
  loading: boolean
  can: (perm: string) => boolean
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [me, setMe] = useState<Whoami | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    setSession(data.session)
    if (data.session) {
      try {
        const w = await rpc<Whoami>('whoami')
        setMe(w)
        try { localStorage.setItem('whoami', JSON.stringify(w)) } catch { /* private mode */ }
      } catch {
        // Offline: keep working with the last known role for the same login.
        let cached: Whoami | null = null
        try { cached = JSON.parse(localStorage.getItem('whoami') ?? 'null') } catch { /* ignore */ }
        setMe(cached && cached.user_id === data.session.user.id ? cached : null)
      }
    } else {
      setMe(null)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    refresh()
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'MFA_CHALLENGE_VERIFIED' || event === 'USER_UPDATED') {
        // Defer: calling Supabase inside the callback can deadlock the auth lock.
        setTimeout(refresh, 0)
      }
    })
    return () => data.subscription.unsubscribe()
  }, [refresh])

  const can = useCallback((perm: string) => Boolean(me?.permissions.includes(perm)), [me])
  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    try { localStorage.removeItem('whoami'); localStorage.removeItem('offline-members') } catch { /* ignore */ }
    setMe(null)
    setSession(null)
  }, [])

  return <Ctx.Provider value={{ session, me, loading, can, refresh, signOut }}>{children}</Ctx.Provider>
}

export function useAuth(): AuthState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth outside AuthProvider')
  return v
}
