export type TextKind = 'words' | 'qa' | 'text'
type Entry = { id: number, label: string, count: number }
type TextView = {
  turnout: number
  mine?: string
  shown?: { label: string, count: number }[]
  queue?: (Entry & { shown: boolean })[]
  older?: boolean
  more?: boolean
}
const PAGE = 6

// Never approve by position. The presenter may still be reading a line that has since been edited.
export class PresentationText {
  private sequence = 0
  private page = 0
  private replies = new Map<string, Entry>()
  private groups = new Map<string, Entry>()
  private published = new Set<number>()

  constructor(private kind: TextKind) {}

  submit(id: string, input: unknown) {
    if (typeof input !== 'string' || input.length > 160 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(input)) return false
    const text = input.trim().normalize('NFC').replace(/\s+/g, ' ')
    const words = this.kind === 'words'
    if (!text || (words && (text.length > 40 || text.split(' ').length > 3))) return false
    const label = words ? text.toLowerCase() : text
    const old = this.replies.get(id)
    if (old?.label === label) return true
    if (old && --old.count === 0) {
      this.groups.delete(words ? old.label : id)
      this.published.delete(old.id)
    }
    const key = words ? label : id
    const item = this.groups.get(key) ?? { id: ++this.sequence, label, count: 0 }
    item.count++
    this.groups.set(key, item)
    this.replies.set(id, item)
    this.page = Math.min(this.page, Math.floor((this.groups.size - 1) / PAGE))
    return true
  }

  moderate(action: unknown, choice: unknown) {
    if (action === 'clear') this.published.clear()
    else if (action === 'older' && this.page > 0) this.page--
    else if (action === 'more' && (this.page + 1) * PAGE < this.groups.size) this.page++
    else if (action === 'publish' && typeof choice === 'number' &&
      [...this.groups.values()].some(entry => entry.id === choice)) {
      if (this.published.has(choice)) this.published.delete(choice)
      else {
        if (this.kind !== 'words') this.published.clear()
        else if (this.published.size >= 12) return false
        this.published.add(choice)
      }
    } else return false
    return true
  }

  view(moderator: boolean, wall: boolean, id: string): TextView {
    const mine = this.replies.get(id)?.label
    if (!moderator && !wall) return { mine, turnout: this.replies.size }
    const entries = [...this.groups.values()]
    const shown = entries.filter(e => this.published.has(e.id)).sort((a,b) => b.count - a.count)
      .map(({ label, count }) => ({ label, count }))
    const page = Math.min(this.page, Math.max(0, Math.ceil(entries.length / PAGE) - 1))
    const queue = moderator ? entries.slice(page * PAGE, (page + 1) * PAGE)
      .map(e => ({ ...e, shown: this.published.has(e.id) })) : undefined
    return { turnout: this.replies.size, shown, queue, older: moderator && page > 0, more: moderator && (page+1)*PAGE < entries.length }
  }

  clear() {
    this.replies.clear()
    this.groups.clear()
    this.published.clear()
  }
}
