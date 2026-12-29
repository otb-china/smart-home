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
