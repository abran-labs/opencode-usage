// OpenCode TUI part: /stats [range] shows the site's stats image, totals and link
// without sending a model request. Reads {url, target} from settings.json beside this file.
import {readFileSync} from "node:fs"
import {join} from "node:path"

const SETTINGS=join(import.meta.dirname,"settings.json")
const DEFAULT_RANGE="30 days"
const RANGES=[
  {label:"1 day",title:"Last day",slug:"1-day",names:["1","1d","day","today","24h"]},
  {label:"7 days",title:"Last 7 days",slug:"7-days",names:["7","7d","week","weekly"]},
  {label:"30 days",title:"Last 30 days",slug:"30-days",names:["30","30d","month","monthly"]},
  {label:"5 years",title:"Last 5 years",slug:"5-years",names:["5y","5yr","5yrs","years","yearly"]},
  {label:"All time",title:"All time",slug:"all-time",names:["all","lifetime","total"]},
]

const key=value=>String(value??"").toLowerCase().replace(/[\s_-]+/g,"")

export function parseRange(input) {
  const wanted=key(input)
  if(!wanted) return RANGES.find(range=>range.label===DEFAULT_RANGE)
  return RANGES.find(range=>key(range.label)===wanted || range.names.includes(wanted))
}

/** Base URL of the usage site, or undefined when settings hold anything else. */
export function siteUrl(value) {
  try {
    const url=new URL(String(value??"").trim())
    if(url.protocol!=="http:" && url.protocol!=="https:") return
    if(url.username || url.password) return
    url.hash=""
    url.search=""
    return url.href.endsWith("/") ? url.href : url.href+"/"
  } catch {}
}

export function compact(n) {
  if(!Number.isFinite(n)) return "0"
  for(const [size,unit] of [[1e12,"T"],[1e9,"B"],[1e6,"M"],[1e3,"K"]]) {
    if(n>=size) return (n/size).toFixed(n/size>=100?0:2)+unit
  }
  return String(Math.round(n))
}

export function pngSize(bytes) {
  if(!(bytes instanceof Uint8Array) || bytes.length<24) return
  if(bytes[0]!==0x89 || bytes[1]!==0x50 || bytes[2]!==0x4e || bytes[3]!==0x47) return
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const width=view.getUint32(16), height=view.getUint32(20)
  return width && height ? {width,height} : undefined
}

const readSettings=()=>{
  try { return JSON.parse(readFileSync(SETTINGS,"utf8")) } catch { return {} }
}

const timeout=ms=>typeof AbortSignal.timeout==="function" ? AbortSignal.timeout(ms) : undefined

async function fetchJson(url) {
  const response=await fetch(url,{headers:{accept:"application/json"},cache:"no-store",signal:timeout(6000)})
  if(!response.ok) throw Error(`HTTP ${response.status}`)
  return response.json()
}

async function fetchPng(url) {
  const response=await fetch(url,{headers:{accept:"image/png"},cache:"no-store",signal:timeout(8000)})
  if(!response.ok) throw Error(`HTTP ${response.status}`)
  const type=response.headers.get("content-type")??""
  if(type && !type.toLowerCase().startsWith("image/png")) throw Error("not a PNG image")
  const bytes=new Uint8Array(await response.arrayBuffer())
  if(!pngSize(bytes)) throw Error("not a PNG image")
  return bytes
}

const totalsText=range=>{
  if(!range) return "No usage totals published yet."
  const sessions=Number(range.sessions??0).toLocaleString("en-US")
  const requests=Number(range.requests??0).toLocaleString("en-US")
  return `Tokens ${compact(Number(range.tokens??0))} · Sessions ${sessions} · Requests ${requests}`
}

function layout(ctx,image) {
  const cols=Math.max(40,Math.floor(Number(ctx.renderer?.width)||80))
  const rows=Math.max(12,Math.floor(Number(ctx.renderer?.height)||24))
  const size=cols>=118?"xlarge":cols>=78?"large":"medium"
  const dialogCols=size==="xlarge"?116:size==="large"?88:60
  const contentCols=Math.max(20,Math.min(dialogCols,cols-2)-6)
  const info=image ? pngSize(image) : undefined
  // The card is roughly 1.6:1; terminal cells are about half as wide as they are tall.
  const aspect=info ? info.height/info.width : 0.62
  let width=Math.max(20,Math.min(contentCols,88))
  let height=Math.max(4,Math.round(width*aspect*0.5))
  const maxHeight=Math.max(6,rows-12)
  if(height>maxHeight) {
    height=maxHeight
    width=Math.max(20,Math.round(height/(aspect*0.5)))
  }
  return {size,width:Math.min(width,contentCols),height}
}

