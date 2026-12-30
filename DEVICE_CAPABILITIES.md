# 栖光通用设备能力与适配规范（v1）

> **核心原则：能力驱动（Capability-Driven），而非机型驱动（Model-Driven）。**
>
> 新接入任何品牌或型号的设备时，不再“来一台写一套页面”，而是依据设备实际暴露的 Home Assistant（HA）标准域与实体特征，自动装配 **首页摘要、快捷控制、详情面板模块、语音指令与自动化动作**。
> 只有在遇到**规范中尚未覆盖的新功能能力**（例如硬件倒计时关闭、RGB 彩光盘、3D 打印进度）时，才向规范补充 1 份能力定义、1 个统一 UI 模块与对应语音/自动化规则——**一次补充，所有具备该能力的设备自动受益**。

---

## 一、为什么必须转向通用能力适配（现状盘点）

对当前仓库 21 个设备 UI 组件（共 19,543 行代码）与 `src/home.ts`、`src/App.vue` 实查结果：

1. **大量底座与基础控件重复实现**
   - 弹窗壳（`.sheet-mask` / 吸顶头 / `DeviceGlyph` / `DeviceRules`）与「全部状态」抽屉在 20 个面板里各抄一遍（约 2,800+ 行重复 CSS，`z-index` 在 `20` 与 `30` 之间不统一）；
   - `shortLabel()` 重复 18 份、`isValid()` 重复 17 份、`batteryInfo` 重复 3 份；
   - 滑块存在 5 套不同实现，开关存在 4 套不兼容实现（`checkbox` / `role="switch"` / `power-pill` / `chip`）。
2. **品牌与型号硬编码门禁阻挡跨品牌自动适配**
   - `src/home.ts` 中 `isPlug` / `isLock` / `isPresence` / `isGateway` / `isWirelessSwitch` 锁死 `xiaomi_home`，`isVacuum` 锁死 `ecovacs`，`light` 锁死 `xiaomi_home` 的 `light/bhf_light`，`hood` 锁死 `haier + CXW-358-C5K90BGUD`。
   - 新接入绿米、公牛、涂鸦、HomeKit、Matter、石头等跨品牌同类设备时，无法自动套用已有品类规则。
3. **专属面板“吞掉”设备自带的通用能力**
   - 以家里已实装的两款插座为例：玄关插座（`zimi.plug.zncz01`）仅具开关与功率/耗电；二弟插座（`cuco.plug.v3`）本身已暴露**快捷倒计时关闭（开关 + 时长 + 剩余时间）**、**指示灯**、**充电保护**、**最大功率限制**等实体，但 `PlugPanel.vue` 只渲染了开关与功率，且 `home.ts` 把插座控制域锁死为 `['switch']`，其余能力全部被埋在只读的「全部状态」中。
   - 9 个专属家电面板与 `AppliancePanel.vue` 的 3 个聚焦视图均未对剩余安全实体做通用兜底，一旦换新机型（如非纯米电饭锅、非云米电水壶），详情页会直接退化为空壳。

---

## 二、四层通用适配架构

```text
HA 实时实体（Devices + Entities + States）
        │
        ▼
[Layer 1] 品类识别器（Category Classifier）
          跨品牌识别：优先 HA 标准域 + device_class + 实体组合，再回退型号/名称
          决定：图标（DeviceGlyph）、首页聚合归属（灯/开关/插座/人感/环境）、默认安全等级
        │
        ▼
[Layer 2] 协议适配层（Protocol Adapters，仅极少数非标机型）
          将非标厂商私有实体翻译为标准能力对象（如云米水壶 CSV、纯米电饭锅 notify、
          海尔热水器 raw 调温、科沃斯 V2 选区地图），不单独造整套页面
        │
        ▼
[Layer 3] 原子能力抽取器（Capability Extractor + Safety Policy）
          统一应用安全护栏（只读锁 + UNSAFE_CONTROL 黑名单 + entityQuirks 降级表）
          输出标准 Capability[] 清单：每个能力自带数据、写操作与语音/自动化描述
        │
        ▼
[Layer 4] 统一视图与交互消费层
          ├── 首页 / 房间卡片（DeviceCard：主摘要 + 快捷电源/多键）
          ├── 详情弹窗壳（DeviceSheetShell：按能力清单自动编排标准模块 + 全部状态）
          ├── 本地 / AI 语音（voice.ts：按能力自动生成可说指令与执行入口）
          └── 智能自动化（applianceRules.ts / smartDraft.ts：按能力自动暴露触发与动作）
```

