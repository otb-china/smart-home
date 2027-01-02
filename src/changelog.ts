import {features} from './features'

export type ChangeTag = '新增' | '优化' | '修复'
type FeatureKey = keyof typeof features

export type HighlightIcon = 'sparkles' | 'plug' | 'printer' | 'mic' | 'layout' | 'shield'
export type HighlightTone = 'teal' | 'amber' | 'sky' | 'violet'
export type HighlightTarget = 'smart' | 'printer' | 'plugs' | 'voice' | 'changelog'

export interface HighlightAction {
  label: string
  target: HighlightTarget
}

export interface ReleaseHighlightItem {
  icon: HighlightIcon
  tone: HighlightTone
  title: string
  desc: string
  requires?: readonly FeatureKey[]
  action?: HighlightAction
}

export interface ReleaseHighlight {
  headline: string
  subtitle?: string
  items: readonly ReleaseHighlightItem[]
}

export interface ChangeItem {
  tag: ChangeTag
  text: string
  requires?: readonly FeatureKey[]
}

export interface ReleaseNote {
  version: string
  date: string
  items: readonly ChangeItem[]
  highlight?: ReleaseHighlight
}

const RAW_RELEASES: readonly ReleaseNote[] = [
  {
    version: '1.0.37',
    date: '2027-01-02',
    items: [
      {tag: '优化', text: '优化移动网络与弱网重连体验：蜂窝网自动跳过内网超时等待、断线重连优先恢复核心设备并放宽远程心跳与同步容错，重连期间不再弹窗糊屏，轻点右上角「重连中」即可立即重试。'},
      {tag: '优化', text: '重塑「人感」弹窗：按有人/无人分组晨白卡片，右侧照度纵轴对齐，仅在低电量时按需提示。'},
      {tag: '优化', text: '加速拓竹打印机弹窗封面与消耗统计加载，并修复未知耗材误标为「透明」的问题。', requires: ['bambu']},
      {tag: '优化', text: '顶栏连接徽标准确识别直连本地状态，远程连接文案精简为「远程」。'}
    ],
    highlight: {
      headline: '外网更稳，人感与打印更清爽',
      subtitle: '挑出本次值得留意的改进，点开查看后自动回到这里',
      items: [
        {
          icon: 'shield',
          tone: 'teal',
          title: '5G 弱网抗重连与顶栏点按重试',
          desc: '关闭 Wi-Fi 后自动跳过内网探测等待、断线优先恢复核心设备，重连时不再弹窗挡屏，轻点右上角「重连中」即可手动重试。'
        },
        {
          icon: 'layout',
          tone: 'sky',
          title: '「人感」弹窗全新分组卡片',
          desc: '有人/无人一眼区分，照度纵轴清晰对齐，正常电量不再刷屏，低电量才柔色提醒。'
        },
        {
          icon: 'printer',
          tone: 'amber',
          title: '打印机弹窗秒开与耗材识别修复',
          desc: '封面图与消耗数据本地缓存复用，同时修复未识别料盘误显示为「透明」的问题。',
          requires: ['bambu'],
          action: {label: '看打印机', target: 'printer'}
        }
      ]
    }
  },
  {
    version: '1.0.36',
    date: '2027-01-02',
    items: [
      {
        tag: '优化',
        text: '短暂重连时保留设备页面，网络变化后优先复核内网连接'
      }
    ]
  },
  {
    version: '1.0.35',
    date: '2027-01-02',
    items: [
      {tag: '新增', text: '能耗弹窗右上角新增「刷新」按钮，缴费后可一键实时重查电费及水气余额，并提示是否已入账变化。', requires: ['electricity']},
      {tag: '新增', text: '新增版本「新变化」轻引导抽屉：重点更新后温和提示核心变化，支持直达体验、返回继续导览并标记已看。'},
      {tag: '新增', text: '语音创建规则支持拓竹打印机照明联动与冷却自动断电，并加强冷却断电安全复核。', requires: ['bambu']},
      {tag: '优化', text: '加强摄像头画面超时与重试清理、手机端局部状态刷新与控制回报稳定性，并精简灯光编辑底栏。'}
    ],
    highlight: {
      headline: '缴费即刷，升级更顺手',
      subtitle: '挑出本次值得留意的新变化，看完返回自动回到这里',
      items: [
        {
          icon: 'plug',
          tone: 'teal',
          title: '能耗弹窗一键实时刷新余额',
          desc: '交完电费、燃气或水费后无需进 HA 后台，点开首页「能耗」右上角「刷新」即可立刻重查余额。',
          requires: ['electricity']
        },
        {
          icon: 'printer',
          tone: 'amber',
          title: '打印机语音照明联动与冷却断电',
          desc: '支持语音直出打印照明联动和喷嘴冷却后自动断电规则，并增强断电前的安全状态复核。',
          requires: ['bambu'],
          action: {label: '智能页', target: 'smart'}
        },
        {
          icon: 'sparkles',
          tone: 'sky',
          title: '新变化导览与手机流畅度优化',
          desc: '重点版本自带轻导览并支持返回续看，同时优化手机端局部刷新、设备回报与视频画面重试。',
          action: {label: '看日志', target: 'changelog'}
        }
      ]
    }
  },
  {
    version: '1.0.34',
    date: '2027-01-01',
    items: [
      {tag: '新增', text: '语音控制全面接入关联插座防护：批量关插座自动跳过已绑定设备的插座，点名给运行中设备断电会语音拦截防误断。'},
      {tag: '新增', text: '语音在保持打印任务严格只读的前提下，支持直接查询和开关拓竹打印机腔体照明，以及安全查询与通断其关联电源。', requires: ['bambu']},
      {tag: '优化', text: '设备弹窗与二级页面升级按需懒加载、空闲预热与发版后旧缓存自动恢复，提升手机首屏打开速度，并修复电量条渐变与深色模式细节。'}
    ],
    highlight: {
      headline: '更安全，也更轻快',
      subtitle: '挑出本次值得留意的新变化，点按可直接去体验',
      items: [
        {
          icon: 'shield',
          tone: 'teal',
          title: '关联插座全链路防误断电',
          desc: '插座关联到设备后自动退出批量总控；运行中或高温时，手动点击与语音控制均会拦截防误断。',
          action: {label: '查看插座', target: 'plugs'}
        },
        {
          icon: 'printer',
          tone: 'amber',
          title: '拓竹打印机新视觉与照明联动',
          desc: '放大机身配悬浮温控胶囊，支持单次耗材与电费统计；语音可开关腔体照明或直出冷却断电规则。',
          requires: ['bambu'],
          action: {label: '去看看', target: 'printer'}
        },
        {
          icon: 'sparkles',
          tone: 'sky',
          title: '首屏按需加载，切页更跟手',
          desc: '设备弹窗与二级页面改为按需分包与空闲预热，发版后旧缓存可自动平滑恢复。',
          action: {label: '智能页', target: 'smart'}
        }
      ]
    }
  },
  {
    version: '1.0.33',
    date: '2027-01-01',
    items: [
      {tag: '新增', text: '关联插座断电保护扩展至洗衣机、干衣机、电饭煲、水壶与热水器，运行中切电源会自动二次确认防误断电。'},
      {tag: '新增', text: '智能数值触发开放拓竹喷嘴、热床与腔体温度，支持打印完成冷却后自动断电，同时排除打印机内部温湿度干扰室内环境统计。', requires: ['bambu']},
      {tag: '修复', text: '补齐深色模式部分弹窗卡片底色变量，并完成实时画面、单次消耗及主界面/智能页模块轻量化拆分。'}
    ]
  },
  {
    version: '1.0.32',
    date: '2026-12-31',
    items: [
      {tag: '优化', text: '拓竹打印机顶部改用放大机身主视觉与四角单行磨砂悬浮温控胶囊，浅深模式统一极简仪器质感。', requires: ['bambu']}
    ]
  },
  {
    version: '1.0.31',
    date: '2026-12-31',
    items: [
      {tag: '新增', text: '拓竹打印完成提醒支持附带本次耗材克数、耗电度数与估算金额，弹窗内可直接配置各材质单价与电价并查看近期消耗记录。', requires: ['bambu', 'electricity']},
      {tag: '优化', text: '精简拓竹打印机任务卡并统一四角温控为等宽柔和标签，同时放宽顶部留白与语音提醒听写纠错。', requires: ['bambu']}
    ]
  },
  {
    version: '1.0.30',
    date: '2026-12-31',
    items: [
      {tag: '新增', text: '智能插座支持关联分配给指定设备：绑定后自动隐藏独立插座并排除在插座总控外，供电开关与实时功率直接并入目标设备卡片与弹窗。'},
      {tag: '优化', text: '拓竹打印机弹窗收拢照明、画面与关联电源为机身下方轻胶囊，展示耗材中文颜色名并柔化视觉质感，同时加入打印中及喷嘴高温断电二次确认。', requires: ['bambu']},
      {tag: '新增', text: '自动化动作支持控制拓竹腔体照明，可创建打印开始自动开灯、结束自动关灯等规则。', requires: ['bambu']}
    ]
  },
  {
    version: '1.0.29',
    date: '2026-12-31',
    items: [
      {tag: '优化', text: '拓竹打印机弹窗改为顶部无框立体机身主视觉与柔和青灰字色，任务卡下置并精简为只读状态条。', requires: ['bambu']},
      {tag: '优化', text: '自动去除拓竹任务名中切片软件附加的重复后缀，并移除无实用操作的历史封面展开。', requires: ['bambu']}
    ]
  },
  {
    version: '1.0.28',
    date: '2026-12-31',
    items: [
      {tag: '优化', text: '拓竹打印机弹窗升级为机身立体视图与四角温控总览，统一照明、实时画面与立体料盘排版。', requires: ['bambu']},
      {tag: '新增', text: '拓竹打印机支持在详情中切换打印速度档位，并精简无关风扇与只读速度项。', requires: ['bambu']}
    ]
  },
  {
    version: '1.0.27',
    date: '2026-12-31',
    items: [
      {tag: '修复', text: '拓竹「画面」可播放实时视频，播放失败时自动切换为定时刷新的图片。', requires: ['bambu']},
      {tag: '新增', text: '拓竹「模型」支持横向浏览中枢缓存的历史封面，点「当前」即可返回。', requires: ['bambu']},
      {tag: '优化', text: '点击「我的家」主卡统一打开概览，品牌卡片补充房间数，减少误触。'}
    ]
  },
  {
    version: '1.0.26',
    date: '2026-12-30',
    items: [
      {tag: '优化', text: '「我的家」主卡精简为设备、房间、品牌三列概览并支持点击直达，品牌明细收纳至弹窗查看。'},
      {tag: '优化', text: '默认隐藏设备弹窗底部的原始「全部状态」列表，需要排障时可在开发者模式一键开启。'},
      {tag: '优化', text: '精简开发者工具页排版，聚焦自动化自检与控制耗时诊断。'}
    ]
  },
  {
    version: '1.0.25',
    date: '2026-12-30',
    items: [
      {tag: '新增', text: '拓竹打印机详情接入腔灯开关、实时画面、模型预览与打印完成提醒，并按实际进料准确显示外置料盘。', requires: ['bambu']},
      {tag: '优化', text: '开发者工具升级为独立二级页面，统一分组卡片与浅/深色排版。'}
    ]
  },
  {
    version: '1.0.24',
    date: '2026-12-30',
    items: [
      {tag: '优化', text: '拓竹打印机自动合并耗材箱与左右外置料盘，详情页同屏展示各槽耗材、余量与双喷嘴温度。', requires: ['bambu']},
      {tag: '优化', text: '在家优先回切局域网直连，重连后自动复核并补全设备状态。'},
      {tag: '优化', text: '收紧提醒跳转与设备控制规则校验，提升日常运行稳定性。'}
    ]
  },
  {
    version: '1.0.23',
    date: '2026-12-30',
    items: [
      {tag: '修复', text: '恢复栖光新站的云语音解析和拟人播报。', requires: ['cloudAI']},
      {tag: '优化', text: '点击手机提醒直接打开栖光新站。', requires: ['phonePush']}
    ]
  },
  {
    version: '1.0.22',
    date: '2026-12-30',
    items: [
      {
        tag: '优化',
        text: 'Phase3B: 补齐输入源/多位插排并抽离灯具控制与耗材通用组件'
      },
      {
        tag: '优化',
        text: 'Phase3: 补齐彩光与3D打印能力并打通卡片/语音/自动化四端统一适配'
      },
      {
        tag: '优化',
        text: 'Phase2C: 精简通用家电/扫地机/墙壁开关面板并完善倒计时与基站集尘能力'
      }
    ]
  },
  {
    version: '1.0.21',
    date: '2026-12-30',
    items: [
      {tag: '优化', text: '栖光启用独立网址，首次打开需重新登录'},
      {tag: '优化', text: '扫地机进度长时间停滞或与基站状态矛盾时，提示状态待核实'},
      {tag: '优化', text: '统一家电、插座和传感器详情中的电量、时间线与操作控件'}
    ]
  },
  {
    version: '1.0.20',
    date: '2026-12-30',
    items: [
      {tag: '优化', text: '短期登录凭据、设备清单和户型图只在当前标签页缓存'},
      {tag: '优化', text: '云端语音改用短时授权，授权失败时保留本地语音能力', requires: ['cloudAI']},
      {tag: '优化', text: '更准确地识别“几分钟后叫我”，减少误设每日提醒'},
      {tag: '优化', text: '识别拓竹打印机品牌，区分温湿度设备', requires: ['bambu']}
    ]
  },
  {
    version: '1.0.19',
    date: '2026-12-29',
    items: [
      {
        tag: '修复',
        text: '修复中枢网关接入方式空值导致IP前出现孤立冒号'
      },
      {
        tag: '修复',
        text: '移除主动提醒列表右侧快捷勾选防误触',
        requires: ['phonePush']
      }
    ]
  },
  {
    version: '1.0.18',
    date: '2026-12-29',
    items: [
      {
        tag: '优化',
        text: '提醒方式升级为「智能提醒 / 仅手机 / 固定音箱」三分类，支持固定音箱多选同时播报',
        requires: ['phonePush']
      },
      {
        tag: '优化',
        text: '「免打扰」开关外置到主行并改为原地展开选时段（含常用预设与自定义调整），统一提醒页全部折叠箭头样式与纵轴对齐',
        requires: ['phonePush']
      },
      {
        tag: '修复',
        text: '修复门锁与扫地机耗材的主动提醒误报，并同步最新低电量与耗材预警阈值至中枢',
        requires: ['phonePush', 'electricity']
      }
    ]
  },
  {
    version: '1.0.17',
    date: '2026-12-29',
    items: [
      {
        tag: '修复',
        text: '消除进入页面与连上中枢瞬间的加载闪烁，等首批设备状态就位后再平滑展示完整内容'
      },
      {
        tag: '优化',
        text: '提醒页极简重构为单张分组卡与一体分段控件，并补齐「我的」与「提醒」页手风琴顺滑展开动画'
      },
      {
        tag: '优化',
        text: '合并音箱与主动推送为统一「免打扰」时段，清晰区分智能提醒与固定音箱播报，关闭主动提醒时隐藏冗余箭头',
        requires: ['phonePush']
      },
      {
        tag: '修复',
        text: '修复主动提醒设备列表未同步合并房间与海尔默认房间、误归入「未分区」的问题',
        requires: ['phonePush']
      },
      {
        tag: '优化',
        text: '全站残留的系统原生下拉框（干衣机全部程序、扫地机多地图与设备详情）全部替换为统一自定义底部选择器'
      }
    ]
  },
  {
    version: '1.0.16',
    date: '2026-12-29',
    items: [
      {
        tag: '优化',
        text: '「主动提醒」子项的全选与半选升级为圆形三态勾选（对勾 / 横杠 / 空心圆），与设备列表视觉语言统一',
        requires: ['phonePush']
      },
      {
        tag: '优化',
        text: '进一步精简「我的」页冗余文字：去掉账号弹窗顶部多余标题与音色选择底部的静态提示文案'
      }
    ]
  },
  {
    version: '1.0.15',
    date: '2026-12-29',
    items: [
      {
        tag: '优化',
        text: '网络重连与首次连接改为整页轻磨砂加载遮罩，去掉弹窗式黄色断线告警，超时时提供重试与跳过入口'
      },
      {
        tag: '优化',
        text: '针对鸿蒙等窄视口手机优化页边距、行高与卡片比例，同时同步调优拖角改尺寸手感，画面更舒展匀称'
      },
      {
        tag: '优化',
        text: '环境状态条改为仅在全屋首页展示，并进一步精简「首页」管理里的灯光与开关数量文案'
      },
      {
        tag: '修复',
        text: '统一科沃斯基站状态中文显示，并修复海尔设备改名后未分区时丢失默认房间归属的问题'
      }
    ]
  },
  {
    version: '1.0.14',
    date: '2026-12-29',
    items: [
      {
        tag: '优化',
        text: '登录页重构为居中极简卡片，去掉多余的「修改地址」按钮并统一为自定义滑动开关'
      },
      {
        tag: '修复',
        text: '「切换账号」不再先退出登录，完成新账号授权后再切换，取消或返回可继续保留原账号'
      },
      {
        tag: '优化',
        text: '首页室内温度、湿度与空气质量改为等宽居中排布，视觉更匀称'
      },
      {
        tag: '优化',
        text: '首页卡片、详情弹窗与「首页」管理统一精简为二字短名（环境 / 天气 / 能耗 / 插座 / 人感 / 异常 / 离线）'
      }
    ]
  },
  {
    version: '1.0.13',
    date: '2026-12-29',
    items: [
      {
        tag: '优化',
        text: '语音控制弹窗视觉升级：顶栏统一为三钮并由更多菜单收纳隐藏光环与清空记录，底部说话条升级为栖光黛青主焦胶囊'
      },
      {
        tag: '优化',
        text: '「账号与中枢」与顶栏进一步精简：管理 HA 收为右上角小胶囊、去掉冗余项，顶栏统一展示在线状态与快捷同步'
      },
      {
        tag: '优化',
        text: '首页家庭能耗外卡金额改为取整一览，点开详情弹窗保留完整精确小数',
        requires: ['electricity', 'gas', 'water']
      }
    ]
  },
  {
    version: '1.0.12',
    date: '2026-12-29',
    items: [
      {
        tag: '新增',
        text: '家庭能耗升级：接入燃气与水费账户，支持余额与上期金额一览、月度/账期趋势图、历史账单及弹窗内左右滑动切换表计',
        requires: ['electricity', 'gas', 'water']
      },
      {
        tag: '优化',
        text: '全站深色主题深度打磨：统一图标底托与弹窗雾化遮罩，柔化深色下扫地机地图与各控件夜间对比度'
      },
      {
        tag: '优化',
        text: '首页切房间与弹窗横滑重写为直写 GPU 合成动画，支持瞬时甩动切换，滑动更轻快跟手'
      },
      {
        tag: '优化',
        text: '「我的」页与顶栏更清爽：状态徽标精简为本地/远程，「管理 HA」与链路详情收纳至「账号与中枢」'
      },
      {
        tag: '优化',
        text: '提醒中心改为手风琴分组，精简主动提醒为低电量、耗材与离线三项兜底，支持自定义阈值与勿扰时段',
        requires: ['phonePush']
      },
      {
        tag: '新增',
        text: '点击版本号可随时查看功能更新日志'
      },
      {
        tag: '修复',
        text: '修复页面刷新未自动同步最新设备清单的问题，保持缓存秒开并在后台自动拉取最新注册表'
      }
    ]
  },
  {
    version: '1.0.11',
    date: '2026-12-27',
    items: [
      {
        tag: '优化',
        text: '收紧室内环境状态条运行态留白，手机端自动贴合内容高度'
      },
      {
        tag: '新增',
        text: '智能自动化支持多条件组合触发、分时动作、暂挂、规则模拟与旧规则选升'
      },
      {
        tag: '优化',
        text: '首页环境状态条支持自由拖拽排序与三档尺寸调节，全屋卡片统一编辑手感'
      }
    ]
  }
]

export function visibleReleases(): ReleaseNote[] {
  return RAW_RELEASES
    .map(r => {
      const items = r.items.filter(item => !item.requires || item.requires.every(k => features[k]))
      const hlItems = r.highlight?.items.filter(item => !item.requires || item.requires.every(k => features[k]))
      const highlight = r.highlight && hlItems && hlItems.length
        ? {...r.highlight, items: hlItems}
        : undefined
      return {...r, items, ...(highlight ? {highlight} : {highlight: undefined})}
    })
    .filter(r => r.items.length > 0)
}
