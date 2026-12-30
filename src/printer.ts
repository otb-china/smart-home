// Restrict printer controls to the dedicated enclosure light. Never join room lighting.
export function printerRole(platform:string, id:string, key:string, name:string, role:unknown) {
  if (platform !== 'bambu_lab') return
  const field = key || name + ' ' + id
  if (id.startsWith('light.') && role === 'printer_chamber') return 'lamp'
  if (id.startsWith('camera.')) return 'camera'
  if (id.startsWith('image.') && /cover_image|封面图片|cover image/i.test(field)) return 'cover'
  if (id.startsWith('sensor.') && /print_status|打印状态|print status/i.test(field)) return 'job'
}

export function printerMediaPath(kind:'camera'|'cover', id:string) {
  if (kind === 'camera' && /^camera\.[a-z0-9_]+$/.test(id)) return '/api/camera_proxy_stream/' + id
  if (kind === 'cover' && /^image\.[a-z0-9_]+$/.test(id)) return '/api/image_proxy/' + id
  return ''
}
