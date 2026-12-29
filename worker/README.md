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
