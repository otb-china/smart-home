# 栖光（Qīguāng）简明运维备忘

> 本文档只记录**架构总览、服务入口、密钥存放位置与高频维护步骤**，**绝不写入任何密钥、密码、Token 或账号明文**。

---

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

- 2026-12-28 HA 已部署 qiguang_energy 1.2.0。原组件及能耗监测存档备份位于 /config/.qg-before-proactive-20261228155059/。回退时还原同目录内的原组件，保留现有统计文件，校验后重启。临时 SSH 已停止。
- 「我的 → 提醒 → 主动提醒」仅管理员可设置。默认总开关及六项全部关闭，无选中目标。配置为家庭共享，使用已有 rest_command.qiguang_push 默认收件手机。不会创建自动化、控制设备或主动请求厂商。HA 停机期间无法提醒。
- 洗烘只认明确的结束阶段变化，同设备 5 分钟内去重。异常耗电只看新到的昨日异常，已有能耗页独立推送优先，独立推送不受本开关和免打扰约束。两类一次性事件在免打扰期间跳过，不补发。
- 其余项目每分钟检查 HA 状态。设备低电量为不高于 20% 或明确低电信号，耗材不高于 15% 或需更换。持续运行默认 120 分钟（洗烘启动、热水器加热、扫地机清扫），持续离线默认 60 分钟（纳入的状态全部 unavailable，未知不算离线）。HA 重启后重新计时。持续异常默认每 24 小时最多提醒一次，恢复后重新判断。免打扰按 HA 时区默认 22:00 至 07:00，两端相同表示关闭。发送前记录尝试时间，失败记日志，不立即重发。
- 已核对 6 类候选、开关与选项保存。未发送测试推送，真实家电上报时序、长时运行及推送送达待实测。

### FTTR 普通账号本地读取验证

Mac 安装 Chrome 和 Node 20 后，在项目根目录运行 `npm ci --prefix ha/fttr --ignore-scripts`，再运行 `node ha/fttr/read.mjs`。在独立窗口 5 分钟内用普通账号手动登录，保持窗口打开。仅在可信家庭网络运行，网关使用 HTTP。程序只访问 192.168.1.1 同源页面，读取用户设备信息、家庭网络信息和上行接口信息。每轮间隔 30 秒，三轮后退出。登录失效或读取失败会停止，不重试密码。

- 可选 `--list` 在本机终端显示本页设备名称、在线状态、接口、上线时长。未确认网关分页及完整性，不能视作全屋总量。
- 可选 `--watch` 每两分钟采样，连续两轮出现新地址、子节点离线或光模块读数超出本机页面参考值时在终端提示。首轮设备作为基线，地址变化也可能来自手机随机 MAC。关闭窗口或 Ctrl+C 停止。设备地址只在进程内比较，重启后重建基线。未接入 HA 或手机推送。

### FTTR 同步到栖光

在可信家庭网络的 Mac 运行 `node ha/fttr/read.mjs --ha`，在自动打开的独立窗口确认跳转到家庭 HA（homeassistant.local:8123）再授权。授权按登录用户权限生效，建议使用独立普通用户。随后在独立 Chrome 窗口登录网关，保持窗口及 Mac 运行。两处均使用局域网 HTTP，不在公共网络运行。不要多开。每两分钟写入一次 HA 状态，不需要重启 HA。成功后点栖光顶部网络文字，刷新按钮仍同步 HA。页面提醒默认关闭，仅当前页面接收新采样时提示，无手机推送。

关闭采集窗口停止，若强制结束可在 HA 个人资料中撤销对应授权。超过五分钟数据标记过期。HA 重启后，下一次成功写入重新创建实体。授权失效需重新启动并登录。

### HA 本地应用「栖光家庭网络」

将 ha/fttr 的 Dockerfile、config.yaml、package.json、package-lock.json、app.mjs、gateway.mjs、snapshot.mjs 和 publish.mjs 放入当前 Terminal & SSH 的 /local_apps/qiguang_fttr/，刷新本地应用商店安装。仅在可信家庭网络使用，网关为 HTTP，页面特征无法验证服务器身份。配置填写普通 user 的密码，停止 Mac 版采集后启动。每两分钟读一轮，若明确返回登录页且距离上次登录超过 15 分钟则重新登录。登录或页面读取失败停止，检查后再手动启动，避免循环重试。不要启用看门狗。默认手动启动，只有 HA 固定在家中网络时才适合打开开机启动。外出前先停止应用。回退时停用此应用，再启动 Mac 版。
