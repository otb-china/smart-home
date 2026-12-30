import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const run = promisify(execFile)
// Fixed read-only diagnostic. No HTTP request data is passed to the guest.
const probeDigest = '162fffa1c1e48f2796b137cf424427972269de560fa0be0a61fb0d27f1c2116d'

export function createMiotProbe(vm:string | undefined) {
  let latest: Promise<string> | undefined
  let expires=0
  async function check() {
    if (process.platform!=='darwin' || !vm || !/^[0-9a-f-]{36}$/i.test(vm)) return 'unknown'
    // Only the reviewed script in the optional sibling checkout may run in HA.
    const probe = await readFile(new URL('../qiguang-private/ha/qiguang_miot.py', import.meta.url), 'utf8')
    if (createHash('sha256').update(probe).digest('hex') !== probeDigest) return 'unknown'
    await run('/usr/bin/pgrep',['-x','UTM'],{timeout:1000})
    const {stdout}=await run('/Applications/UTM.app/Contents/MacOS/utmctl',
      ['exec',vm,'--cmd','/usr/bin/docker','exec','homeassistant','python','-c',probe],
      {timeout:7500, maxBuffer:4096})
    const link=stdout.trim()
    return ['gateway','cloud','offline'].includes(link) ? link : 'unknown'
  }
  return () => {
    if (!latest || Date.now()>=expires) {
      expires=Date.now()+15000
      latest=check().catch(()=>'unknown')
    }
    return latest
  }
}
