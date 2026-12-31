const CHAT_READ_STORAGE_KEY = 'faithsync_chat_read_at_v1'

function readAllMap(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(CHAT_READ_STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) || {}
  } catch {
    return {}
  }
}

export function getChatLastReadAt(chatKey: string): number {
  const map = readAllMap()
  const iso = map[chatKey]
  if (!iso) return 0
  const ts = new Date(iso).getTime()
  return Number.isFinite(ts) ? ts : 0
}

export function markChatAsRead(chatKey: string, timestampIso?: string) {
  if (typeof window === 'undefined') return
  try {
    const map = readAllMap()
    map[chatKey] = timestampIso || new Date().toISOString()
    localStorage.setItem(CHAT_READ_STORAGE_KEY, JSON.stringify(map))
  } catch {}
}
