# 栖光（Qīguāng）简明运维备忘

> 本文档只记录**架构总览、服务入口、密钥存放位置与高频维护步骤**，**绝不写入任何密钥、密码、Token 或账号明文**。

---

## 功能权限

部署版本由 `QIGUANG_EDITION` 决定，浏览器没有切换开关。规则见 `src/featurePolicy.ts`。本地开发和原仓库的自用 Pages 默认 `personal`。其他仓库的 Pages 和未指定版本的生产构建默认 `commercial`。商业交付请显式设置版本，并单独配置客户中枢地址。

| 配置 | 自用 personal | 商用 commercial |
| --- | --- | --- |
| 水费、电费、燃气 | 开放 | 关闭，不能用授权列表开启 |
| 云端意图分析、云端合成语音 | 开放 | 默认关闭，可授权 cloudAI |
| 手机推送 | 开放 | 默认关闭，可授权 phonePush |
| 设备控制、普通联动、本地语音规则和页面计时 | 开放 | 开放 |

- 在 Pages 仓库变量和独立 Worker 环境分别配置版本。商用 `QIGUANG_GRANTS` 默认留空，可按部署填写 `cloudAI`、`phonePush` 或以英文逗号分隔。勿将授权或服务密钥放进浏览器存储。自用 Worker 更新前必须设置 `QIGUANG_EDITION=personal`，缺省或未知版本一律拒绝。单独部署的 Dashboard 脚本支持 AI、TTS 和推送，Wrangler 入口只支持意图分析。
- 默认商用 HA 配套包用 `python3 ha/commercial_package.py /tmp/qiguang-commercial.zip` 生成。仅含人在感应复核和米家通道探测，按需安装，YAML 片段合并到现有配置。勿分发源码树、个人 HA 镜像、配置备份或自用 Worker。独立部署手机推送还需配置客户自己的 HA rest_command、Worker 和接收端。账单和设备异常共用的 qiguang_energy 组件不随商用包分发，商用不开放它的主动预警和洗衣机历史，保留设备实时状态与本地预警阈值。
- 这是按部署划分的功能范围。客户端先读取 HA 注册表，再按允许的实体订阅状态。HA 仍独立执行原有自动化，切换版本不会卸载插件或停止后台任务。商用使用隔离的 HA 与 Worker，迁移旧环境前复核已有脚本、模板、自动化和推送凭据。前端筛选不限制有 HA 权限的人直接访问 HA。面向多客户共享服务前还需独立的服务端身份验证和逐户授权。
- 离线检查 `node tests/permissions.cjs` 和 `node tests/voice-dialogue.cjs`。部署后核对商用首页、智能、语音、重连及 Worker 拒绝响应，自用环境复核水电燃与推送。

## 一、全局一眼看懂

```text
手机「随手开」(HarmonyOS NEXT) / 电脑浏览器
   ├── 前端页面 ──▶ GitHub Pages (https://otb-china.github.io/smart-home/)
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
- 线上地址：`https://otb-china.github.io/smart-home/`
- 自动部署：`.github/workflows/deploy-pages.yml`（推送 `master` 后约 1 分钟自动上线；**禁止本地运行 `pnpm build`**）
- 仓库变量（GitHub `Settings → Secrets and variables → Actions → Variables`）：
  - `VITE_HA_URL`：默认 `https://ha.otblab.cc`
  - `VITE_AI_URL`：`https://ai.otblab.cc`
  - `VITE_HA_LAN_URL`：留空（未来配置可信局域网 HTTPS 反代后再填）
- 本地开发：`pnpm dev`（`http://127.0.0.1:5186/`，默认直连 `http://homeassistant.local:8123`；AI 意图读取本地 `.env.local`，已加入 `.gitignore`）

### 2. Cloudflare Worker（`qiguang-ai-intent`）
- 域名：`https://ai.otblab.cc`
- 源码模板：`worker/cloudflare-dashboard-worker.js`（改动后粘贴到 Cloudflare 编辑器点 **Deploy**）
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
- 局域网地址：`http://homeassistant.local:8123`
- 远程地址：`https://ha.otblab.cc`（经 Cloudflare Tunnel，仅转发 `8123`，不暴露 `22`）
- 已接入核心集成：`Xiaomi Home`（直连小米中枢网关）、`Haier`、`Ecovacs`、`IMPC Energy`（蒙电e家双电表）、`QWeather Pro`（和风天气 Pro，JWT 私钥由 HA 内部托管）
- HA `/config/` 自定义文件（仓库模板都在 `ha/` 目录）：
  - `/config/configuration.yaml`：包含 `automation/script/scene` 引入、`command_line`（米家链路检测）与 `rest_command: !include rest_command.yaml`
  - `/config/.storage/http`（HA 2026.12 UI 管理，位于「设置 → 系统 → 网络」）：`cors_allowed_origins` 已放行 `https://otb-china.github.io`、`http://127.0.0.1:5186`、`http://localhost:5186`（允许网页直接创建/编辑/删除自动化与场景）
  - `/config/qiguang_miot.py`：米家通道探测脚本（模板 `ha/qiguang_miot.py`）
  - `/config/rest_command.yaml`：手机推送服务 `rest_command.qiguang_push`（模板 `ha/rest_command.yaml`）
  - `/config/secrets.yaml`（权限 `600`）：存放 `qiguang_push_url` 与 `qiguang_push_bearer`
