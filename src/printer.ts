// Restrict printer controls to explicitly allowed entities (chamber light & printing speed). Never join room lighting.
export function printerRole(platform:string, id:string, key:string, name:string, role:unknown) {
  if (platform !== 'bambu_lab') return
  const field = [key, name, id].filter(Boolean).join(' ')
  if (id.startsWith('light.') && role === 'printer_chamber') return 'lamp'
  if (id.startsWith('select.') && (role === 'printer_speed' || /printing_speed|speed_profile|打印速度|速度配置/i.test(field))) return 'speed'
  if (id.startsWith('camera.')) return 'camera'
  if (id.startsWith('image.') && /cover_image|封面图片|cover image/i.test(field)) return 'cover'
  if (id.startsWith('sensor.') && /print_status|打印状态|print status/i.test(field)) return 'job'
}

export function printerMediaPath(kind:'camera'|'cover', id:string) {
  if (kind === 'camera' && /^camera\.[a-z0-9_]+$/.test(id)) return '/api/camera_proxy/' + id
  if (kind === 'cover' && /^image\.[a-z0-9_]+$/.test(id)) return '/api/image_proxy/' + id
  return ''
}

export function printerCacheRoot(serial?:string) {
  return serial && /^[a-z0-9_-]+$/i.test(serial)
    ? 'media-source://media_source/local/ha-bambulab/'+serial+'/prints/' : ''
}

export type PrintCover = {id:string; name:string}
type MediaNode = {media_content_id:string; can_expand:boolean}

// HA stores the PNG beside its model, sometimes in a nested cache directory.
export async function cachedPrintCovers(root:string, browse:(id:string)=>Promise<MediaNode[]>,
  active:()=>boolean, current:string) {
  const folders=[root]
  const covers=new Map<string,PrintCover>()
  const normalize=(s:string)=>s.replace(/^\d+-/,'').replace(/(\.gcode)?\.3mf$/i,'').replace(/\.gcode$/i,'').trim()
  for(let n=0;root && n<folders.length && n<24 && active();n++){
    const dir=folders[n]!
    const nodes=await browse(dir.slice(0,-1))
    for(const node of nodes){
      const id=node.media_content_id
      if(!id?.startsWith(dir))continue
      const file=id.slice(dir.length)
      if(!file || /^[.]/.test(file) || /[\\/%?#]/.test(file))continue
      if(node.can_expand){
        if(!folders.includes(id+'/'))folders.push(id+'/')
        continue
      }
      if(!/\.(png|jpe?g)$/i.test(file) || /^active-(cover|pick)/i.test(file))continue
      const name=normalize(file.replace(/\.[^.]+$/,''))
      if(name && name!==normalize(current))covers.set(name,{id,name})
    }
  }
  return Array.from(covers.values())
}