**分层边界**：
- **通用优先**：90% 以上设备完全由 Layer 1 + Layer 3 + Layer 4 自动渲染，**0 新增面板代码**；
- **非标收敛**：厂商私有协议只允许在 Layer 2 写轻量 Adapter，绝不复制弹窗壳与基础控件；
- **特色保留**：仅极少数无法通用的强交互硬件（如**扫地机器人交互式户型图**、**墙壁开关拟物翘板**）作为「专属能力槽（Specialized Slot）」插进统一弹窗壳，其外围开关、档位、耗材、统计、全部状态仍全部复用统一组件。

---

## 三、统一设备能力规范总表（6 大类 · 23 项能力）

> 所有能力 UI 均须严格遵循 `AGENTS.md` 中的「简约而不简单」视觉与交互规范：晨白 `20px` 卡片、黛青主锚色 + 暖琥珀焦点、禁用系统原生 `<select>`、浅/深色（`src/dark.css`）同步验收。

### 1. 核心控制类（Core Control）

| 能力 ID | 名称 | HA 识别规则（跨品牌） | 标准 UI 组件与规范 | 语音 / 自动化映射 | 状态 |
| --- | --- | --- | --- | --- | --- |
| `power` | 主电源开关 | 标准域 `climate` / `water_heater` / `fan` / `humidifier` / `media_player` / `light` 电源能力；或通过安全过滤且匹配主电源优先级（排除指示灯/保护/定时等辅助开关）的唯一 `switch.*` | 卡片右上角快捷电源键 + 详情大电源卡（`CapPowerCard`）；双任务家电用底部「电源 + 启停」双圆 Dock | 「打开/关闭 XX」；自动化动作开启/关闭 | 已有（需跨品牌放开插座/灯门禁） |
| `cycle_control` | 任务启停 / 暂停 / 取消 | `vacuum` 启停/暂停/回充/定位；`select.*` 运行控制（启动/暂停）；白名单 `button.*`（开始/启动/暂停/停止/取消/烧水/煮饭/集尘/除菌等） | 主操作 CTA 按钮或底部启停 Dock（`CapActionDock`）；与 `interlock_alert` 联动，门开/提起/无内胆时自动禁用启动 | 「启动/暂停/停止/回充 XX」；自动化动作 | 已有（分散在 6 个面板，待收编） |
| `light_dimming` | 调光与色温 | 任意品牌 `light.*` 的 `supported_color_modes`（`brightness`、`color_temp`） | 宽卡片内嵌亮度条；详情内嵌药丸滑块（亮度 1–100%、色温 K，`CapLightControl`） | 「调亮/调暗/调到 X%/暖光/白光」 | 已有（需放开非米家 `light.*` 门禁） |
| `light_color` | 彩光与灯效 | `light.*` 支持 `hs/xy/rgb/rgbw/rgbww` 或 `effect_list` | 预设柔和色盘 + 色相滑块 + 灯效胶囊（`CapColorControl`） | 「调成暖黄/蓝色/切换灯效」 | **待补齐（规范预留）** |
| `cover_position` | 窗帘 / 晾衣架开合定位 | `cover.*`（`open/close/stop/position`） | 开 / 停 / 关三段键 + 开合度百分比滑块（`CapCoverControl`） | 「打开/关闭/暂停 XX」「开到 X%」 | 已有（在 `AppliancePanel` 通用区） |
| `multi_channel` | 多路物理通道 | 同设备多路 `switch.*` 物理键（墙壁开关有线/无线通道识别；未来支持多位智能插排） | 墙壁开关用拟物翘板卡（`CapWallRockers`）；多位插排用逐路开关列表 + 全开/全关 | 「打开/关闭 XX 左键/全部开关」 | 已有（墙壁开关）；多位插排待扩展 |

### 2. 参数与模式调节类（Modes & Parameters）

