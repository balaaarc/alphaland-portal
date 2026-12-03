import { supabase } from './supabase'

/** Call one of the portal's Edge Functions and unwrap its error message. */
export async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    let msg = error.message
    try {
      const ctx = (error as { context?: Response }).context
      const j = ctx ? await ctx.json() : null
      if (j?.error) msg = j.error
    } catch { /* keep the generic message */ }
    throw new Error(msg)
  }
  return data as T
}
