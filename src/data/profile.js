import { supabase } from '../supabase'

const yearsSince = (date) => {
  if (!date) return null
  const b = new Date(date)
  if (Number.isNaN(b.getTime())) return null
  const now = new Date()
  let age = now.getFullYear() - b.getFullYear()
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) age--
  return age
}

/**
 * Profile for the About page: the first `profile` row plus every `skills` row.
 * Anything missing comes back null/empty and the page shows a placeholder for it.
 * Optional columns `location` and `role` aren't in the table yet; add them to `profile` (text) and they show up.
 */
export async function fetchProfile() {
  const [profile, skills] = await Promise.all([
    supabase.from('profile').select('*').limit(1).maybeSingle(),
    supabase.from('skills').select('name, icon_Url').order('created_at', { ascending: true }),
  ])
  if (profile.error) console.warn("[profile] Couldn't read profile:", profile.error.message)
  if (skills.error) console.warn("[profile] Couldn't read skills:", skills.error.message)
  const p = profile.data ?? {}
  return {
    firstName: p.first_Name || '',
    lastName: p.last_Name || '',
    bio: p.bio || '',
    birthday: p.birthday || null,
    age: yearsSince(p.birthday),
    location: p.location || null,
    role: p.role || p.title || null, // optional column, e.g. "Creative Developer & 3D Designer"
    skills: (skills.data ?? []).filter((s) => s.name).map((s) => ({ name: s.name, icon: s.icon_Url || null })),
  }
}
