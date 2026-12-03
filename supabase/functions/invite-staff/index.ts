// Invite a staff member by email (owner/manager with staff.write only).
// Needs the service role key, so it runs here and never in the browser.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { corsHeaders, json } from '../_shared/cors.ts'
import { PUBLIC_KEY, SERVICE_KEY, SUPABASE_URL } from '../_shared/keys.ts'

const ROLES = ['partner', 'manager', 'front_desk', 'trainer', 'accountant']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  const url = SUPABASE_URL
  const auth = req.headers.get('Authorization') ?? ''
  // Check the caller with their own token: RLS and has_perm decide.
  const asCaller = createClient(url, PUBLIC_KEY, { global: { headers: { Authorization: auth } } })
  const { data: me, error: meErr } = await asCaller.rpc('whoami')
  if (meErr || !me?.permissions?.includes('staff.write')) return json({ error: 'You do not have permission to add staff.' }, 403)

  const body = await req.json().catch(() => ({}))
  const name = String(body.name ?? '').trim()
  const email = String(body.email ?? '').trim().toLowerCase()
  const phone = body.phone ? String(body.phone).trim() : null
  const role = String(body.role ?? '')
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Enter a name and a valid email.' }, 400)
  if (!ROLES.includes(role)) return json({ error: 'Choose a valid role.' }, 400)

  const admin = createClient(url, SERVICE_KEY, { auth: { persistSession: false } })
  const redirectTo = typeof body.redirect_to === 'string' ? body.redirect_to : undefined
  let userId: string | undefined
  const invited = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: { name } })
  if (invited.error) {
    // Already has a login (for example a partner who is also a member): link it.
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
    userId = list?.users.find((u) => u.email?.toLowerCase() === email)?.id
    if (!userId) return json({ error: invited.error.message }, 400)
  } else {
    userId = invited.data.user?.id
  }

  const { error } = await admin.from('staff').upsert(
    { user_id: userId, name, email, phone, role, active: true, created_by: me.user_id },
    { onConflict: 'user_id' },
  )
  if (error) return json({ error: error.message }, 400)
  return json({ ok: true, user_id: userId })
})
