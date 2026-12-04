// Queries shared by the member screens. Row Level Security returns only this member's rows.
import { useQuery } from '@tanstack/react-query'
import { useSession } from './session'
import { q, rpc, supabase } from './supabase'

export type Config = {
  business: { name: string | null; phone: string | null; address: string | null; upi_id: string | null }
  features: Record<string, boolean> | null
  online_payments: { enabled: boolean; members_can_renew: boolean } | null
  self_checkin: boolean | null
  classes: { members_can_book?: boolean; cancel_hours_before?: number } | null
  feedback_categories: { value: string; label: string }[]
}
export type Me = { id: string; name: string; code: string; status: string; current_plan_name: string | null; paid_until: string | null; due_paise: number; last_visit: string | null }
export type Session = { class_id: string; class_date: string; name: string; start_time: string; duration_minutes: number; trainer: string | null
  room: string | null; capacity: number; booked: number; my_booking: string | null }

export function useConfig() {
  return useQuery({ queryKey: ['app-config'], queryFn: () => rpc<Config>('app_config'), staleTime: 10 * 60_000 })
}

export function useMe() {
  const { memberId } = useSession()
  return useQuery({
    queryKey: ['me', memberId],
    enabled: Boolean(memberId),
    queryFn: async () => (await q(supabase.from('member_overview').select('id, name, code, status, current_plan_name, paid_until, due_paise, last_visit').eq('id', memberId!).maybeSingle())) as Me | null,
  })
}
