// OpenCode Desktop part: /stats [range] shows the usage site's stats image
// without sending a model request. The installer writes site.json beside this file with {url}.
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
// The share image's own background (server/card.ts), so the dialog around the contained
// image shows no panel, border or letterbox bars.
const CARD_BACKGROUND = "#0f1013"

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

function isPng(bytes) {
  if (!bytes || typeof bytes.length !== "number" || bytes.length < 24) return false
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return false
  const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0
  const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0
  return width > 0 && height > 0
}

const errorText = error => String(error?.message ?? error ?? "unavailable").split("\n")[0].slice(0, 120)

async function fetchCard(Http, url) {
  const response = await Http.FetchAsync({url, method: "GET", headers: {accept: "image/png"}, timeout: 10, responseType: "bytes"})
  if (!response.ok) throw Error(response.status ? `HTTP ${response.status}` : response.error ?? "request failed")
  const type = String(response.headers?.["content-type"] ?? "").toLowerCase()
  if (type && !type.startsWith("image/png")) throw Error("not a PNG image")
  if (!isPng(response.bytes)) throw Error("not a PNG image")
  return response.bytes
}

module.exports = plugin.defineWindow(ctx => {
  const {Dialog, Http, Images, System} = ctx.services
  const changed = ctx.CreateSignal()
  const cardFill = ui.hex(CARD_BACKGROUND)
  const configured = typeof site?.url === "string" ? site.url : typeof ctx.options?.url === "string" ? ctx.options.url : undefined
  const base = siteUrl(configured)

  const cache = new Map()
  let disposed = false
  let sequence = 0
  let state = {phase: "error", attempt: 0, image: undefined, imageError: "", message: ""}

  function release(image) {
    if (image == null) return
    try { Images.Release(image) } catch {}
  }

  function cached(image) {
    for (const entry of cache.values()) if (entry.image === image) return true
    return false
  }

  function releaseIfUnused(image) {
    if (image == null || state.image === image || cached(image)) return
    release(image)
  }

  function drop(slug, entry) {
    if (cache.get(slug) !== entry) return
    cache.delete(slug)
    const image = entry.image
    entry.image = undefined
    releaseIfUnused(image)
  }

  function show(next) {
    const previous = state.image
    state = next
    releaseIfUnused(previous)
    changed.Fire()
    Dialog.Open("stats")
  }

  /** Decode once per range and keep the handle for a short TTL; concurrent requests share one fetch.
   * The TTL is checked when /stats runs, not on a timer, so an image on screen is never released. */
  function loadCard(range, url) {
    const slug = range.slug
    const now = System.Now()
    for (const [otherSlug, entry] of cache) {
      if (entry.image != null && now - entry.at >= IMAGE_TTL_MS) drop(otherSlug, entry)
    }
    const existing = cache.get(slug)
    if (existing) {
      if (existing.pending) return existing.pending
      if (existing.image != null) return Promise.resolve(existing)
      drop(slug, existing)
    }
    const entry = {image: undefined, at: 0, pending: undefined}
    const pending = (async () => {
      const bytes = await fetchCard(Http, url)
      const image = Images.FromEncoded(bytes)
      if (image == null) throw Error("could not decode the PNG image")
      if (disposed || cache.get(slug) !== entry) {
        release(image)
        throw Error("superseded")
      }
      entry.image = image
      entry.at = System.Now()
      entry.pending = undefined
      return entry
    })()
    entry.pending = pending
    cache.set(slug, entry)
    pending.catch(() => { drop(slug, entry) })
    return pending
  }

  async function open(input) {
    const attempt = ++sequence
    const range = parseRange(input)
    if (!range) {
      const list = "1 day, 7 days, 30 days, 5 years, all time (or 1d, 7d, 30d, 5y, all)"
      show({phase: "error", attempt, image: undefined, imageError: "", message: `Unknown range "${String(input ?? "").trim()}". Use one of: ${list}.`})
      return
    }
    if (!base) {
      show({phase: "error", attempt, image: undefined, imageError: "", message: "No site URL is configured. Re-run the installer with --url <your usage site>."})
      return
    }
    let entry
    try {
      entry = await loadCard(range, new URL(`card/${range.slug}.png`, base).href)
    } catch (error) {
      if (disposed || attempt !== sequence) return
      show({phase: "error", attempt, image: undefined, imageError: errorText(error), message: ""})
      return
    }
    if (disposed || attempt !== sequence) return
    show({phase: "ready", attempt, image: entry.image, imageError: "", message: ""})
  }

  const unavailable = snap => `Usage image unavailable${snap.imageError ? ` (${snap.imageError})` : ""}`

  const messageBody = message => ui.col({w: "full", h: "full", center: true, pad: 24, gap: 8, fill: cardFill}, [
    ui.text(message, {size: 14, color: "text-base", wrap: true, textAlign: "center"}),
  ])

  function body(view, snap, imageState) {
    if (snap.phase === "error") return messageBody(snap.message || unavailable(snap))
    if (snap.image == null) return messageBody(unavailable(snap))
    if (imageState?.status === "failed") {
      return messageBody(`Usage image unavailable${imageState.error ? ` (${imageState.error})` : snap.imageError ? ` (${snap.imageError})` : ""}`)
    }
    return ui.col({w: "full", h: "full", center: true, fill: cardFill}, [
      ui.image({image: snap.image, w: "full", h: "full", fit: "contain", preview: true, label: "Usage stats"}),
    ])
  }

  if (base) {
    const range = RANGES.find(item => item.label === DEFAULT_RANGE)
    loadCard(range, new URL("card/30-days.png", base).href).catch(() => {})
  }

  ctx.Disposing.Connect(() => {
    disposed = true
    const images = new Set()
    if (state.image != null) images.add(state.image)
    for (const entry of cache.values()) if (entry.image != null) images.add(entry.image)
    cache.clear()
    for (const image of images) release(image)
  })

  ctx.AddDialog({
    id: "stats",
    title: "Usage stats",
    size: "fullscreen",
    radius: 0,
    render(view) {
      const version = changed.Version()
      const snap = state
      const imageState = snap.image != null ? Images.State(snap.image) : undefined
      const memoVersion = `${version}:${snap.attempt}:${snap.phase}:${snap.image ?? ""}:${imageState?.status ?? ""}`
      return view.Memo("usage-stats", memoVersion, () => body(view, snap, imageState))
    },
  })

  ctx.AddCommand({
    id: "usage-stats",
    title: "Show usage stats",
    description: "Show usage stats",
    group: "Usage",
    keywords: "usage stats",
    slash: {name: "stats", arguments: true},
    run: async input => { await open(input) },
  })
})
