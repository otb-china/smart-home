# 栖光（Qīguāng）简明运维备忘

> 本文档只记录**架构总览、服务入口、密钥存放位置与高频维护步骤**，**绝不写入任何密钥、密码、Token 或账号明文**。

---

## 功能权限

部署版本由 `QIGUANG_EDITION` 决定，浏览器没有切换开关。规则见 `src/featurePolicy.ts`。本地开发和原仓库的自用 Pages 默认 `personal`。其他仓库的 Pages 和未指定版本的生产构建默认 `commercial`。商业交付请显式设置版本，并单独配置客户中枢地址。

| 配置 | 自用 personal | 商用 commercial |
| --- | --- | --- |
| 水费、电费、燃气、拓竹 | 开放 | 关闭，不能用授权列表开启 |
| 云端意图分析、云端合成语音 | 开放 | 默认关闭，可授权 cloudAI |
| 手机推送 | 开放 | 默认关闭，可授权 phonePush |
| 设备控制、普通联动、本地语音规则和页面计时 | 开放 | 开放 |

- 在 Pages 仓库变量和独立 Worker 环境分别配置版本。商用 `QIGUANG_GRANTS` 默认留空，可按部署填写 `cloudAI`、`phonePush` 或以英文逗号分隔。勿将授权或服务密钥放进浏览器存储。自用 Worker 更新前必须设置 `QIGUANG_EDITION=personal`，缺省或未知版本一律拒绝。单独部署的 Dashboard 脚本支持 AI、TTS 和推送，Wrangler 入口只支持意图分析。
- 默认商用 HA 配套包在私有仓库根目录用 `python3 ha/commercial_package.py /tmp/qiguang-commercial.zip` 生成。仅含人在感应复核和米家通道探测，按需安装，YAML 片段合并到现有配置。勿分发源码树、个人 HA 镜像、配置备份或自用 Worker。独立部署手机推送还需配置客户自己的 HA rest_command、Worker 和接收端。账单和设备异常共用的 qiguang_energy 组件不随商用包分发，商用不开放它的主动预警和洗衣机历史，保留设备实时状态与本地预警阈值。
- 这是按部署划分的功能范围。客户端先读取 HA 注册表，再按允许的实体订阅状态。HA 仍独立执行原有自动化，切换版本不会卸载插件或停止后台任务。商用使用隔离的 HA 与 Worker，迁移旧环境前复核已有脚本、模板、自动化和推送凭据。前端筛选不限制有 HA 权限的人直接访问 HA。面向多客户共享服务前还需独立的服务端身份验证和逐户授权。
- 离线检查 `node tests/permissions.cjs` 和 `node tests/voice-dialogue.cjs`。部署后核对商用首页、智能、语音、重连及 Worker 拒绝响应，自用环境复核水电燃与推送。

## 一、全局一眼看懂

```text
手机「随手开」(HarmonyOS NEXT) / 电脑浏览器
   ├── 前端页面 ──▶ GitHub Pages (https://home.otblab.cc/)
   ├── 语音 AI  ──▶ Cloudflare Worker (https://ai.otblab.cc/) ──▶ 智谱 GLM-4.7-Flash
   ├── 拟人播报 ──▶ Cloudflare Worker (https://ai.otblab.cc/tts) ──▶ 硅基流动 CosyVoice2-0.5B
   └── 设备控制 ──▶ Cloudflare Tunnel (https://ha.otblab.cc)
                        └──▶ 家里 Home Assistant OS (UTM 虚拟机 / 未来常开小主机)
                               ├── 米家 (直连小米中枢网关) / 海尔 / 科沃斯 / 蒙电e家 / 和风天气
                               └── 自动化触发提醒 (rest_command.qiguang_push)
                                     └──▶ Cloudflare Worker (https://ai.otblab.cc/push)
                                            └──▶ 华为 Push Kit v3 ──▶ 手机「随手开」原生通知
```

### 平时到底需要管哪些平台？

| 平台 | 作用 | 平时维护频率 |
| --- | --- | --- |
| **阿里云** | 域名 `otblab.cc` 注册商（DNS 已托管给 Cloudflare） | **一年续一次费**，其余时间不用打开 |
| **Cloudflare** | DNS + Tunnel（`ha.otblab.cc`）+ Worker（`ai.otblab.cc`） | **基本不动**（换手机改 Push Token 或升级 Worker 时才进） |
| **GitHub** | 栖光源码仓库 + Actions 自动构建发布到 Pages | **改代码后 `git push` 自动上线** |
| **华为 AGC** | 「随手开」包名 `com.hzq.harmonytoolbox` 的 Push Kit 与调试签名 | **半年一次**（调试签名到期续签） |
| **Home Assistant** | 设备接入、自动化与状态中枢 | 日常只在栖光操作，新增品牌/集成时进 HA 后台 |

---

## 二、各服务详情与密钥存放位置

