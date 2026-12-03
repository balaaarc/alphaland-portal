import { useQuery } from '@tanstack/react-query'
import { q, supabase } from './supabase'

export type Business = {
  name: string; address: string; phone: string; email: string; gstin: string; logo_url: string
  invoice_footer: string; upi_id: string; whatsapp_number: string
}

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      const rows = await q(supabase.from('settings').select('key, value'))
      return Object.fromEntries((rows ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value])) as Record<string, Record<string, unknown>>
    },
    staleTime: 60_000,
  })
}

export function useLookup(list: string) {
  return useQuery({
    queryKey: ['lookups', list],
    queryFn: async () =>
      (await q(supabase.from('lookups').select('value, label').eq('list', list).eq('active', true).order('sort'))) as { value: string; label: string }[],
    staleTime: 300_000,
  })
}