const errorText=error=>String(error?.message??error??"unavailable").split("\n")[0].slice(0,120)

async function showView(ctx,input) {
  const range=parseRange(input)
  if(!range) {
    const list="1 day, 7 days, 30 days, 5 years, all time (or 1d, 7d, 30d, 5y, all)"
    return ctx.ui.dialog.alert({title:"AI usage",message:`Unknown range "${String(input??"").trim()}". Use one of: ${list}.`})
  }
  const base=siteUrl(readSettings().url)
  if(!base) {
    return ctx.ui.dialog.alert({title:"AI usage",message:"No site URL is configured. Re-run the installer with --url <your usage site>."})
  }
  const link=base.replace(/\/$/,"")
  const [usageResult,imageResult]=await Promise.allSettled([
    fetchJson(new URL("usage.json",base).href),
    fetchPng(new URL(`card/${range.slug}.png`,base).href),
  ])
  const ranges=usageResult.status==="fulfilled" && Array.isArray(usageResult.value?.ranges) ? usageResult.value.ranges : undefined
  const rangeUsage=ranges?.find(item=>item?.label===range.label)
  const totals=totalsText(rangeUsage)
  const image=imageResult.status==="fulfilled" ? imageResult.value : undefined
  const imageError=imageResult.status==="rejected" ? errorText(imageResult.reason) : undefined
  const text=[`AI usage · ${range.title}`,totals,image ? undefined : `Image unavailable${imageError?` (${imageError})`:""}`,link].filter(Boolean).join("\n")

  try {
    const {jsx}=await import("@opentui/solid/jsx-runtime")
    const surface=ctx.theme?.surface?.("dialog") ?? ctx.theme ?? {}
    const baseText=surface.text?.base ?? "#e4e6ea"
    const muted=surface.text?.muted ?? "#96999d"
    const {size,width,height}=layout(ctx,image)
    const View=()=>{
      ctx.keymap.layer(()=>({mode:"modal",priority:200,commands:[
        {bind:"escape",title:"Close AI usage",group:"AI usage",run:()=>ctx.ui.dialog.clear()},
        {bind:"return",title:"Close AI usage",group:"AI usage",run:()=>ctx.ui.dialog.clear()},
      ]}))
      let imageNode, missing=imageError
      if(image) {
        try { imageNode=jsx("image",{source:image,fit:"fit",style:{width,height},flexShrink:0}) }
        catch { missing="image not supported" }
      }
      const children=[
        jsx("box",{flexDirection:"row",justifyContent:"space-between",children:[
          jsx("text",{fg:baseText,wrapMode:"none",children:`AI usage · ${range.title}`}),
          jsx("text",{fg:muted,flexShrink:0,onMouseUp:()=>ctx.ui.dialog.clear(),children:"esc"}),
        ]}),
      ]
      if(imageNode) children.push(imageNode)
      children.push(jsx("text",{fg:imageNode?baseText:muted,children:totals}))
      if(!imageNode) children.push(jsx("text",{fg:muted,children:`Image unavailable${missing?` (${missing})`:""}`}))
      children.push(jsx("text",{fg:muted,wrapMode:"word",children:link}))
      return jsx("box",{flexDirection:"column",paddingLeft:3,paddingRight:3,paddingBottom:1,gap:1,children})
    }
    ctx.ui.dialog.show(()=>jsx(View,{}), ()=>{})
    ctx.ui.dialog.set({size,centered:true})
  } catch {
    // Older or text-only clients: keep the URL and totals available without the image.
    await ctx.ui.dialog.alert({title:"AI usage",message:text})
  }
}

export default {id:"usage-stats",setup(ctx) {
  // Priority below the built-in global layer so /stats picks this command over the built-in one.
  ctx.keymap.layer(()=>({mode:"global",priority:-1,commands:[{
    id:"usage-stats",
    title:"AI usage stats",
    description:"Show the AI usage stats image, totals and link",
    group:"Usage",
    palette:true,
    slash:{name:"stats",arguments:true},
    run:async input=>{await showView(ctx,input)},
  }]}))
}}