### 1. 前端（GitHub Pages）
- 仓库：`otb-china/smart-home`（`master` 分支）
- 线上地址：`https://home.otblab.cc/`
- 自动部署：`.github/workflows/deploy-pages.yml`（推送 `master` 后约 1 分钟自动上线；**禁止本地运行 `pnpm build`**）
- 仓库变量（GitHub `Settings → Secrets and variables → Actions → Variables`）：
  - `VITE_HA_URL`：默认 `https://ha.otblab.cc`
  - `VITE_AI_URL`：`https://ai.otblab.cc`
  - `VITE_HA_LAN_URL`：留空（未来配置可信局域网 HTTPS 反代后再填）
- 本地开发：`pnpm dev`（`http://127.0.0.1:5186/`，默认直连 `http://homeassistant.local:8123`；AI 意图读取本地 `.env.local`，已加入 `.gitignore`）

### 2. Cloudflare Worker（`qiguang-ai-intent`）
- 域名：`https://ai.otblab.cc`
- 源码模板：`worker/cloudflare-dashboard-worker.js`（唯一入口，按 [Worker 发布步骤](worker/README.md) 校验、上传并切换版本）
- 端点与自检（浏览器直接打开即可看健康状态，不暴露密钥）：
  - `GET https://ai.otblab.cc`：检查 `configured`（AI）、`ttsConfigured`（拟人播报）与 `pushConfigured`（推送）
  - `GET https://ai.otblab.cc/tts`：检查拟人语音合成配置状态与默认音色
  - `GET https://ai.otblab.cc/push`：检查 `configured`、`hasSecret`、`hasServiceAccount`、`tokenCount`、`testMode`
  - `POST /`：AI 语音意图与自动化草稿解析（校验 `Origin`）
  - `POST /tts`：硅基流动 `CosyVoice2-0.5B` 拟人语音合成代理（校验 `Origin`，未配密钥或异常时前端自动降级回系统语音）
  - `POST /push`：华为 Push Kit v3 通知转发（校验 `Authorization: Bearer <PUSH_SECRET>`）
- 加密变量（Cloudflare `设置 → 运行时变量和密钥`，全部选 **密钥 / Secret**）：
  - `LLM_API_KEY`：智谱 API Key
  - `TTS_API_KEY`：硅基流动（SiliconFlow）API Key（本地开发放 `.env.local` 的 `TTS_API_KEY`，不提交 Git）
  - `PUSH_SECRET`：HA 调 Worker `/push` 的共享随机密钥
  - `HW_SERVICE_ACCOUNT_JSON`：华为 AGC 服务账号密钥 `.json` 文件全文
  - `HW_PUSH_TOKENS`：「随手开」真机 Push Token（多台手机用英文逗号 `,` 分隔）
- 可选普通变量：
  - `HW_PUSH_TEST_MODE`：默认 `true`（未上架测试消息 1000 条/天）；正式上架后改为 `false`
  - `HW_PUSH_CATEGORY`：默认 `DEVICE_REMINDER`（未获自分类权益时自动降级 `MARKETING`）

### 3. Home Assistant OS（家庭中枢）

HA 组件、维护脚本、配置模板、离线测试与部署回退记录统一放在同级私有仓库 qiguang-private，详见该仓库 OPS.md。网页独立部署无需私有仓库。仅本机开发页的米家通道探测回退功能按需读取同级仓库的脚本，缺失或内容校验不通过时返回未知。更新探测脚本后需先审查，再同步 miotLink.ts 中的 SHA-256。

- 局域网地址：`http://homeassistant.local:8123`
- 远程地址：`https://ha.otblab.cc`（经 Cloudflare Tunnel，仅转发 `8123`，不暴露 `22`）
- 已接入核心集成：`Xiaomi Home`（直连小米中枢网关）、`Haier`、`Ecovacs`、`IMPC Energy`（蒙电e家双电表）、`QWeather Pro`（和风天气 Pro，JWT 私钥由 HA 内部托管）
- HA `/config/` 自定义文件（模板都在私有仓库的 `ha/` 目录）：
  - `/config/configuration.yaml`：包含 `automation/script/scene` 引入、`command_line`（米家链路检测）与 `rest_command: !include rest_command.yaml`
  - `/config/.storage/http`（HA 2026.12 UI 管理，位于「设置 → 系统 → 网络」）：`cors_allowed_origins` 已放行 `https://home.otblab.cc`、`http://127.0.0.1:5186`、`http://localhost:5186`（允许网页直接创建/编辑/删除自动化与场景）
  - `/config/qiguang_miot.py`：米家通道探测脚本（模板 `ha/qiguang_miot.py`）
  - `/config/rest_command.yaml`：手机推送服务 `rest_command.qiguang_push`（模板 `ha/rest_command.yaml`）
  - `/config/secrets.yaml`（权限 `600`）：存放 `qiguang_push_url` 与 `qiguang_push_bearer`
- 临时运维插件 `Terminal & SSH`：
  - 已配置本机公钥免密登录、关闭密码登录、关闭「开机启动」、端口 `22/tcp -> 22`；
  - **平时保持「已停止」**，需要远程改 HA 配置时才手动点启动，改完立即停止。

