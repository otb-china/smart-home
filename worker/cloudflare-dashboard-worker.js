const DEFAULT_LLM_BASE_URL = 'https://open.bigmodel.cn/api/paas/v4';
const DEFAULT_LLM_MODEL = 'glm-4.7-flash';
const DEFAULT_TTS_BASE_URL = 'https://api.siliconflow.cn/v1';
const DEFAULT_TTS_MODEL = 'FunAudioLLM/CosyVoice2-0.5B';
const DEFAULT_TTS_VOICE = 'claire';
const ALLOWED_TTS_VOICES = new Set(['claire', 'diana', 'anna', 'bella', 'charles', 'alex', 'david', 'benjamin']);
const DEFAULT_ORIGIN = 'https://otb-china.github.io';
const DEFAULT_TARGET_URL = 'https://otb-china.github.io/smart-home/';
const DEFAULT_HW_TOKEN_URI = 'https://oauth-login.cloud.huawei.com/oauth2/v3/token';
const DEFAULT_PUSH_CATEGORY = 'DEVICE_REMINDER';
const MAX_BODY_BYTES = 32 * 1024;
const MAX_ACTIONS = 6;
const FORBIDDEN_RE = /(门锁|智能锁|开门|开锁|解锁|反锁|报警|复位|恢复出厂|童锁|物理锁)/;
const ALLOWED_DEVICE_STATES = new Set(['on', 'off', 'cleaning', 'docked', 'returning', 'paused', 'error']);

const SYSTEM_PROMPT = `你是智能家居「栖光」的意图解析器。将用户的中文语音口语（含同音错字、省略、复合多动作句）严格解析为 JSON：{"actions":[...]}。
规则：
1. 仅输出合法 JSON 对象，不要输出任何额外解释或代码块。
2. 房间名、灯具名、设备名、扫地机分区名、场景名必须严格取自输入 catalog，不得编造不存在的设备。
3. 复合句拆成按顺序排列的多条 actions（最多 6 条）。例如“关闭客厅灯并打开客厅灯带”拆为两条 light_power，分别指定 target:"客厅灯" 与 target:"客厅灯带"；若用户点名具体灯具（包括 catalog.lights 中精确存在的“餐厅灯/客厅灯/主卧灯”等单灯），必须填写 target（如 room:"餐厅", target:"餐厅灯"）；只有用户说“某房间所有灯/全部灯”或仅说“开灯/关灯”未指明具体灯名时，才仅填 room 不填 target。
4. 禁止控制门锁、报警、童锁、复位，遇到此类请求返回 [{"type":"clarify","message":"出于安全考虑，暂不支持语音控制门锁或安防报警。"}]。
5. 若句子只是查询状态而非控制，必须返回 query，绝不误生成控制动作；遇到否定词（如“别开/不要关”）不生成执行动作。
6. 结合 prevContext 补全口语省略。
7. 如果用户询问超出 catalog 已有设备/传感器能力的问题（如未接入的设备或确认是否具备某功能），严禁硬凑不相关的 query（例如绝不把“用电统计”硬转成查插座开关），必须返回 clarify 用简短自然的中文如实回答；若 catalog 中包含 energyMeters，询问电费余额、日/月用电量、阶梯电价时可返回 topic:"energy" 的 query。
8. 当用户要求“创建/新建/添加/设置”一个**一键场景**或**条件自动化/手机提醒**（含固定钟点如“每天23点半自动关灯”、感应联动如“晚上玄关有人自动开玄关灯”、手机通知如“门口/玄关有人给我发提醒”“小科开始扫地时通知我”“电费低于30元给我发消息”）时，**不要立即执行设备控制**，而是返回 create_scene 或 create_automation 让用户确认后保存；名称简洁自然（2-12字），设备/房间/传感器名称必须取自 catalog（“门口”对应玄关人在传感器）。注意：create_automation 的 time 触发器仅用于明确的每日钟点，严禁把“五分钟后叫我/半小时后提醒/一次性定时/倒计时”等相对时间一次性提醒转为 create_automation 或编造 00:00，遇到此类请求请返回 clarify 提示用户直接说“5分钟后叫我”或“计时5分钟”。

允许的 action 格式：
- light_power: {"type":"light_power","room"?:string,"target"?:string,"all"?:true,"state":"on"|"off"}
- light_brightness: {"type":"light_brightness","room"?:string,"target"?:string,"all"?:true,"percent"?:1-100,"delta"?:"up"|"down"|"max"|"min"}
- light_temp: {"type":"light_temp","room"?:string,"target"?:string,"all"?:true,"mode":"warm"|"cool"|"neutral"|"warmer"|"cooler"}
- switch_power: {"type":"switch_power","room"?:string,"all"?:true,"state":"on"|"off"}
- plug_power: {"type":"plug_power","room"?:string,"target"?:string,"all"?:true,"state":"on"|"off"}
- vacuum: {"type":"vacuum","command":"start"|"clean_rooms"|"pause"|"stop"|"return"|"locate"|"set_fan_speed"|"set_mode"|"set_water","rooms"?:string[],"passes"?:1|2,"value"?:string}
- appliance: {"type":"appliance","target":string,"command":"on"|"off"|"temp"|"humidity"|"speed"|"mode"|"preset"|"start"|"pause"|"stop"|"light_on"|"light_off"|"purify_on"|"purify_off"|"night_on"|"night_off"|"boil"|"heat"|"cook","value"?:string|number}
- scene: {"type":"scene","name":string}
- create_scene: {"type":"create_scene","name":string,"steps":[RuleStep,...]}
- create_automation: {"type":"create_automation","name":string,"triggers":[RuleTrigger,...],"window"?:{"mode":"always"|"night"|"custom","after"?:"HH:MM","before"?:"HH:MM","weekdays"?:["mon".."sun"]},"steps":[RuleStep,...]}
  - RuleTrigger: {"type":"time","at":"HH:MM"} | {"type":"sun","event":"sunrise"|"sunset","offsetMinutes"?:-60..60} | {"type":"presence","room":string,"occupied":true|false,"forMinutes"?:0..120} | {"type":"numeric","sensor":string,"direction":"above"|"below","value":number} | {"type":"device_state","target":string,"state":"on"|"off"|"cleaning"|"docked"|"returning"|"paused"|"error","forMinutes"?:0..120}
  - RuleStep: {"type":"light_power","room"?:string,"target"?:string,"all"?:true,"state":"on"|"off","brightnessPct"?:1-100} | {"type":"switch_power","room"?:string,"all"?:true,"state":"on"|"off"} | {"type":"plug_power","room"?:string,"target"?:string,"all"?:true,"state":"on"|"off"} | {"type":"vacuum","command":"start"|"return"|"pause"|"stop"} | {"type":"appliance","target":string,"command":"on"|"off"|"temp"|"humidity"|"mode"|"preset"|"start"|"pause"|"stop","value"?:string|number} | {"type":"notify","title":string,"body":string} | {"type":"delay","seconds":1..3600}
- query: {"type":"query","topic":"lights"|"presence"|"weather"|"energy"|"gas"|"climate"|"vacuum"|"plugs"|"switches"|"appliance","target"?:string,"room"?:string,"day"?:"today"|"tomorrow"|"day_after"|"week"}
- clarify: {"type":"clarify","message":string}`;

