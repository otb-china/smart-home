type RuleState = {state: string; attributes: Record<string, unknown>}

// Share one guard across dashboard, voice and editor. A timeout is not a reason to replay.
export function createRuleGuard() {
  const pending = new Set<string>()
  const cooldown = new Map<string, number>()
  return async function run<T>(id:string, state:RuleState|undefined, send:()=>Promise<T>): Promise<T> {
    if (!state || state.state === 'unavailable' || (state.state === 'unknown' && !id.startsWith('scene.'))) throw new Error('规则状态不可用')
    const now = Date.now()
    for (const [key, until] of cooldown) if (until <= now) cooldown.delete(key)
    if (pending.has(id) || cooldown.has(id) || Number(state.attributes.current)>0 ||
      (id.startsWith('script.') && state.state==='on')) throw new Error('正在执行或刚刚执行过，请稍后核对')
    pending.add(id)
    try {
      return await send()
    } catch (error) {
      if (error instanceof Error && error.message === 'ha_service_timeout') {
        cooldown.set(id,Date.now()+10000)
        throw new Error('执行结果未确认，请先核对设备状态')
      }
      throw error
    } finally {
      pending.delete(id)
      if (!cooldown.has(id)) cooldown.set(id, Date.now()+1500)
    }
  }
}