### 4. 纯血鸿蒙「随手开」
- 包名：`com.hzq.harmonytoolbox`
- 推送点击约定：`clickAction.action = "action.suishoukai.open_url"`，`data.targetUrl = "https://home.otblab.cc/"`
- 强提醒设置：在手机 **「设置 → 通知和状态栏 → 随手开」** 开启横幅、锁屏、响铃与振动。

### 5. 本机私密文件（切勿提交到 Git）
- `~/密钥/栖光/push_secret.txt`（权限 `600`，保存 `PUSH_SECRET` 及 HA `secrets.yaml` 两行片段）
- 华为 AGC 下载的服务账号 `.json` 文件（仅本机备份 + 粘贴进 Cloudflare Secret）
- 仓库根目录 `.env.local`（本地开发 AI 联调用，已忽略）

---

## 三、高频维护速查

### 发布栖光前端更新
```bash
npx vue-tsc --noEmit -p tsconfig.app.json
git push origin master
```
推送后等待 GitHub Actions（约 1 分钟）完成，手机端刷新页面即可。

### 换手机 / 重装「随手开」/ 新增家人手机收提醒
1. 在新手机的「随手开」中复制新的 **Push Token**；
2. 打开 Cloudflare `qiguang-ai-intent → 设置 → 运行时变量和密钥 → 编辑 HW_PUSH_TOKENS`（多台设备用英文逗号拼接）→ 保存部署；
3. 访问 `https://ai.otblab.cc/push` 确认 `tokenCount` 正确；
4. 在栖光 **「我的 → 智能场景与自动化」** 打开任意一条提醒规则点 **「立即试运行」**（或在 HA 开发者工具调用 `rest_command.qiguang_push`）验收。

### 调试签名到期（约半年）
- 用 DevEco Studio 重新安装一次「随手开」；若安装后 Push Token 变化，按上面 4 步更新 `HW_PUSH_TOKENS` 即可，其他任何配置无需修改。

### 推送收不到时的 3 步排查
1. 浏览器打开 `https://ai.otblab.cc/push`，确认 `"configured": true` 且 `tokenCount >= 1`；
2. 确认家里 Mac / UTM 虚拟机处于开机且未休眠状态（HA 在线）；
3. 在栖光打开任意一条提醒规则点 **「立即试运行」**（或在 HA 开发者工具调用 `rest_command.qiguang_push`）：
   - 若提示未配置 `rest_command.qiguang_push`：检查 HA `/config/configuration.yaml` 与 `secrets.yaml`；
   - 若提示发送成功但手机未弹：检查手机通知权限或重新复制最新 Push Token。

### 未来迁移到 24 小时常开主机（迷你主机 / Mac mini / NAS）
1. 在当前 HA **「设置 → 系统 → 备份」** 创建并下载完整备份（`.tar`）；
2. 保留旧虚拟机和备份，确认能取得恢复所需的密钥。停止旧 Mac 上的 UTM 虚拟机，再在新主机上恢复备份，避免两套中枢同时执行自动化。
3. 在新主机核对设备、实体、自动化、推送、米家网关、天气和电表集成，按需更新 Cloudflare Tunnel 指向。迁移后进入「我的」，连续点击底部版本号 5 次打开开发者工具，核对实际设备绑定和最近执行记录。
4. 如需回退，先停止新主机上的 HA，再启动旧虚拟机并恢复原隧道指向。

### 人在灯光规则的恢复检查

- 旧规则不批量改写。在「我的 → 智能」打开需要升级的单传感器灯光规则，核对房间、灯光、时段和持续时间后保存。已停用的规则不参与后台补检查。
- 新版规则随 HA 运行。无人补关在原持续时间之后额外留出 30 秒，再按两分钟周期检查仍亮的灯。HA 能识别的手动操作受 5 分钟保护。物理按键或其他应用的操作未必带有用户标记。
- 判断只依据当前状态，断线或重启期间缺失的持续时间不推算。不会重放错过的定时任务、通知或家电动作。主机休眠或停机期间 HA 无法执行。
- 进入「我的」后自动只读检查启用中的栖光规则。「智能」显示异常规则数，打开后可在对应规则下查看原因。开发者工具保留手动复查和控制耗时，设备结构导出仅本机开发环境可见。控制耗时取当前页面最近 50 次设备服务调用。中枢回报表示实体状态变化，不能测量灯具实际通电时间。


## 独立域名与回退

home.otblab.cc 使用仅 DNS 的 CNAME 指向 otb-china.github.io，由 GitHub Pages 负责证书，启用强制 HTTPS。切换时检查新站 HTTPS 和旧站跳转，HA 与语音 Worker 只允许生产新来源和必要的本机调试来源。随手开中的自定义网页收藏可改为新网址，保留原地址时依赖 Pages 跳转。登录状态不会跨域迁移，旧站授权应在 HA 个人资料中按客户端撤销，避免影响其他应用。

回退时先准备旧来源的允许列表，移除自定义域名前删除对应 DNS 别名，避免悬空解析。恢复旧网址、推送目标和授权配置，确认可登录后移除不再使用的来源。
