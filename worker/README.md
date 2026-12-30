# 栖光云语音和手机推送（Cloudflare Worker）

将智谱 GLM-4.7-Flash API Key 严格保存在 Cloudflare 服务端 Secret 中，不进入 GitHub Pages 静态前端代码。

## 部署权限

更新自用 Worker 前先设置运行时变量 `QIGUANG_EDITION=personal`。缺少该变量时，所有接口均拒绝服务。商用部署使用独立 Worker，设为 `commercial`，默认关闭。授权说明见 [OPS.md](../OPS.md#功能权限)。

## 自用环境发布

控制台与 Wrangler 统一使用 `cloudflare-dashboard-worker.js`，同时提供意图解析、播报和推送。网页发布不更新 Worker。仅对已有的 qiguang-ai-intent 服务执行以下步骤，保留控制台的密钥、运行时变量及路由。不要将个人版授权写入通用配置。

1. 从项目根目录执行预检。首次运行或授权过期时在 worker 目录执行 `npx wrangler@4.177.0 login --use-keyring --scopes account:read user:read workers_scripts:write`，在浏览器确认目标账号。
2. 分阶段发布。先记录运行版本，上传后比较绑定名称、权限版本、允许来源和兼容日期。缺少密钥或有其他部署时停止切换。

```sh
set -e
node --check worker/cloudflare-dashboard-worker.js
node tests/security.mjs
cd worker
npx wrangler@4.177.0 deployments status
npx wrangler@4.177.0 versions upload --no-bundle --keep-vars
```

3. 在 Cloudflare 控制台核对候选版本。用实际版本号替换下方占位符。线上检查使用空请求，既不发送通知也不调用模型。

```sh
npx wrangler@4.177.0 versions deploy '<候选版本号>@100%'
npx wrangler@4.177.0 deployments status
cd ..
node tests/worker-live.mjs
```

4. 在随手开打开 https://home.otblab.cc/ 并登录，检查云端复合语句解析、拟人播报及测试通知的点击落点。异常时在 worker 目录使用相同 deploy 命令指定上一个正常版本，复核来源。跨域迁移前的版本可能仅允许旧站，回退前先评估影响。不要分享登录链接、绑定值和票据。

## 本地开发调试

在项目根目录的 `.env.local`（已被 `.gitignore` 忽略）中配置：

```dotenv
LLM_API_KEY=你的智谱APIKey
LLM_BASE_URL=https://open.bigmodel.cn/api/paas/v4
LLM_MODEL=glm-4.7-flash
```

运行 `pnpm dev` 时，本地开发服务自动挂载 `POST /__smart_home/ai-intent` 代理，无需部署 Worker 即可本机联调。未配置 `LLM_API_KEY` 时自动静默回退至本地规则。

## 云语音鉴权

先启用中枢签发服务，确认管理员能取到短时票据，再更新网页，最后切换 Worker。Worker 需配置 VOICE_PUBLIC_KEY，值为中枢独立 P-256 验签公钥的 SPKI DER 标准 Base64。禁止上传签名私钥、HA 登录令牌或复用推送密钥。缺少公钥时语音请求返回 503。个人版保留 QIGUANG_EDITION=personal。旧页面需要刷新。

个人中枢按最近 60 秒限制签发意图 15 张、播报 30 张，重启计数重置。推送仅使用服务器端接收列表、类别与测试模式，每实例每分钟最多 30 次。公开 GET 只表示服务存活。

语音票据分 intent 和 tts，有效期 45 秒。每个 Worker 实例每分钟按来源 IP 限 60 次，另对意图和播报分别限 15、30 次。实例内拒绝重复票据，跨实例不共享记录。可选绑定 VOICE_LIMIT 增加边缘限流。更新 voiceGuard.js 后同步独立部署脚本，运行 node tests/voice-security.mjs。不要记录请求体。生产站点使用 https://home.otblab.cc 独立来源。核对 ALLOWED_ORIGIN 覆盖值，移除旧 Pages 来源。禁止把旧域名下的登录令牌传至新站。
