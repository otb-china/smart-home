import {features} from './features'

export type ChangeTag = '新增' | '优化' | '修复'
type FeatureKey = keyof typeof features

export interface ChangeItem {
  tag: ChangeTag
  text: string
  requires?: readonly FeatureKey[]
}

export interface ReleaseNote {
  version: string
  date: string
  items: readonly ChangeItem[]
}

const RAW_RELEASES: readonly ReleaseNote[] = [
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
    .map(r => ({
      ...r,
      items: r.items.filter(item => !item.requires || item.requires.every(k => features[k]))
    }))
    .filter(r => r.items.length > 0)
}