| 能力 ID | 名称 | HA 识别规则（跨品牌） | 标准 UI 组件与规范 | 语音 / 自动化映射 | 状态 |
| --- | --- | --- | --- | --- | --- |
| `mode_select` | 模式 / 程序 / 档位选择 | 标准域模式列表（`hvac_modes`/`preset_modes`/`fan_modes`/`swing_modes`/`operation_list`/`available_modes`/`fan_speed`）及安全 `select.*` | 统一分级渲染（禁原生 `<select>`）：**2–4 项**用分段轨道或圆钮格；**5–6 项**用双行药丸格；**> 6 项**用常用快捷胶囊 + `SmartPicker` 底部选择器 | 「XX 设为节能/强力/静音/爆炒」；自动化动作 | 已有（需统一到 `CapModeSelect`） |
| `target_range` | 目标数值调节 | 标准域目标值（温度/湿度/风速%/音量%）与安全 `number.*`（全部上下限与步长实时读 HA 属性，不硬编码） | 统一 1 套 `CapRangeControl`：离散 ≤ 6 档用分段档位条；连续范围用 `− / +` 步进 + 内嵌药丸滑块（拖动预览、松手提交），可选附常用预设胶囊 | 「调到 X 度 / 湿度设到 X% / 风速 X%」 | 已有（5 套滑块待合并为 1 套） |
| `aux_switches` | 安全辅助开关与附加项 | 经 `UNSAFE_CONTROL` 与 `entityQuirks` 过滤后的非主电源 `switch.*` 与非主灯 `light.*`（指示灯、照明、夜灯、摇头、UV/除菌、快烘、加速洗、超大水量、云智能、自动集尘、麦克风静音、睡眠模式、充电保护、上电状态等） | 统一 1 套圆角开关控件 `CapToggleList`；照明/夜灯等高频项可置顶为强调卡，其余按分组收纳，**不再被专属面板吞掉** | 「打开/关闭 XX 照明/指示灯/摇头」 | 已有（4 套开关待合并；插座/扫地机/专属面板待放通） |
| `countdown_timer` | 倒计时关闭 / 延时定时 / 预约 | ① 硬件实体：匹配 `/倒计时\|延时关闭\|延迟关\|定时关\|预约\|delay_off\|countdown/i` 的安全 `switch.*` + `number.*` / `sensor.*`（如 `cuco.plug.v3` 快捷倒计时关闭）及 HA `timer.*`/`time.*`；② 可选扩展：无硬件倒计时的可控开关复用栖光临时延时关任务 | `CapCountdownCard`：快捷时长胶囊（`15分 / 30分 / 1小时 / 2小时 / 自定义`）+ 开启后显示实时剩余时间徽标与「取消定时」 | 「30分钟后关闭 XX 插座」「取消 XX 定时」 | **重点补齐（当前全站缺失）** |

### 3. 状态感知与遥测类（Hero & Telemetry）

| 能力 ID | 名称 | HA 识别规则（跨品牌） | 标准 UI 组件与规范 | 语音 / 自动化映射 | 状态 |
| --- | --- | --- | --- | --- | --- |
| `status_hero` | 顶部主状态视觉 | 根据设备主状态与核心遥测自动选用 4 种标准视觉变体之一 | `CapHero` 4 变体：`word`（大状态词+标签）、`metric`（大数字+单位）、`ring`（光环/雷达/AQI 环）、`hardware`（拟物面板） | 无（纯展示） | 已有（19 份各自手写，待统一） |
| `telemetry_stats` | 核心指标条与只读状态格 | 功率(W)、累计耗电(kWh)、温湿度、PM2.5/AQI、水位/水量、燃气浓度(%LEL)、风量/风压、水电统计、设备温度、已运行时长等 | 横排分隔指标条 `CapStatStrip`（2–3 项）+ 两列状态卡片格 `CapInfoGrid`（≤ 8 项），统一数值等宽字体与空值过滤 | 「XX 现在多少度 / 功率多少 / 空气质量怎么样」 | 已有（分散各面板，待统一） |
| `job_progress` | 任务阶段与剩余时长 | 运行阶段/状态 `sensor.*` + 剩余时间/预计时长/完成百分比/层数（洗衣机、干衣机、电饭锅、空气炸锅、热水器、加湿器风干、**未来 3D 打印机**） | Hero 副标倒计时胶囊或进度条（`CapJobProgress`），统一时长格式化（`X小时Y分` / `Y分钟`） | 「XX 还剩多久 / 洗完了吗」；自动化触发（完成/剩余 ≤ N 分钟） | 部分已有（各写各的，待抽通用组件） |
| `interlock_alert` | 运行警示与前置互锁 | 门未关、壶已提起、无内胆、缺水、拖布未装、故障码、抑菌提醒、设备提示消息 | 顶部柔色警示条 `CapAlertBanner`（禁刺眼高饱和红），并自动向 `cycle_control` 输出禁用拦截原因 | 首页「异常」聚合与主动提醒联动 | 已有（分散在 9 个面板，待统一） |
| `battery` | 单/双电池电量 | `device_class === 'battery'` 或名称匹配电池电量（排除低电量布尔告警），自动识别单电与双电（干电池/锂电池） | `CapBatteryCard`（单电进度环+条 / 双电并排条），低电量阈值严格读取 `alertThresholds` | 「哪些设备快没电了」；主动低电量提醒 | 已有（3 处复制代码，待合并） |
| `consumables` | 耗材余量 / 寿命 | 滤芯、滤网、边刷、主刷、拖布等寿命百分比传感器（配合屏蔽表过滤无效项） | `CapConsumables` 折叠进度条组，低于 `alertThresholds.supply` 时柔琥珀提示 | 「滤芯/耗材还剩多少」；主动耗材提醒 | 已有（扫地机/净化器，待抽通用） |

