# 栖光 AI 语音意图解析代理（Cloudflare Worker）

将智谱 GLM-4.7-Flash API Key 严格保存在 Cloudflare 服务端 Secret 中，不进入 GitHub Pages 静态前端代码。

## 部署权限

更新自用 Worker 前先设置运行时变量 `QIGUANG_EDITION=personal`。缺少该变量时，两个 Worker 入口都拒绝服务。商用部署使用独立 Worker，设为 `commercial`，默认关闭。授权说明见 [OPS.md](../OPS.md#功能权限)。

## 部署步骤

1. 在 `worker/` 目录下配置服务端密钥（不会写入仓库）：
   ```bash
   npx wrangler secret put LLM_API_KEY
   ```
2. 部署 Worker：
   ```bash
   npx wrangler deploy
   ```
3. 将部署得到的 `https://qiguang-ai-intent.<你的子域>.workers.dev`（或自定义域名）填入 GitHub 仓库变量 `VITE_AI_URL`，重新推送到 `master` 触发 GitHub Pages 构建即可。

## 本地开发调试

在项目根目录的 `.env.local`（已被 `.gitignore` 忽略）中配置：

```dotenv
LLM_API_KEY=你的智谱APIKey
LLM_BASE_URL=https://open.bigmodel.cn/api/paas/v4
LLM_MODEL=glm-4.7-flash
```

运行 `pnpm dev` 时，本地开发服务自动挂载 `POST /__smart_home/ai-intent` 代理，无需部署 Worker 即可本机联调。未配置 `LLM_API_KEY` 时自动静默回退至本地规则。

## 云语音鉴权

先启用中枢签发服务，确认管理员能取到短时票据，再更新网页，最后切换 Worker。两个入口均需配置 VOICE_PUBLIC_KEY，值为中枢独立 P-256 验签公钥的 SPKI DER 标准 Base64。禁止上传签名私钥、HA 登录令牌或复用推送密钥。缺少公钥时语音请求返回 503。个人版保留 QIGUANG_EDITION=personal。旧页面需要刷新。

语音票据分 intent 和 tts，有效期 45 秒。每个 Worker 实例每分钟按来源 IP 限 60 次，另对意图和播报分别限 15、30 次。实例内拒绝重复票据，跨实例不共享记录。可选绑定 VOICE_LIMIT 增加边缘限流。更新 voiceGuard.js 后同步独立部署脚本，运行 node tests/voice-security.mjs。不要记录请求体。生产站点使用 https://home.otblab.cc 独立来源。核对 ALLOWED_ORIGIN 覆盖值，移除旧 Pages 来源。禁止把旧域名下的登录令牌传至新站。
