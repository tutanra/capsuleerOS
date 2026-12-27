export type ParsedAppraisalLine = {
  name: string
  qty: number
}

const HEADER = /^(item|items|name|nombre|objeto|type|quantity|cantidad|qty|volume|volumen|group|grupo)$/i

function parseQty(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s/g, '').replace(/[x×]$/i, '')
  if (!cleaned) return null
  if (/^\d{1,3}([.,]\d{3})+$/.test(cleaned)) {
    const value = Number(cleaned.replace(/[.,]/g, ''))
    return Number.isFinite(value) && value > 0 ? value : null
  }
  const value = Number(cleaned.replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0) return null
  return Math.round(value)
}

function parseLine(line: string): ParsedAppraisalLine | null {
  const text = line.trim()
  if (!text) return null

  if (text.includes('\t')) {
    const cols = text.split('\t').map((col) => col.trim()).filter(Boolean)
    if (cols.length === 0) return null
    const name = cols[0] ?? ''
    if (!name || HEADER.test(name)) return null
    for (let index = 1; index < cols.length; index += 1) {
      const qty = parseQty(cols[index] ?? '')
      if (qty != null) return { name, qty }
    }
    return { name, qty: 1 }
  }

  const times = text.match(/^(?:(\d[\d\s.,]*)\s*[x×]\s*(.+)|(.+?)\s*[x×]\s*(\d[\d\s.,]*))$/i)
  if (times) {
    const qty = parseQty(times[1] || times[4] || '')
    const name = (times[2] || times[3] || '').trim()
    if (name && qty != null && !HEADER.test(name)) return { name, qty }
  }

  const trailing = text.match(/^(.*\S)\s+(\d[\d\s.,]*)$/)
  if (trailing) {
    const name = trailing[1]?.trim() ?? ''
    const qty = parseQty(trailing[2] ?? '')
    if (name && qty != null && !HEADER.test(name)) return { name, qty }
  }

  if (HEADER.test(text)) return null
  return { name: text, qty: 1 }
}

export function parseAppraisalPaste(text: string): ParsedAppraisalLine[] {
  const merged = new Map<string, ParsedAppraisalLine>()
  for (const line of text.split(/\r?\n/)) {
    const parsed = parseLine(line)
    if (!parsed) continue
    const key = parsed.name.toLocaleLowerCase('en')
    const current = merged.get(key)
    if (current) current.qty += parsed.qty
    else merged.set(key, { name: parsed.name, qty: parsed.qty })
  }
  return [...merged.values()]
}
