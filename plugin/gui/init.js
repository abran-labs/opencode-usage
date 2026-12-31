// OpenCode Desktop part: /stats shows the usage site's stats image inline under the latest reply,
// and /stats-range reads another range. The installer writes site.json beside this file with {url}.
const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")

const DEFAULT_RANGE = "30 days"
const RANGES = [
  {label: "1 day", slug: "1-day", names: ["1", "1d", "day", "today", "24h"]},
  {label: "7 days", slug: "7-days", names: ["7", "7d", "week", "weekly"]},
  {label: "30 days", slug: "30-days", names: ["30", "30d", "month", "monthly"]},
  {label: "5 years", slug: "5-years", names: ["5y", "5yr", "5yrs", "years", "yearly"]},
  {label: "All time", slug: "all-time", names: ["all", "lifetime", "total"]},
]
const IMAGE_TTL_MS = 60_000
const MAX_SNAPSHOTS = 12
const MAX_SESSIONS = 24
const SNAPSHOT_STORE = "snapshots"
const DRAFT_KEY = "draft"
// The footer card fills the message column up to this width; the composer fallback keeps the narrow one.
const FOOTER_MAX_WIDTH = 640
const FALLBACK_MAX_WIDTH = 340
// The share image's own background (server/card.ts), behind any transparent pixels.
const CARD_BACKGROUND = "#0f1013"
const DEFAULT_ASPECT = 2000 / 1238

let site = {}
try { site = require("./site.json") ?? {} } catch {}

const key = value => String(value ?? "").toLowerCase().replace(/[\s_-]+/g, "")

function parseRange(input) {
  const wanted = key(input)
  if (!wanted) return RANGES.find(range => range.label === DEFAULT_RANGE)
  return RANGES.find(range => key(range.label) === wanted || range.names.includes(wanted))
}

/** Base URL of the usage site, or undefined when the saved value is anything else. */
function siteUrl(value) {
  try {
    const url = new URL(String(value ?? "").trim())
    if (url.protocol !== "http:" && url.protocol !== "https:") return
    if (url.username || url.password) return
    url.hash = ""
    url.search = ""
    return url.href.endsWith("/") ? url.href : url.href + "/"
  } catch {}
}

function pngSize(bytes) {
  if (!bytes || typeof bytes.length !== "number" || bytes.length < 24) return
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return
  const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0
  const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0
  return width > 0 && height > 0 ? {width, height} : undefined
}

const errorText = error => String(error?.message ?? error ?? "unavailable").split("\n")[0].slice(0, 120)

async function fetchCard(Http, url) {
  const response = await Http.FetchAsync({url, method: "GET", headers: {accept: "image/png"}, timeout: 10, responseType: "bytes"})
  if (!response.ok) throw Error(response.status ? `HTTP ${response.status}` : response.error ?? "request failed")
  const type = String(response.headers?.["content-type"] ?? "").toLowerCase()
  if (type && !type.startsWith("image/png")) throw Error("not a PNG image")
  const size = pngSize(response.bytes)
  if (!size) throw Error("not a PNG image")
  return {bytes: response.bytes, width: size.width, height: size.height}
}