- 临时运维插件 `Terminal & SSH`：
  - 已配置本机公钥免密登录、关闭密码登录、关闭「开机启动」、端口 `22/tcp -> 22`；
  - **平时保持「已停止」**，需要远程改 HA 配置时才手动点启动，改完立即停止。

#### 人在感应复核

- 将 `ha/custom_components/qiguang_presence/` 放在 HA 的 `/config/custom_components/` 下，`configuration.yaml` 顶层加入 `qiguang_presence:`。先备份配置并运行 `ha core check`，通过后重启 Core。首次部署的原配置保存在 HA 本机 `/config/.qg-presence-before/`，回退时比对后仅撤回相关改动，保留后续新增规则。
- 启动后按设备注册表匹配 Xiaomi Home 的 `xiaomi.sensor_occupy.03` 及原始实体后缀。新增或改名后重启复核绑定。在 HA 开发者工具中查看 `sensor.qiguang_presence_guard`，`monitored` 为监听台数，状态值为冲突数，`conflicts` 保存有疑问的主实体及其当时的值。
- 启动后只看新变化。较新的持续时长或最近 90 秒内的静止事件与主状态冲突时，等待 3 秒再请求读取属性 2/1078，仍有冲突再间隔 30、120 秒重试。使用小米集成内部 `request_refresh_prop`，升级集成后核对兼容性。仅请求读取，无法保证返回新值。主状态变化或更新的辅助信息与主状态一致时清除冲突。三次未恢复则保留标记，等待后续事件。重启不保留标记。没有任何辅助上报的漏报无法检测。
- 开启恢复检查的栖光单传感器灯光规则通过模板跳过冲突值，主状态翻转后按原触发条件执行。组件缺失时保留原规则行为。首次部署已升级 7 条，其他旧规则经核对后可通过「升级旧规则」更新。组件不写人员状态、不直接控制灯。离线回放执行 `python3 -B -m unittest discover -s ha/tests`。

### 4. 纯血鸿蒙「随手开」
- 包名：`com.hzq.harmonytoolbox`
- 推送点击约定：`clickAction.action = "action.suishoukai.open_url"`，`data.targetUrl = "https://otb-china.github.io/smart-home/"`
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

### 栖光 · 供排水