### 4. 传感历史与触发类（History & Triggers）

| 能力 ID | 名称 | HA 识别规则（跨品牌） | 标准 UI 组件与规范 | 语音 / 自动化映射 | 状态 |
| --- | --- | --- | --- | --- | --- |
| `sensing_timeline` | 传感 / 告警历史时间线 | 人在感应、燃气/烟雾报警、未来门窗开合、水浸传感器的状态变更历史（HA History API + 事件回退）；**门锁默认关闭纯文字时间线** | `CapTimeline`：竖轴时间线 + 今日/24h 切换 + 折叠展开 + 手动刷新 | 「刚才有人吗 / 天然气正常吗」 | 已有（Presence/GasGuard 重复 2 份，待合并） |
| `gesture_triggers` | 无线按键手势与关联规则 | `event.*` 单击/双击/长按/旋转等触发实体 + `fetchRelatedAutomations` | `CapTriggerEvents`：最近触发动作与时间 + 已绑定 HA 自动化芯片列表 | 自动化触发器来源 | 已有（WirelessSwitch/WallSwitch 重复 2 份，待合并） |

### 5. 媒体与语音交互类（Media & Audio）

| 能力 ID | 名称 | HA 识别规则（跨品牌） | 标准 UI 组件与规范 | 语音 / 自动化映射 | 状态 |
| --- | --- | --- | --- | --- | --- |
| `media_playback` | 媒体播放、音量与输入源 | `media_player.*`（播放/暂停/上下曲/静音/音量/输入源 `source_list`） | `CapMediaControl`：播控三键 + 统一药丸音量滑块 + 输入源 `SmartPicker`（补齐原缺失） | 「暂停/播放/静音/音量调到 X%」 | 已有（需统一音量滑块并补齐输入源） |
| `tts_voice_box` | 音箱文字播报 / 静默指令 | 音箱文字播报实体（`notify.*play_text` / `tts.*`）与文字指令实体（经安全黑名单校验） | `CapVoiceBox`：文本输入框 + 「播报」/「静默执行」双按钮 | 接入「提醒方式」智能播报与固定音箱多选 | 已有（`SpeakerPanel`） |

### 6. 底座与专属扩展类（Shell & Specialized）

| 能力 ID | 名称 | 规则与定位 | 状态 |
| --- | --- | --- | --- |
| `device_sheet_shell` | 统一详情弹窗壳 | 唯一 `DeviceSheetShell.vue`：统一下拉手势、`z-index`、返回栈、吸顶头（图标/标题/房间·品牌/`DeviceRules`）、浅/深色背景与动画；彻底消除 20 份重复壳代码 | **待抽出（Phase 1 首要）** |
| `all_entities_drawer` | 统一「全部状态」抽屉 | 唯一 `AllEntitiesDrawer.vue`：统一 `> 8` 项显示搜索框、自动剥离设备名前缀、展示事件详情，并可配置是否对未收录安全实体提供只读/可控查看 | **待抽出（Phase 1 首要）** |
| `specialized_slots` | 专属硬件能力槽 | 仅用于无法通用的深度硬件 UI：① `vacuum_map`（扫地机交互式户型图与选区）；② `multi_zone_temp`（冰箱多温区卡片）。所有外围控制仍复用上述标准能力 | 已有（保留并瘦身） |

