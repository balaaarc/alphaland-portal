import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = Boolean(url && key)

export const supabase = createClient(url ?? 'http://localhost:54321', key ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true },
})

/** Unwrap a Supabase response or throw its error with a readable message. */
export async function q<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await p
  if (error) throw new Error(cleanError(error.message))
  // maybeSingle() may legitimately return null; callers that use it type the result as nullable.
  return data as NonNullable<T>
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  return q(supabase.rpc(fn, args) as unknown as PromiseLike<{ data: T; error: { message: string } | null }>)
}

export function cleanError(msg: string): string {
  if (/Permission denied/i.test(msg) || /row-level security/i.test(msg)) return 'You do not have permission to do this.'
  if (/members_phone_unique/.test(msg)) return 'Another member already has this phone number.'
  if (/members_phone_check/.test(msg)) return 'Enter a 10 digit phone number.'
  return msg
}
