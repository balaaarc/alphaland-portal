import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { disablePush } from './push'
import { rpc, supabase } from './supabase'

type State = {
  ready: boolean
  session: Session | null
  /** The member record this login belongs to; null when the email matches no member. */
  memberId: string | null
  /** True once claim_membership has answered for this session. */
  checked: boolean
  error: unknown
  recheck: () => void
  signOut: () => Promise<void>
}

const Ctx = createContext<State | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [memberId, setMemberId] = useState<string | null>(null)
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const uid = session?.user.id
  useEffect(() => {
    setMemberId(null); setChecked(false); setError(null)
    if (!uid) return
    // First sign-in links this login to the member with the same email (staff logins are never linked).
    rpc<{ linked: boolean; member_id?: string }>('claim_membership')
      .then((r) => setMemberId(r.linked ? r.member_id ?? null : null))
      .catch(setError)
      .finally(() => setChecked(true))
  }, [uid, tick])

  const recheck = useCallback(() => setTick((t) => t + 1), [])
  const signOut = useCallback(async () => {
    await disablePush().catch(() => undefined)
    await supabase.auth.signOut()
    qc.clear()
  }, [qc])

  return <Ctx.Provider value={{ ready, session, memberId, checked, error, recheck, signOut }}>{children}</Ctx.Provider>
}

export function useSession(): State {
  const v = useContext(Ctx)
  if (!v) throw new Error('useSession outside SessionProvider')
  return v
}