---

## 四、设备品类 → 默认能力装配矩阵

新接入设备按以下矩阵自动获得能力组合；表中 **「默认」** 为品类主体验，**「按实体自动装配」** 表示只要设备暴露对应实体就自动出现，无需写新代码：

| 设备品类 | 跨品牌识别依据（优先序） | 默认核心能力 | 按实体自动装配能力 | 安全策略 |
| --- | --- | --- | --- | --- |
| **智能插座** | `device_class=outlet` / 型号含 `.plug.` / 名称含插座 + 主 `switch` | `status_hero(word)`, `power`, `telemetry_stats`(功率/耗电/运行时长) | `countdown_timer`(倒计时关闭), `aux_switches`(指示灯/充电保护/上电状态), `multi_channel`(多位插排) | 屏蔽物理锁、功率保护阈值、复位 |
| **智能灯具** | 任意品牌 `light.*`（非纯指示灯） | `light_dimming`, `power` | `light_color`(彩光/灯效), `countdown_timer`(延时关灯), `aux_switches` | 屏蔽复位/固件/上电默认高危项 |
| **墙壁开关** | 多路/单路 `switch.*` 通道模式识别 | `multi_channel`, `gesture_triggers`(无线键) | `aux_switches`(指示灯/背光), `telemetry_stats`(功率) | 有线才参与灯光/开关总控 |
| **独立无线开关** | `event.*` 按键手势且无主电源开关 | `status_hero(hardware)`, `gesture_triggers`, `battery` | — | **严格只读** |
| **人在传感器** | `device_class=occupancy/presence` 或「有人无人状态」 | `status_hero(ring)`, `telemetry_stats`(光照), `sensing_timeline`, `battery` | — | **严格只读**；冲突保护联动 |
| **温湿度计** | `temperature` + `humidity` 传感器且无主控实体 | `status_hero(metric)`, `battery` | `telemetry_stats`(气压/露点) | **严格只读** |
| **燃气 / 烟雾 / 门窗 / 水浸** | `device_class=gas/smoke/door/window/moisture` 或浓度实体 | `status_hero(ring)`, `telemetry_stats`, `sensing_timeline` | `battery`, `interlock_alert` | **严格只读**（安防底线） |
| **网关 / 中枢** | `gateway` / 联网状态 + IP 实体 | `status_hero(ring)`, `telemetry_stats`(接入方式·IP) | `aux_switches`(指示灯/夜灯) | 仅开放指示灯/夜灯，屏蔽其余系统项 |
| **智能门锁** | `lock.*` 或名称/型号门锁 | `status_hero(word)`, `battery`(单/双电), `telemetry_stats`(核心 6 项) | — | **严格只读**；不展示文字时间线；无 `DeviceRules` |
| **扫地机器人** | 任意品牌 `vacuum.*`（放开非科沃斯门禁） | `cycle_control`, `mode_select`(模式/吸力/水量), `battery`, `consumables`, `telemetry_stats` | `specialized_slots(vacuum_map)`, `aux_switches`(自动集尘开关/清空尘盒/集尘频率), `interlock_alert` | 屏蔽耗材重置/校准；无效效率降只读 |
| **加湿 / 除湿器** | `humidifier.*` 或品类识别 | `status_hero(word)`, `power`, `mode_select`, `target_range`(目标湿度) | `job_progress`(风干倒计时), `telemetry_stats`(水量), `aux_switches`(灯光/除菌/提示音), `countdown_timer` | `UNSAFE_CONTROL` |
| **空气净化 / 新风** | `fan.*` + PM2.5/滤芯特征 | `status_hero(ring)`, `power`, `mode_select`, `target_range`(风速), `consumables` | `aux_switches`(UV/负离子/灯光/氛围灯), `telemetry_stats`(温湿度/PM), `countdown_timer` | 屏蔽滤芯重置/童锁 |
| **风扇** | `fan.*`（非净化器） | `status_hero(word)`, `power`, `mode_select`, `target_range`(风速%) | `aux_switches`(摇头/提示音/指示灯), `countdown_timer` | `UNSAFE_CONTROL` |
| **空调 / 浴霸 / 取暖** | `climate.*` 或浴霸特征 | `status_hero`, `power`, `mode_select`(模式/风速/扫风), `target_range`(温度) | `aux_switches`(照明/夜灯/辅热/干燥), `countdown_timer`, `interlock_alert` | `UNSAFE_CONTROL` |
| **电热水器** | `water_heater.*` 或热水器特征 | `status_hero(metric)`, `power`, `target_range`(水温) | `mode_select`(单双胆/模式), `aux_switches`(超大水量/抑菌/云智能), `job_progress`(加热剩余), `interlock_alert`, `countdown_timer` | 云智能开启时锁温控防冲突 |
| **电水壶 / 饮水机** | 水壶/饮水特征（优先标准实体，云米走 Adapter） | `status_hero(metric)`, `cycle_control`, `target_range`(加热/保温温) | `aux_switches`(保温), `countdown_timer`, `interlock_alert`(提起/缺水) | 壶提起时禁止启动加热 |
| **电饭锅 / 烹饪 / 炸锅** | 烹饪特征（优先标准实体，纯米/美的走 Adapter） | `status_hero(word)`, `job_progress`, `telemetry_stats` | `mode_select`, `cycle_control`, `target_range`, `countdown_timer`, `interlock_alert`(无内胆) | 美的只读设备强制锁定只读 |
| **洗衣机 / 干衣机** | 洗烘特征 | `status_hero(word)`, `job_progress`, `power`, `cycle_control`, `mode_select`(程序) | `aux_switches`(快烘/除菌/加速洗等), `telemetry_stats`(水电统计), `interlock_alert`(门开), `countdown_timer`(预约) | 门未关禁止启动 |
| **吸油烟机** | 烟机特征 | `status_hero(word)`, `power`, `aux_switches`(照明), `mode_select`(模式/风档) | `target_range`(自定义风量), `telemetry_stats`(风量/风压), `countdown_timer`(延时关) | 海尔无参智能换气走 `entityQuirks` 降只读 |
| **冰箱** | 冰箱特征 | `specialized_slots(multi_zone_temp)`, `interlock_alert`(门开) | `target_range`(各温区设定温), `mode_select`/`aux_switches`(速冷/速冻/智能/除菌), `cycle_control` | `UNSAFE_CONTROL` |
| **窗帘 / 晾衣架** | `cover.*` | `status_hero(word)`, `cover_position` | `aux_switches`(照明/烘干/消毒), `countdown_timer` | `UNSAFE_CONTROL` |
| **电视 / 音箱** | `media_player.*` | `status_hero`, `power`, `media_playback` | `tts_voice_box`(音箱播报), `aux_switches`(静音麦/睡眠) | 文字指令强制过滤危险词 |
| **3D 打印机（监测）** | `bambu_lab` 或打印机特征 | `status_hero`, `job_progress`(进度/层数/剩余), `telemetry_stats`(喷嘴/热床温) | `interlock_alert`(异常/断料) | **严格只读**（禁止开放打印控制） |
| **任意未分类新设备** | 未命中上述品类时的通用兜底 | `status_hero(word)`, `power`, `mode_select`, `target_range`, `aux_switches`, `cycle_control`, `telemetry_stats`, `all_entities_drawer` | `countdown_timer`, `battery`, `consumables` | 全局 `UNSAFE_CONTROL` 护栏强制生效 |