module.exports = plugin.defineWindow(ctx => {
  const {Http, Images, System, Store, Sessions, Timeline, Composer, Toast} = ctx.services
  const changed = ctx.CreateSignal()
  const cardFill = ui.hex(CARD_BACKGROUND)
  const configured = typeof site?.url === "string" ? site.url : typeof ctx.options?.url === "string" ? ctx.options.url : undefined
  const base = siteUrl(configured)
  const snapshots = Store.SessionValue(SNAPSHOT_STORE, [])

  const cache = new Map()
  // Bounded local mirrors of persistent session snapshots, keeping their images referenced.
  const known = new Map()
  // Transient composer.before cards for sessions or the draft with no anchored reply: key -> {slug, aspect, at}.
  const fallbacks = new Map()
  let disposed = false
  let sequence = 0

  function release(image) {
    if (image == null) return
    try { Images.Release(image) } catch {}
  }

  function cleanSnapshots(value) {
    if (!Array.isArray(value)) return []
    const seen = new Set()
    const out = []
    for (const item of value) {
      if (!item || typeof item !== "object") continue
      const messageId = typeof item.messageId === "string" ? item.messageId.slice(0, 256) : ""
      const slug = typeof item.slug === "string" && RANGES.some(range => range.slug === item.slug) ? item.slug : ""
      if (!messageId || !slug || seen.has(messageId)) continue
      seen.add(messageId)
      const aspect = Number.isFinite(item.aspect) && item.aspect > 0 ? item.aspect : DEFAULT_ASPECT
      out.push({messageId, slug, aspect, at: Number.isFinite(item.at) ? item.at : 0})
    }
    return out.slice(-MAX_SNAPSHOTS)
  }

  function remember(sessionId, list) {
    if (!sessionId) return list
    known.delete(sessionId)
    known.set(sessionId, list)
    while (known.size > MAX_SESSIONS) known.delete(known.keys().next().value)
    return list
  }

  function sessionSnapshots(sessionId) {
    if (!sessionId) return []
    if (known.has(sessionId)) return known.get(sessionId)
    let list = []
    try { list = cleanSnapshots(snapshots.Get(sessionId)) } catch {}
    return remember(sessionId, list)
  }

  function saveSnapshots(sessionId, list) {
    const clean = cleanSnapshots(list)
    remember(sessionId, clean)
    try { snapshots.Set(sessionId, clean) } catch {}
    return clean
  }

  function setFallback(id, card) {
    fallbacks.delete(id)
    fallbacks.set(id, card)
    while (fallbacks.size > MAX_SESSIONS) fallbacks.delete(fallbacks.keys().next().value)
  }

  function referenced(slug) {
    for (const list of known.values()) for (const snap of list) if (snap.slug === slug) return true
    for (const card of fallbacks.values()) if (card.slug === slug) return true
    return false
  }

  function drop(slug, entry) {
    if (cache.get(slug) !== entry) return
    cache.delete(slug)
    const image = entry.image
    entry.image = undefined
    release(image)
  }

  function evictExpired() {
    const now = System.Now()
    for (const [slug, entry] of cache) {
      if (entry.pending || entry.image == null) continue
      if (now - entry.at >= IMAGE_TTL_MS && !referenced(slug)) drop(slug, entry)
    }
  }

  /** Decode once per range and keep the handle for a short TTL; concurrent requests share one fetch.
   * A stale image still shown by a snapshot is refreshed in place rather than released first. */
  function loadCard(range, url) {
    const slug = range.slug
    evictExpired()
    let entry = cache.get(slug)
    if (entry?.pending) return entry.pending
    if (entry?.image != null && System.Now() - entry.at < IMAGE_TTL_MS) return Promise.resolve(entry)
    if (!entry) {
      entry = {image: undefined, width: 0, height: 0, at: 0, pending: undefined}
      cache.set(slug, entry)
    }
    const current = entry
    const pending = (async () => {
      const card = await fetchCard(Http, url)
      const image = Images.FromEncoded(card.bytes)
      if (image == null) throw Error("could not decode the PNG image")
      if (disposed || cache.get(slug) !== current) {
        release(image)
        throw Error("superseded")
      }
      const previous = current.image
      current.image = image
      current.width = card.width
      current.height = card.height
      current.at = System.Now()
      current.pending = undefined
      if (previous != null && previous !== image) release(previous)
      return current
    })()
    current.pending = pending
    pending.catch(() => {
      if (current.pending === pending) current.pending = undefined
      if (current.image == null && cache.get(slug) === current) cache.delete(slug)
    })
    return pending
  }

  function notifyError(message) {
    try { Toast.Show({title: "Usage stats unavailable", description: String(message).slice(0, 200), variant: "error", duration: 4}) } catch {}
  }

  function lastAssistantMessageId(sessionId) {
    const turns = Timeline.Turns(sessionId)
    if (!Array.isArray(turns)) return
    for (let i = turns.length - 1; i >= 0; i--) {
      const turn = turns[i]
      if (turn && turn.role === "assistant" && typeof turn.messageId === "string" && turn.messageId) return turn.messageId
    }
  }

  function upsertSnapshot(list, snap) {
    const next = list.slice()
    const at = next.findIndex(item => item.messageId === snap.messageId)
    if (at >= 0) next[at] = snap
    else next.push(snap)
    return next.slice(-MAX_SNAPSHOTS)
  }

  /** Where a /stats invocation belongs, read before its image loads so a later route or draft change does not move it. */
  function captureTarget() {
    const sessionId = Sessions.Routed()?.id
    return {sessionId, messageId: sessionId ? lastAssistantMessageId(sessionId) : undefined}
  }

  function commit(slug, aspect, target) {
    const at = System.Now()
    const sessionId = target.sessionId
    if (!sessionId) {
      // A draft that was typed in or left while the image loaded no longer shows the fallback.
      if (Sessions.Routed()?.id || !Composer.IsEmpty() || Composer.Text()) return
      setFallback(DRAFT_KEY, {slug, aspect, at})
      return
    }
    fallbacks.delete(DRAFT_KEY)
    const messageId = target.messageId
    if (!messageId) {
      if (lastAssistantMessageId(sessionId)) return
      setFallback(sessionId, {slug, aspect, at})
      return
    }
    fallbacks.delete(sessionId)
    saveSnapshots(sessionId, upsertSnapshot(sessionSnapshots(sessionId), {messageId, slug, aspect, at}))
  }

  function warmSession(sessionId) {
    if (!base || !sessionId || disposed) return
    known.delete(sessionId)
    const list = sessionSnapshots(sessionId)
    for (const snap of list) {
      const range = RANGES.find(item => item.slug === snap.slug)
      if (!range) continue
      const entry = cache.get(snap.slug)
      if (entry?.image != null && System.Now() - entry.at < IMAGE_TTL_MS) continue
      loadCard(range, new URL(`card/${range.slug}.png`, base).href)
        .then(() => { if (!disposed) changed.Fire() })
        .catch(() => {})
    }
  }

  function warmRouted() {
    const sessionId = Sessions.Routed()?.id
    if (sessionId) warmSession(sessionId)
  }

  function renderCard(view, card, signalVersion, maxW) {
    const entry = cache.get(card.slug)
    const image = entry?.image
    if (image == null) return undefined
    const state = Images.State(image)
    if (state.status !== "loaded") return undefined
    const ratio = state.width > 0 && state.height > 0
      ? state.width / state.height
      : card.aspect > 0 && Number.isFinite(card.aspect) ? card.aspect : DEFAULT_ASPECT
    const version = `${signalVersion}:${card.slug}:${ratio.toFixed(4)}:${image}:${maxW}`
    return view.Memo("usage-stats-card", version, () =>
      ui.col({key: "usage-stats-card", w: "full", maxW, aspect: ratio, fill: cardFill}, [
        ui.image({key: "usage-stats-image", image, w: "full", h: "full", fit: "contain", preview: true, label: "Usage stats"}),
      ]),
    )
  }

  async function open(input) {
    const attempt = ++sequence
    const range = parseRange(input)
    if (!range) {
      notifyError(`Unknown range "${String(input ?? "").trim()}". Use 1d, 7d, 30d, 5y or all with /stats-range.`)
      return
    }
    if (!base) {
      notifyError("No site URL is configured. Re-run the installer with --url <your usage site>.")
      return
    }
    const target = captureTarget()
    let entry
    try {
      entry = await loadCard(range, new URL(`card/${range.slug}.png`, base).href)
    } catch (error) {
      if (disposed || attempt !== sequence) return
      notifyError(errorText(error))
      return
    }
    if (disposed || attempt !== sequence) return
    const aspect = entry.width > 0 && entry.height > 0 ? entry.width / entry.height : DEFAULT_ASPECT
    commit(range.slug, aspect, target)
    changed.Fire()
  }

  if (base) {
    const range = RANGES.find(item => item.label === DEFAULT_RANGE)
    loadCard(range, new URL("card/30-days.png", base).href).catch(() => {})
  }
  warmRouted()

  Composer.TextChanged.Connect(text => {
    if (!text || !fallbacks.size) return
    fallbacks.clear()
    changed.Fire()
  })
  Composer.Submitted.Connect(() => {
    if (!fallbacks.size) return
    fallbacks.clear()
    changed.Fire()
  })
  Sessions.RoutedChanged.Connect(() => {
    const had = fallbacks.size > 0
    if (had) fallbacks.clear()
    warmRouted()
    if (had) changed.Fire()
  })
  Timeline.Changed.Connect(() => {
    const sessionId = Sessions.Routed()?.id
    if (!sessionId || !fallbacks.has(sessionId) || !lastAssistantMessageId(sessionId)) return
    fallbacks.delete(sessionId)
    changed.Fire()
  })

  ctx.Disposing.Connect(() => {
    disposed = true
    for (const entry of cache.values()) {
      const image = entry.image
      entry.image = undefined
      release(image)
    }
    cache.clear()
    known.clear()
    fallbacks.clear()
  })

  ctx.AddSlot({
    id: "usage-stats-reply",
    at: "session.message.footer",
    order: 0,
    render(view, props) {
      const version = changed.Version()
      const sessionId = Sessions.Routed()?.id
      if (!sessionId || props.sessionId !== sessionId || !props.messageId) return undefined
      const list = sessionSnapshots(sessionId)
      let snap
      for (const item of list) if (item.messageId === props.messageId) { snap = item; break }
      if (!snap) return undefined
      return renderCard(view, snap, version, FOOTER_MAX_WIDTH)
    },
  })

  ctx.AddSlot({
    id: "usage-stats-composer",
    at: "composer.before",
    order: 0,
    render(view, props) {
      const version = changed.Version()
      if (props.draft) {
        const card = fallbacks.get(DRAFT_KEY)
        if (!card || !Composer.IsEmpty() || Composer.Text()) return undefined
        return renderCard(view, card, version, FALLBACK_MAX_WIDTH)
      }
      const sessionId = Sessions.Routed()?.id
      if (!sessionId || (props.sessionId && props.sessionId !== sessionId)) return undefined
      const card = fallbacks.get(sessionId)
      if (!card || !Composer.IsEmpty() || Composer.Text()) return undefined
      return renderCard(view, card, version, FALLBACK_MAX_WIDTH)
    },
  })

  ctx.AddCommand({
    id: "usage-stats",
    title: "Show usage stats",
    description: "Show usage stats",
    group: "Usage",
    keywords: "usage stats",
    slash: {name: "stats"},
    run: async input => { await open(input) },
  })

  ctx.AddCommand({
    id: "usage-stats-range",
    title: "Show usage stats",
    description: "Show usage stats",
    group: "Usage",
    keywords: "usage stats range",
    slash: {name: "stats-range", arguments: true},
    run: async input => { await open(input) },
  })
})
