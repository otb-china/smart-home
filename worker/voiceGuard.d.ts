export function voiceGuard(request: Request, env: {VOICE_PUBLIC_KEY?: string}, scope: 'intent'|'tts', headers: Record<string,string>): Promise<Response|Record<string,unknown>>