---

## 五、全局安全与降级护栏（Safety & Quirks Policy）

无论什么新品牌、新设备接入，以下 4 条护栏在能力抽取层（Layer 3）**强制前置生效**，页面层不得绕过：

1. **只读品类锁**：`lock`、`gas_guard`、`presence`、`thermometer`、`wireless_switch`、`midea_auto_cloud`、`bambu_lab` 一律只暴露只读遥测与历史，永不生成写控件，永不进入语音控制白名单。
2. **高危实体黑名单（`UNSAFE_CONTROL`）**：实体名或 ID 命中 `童锁 / 物理锁 / 安全锁 / 门锁 / 报警 / 恢复出厂 / 复位 / 重置 / 校准 / 固件升级 / 重启 / 解绑 / 耗材重置` 等词时，**自动降级为只读**，不出现在开关、滑块、按钮、语音或自动化动作中。
3. **运行前置互锁（Interlock）**：门未关（洗/干衣机）、壶已提起（水壶）、无内胆（电饭锅）、未连接中枢时，自动禁用危险启动 CTA 并展示原因，避免空烧/误启。
4. **机型缺陷降级表（`entityQuirks`）**：经实机验证在 HA 中无效的实体（如海尔烟机 `smartventilationstatus`、科沃斯 `efficiency_mode`）统一登记在 `src/entityQuirks.ts` 中标记为 `readonly` 或 `hidden`，避免在业务组件里散落特殊 `if/else`。

