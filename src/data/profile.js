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

// Social links: profile columns (text URLs) shown as icon links on the About page, in this order.
// Add a column with one of these names to `profile` and it shows up. Icons come from
// portfolioMedia/socials_Icons: `file` if set, else a file whose name contains one of `match`.
const SOCIALS_BUCKET = 'portfolioMedia'
const SOCIALS_FOLDER = 'socials_Icons'
const SOCIALS = [
  { key: 'instagram', label: 'Instagram', short: 'IG', file: 'insta.svg', match: ['instagram', 'insta', 'ig'] },
  { key: 'behance', label: 'Behance', short: 'Bē', file: 'behance.svg', match: ['behance', 'be'] },
  { key: 'youtube', label: 'YouTube', short: 'YT', file: 'yt.svg', match: ['youtube', 'yt'] },
  { key: 'artstation', label: 'ArtStation', short: 'AS', match: ['artstation'] },
  { key: 'linkedin', label: 'LinkedIn', short: 'in', match: ['linkedin'] },
  { key: 'github', label: 'GitHub', short: 'GH', match: ['github'] },
  { key: 'dribbble', label: 'Dribbble', short: 'Dr', match: ['dribbble'] },
  { key: 'tiktok', label: 'TikTok', short: 'TT', match: ['tiktok'] },
  { key: 'x', label: 'X', short: 'X', match: ['twitter', 'x'] },
]

const iconUrl = (file) => supabase.storage.from(SOCIALS_BUCKET).getPublicUrl(`${SOCIALS_FOLDER}/${file}`).data.publicUrl

/** File names in the socials icon folder (empty if storage doesn't allow listing it). */
async function listSocialIcons() {
  try {
    const { data, error } = await supabase.storage.from(SOCIALS_BUCKET).list(SOCIALS_FOLDER, { limit: 100 })
    if (error) throw error
    return (data ?? []).map((f) => f.name).filter((n) => n && !n.startsWith('.'))
  } catch (e) {
    console.warn("[profile] Couldn't list social icons (guessing file names instead):", e.message ?? e)
    return []
  }
}

/**
 * Icon URLs to try for one social, best first. A listed file whose name matches wins; otherwise
 * guesses like instagram.svg / Instagram.png. The page falls back to a text badge if none load.
 */
function socialIconCandidates(social, files) {
  const base = (n) => n.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]/g, '')
  const exact = files.find((f) => social.match.includes(base(f)))
  const loose = files.find((f) => social.match.filter((m) => m.length > 2).some((m) => base(f).includes(m)))
  const found = exact ?? loose
  if (found) return [iconUrl(found)]
  return [...(social.file ? [social.file] : []), `${social.key}.svg`, `${social.key}.png`, `${social.label}.svg`, `${social.label}.png`].map(iconUrl)
}

const asLink = (v) => {
  const s = String(v ?? '').trim()
  if (!s) return null
  return /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`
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
  const linked = SOCIALS.filter((s) => asLink(p[s.key]))
  const files = linked.length ? await listSocialIcons() : []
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
    socials: linked.map((s) => ({
      key: s.key,
      label: s.label,
      short: s.short,
      url: asLink(p[s.key]),
      icons: socialIconCandidates(s, files),
    })),
  }
}
