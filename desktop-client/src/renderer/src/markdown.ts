// The little Markdown the assistant writes. Parsed into plain data that React
// renders as text, so nothing in an answer can become HTML or a link.

export interface Inline {
  type: 'text' | 'bold' | 'code'
  text: string
}

export type Block =
  | { type: 'paragraph' | 'heading'; content: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'code'; text: string }

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  // A link shows its text only.
  const plain = text.replace(/\[([^\]]+)\]\([^)\s]*\)/g, '$1')
  let at = 0
  for (const m of plain.matchAll(/`([^`]+)`|\*\*(.+?)\*\*/g)) {
    if (m.index > at) out.push({ type: 'text', text: plain.slice(at, m.index) })
    if (m[1] !== undefined) out.push({ type: 'code', text: m[1] })
    // Bold with code inside shows as bold.
    else out.push({ type: 'bold', text: m[2].replace(/`/g, '') })
    at = m.index + m[0].length
  }
  if (at < plain.length) out.push({ type: 'text', text: plain.slice(at) })
  return out
}

const ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/

export function parseMarkdown(text: string): Block[] {
  const blocks: Block[] = []
  let paragraph: string[] = []
  const flush = (): void => {
    if (paragraph.length > 0) blocks.push({ type: 'paragraph', content: parseInline(paragraph.join('\n')) })
    paragraph = []
  }
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      flush()
      const code: string[] = []
      // Without an end, while it is written, the rest is code.
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i])
      blocks.push({ type: 'code', text: code.join('\n') })
      continue
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    const item = ITEM.exec(line)
    if (heading) {
      flush()
      blocks.push({ type: 'heading', content: parseInline(heading[1]) })
    } else if (item) {
      flush()
      const ordered = item[1] !== undefined
      const last = blocks[blocks.length - 1]
      if (last?.type === 'list' && last.ordered === ordered) last.items.push(parseInline(item[2]))
      else blocks.push({ type: 'list', ordered, items: [parseInline(item[2])] })
    } else if (line.trim() === '') flush()
    else paragraph.push(line.trim())
  }
  flush()
  return blocks
}