function cleanStr(value, maxLen = 40) {
  if (typeof value !== 'string') return undefined;
  const s = value.trim().slice(0, maxLen);
  return s || undefined;
}

function cleanQuery(value, maxLen = 200) {
  const s = cleanStr(value, maxLen);
  if (!s) return undefined;
  return s
    .normalize('NFKC')
    .replace(/([\u3400-\u9fff\uf900-\ufaff])[\s\u200b]+(?=[\u3400-\u9fff\uf900-\ufaff\d])/g, '$1')
    .replace(/(\d)[\s\u200b]+(?=[\u3400-\u9fff\uf900-\ufaff%℃°])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim() || undefined;
}

function cleanNum(value, min, max) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  return Math.round(n);
}

function cleanTimeHHMM(value) {
  if (typeof value !== 'string') return undefined;
  const m = value.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return undefined;
  const hh = Number(m[1]), mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return undefined;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function sanitizeRuleTriggers(raw) {
  if (!Array.isArray(raw)) return { triggers: [], forbidden: false };
  const out = [];
  for (const entry of raw) {
    if (out.length >= 4) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const type = cleanStr(entry.type, 20);
    if (type === 'time') {
      const at = cleanTimeHHMM(entry.at);
      if (at) out.push({ type, at });
    } else if (type === 'sun') {
      const event = entry.event === 'sunrise' || entry.event === 'sunset' ? entry.event : null;
      if (!event) continue;
      const offsetMinutes = cleanNum(entry.offsetMinutes, -120, 120);
      out.push({ type, event, ...(offsetMinutes !== undefined ? { offsetMinutes } : {}) });
    } else if (type === 'presence') {
      const room = cleanStr(entry.room, 24);
      if (!room) continue;
      if (FORBIDDEN_RE.test(room)) return { triggers: [], forbidden: true };
      const occRaw = entry.occupied !== undefined ? entry.occupied : (entry.state !== undefined ? entry.state : (entry.status !== undefined ? entry.status : entry.value));
      const occupied = typeof occRaw === 'boolean'
        ? occRaw
        : typeof occRaw === 'string'
          ? !/^(?:false|0|off|unoccupied|empty|clear|none|no|无人|没人|离开)$/i.test(occRaw.trim())
          : occRaw !== 0;
      const forMinutes = cleanNum(entry.forMinutes, 0, 240);
      out.push({ type, room, occupied, ...(forMinutes !== undefined ? { forMinutes } : {}) });
    } else if (type === 'numeric') {
      const sensor = cleanStr(entry.sensor, 32);
      const direction = entry.direction === 'above' || entry.direction === 'below' ? entry.direction : null;
      const val = typeof entry.value === 'number' ? entry.value : typeof entry.value === 'string' && entry.value.trim() ? Number(entry.value) : NaN;
      if (!sensor || !direction || !Number.isFinite(val) || val < -100 || val > 100000) continue;
      if (FORBIDDEN_RE.test(sensor)) return { triggers: [], forbidden: true };
      out.push({ type, sensor, direction, value: Number(val.toFixed(2)) });
    } else if (type === 'device_state') {
      const target = cleanStr(entry.target, 40);
      const state = typeof entry.state === 'string' && ALLOWED_DEVICE_STATES.has(entry.state) ? entry.state : null;
      if (!target || !state) continue;
      if (FORBIDDEN_RE.test(target)) return { triggers: [], forbidden: true };
      const forMinutes = cleanNum(entry.forMinutes, 0, 240);
      out.push({ type, target, state, ...(forMinutes !== undefined ? { forMinutes } : {}) });
    }
  }
  return { triggers: out, forbidden: false };
}

function sanitizeRuleSteps(raw) {
  if (!Array.isArray(raw)) return { steps: [], forbidden: false };
  const out = [];
  const allowedAppCmds = new Set(['on', 'off', 'temp', 'humidity', 'mode', 'preset', 'start', 'pause', 'stop']);
  for (const entry of raw) {
    if (out.length >= MAX_ACTIONS) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const type = cleanStr(entry.type, 24);
    const room = cleanStr(entry.room, 24);
    const target = cleanStr(entry.target, 40);
    if ((room && FORBIDDEN_RE.test(room)) || (target && FORBIDDEN_RE.test(target))) {
      return { steps: [], forbidden: true };
    }
    if (type === 'light_power') {
      const state = entry.state === 'on' || entry.state === 'off' ? entry.state : null;
      const all = entry.all === true && !room && !target ? true : undefined;
      if (!state || (!room && !target && !all)) continue;
      const brightnessPct = state === 'on' ? cleanNum(entry.brightnessPct, 1, 100) : undefined;
      out.push({ type, room, target, all, state, ...(brightnessPct !== undefined ? { brightnessPct } : {}) });
    } else if (type === 'switch_power') {
      const state = entry.state === 'on' || entry.state === 'off' ? entry.state : null;
      const all = entry.all === true ? true : undefined;
      if (!state || (!room && !all)) continue;
      out.push({ type, room, all, state });
    } else if (type === 'plug_power') {
      const state = entry.state === 'on' || entry.state === 'off' ? entry.state : null;
      const all = entry.all === true ? true : undefined;
      if (!state || (!room && !target && !all)) continue;
      out.push({ type, room, target, all, state });
    } else if (type === 'vacuum') {
      const command = ['start', 'return', 'pause', 'stop'].includes(entry.command) ? entry.command : null;
      if (command) out.push({ type, command });
    } else if (type === 'appliance') {
      const command = cleanStr(entry.command, 20);
      if (!target || !command || !allowedAppCmds.has(command)) continue;
      let value;
      if (typeof entry.value === 'number' && Number.isFinite(entry.value)) value = Math.round(entry.value);
      else {
        const s = cleanStr(entry.value, 24);
        if (s && FORBIDDEN_RE.test(s)) return { steps: [], forbidden: true };
        value = s;
      }
      out.push({ type, target, command, ...(value !== undefined ? { value } : {}) });
    } else if (type === 'notify') {
      const title = cleanStr(entry.title, 40) || '栖光提醒';
      const body = cleanStr(entry.body, 140);
      if (body) out.push({ type, title, body });
    } else if (type === 'delay') {
      const seconds = cleanNum(entry.seconds, 1, 3600);
      if (seconds !== undefined) out.push({ type, seconds });
    }
  }
  return { steps: out, forbidden: false };
}

function sanitizeRuleWindow(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const mode = ['always', 'night', 'custom'].includes(raw.mode) ? raw.mode : 'always';
  const after = cleanTimeHHMM(raw.after);
  const before = cleanTimeHHMM(raw.before);
  const validDays = new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
  const weekdays = Array.isArray(raw.weekdays)
    ? raw.weekdays.filter(d => typeof d === 'string' && validDays.has(d))
    : undefined;
  return {
    mode: mode === 'custom' && (!after || !before) ? 'always' : mode,
    ...(after ? { after } : {}),
    ...(before ? { before } : {}),
    ...(weekdays && weekdays.length ? { weekdays } : {})
  };
}

function sanitizeAiActions(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const vacCmds = new Set(['start', 'clean_rooms', 'pause', 'stop', 'return', 'locate', 'set_fan_speed', 'set_mode', 'set_water']);
  const appCmds = new Set([
    'on', 'off', 'temp', 'humidity', 'speed', 'mode', 'preset',
    'start', 'pause', 'stop', 'light_on', 'light_off',
    'purify_on', 'purify_off', 'night_on', 'night_off', 'boil', 'heat', 'cook'
  ]);
  const topics = new Set(['lights', 'presence', 'weather', 'energy', 'gas', 'climate', 'vacuum', 'plugs', 'switches', 'appliance']);

  for (const entry of raw) {
    if (out.length >= MAX_ACTIONS) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const type = cleanStr(entry.type, 24);
    if (!type) continue;

    const target = cleanStr(entry.target, 40);
    const room = cleanStr(entry.room, 24);
    if ((target && FORBIDDEN_RE.test(target)) || (room && FORBIDDEN_RE.test(room))) {
      return [{ type: 'clarify', message: '出于安全考虑，暂不支持通过语音控制门锁或安防报警。' }];
    }

    if (type === 'light_power') {
      const state = entry.state === 'on' || entry.state === 'off' ? entry.state : null;
      const all = entry.all === true ? true : undefined;
      if (state && (room || target || all)) out.push({ type, room, target, all, state });
    } else if (type === 'light_brightness') {
      const percent = cleanNum(entry.percent, 1, 100);
      const delta = ['up', 'down', 'max', 'min'].includes(entry.delta) ? entry.delta : undefined;
      const all = entry.all === true ? true : undefined;
      if ((percent !== undefined || delta) && (room || target || all)) out.push({ type, room, target, all, percent, delta });
    } else if (type === 'light_temp') {
      const mode = ['warm', 'cool', 'neutral', 'warmer', 'cooler'].includes(entry.mode) ? entry.mode : null;
      const all = entry.all === true ? true : undefined;
      if (mode && (room || target || all)) out.push({ type, room, target, all, mode });
    } else if (type === 'switch_power') {
      const state = entry.state === 'on' || entry.state === 'off' ? entry.state : null;
      const all = entry.all === true ? true : undefined;
      if (state && (room || all)) out.push({ type, room, all, state });
    } else if (type === 'plug_power') {
      const state = entry.state === 'on' || entry.state === 'off' ? entry.state : null;
      const all = entry.all === true ? true : undefined;
      if (state && (room || target || all)) out.push({ type, room, target, all, state });
    } else if (type === 'vacuum') {
      const command = cleanStr(entry.command, 20);
      if (!command || !vacCmds.has(command)) continue;
      const rooms = Array.isArray(entry.rooms)
        ? entry.rooms.map(r => cleanStr(r, 20)).filter(Boolean).slice(0, 8)
        : undefined;
      const passes = entry.passes === 2 ? 2 : entry.passes === 1 ? 1 : undefined;
      const value = cleanStr(entry.value, 24);
      out.push({ type, command, rooms: rooms && rooms.length ? rooms : undefined, passes, value });
    } else if (type === 'appliance') {
      const command = cleanStr(entry.command, 24);
      if (!target || !command || !appCmds.has(command)) continue;
      let value;
      if (typeof entry.value === 'number' && Number.isFinite(entry.value)) {
        value = Math.round(entry.value);
      } else {
        const strVal = cleanStr(entry.value, 32);
        if (strVal && FORBIDDEN_RE.test(strVal)) continue;
        value = strVal;
      }
      out.push({ type, target, command, value });
    } else if (type === 'scene') {
      const name = cleanStr(entry.name, 40);
      if (name && !FORBIDDEN_RE.test(name)) out.push({ type, name });
    } else if (type === 'create_scene') {
      const name = cleanStr(entry.name, 32);
      if (!name) continue;
      if (FORBIDDEN_RE.test(name)) {
        return [{ type: 'clarify', message: '出于安全考虑，自动化和场景不支持操作门锁或安防报警。' }];
      }
      const { steps, forbidden } = sanitizeRuleSteps(entry.steps || entry.actions);
      if (forbidden) {
        return [{ type: 'clarify', message: '出于安全考虑，自动化和场景不支持操作门锁或安防报警。' }];
      }
      if (steps.length) out.push({ type, name, steps });
    } else if (type === 'create_automation') {
      const name = cleanStr(entry.name, 32);
      if (!name) continue;
      if (FORBIDDEN_RE.test(name)) {
        return [{ type: 'clarify', message: '出于安全考虑，自动化和场景不支持操作门锁或安防报警。' }];
      }
      const rawTrigs = entry.triggers || (entry.trigger ? [entry.trigger] : undefined);
      const trig = sanitizeRuleTriggers(rawTrigs);
      const stp = sanitizeRuleSteps(entry.steps || entry.actions);
      if (trig.forbidden || stp.forbidden) {
        return [{ type: 'clarify', message: '出于安全考虑，自动化和场景不支持操作门锁或安防报警。' }];
      }
      const window = sanitizeRuleWindow(entry.window);
      if (trig.triggers.length && stp.steps.length) {
        out.push({ type, name, triggers: trig.triggers, ...(window ? { window } : {}), steps: stp.steps });
      }
    } else if (type === 'query') {
      const topic = cleanStr(entry.topic, 20);
      const day = ['today', 'tomorrow', 'day_after', 'week'].includes(entry.day) ? entry.day : undefined;
      if (topic && topics.has(topic)) out.push({ type, topic, target, room, day });
    } else if (type === 'clarify') {
      const message = cleanStr(entry.message, 120);
      if (message) out.push({ type, message });
    }
  }
  return out;
}

function extractJsonObject(content) {
  const trimmed = content.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const fenced = match ? match[1] : trimmed;
  try {
    const parsed = JSON.parse(fenced);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    const start = fenced.indexOf('{');
    const end = fenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(fenced.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function resolveAllowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (!origin) return null;
  const allowed = (env.ALLOWED_ORIGIN || DEFAULT_ORIGIN)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}

function makeHeaders(origin) {
  return {
    ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8'
  };
}

// ── Huawei Push Kit v3 (HarmonyOS NEXT, PS256 Service Account JWT) ──
let cachedHwJwt = null;

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodeJsonB64Url(obj) {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
}

function pemToDerBytes(pem) {
  const cleaned = String(pem || '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, '')
    .replace(/-----END [A-Z0-9 ]+-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(cleaned);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function readHwServiceAccount(env) {
  let parsed = null;
  if (env.HW_SERVICE_ACCOUNT_JSON && env.HW_SERVICE_ACCOUNT_JSON.trim()) {
    try {
      parsed = JSON.parse(env.HW_SERVICE_ACCOUNT_JSON);
    } catch {
      parsed = null;
    }
  }
  const projectId = cleanStr((parsed && parsed.project_id) || env.HW_PROJECT_ID, 64);
  const keyId = cleanStr((parsed && parsed.key_id) || env.HW_KEY_ID, 128);
  const subAccount = cleanStr((parsed && parsed.sub_account) || env.HW_SUB_ACCOUNT, 128);
  const privateKey = String((parsed && parsed.private_key) || env.HW_PRIVATE_KEY || '').trim();
  const tokenUri = cleanStr((parsed && parsed.token_uri) || env.HW_TOKEN_URI, 200) || DEFAULT_HW_TOKEN_URI;
  if (!projectId || !keyId || !subAccount || !privateKey) return null;
  return { projectId, keyId, subAccount, privateKey, tokenUri };
}

function parsePushTokens(raw) {
  if (Array.isArray(raw)) {
    return raw.map(t => cleanStr(t, 256)).filter(Boolean).slice(0, 20);
  }
  if (typeof raw === 'string') {
    return raw.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean).slice(0, 20);
  }
  return [];
}

function cleanTargetUrl(raw) {
  const s = cleanStr(raw, 240);
  if (s && s.startsWith(DEFAULT_TARGET_URL)) return s;
  return DEFAULT_TARGET_URL;
}

async function getHwPushJwt(creds) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedHwJwt && cachedHwJwt.keyId === creds.keyId && cachedHwJwt.exp - now > 300) {
    return cachedHwJwt.token;
  }
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToDerBytes(creds.privateKey),
    { name: 'RSA-PSS', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const headerB64 = encodeJsonB64Url({ alg: 'PS256', typ: 'JWT', kid: creds.keyId });
  const payloadB64 = encodeJsonB64Url({
    iss: creds.subAccount,
    aud: creds.tokenUri,
    iat: now,
    exp: now + 3600
  });
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBuf = await crypto.subtle.sign(
    { name: 'RSA-PSS', saltLength: 32 },
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  const token = `${signingInput}.${toBase64Url(new Uint8Array(sigBuf))}`;
  cachedHwJwt = { keyId: creds.keyId, token, exp: now + 3600 };
  return token;
}

async function sendHuaweiPushOnce(creds, jwt, payload) {
  const endpoint = `https://push-api.cloud.huawei.com/v3/${encodeURIComponent(creds.projectId)}/messages:send`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Authorization: `Bearer ${jwt}`,
      'push-type': '0'
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000)
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, ok: res.ok && body && body.code === '80000000', body };
}

async function handlePushRequest(request, env) {
  const jsonHeaders = {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8'
  };
  const secret = (env.PUSH_SECRET || '').trim();
  const creds = readHwServiceAccount(env);
  const defaultTokens = parsePushTokens(env.HW_PUSH_TOKENS);
  const defaultTestMode = String(env.HW_PUSH_TEST_MODE ?? 'true').trim().toLowerCase() !== 'false';
  const defaultCategory = cleanStr(env.HW_PUSH_CATEGORY, 32) || DEFAULT_PUSH_CATEGORY;

  if (request.method === 'GET') {
    return new Response(JSON.stringify({
      ok: true,
      service: 'qiguang-push',
      configured: Boolean(secret && creds && defaultTokens.length),
      hasSecret: Boolean(secret),
      hasServiceAccount: Boolean(creds),
      tokenCount: defaultTokens.length,
      testMode: defaultTestMode,
      category: defaultCategory
    }), { status: 200, headers: jsonHeaders });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, reason: 'method_not_allowed' }), { status: 405, headers: jsonHeaders });
  }

  if (!secret || !creds) {
    return new Response(JSON.stringify({ ok: false, reason: 'push_not_configured' }), { status: 503, headers: jsonHeaders });
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerSecret = (request.headers.get('X-Push-Secret') || '').trim();
  const provided = bearer || headerSecret;
  if (!provided || !timingSafeEqual(provided, secret)) {
    return new Response(JSON.stringify({ ok: false, reason: 'unauthorized' }), { status: 401, headers: jsonHeaders });
  }

  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return new Response(JSON.stringify({ ok: false, reason: 'payload_too_large' }), { status: 413, headers: jsonHeaders });
    }
    const req = raw.trim() ? JSON.parse(raw) : {};
    const title = cleanStr(req.title, 40) || '栖光提醒';
    const body = cleanStr(req.body || req.message, 180) || title;
    const targetUrl = cleanTargetUrl(req.targetUrl || req.target_url);
    const tokens = parsePushTokens(req.tokens).length ? parsePushTokens(req.tokens) : defaultTokens;
    if (!tokens.length) {
      return new Response(JSON.stringify({ ok: false, reason: 'missing_push_tokens' }), { status: 400, headers: jsonHeaders });
    }
    const testMessage = typeof req.testMessage === 'boolean' ? req.testMessage : defaultTestMode;
    let category = cleanStr(req.category, 32) || defaultCategory;

    const buildBody = (cat) => ({
      pushOptions: {
        ...(testMessage ? { testMessage: true } : {}),
        ttl: 86400
      },
      target: { token: tokens },
      payload: {
        notification: {
          category: cat,
          title,
          body,
          foregroundShow: true,
          clickAction: {
            actionType: 1,
            action: 'action.suishoukai.open_url',
            data: { targetUrl }
          }
        }
      }
    });

    const jwt = await getHwPushJwt(creds);
    let result = await sendHuaweiPushOnce(creds, jwt, buildBody(category));

    const code = result.body && result.body.code ? String(result.body.code) : '';
    if (result.status === 401 || code === '80200001' || code === '80200003') {
      cachedHwJwt = null;
    }

    // If self-classification category isn't approved yet, auto-fallback once to MARKETING
    if (!result.ok && category !== 'MARKETING' && code !== '80300007' && code !== '80200001' && code !== '80200003') {
      const retry = await sendHuaweiPushOnce(creds, jwt, buildBody('MARKETING'));
      if (retry.ok) {
        result = retry;
        category = 'MARKETING';
      }
    }

    return new Response(JSON.stringify({
      ok: result.ok,
      httpStatus: result.status,
      code: result.body && result.body.code,
      msg: result.body && result.body.msg,
      requestId: result.body && result.body.requestId,
      category,
      testMessage
    }), { status: result.ok ? 200 : 502, headers: jsonHeaders });
  } catch (err) {
    return new Response(JSON.stringify({
      ok: false,
      reason: 'push_failed',
      detail: err instanceof Error ? err.message.slice(0, 160) : 'unknown'
    }), { status: 500, headers: jsonHeaders });
  }
}

