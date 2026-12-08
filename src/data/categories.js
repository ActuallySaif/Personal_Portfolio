// The three shipping containers in the Blender scene, one per project category.
//   node:     object name in Blender (and in the exported glTF)
//   outFrame: Blender frame at which that container has finished sliding out (see the keyframe map)
//   slug:     used in the page address, e.g. /category/ui-ux
//   match:    words looked for in Supabase categories.catTitle to link a row to this container,
//             most specific first (lowercase, letters and digits only). Each container takes one
//             category: the first word that matches a category no other container has taken.
export const CATEGORIES = [
  { slug: '3d-design', label: '3D Designs', node: '3DDesignContainer', outFrame: 144, match: ['3d'] },
  { slug: 'frontend', label: 'Frontend Dev', node: 'FrontendContainer', outFrame: 120, match: ['frontend', 'front', 'web', 'dev', 'code'] },
  { slug: 'ui-ux', label: 'UI Designs', node: 'UIUXContainer', outFrame: 132, match: ['uiux', 'ui', 'ux', 'interface', 'design'] },
]

export const categoryBySlug = (slug) => CATEGORIES.find((c) => c.slug === slug)

export const normalise = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** "UI/UX Design" -> "ui-ux-design" (used in /category/<slug> for categories without a container). */
export const slugify = (v) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/**
 * Links Supabase category rows to the three containers, one row each.
 * Returns a Map of category id -> container (rows without a container are left out).
 */
export function assignContainers(rows) {
  const taken = new Map()
  for (const container of CATEGORIES) {
    for (const word of container.match) {
      const row = rows.find((r) => !taken.has(r.id) && normalise(r.catTitle).includes(word))
      if (row) {
        taken.set(row.id, container)
        break
      }
    }
  }
  return taken
}

// Short tag and blurb for each category card on /categories, picked by words in the title.
// The categories table has no description column; add one called `description` and it wins.
const DESCRIBE = [
  { words: ['3danim'], tag: '3D / MOTION', text: 'Characters, scenes and motion built in three dimensions.' },
  { words: ['uiux', 'ui', 'ux', 'interface'], tag: 'UI / UX', text: 'Product interfaces, design systems and mobile flows.' },
  { words: ['frontend', 'front', 'web', 'dev', 'code'], tag: 'CODE', text: 'Responsive builds, creative code and polished interactions.' },
  { words: ['3d', 'model', 'cgi', 'render'], tag: '3D / CGI', text: 'Objects, environments and experiments in dimension.' },
  { words: ['motion', 'anim', 'video'], tag: 'MOTION', text: 'Animated identities, interface motion and visual stories.' },
  { words: ['brand', 'identity', 'logo'], tag: 'BRAND', text: 'Distinctive identities and cohesive visual languages.' },
  { words: ['research', 'context', 'ux'], tag: 'RESEARCH', text: 'Context, observation and the thinking behind the work.' },
  { words: ['illustr', 'draw', 'art'], tag: 'ILLUSTRATION', text: 'Drawings, characters and image making.' },
  { words: ['photo'], tag: 'PHOTO', text: 'Images captured, edited and composed.' },
  { words: ['graphic', 'print', 'poster', 'editorial', 'type'], tag: 'GRAPHIC', text: 'Posters, print and editorial layouts.' },
  { words: ['game'], tag: 'GAME', text: 'Playable worlds, mechanics and interactive play.' },
]

export function describeCategory(title) {
  const t = normalise(title)
  const hit = DESCRIBE.find((d) => d.words.some((w) => t.includes(w)))
  if (hit) return hit
  const first = String(title ?? '').trim().split(/\s+/)[0] || 'WORK'
  return { tag: first.toUpperCase(), text: 'Selected projects from this category.' }
}