---

## 六、分阶段渐进迁移路线（不推倒重来，每步可独立验收）

| 阶段 | 核心交付 | 立即收益 | 风险控制 |
| --- | --- | --- | --- |
| **Phase 1：底座统一 + 插座通用化试点** | ① 抽出 `DeviceSheetShell.vue`、`AllEntitiesDrawer.vue`、统一原子控件（`CapToggleList`、`CapRangeControl`、`CapModeSelect`、`CapCountdownCard`、`CapBatteryCard`）；② 新建 `src/capabilities.ts`（跨品牌品类识别 + 能力抽取 + `entityQuirks`）；③ **先重构插座**（放开跨品牌插座识别、接入 `cuco.plug.v3` 倒计时关闭与指示灯 + 通用兜底开关） | 立刻验证「新插座自动按能力装配」闭环；家里现有 `cuco.plug.v3` 立马解锁倒计时关闭与指示灯；消除基础控件碎片化 | 其余面板先不动，零回归风险；只在插座上跑通整套通用引擎 |
| **Phase 2：家电能力化收编** | ① 将加湿器、净化器、风扇、空调、窗帘、电视统一收编到通用能力渲染器（拆掉 `AppliancePanel.vue` 3,231 行里的重复分支与死代码）；② 将云米水壶、纯米电饭锅、海尔洗/干/热/烟/冰的特有协议抽为轻量 Adapter，让所有面板自动支持**剩余安全实体兜底**与 `countdown_timer`；③ 补齐扫地机被遗漏的自动集尘开关/按钮/频率与跨品牌 `vacuum.*` 支持 | 删除数千行重复代码；以后接入任意新品牌家电（新电水壶、新电饭锅、新空调、新扫地机、拓竹 X2D）都能即插即用 | 按品类逐个切换、逐个用 `vue-tsc` + 浅/深色核对 |
| **Phase 3：传感器底座化 + 语音/自动化能力直连** | ① 将人在、温湿度、燃气、网关、门锁、无线开关迁移到 `DeviceSheetShell` + `CapBatteryCard` + `CapTimeline` + `CapTriggerEvents`；② 让 `src/applianceRules.ts`、`src/voice.ts`、`src/DeviceCard.vue` 直接读取统一 `capabilities` 清单（不再各自重扫 `card.items`） | 真正做到「加 1 个能力 = 卡片 + 详情 + 语音 + 自动化四端同时生效」 | 保留现有语音与自动化用例做回归核对 |

---

## 七、后续新增设备 / 新能力的标准准入清单

未来接入任何新设备时，严格按以下 4 步决策：

1. **查实机实体**：先看 HA 暴露的实体清单，核对每个实体对应的能力是否已在「第三节能力规范总表」中存在。
2. **优先零代码复用**：若所有实用实体都能映射到已有能力，只检查品类识别与安全过滤是否命中——**禁止新建专属 `*Panel.vue`**。
3. **非标协议写 Adapter**：仅当厂商用私有 `text`/`notify`/自定义服务表达已有能力（如温度/模式/启停）时，在 Protocol Adapter 层做一次翻译，仍复用标准能力 UI。
4. **缺能力才扩规范**：只有确认出现「全站尚无的新能力」（如 `light_color` 彩光盘、`job_progress` 打印层数进度、摄像头预览）时，按顺序完成：
   - 更新本文档能力表（定义 ID、识别规则、安全策略）；
   - 新增 1 个通用原子 UI 组件（同步适配浅/深色模式）；
   - 接入 `src/capabilities.ts`、语音与自动化映射；
   - 让所有具备该能力的新老设备自动生效。
