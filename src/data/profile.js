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

// Skill icons live in this folder of their storage bucket (moved there 2026-12-08).
const SKILL_ICON_FOLDER = 'skill_Icons'

/**
 * Points a skill's icon_Url at SKILL_ICON_FOLDER. Works with the full public URL stored in the table
 * (".../storage/v1/object/public/<bucket>/<file>" -> ".../<bucket>/skill_Icons/<file>"); URLs already
 * in the folder, and anything that isn't a Supabase storage URL, are left alone.
 */
export function skillIconUrl(url) {
  if (!url) return null
  const m = String(url).match(/^(.*\/storage\/v1\/object\/public\/[^/]+\/)(.*)$/)
  if (!m || m[2].startsWith(`${SKILL_ICON_FOLDER}/`)) return url
  const file = m[2].split('/').pop()
  return `${m[1]}${SKILL_ICON_FOLDER}/${file}`
}

/**
 * Profile for the About page and the door: the first `profile` row and the skills linked to it.
 * Anything missing comes back null/empty and the page shows a placeholder for it.
 * Optional columns `location` and `role` aren't in the table yet; add them to `profile` (text) and they show up.
 */
export async function fetchProfile() {
  // One request: the profile row plus the skills linked to it (skills.profile_Id -> profile.id).
  const profile = await supabase
    .from('profile')
    .select('*, skills(name, icon_Url, created_at)')
    .order('id', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (profile.error) console.warn("[profile] Couldn't read profile:", profile.error.message)
  const p = profile.data ?? {}
  return {
    firstName: p.first_Name || '',
    lastName: p.last_Name || '',
    bio: p.bio || '',
    birthday: p.birthday || null,
    age: yearsSince(p.birthday),
    location: p.location || null,
    role: p.role || p.title || null, // optional column, e.g. "Creative Developer & 3D Designer"
    skills: [...(p.skills ?? [])]
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .filter((s) => s.name)
      .map((s) => ({ name: s.name, icon: skillIconUrl(s.icon_Url) })),
  }
}
