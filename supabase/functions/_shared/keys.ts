// Works with both the legacy anon/service_role keys and the newer
// publishable/secret keys (Supabase provides whichever the project has).
function fromJson(name: string): string | undefined {
  const raw = Deno.env.get(name)
  if (!raw) return undefined
  try {
    const keys = JSON.parse(raw) as Record<string, string>
    return keys.default ?? Object.values(keys)[0]
  } catch {
    return undefined
  }
}

export const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
export const PUBLIC_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? fromJson('SUPABASE_PUBLISHABLE_KEYS')!
export const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? fromJson('SUPABASE_SECRET_KEYS')!