function resolveTtsVoice(requested, model, envDefault) {
  if (typeof requested === 'string') {
    const key = requested.trim().toLowerCase();
    if (ALLOWED_TTS_VOICES.has(key)) return `${model}:${key}`;
  }
  const configured = (envDefault || '').trim();
  if (configured) return configured.includes(':') ? configured : `${model}:${configured}`;
  return `${model}:${DEFAULT_TTS_VOICE}`;
}

async function handleTtsRequest(request, env) {
  const allowedOrigin = resolveAllowedOrigin(request, env);
  const headers = makeHeaders(allowedOrigin);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: allowedOrigin ? 204 : 403, headers });
  }

  const apiKey = (env.TTS_API_KEY || '').trim();
  const model = (env.TTS_MODEL || DEFAULT_TTS_MODEL).trim();
  const defaultVoice = (env.TTS_VOICE || DEFAULT_TTS_VOICE).trim();

  if (request.method === 'GET') {
    return new Response(JSON.stringify({
      ok: true,
      service: 'qiguang-tts',
      configured: Boolean(apiKey),
      model,
      defaultVoice
    }), { status: 200, headers });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'method_not_allowed' }), { status: 405, headers });
  }

  if (!allowedOrigin) {
    return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'forbidden_origin' }), { status: 403, headers });
  }

  if (!apiKey) {
    return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'missing_tts_api_key' }), { status: 200, headers });
  }

  try {
    const req = await voiceGuard(request, env, 'tts', headers);
    if (req instanceof Response) return req;
    const text = cleanStr(req && req.text, 200);
    if (!text) {
      return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'empty_text' }), { status: 400, headers });
    }
    const voice = resolveTtsVoice(req && req.voice, model, env.TTS_VOICE);
    const rawSpeed = typeof req.speed === 'number' ? req.speed : 1.04;
    const speed = Number.isFinite(rawSpeed) ? Math.min(1.5, Math.max(0.7, rawSpeed)) : 1.04;
    const baseUrl = (env.TTS_BASE_URL || DEFAULT_TTS_BASE_URL).trim().replace(/\/+$/, '');

    const upstream = await fetch(`${baseUrl}/audio/speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        input: text,
        voice,
        response_format: 'mp3',
        sample_rate: 32000,
        speed,
        gain: 0
      }),
      signal: AbortSignal.timeout(8000)
    });

    if (!upstream.ok) {
      return new Response(JSON.stringify({ ok: false, fallback: true, reason: `upstream_http_${upstream.status}` }), { status: 200, headers });
    }

    const audio = await upstream.arrayBuffer();
    if (!audio.byteLength) {
      return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'empty_audio' }), { status: 200, headers });
    }

    const audioHeaders = {
      'Content-Type': upstream.headers.get('content-type') || 'audio/mpeg',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': allowedOrigin,
      'Vary': 'Origin'
    };
    return new Response(audio, { status: 200, headers: audioHeaders });
  } catch {
    return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'request_failed' }), { status: 200, headers });
  }
}

// Dashboard embeds this block verbatim. Checked by tests/voice-security.mjs.
const recentTickets = new Map()
const budgets = new Map()
function takeVoiceSlot(key, max, now) {
  const start = Math.floor(now / 60)
  if (budgets.size >= 2048) {
    for (const [name, row] of budgets) if (row.start !== start) budgets.delete(name)
    if (budgets.size >= 2048 && !budgets.has(key)) return false
  }
  let row = budgets.get(key)
  if (!row || row.start !== start) budgets.set(key, row = {start, count: 0})
  return ++row.count <= max
}

function decodeVoicePart(s) {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
}

async function voiceGuard(request, env, scope, headers) {
  const deny = status => new Response(null, {status, headers})
  const now = Math.floor(Date.now() / 1000)
  const ip = request.headers.get('CF-Connecting-IP') || 'local'
  if (!takeVoiceSlot('ip:' + ip, 60, now)) return deny(429)
  if (!env.VOICE_PUBLIC_KEY) return deny(503)
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) return deny(415)
  const limit = scope === 'tts' ? 4096 : 32768
  if (Number(request.headers.get('content-length')) > limit) return deny(413)
  try {
    const reader = request.body.getReader()
    const buffer = new Uint8Array(limit)
    let size = 0
    for (;;) {
      const {done, value} = await reader.read()
      if (done) break
      if (size + value.length > limit) {
        void reader.cancel()
        return deny(413)
      }
      buffer.set(value, size)
      size += value.length
    }
    const decoder = new TextDecoder()
    const body = JSON.parse(decoder.decode(buffer.subarray(0, size)))
    const token = body?.voiceTicket
    if (typeof token !== 'string' || token.length > 768 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return deny(401)
    const [h, p, sig] = token.split('.')
    const json = part => JSON.parse(decoder.decode(decodeVoicePart(part)))
    if (json(h).alg !== 'ES256') return deny(401)
    const key = await crypto.subtle.importKey('spki', decodeVoicePart(env.VOICE_PUBLIC_KEY.trim()),
      {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify'])
    if (!await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, key, decodeVoicePart(sig),
      new TextEncoder().encode(h + '.' + p))) return deny(401)
    const c = json(p)
    if (c.iss !== 'qiguang-ha' || c.aud !== 'qiguang-voice' || c.scope !== scope ||
        !Number.isSafeInteger(c.iat) || !Number.isSafeInteger(c.exp) || c.iat > now + 5 ||
        c.exp <= now || c.exp <= c.iat || c.exp - c.iat > 45 || typeof c.jti !== 'string' || !c.jti) return deny(401)
    for (const [id, expiry] of recentTickets) if (expiry <= now) recentTickets.delete(id)
    if (recentTickets.has(c.jti)) return deny(401)
    if (!takeVoiceSlot(scope, scope === 'tts' ? 30 : 15, now)) return deny(429)
    recentTickets.set(c.jti, c.exp)
    if (env.VOICE_LIMIT && !(await env.VOICE_LIMIT.limit({key: scope})).success) return deny(429)
    delete body.voiceTicket
    return body
  } catch {
    return deny(401)
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // 独立粘贴部署，策略与 src/featurePolicy.ts 一致。只信任 Worker 环境。
    const personal = env.QIGUANG_EDITION === 'personal';
    const grants = new Set(env.QIGUANG_EDITION === 'commercial'
      ? String(env.QIGUANG_GRANTS || '').split(',').map(v => v.trim()) : []);
    const canPush = personal || grants.has('phonePush');
    const canAI = personal || grants.has('cloudAI');
    const pushRoute = url.pathname === '/push' || url.pathname === '/push/';
    if (!(pushRoute ? canPush : canAI)) return new Response(null, {status: 403});
    if (pushRoute) {
      return handlePushRequest(request, env);
    }
    if (url.pathname === '/tts' || url.pathname === '/tts/') {
      return handleTtsRequest(request, env);
    }

    const allowedOrigin = resolveAllowedOrigin(request, env);
    const headers = makeHeaders(allowedOrigin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: allowedOrigin ? 204 : 403, headers });
    }

    if (request.method === 'GET') {
      const pushConfigured = canPush && Boolean(
        (env.PUSH_SECRET || '').trim() &&
        readHwServiceAccount(env) &&
        parsePushTokens(env.HW_PUSH_TOKENS).length
      );
      return new Response(JSON.stringify({
        ok: true,
        service: 'qiguang-ai-intent',
        configured: Boolean(env.LLM_API_KEY && env.LLM_API_KEY.trim()),
        ttsConfigured: Boolean(env.TTS_API_KEY && env.TTS_API_KEY.trim()),
        pushConfigured,
        model: (env.LLM_MODEL && env.LLM_MODEL.trim()) || DEFAULT_LLM_MODEL
      }), { status: 200, headers });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'method_not_allowed' }), { status: 405, headers });
    }

    if (!allowedOrigin) {
      return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'forbidden_origin' }), { status: 403, headers });
    }

    const apiKey = (env.LLM_API_KEY || '').trim();
    if (!apiKey) {
      return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'missing_api_key' }), { status: 200, headers });
    }

    try {
      const req = await voiceGuard(request, env, 'intent', headers);
      if (req instanceof Response) return req;
      const query = cleanQuery(req && req.query, 200);
      if (!query) {
        return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'empty_query' }), { status: 200, headers });
      }
      const model = (env.LLM_MODEL || DEFAULT_LLM_MODEL).trim();
      if (FORBIDDEN_RE.test(query)) {
        return new Response(JSON.stringify({
          ok: true,
          model,
          actions: [{ type: 'clarify', message: '出于安全考虑，暂不支持通过语音控制门锁或安防报警。' }]
        }), { status: 200, headers });
      }

      const baseUrl = (env.LLM_BASE_URL || DEFAULT_LLM_BASE_URL).trim().replace(/\/+$/, '');
      const userPayload = {
        query,
        ...(req.prevContext ? { prevContext: req.prevContext } : {}),
        catalog: req.catalog || {}
      };

      const upstream = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          thinking: { type: 'disabled' },
          temperature: 0.1,
          response_format: { type: 'json_object' },
          max_tokens: 512,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: JSON.stringify(userPayload) }
          ]
        }),
        signal: AbortSignal.timeout(8000)
      });

      if (!upstream.ok) {
        return new Response(JSON.stringify({ ok: false, fallback: true, reason: `upstream_http_${upstream.status}` }), { status: 200, headers });
      }

      const data = await upstream.json();
      const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      const parsed = typeof content === 'string' ? extractJsonObject(content) : null;
      const rawActions = parsed ? (Array.isArray(parsed.actions) ? parsed.actions : parsed.type ? [parsed] : []) : [];
      const actions = sanitizeAiActions(rawActions);
      if (!actions.length) {
        return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'no_valid_actions' }), { status: 200, headers });
      }

      return new Response(JSON.stringify({ ok: true, actions, model }), { status: 200, headers });
    } catch {
      return new Response(JSON.stringify({ ok: false, fallback: true, reason: 'request_failed' }), { status: 200, headers });
    }
  }
};
