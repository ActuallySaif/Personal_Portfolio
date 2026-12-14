// Turns a projects.showcase_Url into something the details page can embed.
//   { kind: 'youtube' | 'instagram' | 'applemusic' | 'vimeo', embed, url } -> iframe
//   { kind: 'video', src, url }                                            -> <video>
//   { kind: 'link', url }                                                  -> just a button
export function parseShowcase(raw) {
  const url = String(raw ?? '').trim()
  if (!url) return null
  let u
  try {
    u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^www\.|^m\./, '')

  if (/\.(mp4|webm|mov|m4v)$/i.test(u.pathname)) return { kind: 'video', src: u.href, url: u.href }

  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    const id =
      host === 'youtu.be'
        ? u.pathname.slice(1).split('/')[0]
        : u.searchParams.get('v') || u.pathname.match(/\/(?:shorts|embed|live)\/([^/?]+)/)?.[1]
    if (id) return { kind: 'youtube', embed: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`, url: u.href }
  }

  if (host.endsWith('instagram.com')) {
    const m = u.pathname.match(/\/(p|reel|tv)\/([^/?]+)/)
    if (m) return { kind: 'instagram', embed: `https://www.instagram.com/${m[1]}/${m[2]}/embed`, url: u.href }
  }

  if (host === 'music.apple.com') return { kind: 'applemusic', embed: `https://embed.music.apple.com${u.pathname}${u.search}`, url: u.href }

  if (host === 'vimeo.com') {
    const id = u.pathname.match(/\/(\d+)/)?.[1]
    if (id) return { kind: 'vimeo', embed: `https://player.vimeo.com/video/${id}`, url: u.href }
  }

  return { kind: 'link', url: u.href }
}

/** Where a showcase link goes, for buttons ("Watch on YouTube"). */
export function showcaseLabel(showcase) {
  switch (showcase?.kind) {
    case 'youtube': return 'Watch on YouTube'
    case 'instagram': return 'View on Instagram'
    case 'applemusic': return 'Listen on Apple Music'
    case 'vimeo': return 'Watch on Vimeo'
    default: return 'View showcase'
  }
}