- 将 ha/custom_components/qiguang_water 部署到 /config/custom_components/ 后检查配置、重启 Core。在「设备与服务 → 添加集成」搜索「栖光 · 供排水」。先在[春华水务网厅](https://wt.hhchsw.com/pcwt/)绑定水表，再在 HA 内用手机号、图形验证和短信登录。图形码留空提交可换图。多表可选择，按户号去重。
- HA 配置条目保存户号和登录令牌，保护好备份。每 6 小时只读查询余额、欠费及本年和上年账单。网厅返回登录失效时需在 HA 重新验证，登录有效期未确认。没有自动缴费功能。
- 栖光「家庭能耗 → 水费」展示最近账期、读数和历史账单。以账单日期排序、抄表日期显示周期，缺失值不补零。离线测试用 python3 tests/water_api.py 和 node tests/voice-dialogue.cjs。

### 栖光 · 中燃在线（已部署，登录已实测）

- 2026-12-28 在 HA Core 2026.12.3 首次安装 qiguang_gas 1.0.0（6a4dfd5）。配置及条目、实体注册表备份在 /config/.qg-before-gas-20261228231629/。配置检查、重启通过，8 个文件校验一致，启动日志已识别自定义集成，临时 SSH 已停止。

- 2026-12-28 用户实测 1.0.0 可进入图形验证，点击图片链接却跳回 HA 概览。已部署 1.0.1，改为弹窗内显示图片，留空提交只换图。原组件在 /config/.qg-before-gas-captcha-20261228232729/original/。配置检查、重启和文件比对通过，临时 SSH 已关闭。用户随后确认登录成功，HA 厨房设备显示 6 个传感器，其中余额、欠费、最近抄表读数、最近账期用量及费用有值，表内余气不可用。
- 用户确认「青城燃气 → 服务大厅」显示「中燃在线」。基于 [yahooor/zr-gas 2.2.11](https://github.com/yahooor/zr-gas/tree/e4424aa9dfed85a85893cf8ea272d9b78efd803b) 的在线端适配，保留 MIT LICENSE。截图未显示具体账期、抄表日期或表型，尚未与公众号逐项核对，定时更新待验证。
- 备份后将 ha/custom_components/qiguang_gas 放入 /config/custom_components/，执行 ha core check 通过后重启 Core。在「设置 → 设备与服务 → 添加集成」搜索「栖光 · 中燃在线」。在 HA 内输入绑定手机号，填写弹窗内的图形验证码，提交后收取短信并登录。多户时选择尾号。没有绑定户时先核对公众号的渠道和账号，不要在聊天或日志里发送验证码或令牌。
- 每 6 小时只读查询，按自然年分段获取含当月在内最近 12 个月账单。按实际最新账期展示用量和费用，历史明细在用气量实体的 history 属性中。账户余额、欠费、抄表读数、表内余气分别读取。只有匹配的气量型物联网表且有有效上报时间才展示余气，缺失项不可用。无缴费、阀门控制、阶梯估算或自动提醒。
- 首次核对公众号中的余额、抄表日期、最新账单月份和金额。栖光首页「家庭能耗」和「我的 → 能耗」共用燃气详情，自动读取 qiguang_gas，品牌列表不重复展示。按实际账期显示用气量和气费，抄表读数与表内余气分开。余额提醒沿用智能自动化，默认草稿低于 30 元，确认保存后才生效。与天然气卫士分开，不参与报警判断。回退时在 HA 移除对应条目，再移出组件目录，检查配置并重启。

### 蒙电 e 家栖光维护版（已切换）

- 2026-12-28 已在 HA Core 2026.12.3 将原版 1.2.0 切换为 1.2.0+qiguang.1。原组件和配置备份在 /config/.qg-before-impc-20261228224544/，回退使用其中的 original 目录还原为 custom_components/impc_energy，保留后续归档。应用市场自动更新已关闭，市场仍可能显示原版本，勿用其覆盖。临时 SSH 已停止。
- 实测首次切换时车位表空阶梯数据不可用，兼容原版零占位后配置检查及重启通过。22:54 双表 8 个实体均重新取数，实体 ID、唯一标识、配置条目、余额、各 29 天明细、各 12 个月账单及阶梯数据与切换前一致，日归档未变，能源统计各 30 条含基线。沿用已有授权，首次登录、重新认证和后续 8 小时轮询待验证。

- 源自 [NiaoBlush/impc_energy 1.2.0](https://github.com/NiaoBlush/impc_energy/tree/d8c1425041f2164cbbd93600476fc8619412bd4a)，保留 MIT LICENSE。仅保留蒙电 e 家登录、绑定电表、结算余额、近 30 日用电、近 12 个月账单和上月阶梯明细。每 8 小时轮询。运行依赖蒙电云、HA 和 pycryptodome，接口变化由本仓库跟进。
- 保留域名 impc_energy、配置版本 1 和传感器唯一标识。先备份 HA 配置、原组件和日归档，核对在用版本、双表实体与最近读数。暂停 HACS 对原组件的自动更新，勿删除 HA 配置条目或并装两份组件。
- 首次切换前，在受信任环境运行 `python3 ha/prepare_impc.py 原组件目录/mdej_api.py HA配置目录`，从原版 1.2.0 生成私有文件。使用本地暂存目录时，单独安全复制隐藏文件到 HA 配置根目录，确保 HA 可读。文件存在时拒绝覆盖，格式不匹配时停止切换。此步骤只做一次，后续保留私有文件即可。
- 将原目录移出 custom_components，再将仓库 ha/custom_components/impc_energy 整目录放入 /config/custom_components/。执行 ha core check，通过后重启。确认无重复实体，逐表核对余额、日期、月账单、居民阶梯，以及栖光别名、能源统计和下次轮询。车位表的空阶梯占位不计入居民阶梯。避免用 HACS 更新覆盖维护版。
- 回退时还原原组件目录，校验后重启。若已重新认证，按原版提示重新登录。保留新增日归档，运维结束停止临时 SSH。

### 蒙电日用量接入 HA 能源

- 备份 HA 配置，将 `ha/custom_components/qiguang_energy` 复制到 `/config/custom_components/`，在 `configuration.yaml` 顶层添加 `qiguang_energy:`。执行 `ha core check` 通过后重启 Core。运维结束停止 Terminal & SSH。
- 在能源的电网连接中逐表选择 `qiguang_energy:meter_…` 作为输入，用各表日用量比对后命名。输出留空、无功率、不追踪成本。不要重复加入同一块表。栖光仍用原电费实体。
- 只读取 IMPC Energy 的带日期属性，启动、实体变化和 HA 本地时间 00:10 检查。按北京时间把已结束的日期汇总至当天 23 时，首日前一晚 23 时为零基线。仅用于日及更长周期，小时图的集中用电不代表真实用电时段。缺失日期只在插件重新提供后补齐，不拆分月账单。
- 回退时先在能源设置移除对应电网连接，再撤回配置项并校验、重启。历史统计与归档保留。离线测试用 `python3 -B -m unittest discover -s ha/tests`。
- 2026-12-28 已部署至 HA Core 2026.12.3，原配置备份在 /config/.qg-energy-before/。两表各导入 29 天，能源仪表盘昨日分项与原始读数一致，临时 SSH 已停止。后续跨日自动同步待观察。

### 栖光能耗视图

- 2026-12-28 已更新 qiguang_energy 至 1.1.0。原组件和日归档备份在 HA 的 /config/.qg-before-monitor-20261228152255/。回退只需还原原组件并校验、重启，勿覆盖部署后新增的日归档。HA 已通过配置检查并重启，双表归档、洗衣累计基线和预警记录已核对，临时 SSH 已停。
- 组件只使用 HA 已有状态。首次按默认阈值回看最近 60 日，不补推。异常要求前 14 个自然日齐全、超过设定涨幅且至少多用 1 度。每表分别设置，默认涨幅 100%、余额 50 元。历史预警不随阈值重算。推送默认关闭，启用后依赖 rest_command.qiguang_push。未验证真实推送。
- 洗衣机按海尔累计洗涤周期、累计用水量和累计用电量变化，等 15 秒稳定后记录。首次建立基线，回退时重建。跨多次合并并计入读数更新月份，HA 停机期间无法还原每次时间或用量。实际洗衣上报时序待验证。
- 栖光「我的 → 能耗」和家庭用电详情共用 EnergyView.vue。按北京时间选最新有读数的周期，整月优先月账单用电量，其他按逐日归档与现有明细去重计算。数据不足或基数为零不显示变化率。无实时功率和分时推算。

### 家庭主动提醒

- 2026-12-29 HA Core 2026.12.4 已部署 qiguang_energy 1.2.1。原组件与提醒存档备份在 /config/.qg-before-reminders-20261229-597fddb/，回退组件使用 original/，保留当前存档。配置检查、重启及三个更新文件比对通过。栖光同步后中枢读回锂电 20%、干电 1%、耗材 0%，其余提醒配置与备份一致。临时 SSH 已停止。

- 2026-12-28 HA 已部署 qiguang_energy 1.2.0。原组件及能耗监测存档备份位于 /config/.qg-before-proactive-20261228155059/。回退时还原同目录内的原组件，保留现有统计文件，校验后重启。临时 SSH 已停止。
- 「我的 → 提醒 → 主动提醒」仅管理员可设置。默认总开关及六项全部关闭，无选中目标。配置为家庭共享，使用已有 rest_command.qiguang_push 默认收件手机。不会创建自动化、控制设备或主动请求厂商。HA 停机期间无法提醒。
- 洗烘只认明确的结束阶段变化，同设备 5 分钟内去重。异常耗电只看新到的昨日异常，已有能耗页独立推送优先，独立推送不受本开关和免打扰约束。两类一次性事件在免打扰期间跳过，不补发。
- 其余项目每分钟检查 HA 状态。原部署版电量固定为 ≤20%、耗材 ≤15%，还会匹配部分开关信号。仓库版 1.2.1 默认锂电 ≤20%、干电 ≤5%、耗材 ≤15%，有百分比时优先按配置判断电量，耗材另接受明确更换提示。更新 HA 组件并重启后，到「我的 → 提醒 → 预警阈值」重新点选一次以同步三项，核对主动提醒中的阈值。网页发布不会更新 HA 组件。持续运行默认 120 分钟（洗烘启动、热水器加热、扫地机清扫），持续离线默认 60 分钟（纳入的状态全部 unavailable，未知不算离线）。HA 重启后重新计时。持续异常默认每 24 小时最多提醒一次，恢复后重新判断。免打扰按 HA 时区默认 22:00 至 07:00，两端相同表示关闭。发送前记录尝试时间，失败记日志，不立即重发。
- 已核对 6 类候选、开关与选项保存。未发送测试推送，真实家电上报时序、长时运行及推送送达待实测。
