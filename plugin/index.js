// Keeps https://usage.example.com live: republishes usage totals after requests finish.
import {spawn} from "node:child_process"
import {mkdirSync,openSync,closeSync} from "node:fs"
import {homedir} from "node:os"
import {join} from "node:path"

const PUBLISH=join(import.meta.dirname,"publish.py")
const CACHE=join(homedir(),".cache/opencode-usage")
const DELAY=5000
// The 1-day range keeps moving even when nothing runs.
const IDLE=10*60_000

// OpenCode loads the plugin once per open project; they share one publisher.
const shared=globalThis[Symbol.for("usage-live")]??={users:0,timer:undefined,idle:undefined,running:false,again:false}

function publish() {
  shared.timer=undefined
  if(shared.running) {shared.again=true;return}
  shared.running=true
  const done=()=>{
    if(!shared.running) return
    shared.running=false
    if(shared.again) {shared.again=false;schedule()}
  }
  try {
    mkdirSync(CACHE,{recursive:true})
    const log=openSync(join(CACHE,"last-error.log"),"w")
    const child=spawn("python3",[PUBLISH],{stdio:["ignore","ignore",log],timeout:120_000})
    closeSync(log)
    child.once("error",done)
    child.once("exit",done)
  } catch {done()}
}

function schedule() {
  if(!shared.users) return
  shared.timer??=setTimeout(publish,DELAY)
}

export default {id:"usage-live",async setup(ctx) {
  const controller=new AbortController()
  if(shared.users++===0) shared.idle=setInterval(schedule,IDLE)
  schedule()
  void (async()=>{
    for await(const _ of ctx.event.subscribe({types:["session.step.ended"],signal:controller.signal})) schedule()
  })().catch(()=>{})
  return ()=>{
    controller.abort()
    if(--shared.users) return
    clearInterval(shared.idle)
    clearTimeout(shared.timer)
    shared.timer=undefined
  }
}}
