// OpenCode Desktop part: /usage-stats [range] shows the usage site's stats image, totals and link
// without sending a model request. The installer writes site.json beside this file with {url}.
const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")

const DEFAULT_RANGE = "30 days"
const RANGES = [
  {label: "1 day", title: "Last day", slug: "1-day", names: ["1", "1d", "day", "today", "24h"]},
  {label: "7 days", title: "Last 7 days", slug: "7-days", names: ["7", "7d", "week", "weekly"]},
  {label: "30 days", title: "Last 30 days", slug: "30-days", names: ["30", "30d", "month", "monthly"]},
  {label: "5 years", title: "Last 5 years", slug: "5-years", names: ["5y", "5yr", "5yrs", "years", "yearly"]},
  {label: "All time", title: "All time", slug: "all-time", names: ["all", "lifetime", "total"]},
]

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

function compact(n) {
  if (!Number.isFinite(n)) return "0"
  for (const [size, unit] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
    if (n >= size) return (n / size).toFixed(n / size >= 100 ? 0 : 2) + unit
  }
  return String(Math.round(n))
}

function grouped(value) {
  const number = Math.round(Number(value) || 0)
  const digits = String(Math.abs(number))
  let out = ""
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ","
    out += digits[i]
  }
  return (number < 0 ? "-" : "") + out
}

function pngSize(bytes) {
  if (!bytes || typeof bytes.length !== "number" || bytes.length < 24) return
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return
  const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0
  const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0
  return width && height ? {width, height} : undefined
}

const errorText = error => String(error?.message ?? error ?? "unavailable").split("\n")[0].slice(0, 120)

async function fetchUsage(Http, url) {
  const response = await Http.FetchAsync({url, method: "GET", headers: {accept: "application/json"}, timeout: 8})
  if (!response.ok) throw Error(response.status ? `HTTP ${response.status}` : response.error ?? "request failed")
  if (response.json !== undefined) return response.json
  return JSON.parse(response.text)
}

async function fetchCard(Http, url) {
  const response = await Http.FetchAsync({url, method: "GET", headers: {accept: "image/png"}, timeout: 10, responseType: "bytes"})
  if (!response.ok) throw Error(response.status ? `HTTP ${response.status}` : response.error ?? "request failed")
  const type = String(response.headers?.["content-type"] ?? "").toLowerCase()
  if (type && !type.startsWith("image/png")) throw Error("not a PNG image")
  if (!pngSize(response.bytes)) throw Error("not a PNG image")
  return response.bytes
}

