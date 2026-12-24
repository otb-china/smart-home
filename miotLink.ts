import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const run = promisify(execFile)
// Fixed read-only diagnostic. No HTTP request data is passed to the guest.
const probe = `
import socket,ipaddress
peers=set()
for table in ("tcp","tcp6"):
 for line in open("/proc/net/"+table).readlines()[1:]:
  row=line.split()
  addr,port=row[2].split(":")
  if row[3]!="01" or int(port,16)!=8883:continue
  ip=ipaddress.ip_address(b"".join(bytes.fromhex(addr[i:i+8])[::-1] for i in range(0,len(addr),8)))
  peers.add(str(getattr(ip,"ipv4_mapped",None) or ip))
def route():
 if not peers:return "offline"
 if any(ipaddress.ip_address(p).is_private for p in peers):
  import time
  from zeroconf import Zeroconf,ServiceBrowser
  z=Zeroconf()
  names=set()
  kind="_miot-central._tcp.local."
  browser=ServiceBrowser(z,kind,handlers=[lambda **kw:names.add(kw["name"])])
  try:
   time.sleep(2)
   for name in list(names):
    info=z.get_service_info(kind,name,timeout=800)
    if info and info.port==8883 and peers.intersection(info.parsed_addresses()):return "gateway"
  finally:
   browser.cancel()
   z.close()
  return "unknown"
 cloud={a[4][0] for a in socket.getaddrinfo("cn-ha.mqtt.io.mi.com",8883)}
 return "cloud" if peers.intersection(cloud) else "unknown"
print(route())
`

export function createMiotProbe(vm:string | undefined) {
  let latest: Promise<string> | undefined
  let expires=0
  async function check() {
    if (process.platform!=='darwin' || !vm || !/^[0-9a-f-]{36}$/i.test(vm)) return 'unknown'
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
