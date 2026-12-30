export async function voiceTicket(endpoint: string, scope: 'intent' | 'tts') {
  if (endpoint.startsWith('/__smart_home/')) return {}
  const url = new URL(endpoint)
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('语音服务地址无效')
  const {haSendWsMessage} = await import('./home')
  const result = await haSendWsMessage<{ticket: string}>({type:'qiguang_energy/voice_ticket', scope}, 3000)
  if (!result?.ticket) throw new Error('语音授权失败')
  return {voiceTicket: result.ticket}
}