module.exports = plugin.defineWindow(ctx => {
  const {Dialog, Http, Images, System} = ctx.services
  const changed = ctx.CreateSignal()
  const configured = typeof site?.url === "string" ? site.url : typeof ctx.options?.url === "string" ? ctx.options.url : undefined

  let sequence = 0
  let image = undefined
  let state = {phase: "error", attempt: 0, range: undefined, link: "", totals: undefined, usageError: "", image: undefined, imageError: "", message: ""}

  function releaseImage() {
    if (image == null) return
    try { Images.Release(image) } catch {}
    image = undefined
  }

  async function open(input) {
    const attempt = ++sequence
    const range = parseRange(input)
    if (!range) {
      releaseImage()
      const list = "1 day, 7 days, 30 days, 5 years, all time (or 1d, 7d, 30d, 5y, all)"
      state = {phase: "error", attempt, range: undefined, link: "", totals: undefined, usageError: "", image: undefined, imageError: "", message: `Unknown range "${String(input ?? "").trim()}". Use one of: ${list}.`}
      changed.Fire()
      Dialog.Open("stats")
      return
    }
    const base = siteUrl(configured)
    if (!base) {
      releaseImage()
      state = {phase: "error", attempt, range: undefined, link: "", totals: undefined, usageError: "", image: undefined, imageError: "", message: "No site URL is configured. Re-run the installer with --url <your usage site>."}
      changed.Fire()
      Dialog.Open("stats")
      return
    }
    const link = base.replace(/\/$/, "")
    releaseImage()
    state = {phase: "loading", attempt, range, link, totals: undefined, usageError: "", image: undefined, imageError: "", message: ""}
    changed.Fire()
    Dialog.Open("stats")

    const settled = promise => promise.then(value => ({ok: true, value}), reason => ({ok: false, reason}))
    const [usageResult, imageResult] = await Promise.all([
      settled(fetchUsage(Http, new URL("usage.json", base).href)),
      settled(fetchCard(Http, new URL(`card/${range.slug}.png`, base).href)),
    ])
    if (attempt !== sequence) return

    let totals, usageError
    if (usageResult.ok) {
      const ranges = Array.isArray(usageResult.value?.ranges) ? usageResult.value.ranges : undefined
      const item = ranges?.find(entry => entry?.label === range.label)
      if (item) totals = {tokens: Number(item.tokens ?? 0), sessions: Number(item.sessions ?? 0), requests: Number(item.requests ?? 0)}
    } else {
      usageError = errorText(usageResult.reason)
    }

    let imageId, imageError
    if (imageResult.ok) {
      imageId = Images.FromEncoded(imageResult.value)
      if (imageId == null) imageError = "could not decode the PNG image"
      else image = imageId
    } else {
      imageError = errorText(imageResult.reason)
    }
    state = {phase: "ready", attempt, range, link, totals, usageError, image: imageId, imageError, message: ""}
    changed.Fire()
  }

  const metric = (label, value) => ui.col({grow: 1, gap: 2, pad: 10, fill: "surface-1", radius: 8}, [
    ui.text(label, {size: 11, color: "text-weak"}),
    ui.text(value, {size: 17, weight: "semibold", tabular: true, color: "text-strong"}),
  ])

  const linkRow = (view, link) => ui.row({w: "full", align: "center", gap: 8}, [
    ui.text(link, {size: 12, color: "text-weak", selectable: true, grow: 1, minW: 0, truncate: true, help: link}),
    ui.button({text: "Open site", variant: "outline", size: "small", onPress: view.Handler(() => System.OpenExternal(link))}),
  ])

  const frame = Object.freeze({w: "full", h: 400, radius: 10, border: "border-weak", borderWidth: 1, fill: "surface-2", center: true})

  function body(view, snap, imageState) {
    const children = []
    if (snap.phase === "error") {
      children.push(ui.text(snap.message, {size: 13, color: "text-base", wrap: true}))
      if (snap.link) children.push(linkRow(view, snap.link))
      return ui.col({w: "full", gap: 12}, children)
    }
    children.push(ui.text(`AI usage · ${snap.range.title}`, {size: 14, weight: "semibold", color: "text-strong"}))

    if (snap.phase === "loading") {
      children.push(ui.frame(frame, [ui.col({gap: 8, align: "center"}, [
        ui.loader({size: 20}),
        ui.text("Loading usage…", {size: 12, color: "text-weak"}),
      ])]))
    } else if (snap.image != null) {
      const status = imageState?.status
      if (status === "failed") {
        children.push(ui.frame(frame, [ui.text(`Image unavailable (${imageState?.error || snap.imageError || "unavailable"})`, {size: 12, color: "text-weak", wrap: true, textAlign: "center"})]))
      } else if (status === "loaded") {
        children.push(ui.frame(frame, [
          ui.image({image: snap.image, w: "full", h: "full", fit: "contain", radius: 8, preview: true, label: `AI usage · ${snap.range.title}`, placeholder: "surface-2"}),
        ]))
      } else {
        children.push(ui.frame(frame, [ui.col({gap: 8, align: "center"}, [
          ui.loader({size: 20}),
          ui.text("Loading image…", {size: 12, color: "text-weak"}),
        ])]))
      }
    } else {
      children.push(ui.frame(frame, [ui.text(`Image unavailable${snap.imageError ? ` (${snap.imageError})` : ""}`, {size: 12, color: "text-weak", wrap: true, textAlign: "center"})]))
    }

    if (snap.phase === "ready") {
      if (snap.totals) {
        children.push(ui.row({w: "full", gap: 10}, [
          metric("Tokens", compact(snap.totals.tokens)),
          metric("Sessions", grouped(snap.totals.sessions)),
          metric("Requests", grouped(snap.totals.requests)),
        ]))
      } else {
        children.push(ui.text(snap.usageError ? `Totals unavailable (${snap.usageError})` : "No usage totals published yet.", {size: 12, color: "text-weak"}))
      }
    }

    children.push(linkRow(view, snap.link))
    return ui.col({w: "full", gap: 12}, children)
  }

  ctx.AddDialog({
    id: "stats",
    title: "AI usage",
    size: "x-large",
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
    title: "Show AI usage stats",
    description: "Show the AI usage stats image, totals and link",
    group: "Usage",
    keywords: "usage tokens stats card image",
    slash: {name: "usage-stats", arguments: true},
    run: async input => { await open(input) },
  })
})
