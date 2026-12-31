import { isIP } from 'node:net'

const MAX_CLOSED = 500
const CLOSED_TTL_MS = 30_000
type Sample = { connection: ControllerConnectionDetail; timestamp: number }

let enabled = false
let active = new Map<string, ControllerConnectionDetail>()
const closed = new Map<string, Sample>()
let lastUpdatedAt = 0

export function clearConnectionCache(): void {
  active.clear()
  closed.clear()
  lastUpdatedAt = 0
}

export function setConnectionCacheEnabled(value: boolean): void {
  enabled = value
  if (!enabled) clearConnectionCache()
}

export function updateConnectionCache(info: ControllerConnections): void {
  if (!enabled) return
  const now = Date.now()
  const next = new Map<string, ControllerConnectionDetail>()
  for (const conn of info.connections ?? []) {
    next.set(conn.id, conn)
    closed.delete(conn.id)
  }
  for (const [id, connection] of active) {
    if (!next.has(id)) closed.set(id, { connection, timestamp: lastUpdatedAt })
  }
  // Entries are inserted in the order in which connections disappear.
  for (const [id, sample] of closed) {
    if (closed.size <= MAX_CLOSED && now - sample.timestamp <= CLOSED_TTL_MS) break
    closed.delete(id)
  }
  active = next
  lastUpdatedAt = now
}

function normalize(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$|\.$/g, '')
}

function bestMatch(
  connections: Iterable<ControllerConnectionDetail>,
  host: string
): ControllerConnectionDetail | undefined {
  const ip = isIP(host)
  let best: ControllerConnectionDetail | undefined
  let rank = 0
  for (const conn of connections) {
    const meta = conn.metadata
    let score = 0
    if (normalize(meta.host || '') === host) score = 3
    else if (normalize(meta.sniffHost || '') === host) score = 2
    else if (ip) {
      const remote = meta.remoteDestination || ''
      const address = isIP(remote) ? remote : remote.replace(/:\d+$/, '')
      if (normalize(meta.destinationIP || '') === host || normalize(address) === host) score = 1
    }
    if (!score || score < rank) continue
    if (score === rank && best && Date.parse(conn.start) <= Date.parse(best.start)) continue
    best = conn
    rank = score
  }
  return best
}

export function matchConnectionByHost(host: string): Sample | undefined {
  const key = normalize(host)
  if (!key) return
  const connection = bestMatch(active.values(), key)
  if (connection) return { connection: { ...connection, isActive: true }, timestamp: lastUpdatedAt }
  const now = Date.now()
  const recent = Array.from(closed.values())
    .filter((sample) => now - sample.timestamp <= CLOSED_TTL_MS)
    .map((sample) => sample.connection)
  const previous = bestMatch(recent, key)
  if (previous) {
    return {
      connection: { ...previous, isActive: false },
      timestamp: closed.get(previous.id)!.timestamp
    }
  }
  return undefined
}
