// The Credits roll names each maker once, with what they made, instead of one line per file (Hipster, 14 Dec: the roll listed the same
// creator again and again). data/credits.json keeps its one-entry-per-asset shape (the Licences list needs it); this folds it for the roll.

export interface CreditSource { title: string; author: string }
export interface CreditGroup { heading: string; lines: string[] }

/** What each of these is called on the roll; anything else is cut down by the rules in creatorOf. */
const SKIP = new Set(['', 'Project owner', 'Parzival', 'The Oasis'])
const MAX_LINES = 5
const MAX_LINES_LIBRARIES = 8

/** The maker behind an `author` field, which is free text in credits.json ("Kenney (kenney.nl)", "0x…", "Quaternius, Fantasy RPG Pack"). */
export function creatorOf(author: string): string {
  const text = (author || '').trim()
  if (/0x[a-f0-9]{40}/i.test(text)) return 'VIPE community'
  const bySynth = /^Synthesised in code by ([A-Za-z]+)/.exec(text)
  if (bySynth) return bySynth[1]
  if (/^the owner/i.test(text) || /^Parzival\b/.test(text)) return 'Parzival'
  if (/^the\s/.test(text) || /^the Oasis/i.test(text)) return 'The Oasis'
  if (/^Project owner/i.test(text)) return 'Project owner'
  if (/\bCC0 (RPG )?SFX\b/.test(text)) return 'rubberduck'
  if (/simple-icons/i.test(text)) return 'simple-icons'
  if (/its contributors/i.test(text)) return 'Open-source contributors'
  if (/^ElevenLabs/i.test(text) || /elevenlabs\.io/i.test(text)) return 'ElevenLabs'
  if (/^ToxSam/i.test(text)) return 'ToxSam'
  if (/^Google/i.test(text) || /googlefonts/i.test(text)) return 'Google'
  const url = /^https?:\/\/(?:www\.)?([^/\s]+)\/?([^/\s]*)/.exec(text)
  if (url) return url[1] === 'github.com' && url[2] ? url[2] : url[1]
  const paren = /^(.*?)\s*\(([^)]*)\)/.exec(text)
  if (paren) {
    // "80 CC0 RPG SFX spell_01 (rubberduck, OpenGameArt)": the one in the bracket; "Kenney (kenney.nl)": the one before it.
    if (paren[2].includes(',')) return paren[2].split(',')[0].trim()
    const before = paren[1].replace(/\s+and\s.*$/i, '').split(',')[0].trim()
    return before || paren[2].trim()
  }
  const name = text.replace(/^\[|\]$/g, '').split(/,|\/| \+ /)[0].trim()
  return name.replace(/^Polygonal ?Mind$/i, 'Polygonal Mind') || text
}

function prettySlug(slug: string): string {
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

const CATEGORY_WORK: Record<string, string> = {
  sound: 'Sounds', textures: 'Textures', hdri: 'Skies', models: 'Models', animations: 'Animations', fonts: 'Fonts', 'ai-generated-art': 'Pictures',
}

/** What one entry made, short: "Cyberpunk Game Kit", "Godot 4 Hit & Impact VFX + SFX", "Anna"; where the entry only has a file path, its kind ("Sounds"). */
export function workOf(entry: CreditSource, category = ''): string {
  const author = (entry.author || '').trim()
  const title = (entry.title || '').trim()
  if (category === 'libraries') return title.replace(/^@/, '')
  if (/^ElevenLabs/i.test(author) || /elevenlabs\.io/i.test(author)) return 'Sound effects'
  if (/^Synthesised in code/i.test(author)) return 'Sounds made in code'
  if (/simple-icons/i.test(author)) return 'Icons'
  if (/\bCC0 (RPG )?SFX\b/.test(author)) return author.replace(/\s*\(.*$/, '').split(/\s\+\s/)[0].replace(/\s+[a-z]+(_[a-z]+)*_\d+$/i, '').trim()
  if (category === 'fonts') return 'Fonts'
  const comma = author.indexOf(',')
  if (comma > 0 && !/made with/i.test(author) && !/^0x/i.test(author)) {
    const rest = author.slice(comma + 1).replace(/\s*\(.*$/, '').replace(/\s*free sampler$/i, '').replace(/['"]/g, '').trim()
    if (rest && !/^(PBC|Inc\.?)$/i.test(rest)) return rest
  }
  if (title.includes('/') || /^@/.test(title) || /^[a-z0-9-]+$/.test(title)) return CATEGORY_WORK[category] ?? prettySlug(title.split('/').pop() || title)
  return title
}

/**
 * Each maker once, with up to five of their works and "and N more"; the biggest sources first. Avatars are thanked by
 * maker with a count, never one by one (the owner, 17 Dec: "we have like an entire page worth of thanking the avatars").
 */
export function groupCredits(categories: Record<string, CreditSource[]>, skipCategories: readonly string[] = []): CreditGroup[] {
  const groups = new Map<string, Set<string>>()
  const avatars = new Map<string, Set<string>>()
  const groupOf = (maker: string) => {
    if (!groups.has(maker)) groups.set(maker, new Set())
    return groups.get(maker)!
  }
  for (const [category, list] of Object.entries(categories)) {
    if (skipCategories.includes(category)) continue
    for (const entry of list) {
      const maker = category === 'libraries' ? 'Open-source software' : creatorOf(entry.author)
      if (SKIP.has(maker)) continue
      const work = workOf(entry, category)
      if (!work) continue
      groupOf(maker)
      if (category === 'avatars') {
        if (!avatars.has(maker)) avatars.set(maker, new Set())
        avatars.get(maker)!.add(work)
      } else groups.get(maker)!.add(work)
    }
  }
  const size = (maker: string) => (groups.get(maker)?.size || 0) + (avatars.get(maker)?.size || 0)
  return [...groups.entries()]
    .sort((a, b) => size(b[0]) - size(a[0]) || a[0].localeCompare(b[0]))
    .map(([heading, works]) => {
      const all = [...works]
      const cap = heading === 'Open-source software' ? MAX_LINES_LIBRARIES : MAX_LINES
      const count = avatars.get(heading)?.size || 0
      const lines = count ? [count === 1 ? '1 avatar' : `${count} avatars`] : []
      lines.push(...all.slice(0, cap))
      if (all.length > cap) lines.push(`and ${all.length - cap} more`)
      return { heading, lines }
    })
}
