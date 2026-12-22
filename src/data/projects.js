import { supabase } from '../supabase'
import { CATEGORIES, assignContainers, describeCategory, slugify } from './categories'

// Supabase tables (see the schema): projects.category_Id -> categories.id, categories.catTitle.
// Missing thumbnails/videos/descriptions are filled with placeholders by toProject().

// How many fake projects to show when a category has none in Supabase yet.
const PLACEHOLDER_COUNT = 6

/** A Supabase projects row in the shape the site uses, with gaps filled so nothing renders blank. */
export function toProject(row, index = 0) {
  return {
    id: row.id,
    title: row.title || `Untitled project ${String(index + 1).padStart(2, '0')}`,
    description: row.desc || '',
    thumbnail: row.thumbnail_Url || null, // null -> placeholder art
    video: row.showcase_Url || null, // null -> no showcase video yet
    visit: asLink(row.visit_Project), // live, deployed site (projects.visit_Project)
    categoryTitle: row.categories?.catTitle ?? null,
    // Optional columns: add `year` (number) or `role` (text) to projects and they're used instead.
    year: row.year ?? (row.created_at ? new Date(row.created_at).getFullYear() : null),
    role: row.role || null,
    placeholder: Boolean(row.placeholder),
  }
}

/** "evsmobile.example.com" -> "https://evsmobile.example.com" (null if empty). */
function asLink(v) {
  const s = String(v ?? '').trim()
  if (!s) return null
  return /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`
}

function placeholders(category) {
  return Array.from({ length: PLACEHOLDER_COUNT }, (_, i) =>
    toProject(
      { id: `placeholder-${category.slug}-${i + 1}`, title: `${category.label} ${String(i + 1).padStart(2, '0')}`, placeholder: true },
      i
    )
  )
}

/**
 * Projects for one category. `category` is a container from CATEGORIES, or a category from
 * fetchAllCategories() (which carries its Supabase ids). Falls back to placeholders if there are
 * none or Supabase is unreachable.
 */
export async function fetchCategoryProjects(category) {
  let ids = category.ids
  if (!ids) {
    const { data: cats, error: catError } = await supabase.from('categories').select('id, catTitle').order('id')
    if (catError) {
      console.warn("[projects] Couldn't read categories from Supabase:", catError.message)
      return placeholders(category)
    }
    ids = [...assignContainers(cats ?? [])].filter(([, c]) => c.slug === category.slug).map(([id]) => id)
    if (!ids.length) {
      console.warn(`[projects] No Supabase category matches "${category.label}". Titles found:`, (cats ?? []).map((c) => c.catTitle))
      return placeholders(category)
    }
  }

  const { data, error } = await supabase
    .from('projects')
    .select('*, categories!projects_category_Id_fkey(catTitle)')
    .in('category_Id', ids)
    .order('created_at', { ascending: true })
  if (error) {
    console.warn("[projects] Couldn't read projects from Supabase:", error.message)
    return placeholders(category)
  }
  return data?.length ? data.map(toProject) : placeholders(category)
}

// Shown on /categories when Supabase can't be reached (the Figma placeholders plus one).
const PLACEHOLDER_CATEGORIES = ['UI Designs', 'Web Experiences', 'Frontend Development', '3D Design', 'Motion Design', 'Brand Identities', 'Research'].map(
  (catTitle, i) => ({ id: `placeholder-${i + 1}`, catTitle, placeholder: true })
)

/** A categories row in the shape the categories page and the void page use. */
function toCategory(row, index, container) {
  const about = describeCategory(row.catTitle)
  const count = row.projects?.[0]?.count
  return {
    id: row.id,
    title: row.catTitle || `Category ${index + 1}`,
    code: `C-${String(index + 1).padStart(2, '0')}`,
    count: typeof count === 'number' ? count : null,
    tag: about.tag,
    description: row.description || row.desc || about.text,
    // Categories with a container in the bay keep its page (and wireframe); the rest get their own.
    slug: container?.slug ?? (slugify(row.catTitle) || `c-${row.id}`),
    label: container?.label ?? row.catTitle,
    node: container?.node ?? CATEGORIES[index % CATEGORIES.length].node,
    ids: row.placeholder ? null : [row.id],
    inBay: Boolean(container),
    placeholder: Boolean(row.placeholder),
  }
}

/** Every category in Supabase (with its project count), in id order. */
export async function fetchAllCategories() {
  let { data, error } = await supabase.from('categories').select('*, projects!projects_category_Id_fkey(count)').order('id')
  if (error) {
    // Counting needs read access to projects; still show the categories without counts.
    console.warn("[categories] Couldn't count projects:", error.message)
    ;({ data, error } = await supabase.from('categories').select('*').order('id'))
  }
  if (error || !data?.length) {
    if (error) console.warn("[categories] Couldn't read categories from Supabase:", error.message)
    else console.warn('[categories] The categories table came back empty (is there a public SELECT policy?)')
    return PLACEHOLDER_CATEGORIES.map((row, i) => ({ ...toCategory(row, i, null), ids: null }))
  }
  const containers = assignContainers(data)
  return data.map((row, i) => toCategory(row, i, containers.get(row.id)))
}

/** One category by its page slug, for /category/<slug> opened directly (null if none matches). */
export async function fetchCategoryBySlug(slug) {
  const all = await fetchAllCategories()
  return all.find((c) => c.slug === slug && !c.placeholder) ?? null
}

/** Every project (newest last), for the billboard slideshow. Placeholders if there are none. */
export async function fetchAllProjects() {
  const { data, error } = await supabase.from('projects').select('*, categories!projects_category_Id_fkey(catTitle)').order('created_at', { ascending: true })
  if (error) console.warn("[projects] Couldn't read projects from Supabase:", error.message)
  if (data?.length) return data.map(toProject)
  return Array.from({ length: 4 }, (_, i) =>
    toProject({ id: `placeholder-all-${i + 1}`, title: `Project ${String(i + 1).padStart(2, '0')}`, placeholder: true }, i)
  )
}

/** The projects before and after this one (by date, wrapping around), for "next project" links. */
export async function fetchProjectNeighbours(id) {
  const { data, error } = await supabase.from('projects').select('id, title, thumbnail_Url, created_at').order('created_at', { ascending: true })
  if (error || !data?.length) return { prev: null, next: null }
  const i = data.findIndex((p) => String(p.id) === String(id))
  if (i < 0 || data.length < 2) return { prev: null, next: null }
  const pick = (row) => ({ id: row.id, title: row.title || 'Untitled project', thumbnail: row.thumbnail_Url || null })
  return { prev: pick(data[(i - 1 + data.length) % data.length]), next: pick(data[(i + 1) % data.length]) }
}

/** One project for its details page (with its extra media and tools). */
export async function fetchProject(id) {
  if (String(id).startsWith('placeholder-')) return null
  const { data, error } = await supabase
    .from('projects')
    .select('*, categories!projects_category_Id_fkey(catTitle), project_media(url), project_tools(tools(name, tool_Icon))')
    .eq('id', id)
    .maybeSingle()
  if (error) console.warn('[projects]', error.message)
  if (!data) return null
  return {
    ...toProject(data),
    media: (data.project_media ?? []).map((m) => m.url).filter(Boolean),
    tools: (data.project_tools ?? []).map((t) => t.tools).filter(Boolean),
  }
}
