import type {
  AccountStatus, AdminAccount, AppUser, Banner, DashboardStats, ExportTask, Feedback, FoodCategory, FoodItem,
  FoodTag, FoodTagSavePayload,
  HealthArchive, MediaFile, News, NineSlotDayRow, NineSlotRecord, NineSlotResult, OperationLog, Role, SysConfig,
  UserCancellationTrace
} from '@/types'
import { bloodTypeLabel } from '@/utils/format'

/* ============================================================
   纯前端 Mock 数据层
   - 数据写入 localStorage 持久化（key: kt_admin_db_v1）
   - 所有方法返回 Promise + 少量延迟，模拟真实接口
   - 后续接入真实后端时，仅需替换本文件实现
   ============================================================ */

const DB_KEY = 'kt_admin_db_v1'
const delay = (ms = 160) => new Promise((r) => setTimeout(r, ms))
function pageOf<T>(records: T[], pageNum = 1, pageSize = 20) {
  const start = (pageNum - 1) * pageSize
  return {
    pageNum,
    pageSize,
    total: records.length,
    pages: Math.ceil(records.length / pageSize),
    records: records.slice(start, start + pageSize)
  }
}
const d2 = (n: number) => String(n).padStart(2, '0')
const date = (day: number) => `2026-09-${d2(day)}`
const daysAgo = (n: number) => {
  const dt = new Date('2026-09-20T10:00:00')
  dt.setDate(dt.getDate() - n)
  return `${dt.getFullYear()}-${d2(dt.getMonth() + 1)}-${d2(dt.getDate())} ${d2(dt.getHours())}:${d2(dt.getMinutes())}`
}

/** 相对真实时钟的天数偏移：注销倒计时按当前时间渲染，不能用固定基准日 */
const daysFromNow = (n: number) => {
  const dt = new Date(Date.now() + n * 86_400_000)
  return `${dt.getFullYear()}-${d2(dt.getMonth() + 1)}-${d2(dt.getDate())} ${d2(dt.getHours())}:${d2(dt.getMinutes())}`
}

const DAY_MS = 86_400_000

let seq = 100

/**
 * 注销流程测试账号（固定 id 段 901+）。覆盖四种形态：
 * 可恢复(剩 6 天)、可恢复(剩 1 天)、已过反悔期、超期未清理，外加一个已完成注销的历史账号。
 * 倒计时时间基于真实时钟计算，保证本地 Mock 打开即是当前窗口。
 */
function cancelFixtures(): Array<AppUser & MockHealthExtra> {
  const DAY = 86_400_000
  const base = Date.now()
  return [
    {
      id: 901, username: 'cancel_1d', nickname: '注销测试·剩6天', avatarText: '注',
      phone: '13800000901', age: 34, diabetesType: '2 型糖尿病',
      status: 'disabled', accountStatus: 4, registeredAt: daysFromNow(-120), lastActiveAt: daysFromNow(-8),
      recordCount: 42, mealCount: 26, compliance: 62,
      cancelApplyTime: daysFromNow(-1), cancelDeadlineAt: base + 6 * DAY, cancelPurgeEligibleAt: base + 7 * DAY,
      cancelRecoverable: true, cancelPurgeOverdue: false, recoverToStatus: 1,
      cancelReasonCode: 2, cancelVerifyChannel: 1, cancelExecutedAt: null
    },
    {
      id: 902, username: 'cancel_6d', nickname: '注销测试·剩1天', avatarText: '销',
      phone: '13800000902', age: 51, diabetesType: '1 型糖尿病',
      status: 'disabled', accountStatus: 4, registeredAt: daysFromNow(-300), lastActiveAt: daysFromNow(-7),
      recordCount: 186, mealCount: 97, compliance: 78,
      cancelApplyTime: daysFromNow(-6), cancelDeadlineAt: base + DAY, cancelPurgeEligibleAt: base + 2 * DAY,
      cancelRecoverable: true, cancelPurgeOverdue: false, recoverToStatus: 0,
      cancelReasonCode: 3, cancelVerifyChannel: 3, cancelExecutedAt: null
    },
    {
      id: 903, username: 'cancel_expired', nickname: '注销测试·已过反悔期', avatarText: '悔',
      phone: '13800000903', age: 29, diabetesType: '妊娠期高血糖',
      status: 'disabled', accountStatus: 4, registeredAt: daysFromNow(-90), lastActiveAt: daysFromNow(-9),
      recordCount: 18, mealCount: 12, compliance: 45,
      cancelApplyTime: daysFromNow(-9), cancelDeadlineAt: base - 2 * DAY, cancelPurgeEligibleAt: base - DAY,
      cancelRecoverable: false, cancelPurgeOverdue: false, recoverToStatus: 1,
      cancelReasonCode: 1, cancelVerifyChannel: 2, cancelExecutedAt: null
    },
    {
      id: 904, username: 'cancel_overdue', nickname: '注销测试·超期未清理', avatarText: '超',
      phone: '13800000904', age: 63, diabetesType: '2 型糖尿病',
      status: 'disabled', accountStatus: 4, registeredAt: daysFromNow(-400), lastActiveAt: daysFromNow(-20),
      recordCount: 320, mealCount: 140, compliance: 55,
      cancelApplyTime: daysFromNow(-15), cancelDeadlineAt: base - 8 * DAY, cancelPurgeEligibleAt: base - 8 * DAY,
      cancelRecoverable: false, cancelPurgeOverdue: true, recoverToStatus: 1,
      cancelReasonCode: 4, cancelVerifyChannel: 1, cancelExecutedAt: null
    },
    {
      id: 905, username: 'cancel_done', nickname: '注销测试·已注销', avatarText: '已',
      phone: '13800000905', age: 40, diabetesType: '糖耐量异常',
      status: 'disabled', accountStatus: 3, registeredAt: daysFromNow(-260), lastActiveAt: daysFromNow(-30),
      recordCount: 8, mealCount: 3, compliance: 30,
      cancelApplyTime: null, cancelDeadlineAt: null, cancelPurgeEligibleAt: null,
      cancelRecoverable: undefined, cancelPurgeOverdue: undefined, recoverToStatus: null,
      cancelReasonCode: null, cancelVerifyChannel: null, cancelExecutedAt: daysFromNow(-30)
    }
  ]
}

/** 老 Mock 缓存里没有这批账号时补进去（已存在则不重复添加） */
function withCancelFixtures(list: Array<AppUser & MockHealthExtra>): Array<AppUser & MockHealthExtra> {
  const ids = new Set(list.map((u) => u.id))
  return [...list, ...cancelFixtures().filter((u) => !ids.has(u.id))]
}

/** Mock 专用档案字段：真实用户列表接口不下发生日/血型，这里仅为档案页提供模拟值 */
interface MockHealthExtra {
  birthDate?: string
  birthPrecision?: number
  bloodType?: number
  residence?: string
  occupation?: string
}

interface DBShape {
  accounts: AdminAccount[]
  users: Array<AppUser & MockHealthExtra>
  news: News[]
  banners: Banner[]
  media: MediaFile[]
  categories: FoodCategory[]
  foods: FoodItem[]
  /** 成分属性标签字典（与后端 food_tag 同结构） */
  foodTags: FoodTag[]
  feedback: Feedback[]
  exports: ExportTask[]
  config: SysConfig
  logs: OperationLog[]
}

const CHANNELS: string[] = ['企业动态', '行业快讯', '设备新知', '控糖科普']

function seed(): DBShape {
  const users: Array<AppUser & MockHealthExtra> = Array.from({ length: 38 }, (_, i) => {
    const id = i + 1
    const names = ['吴先生', '李阿姨', '陈师傅', '王老师', '张叔', '刘姐', '赵同学', '孙女士', '周大爷', '郑大哥']
    const n = i % names.length
    const accountStatus: AccountStatus = i % 23 === 0 ? 0 : 1
    // 每 5 个用户留空档案新字段，用于验证「未填写」分支
    const hasHealthExtra = i % 5 !== 0
    return {
      id,
      username: `user_${1000 + i}`,
      nickname: i < 10 ? names[n] : `糖友${1000 + i}`,
      avatarText: (names[n] || '友').slice(0, 1),
      phone: `138${d2(i)}${String(1000 + i * 7).slice(0, 6)}`,
      age: 38 + ((i * 7) % 34),
      birthDate: hasHealthExtra ? `19${60 + (i % 35)}-${d2((i % 12) + 1)}-${d2((i % 27) + 1)}` : undefined,
      birthPrecision: hasHealthExtra ? (i % 7 === 0 ? 0 : 1) : undefined,
      bloodType: hasHealthExtra ? i % 5 : undefined,
      residence: hasHealthExtra ? ['杭州', '南京', '成都', '广州'][i % 4] : '',
      occupation: hasHealthExtra ? ['教师', '退休', '工程师', '职员'][i % 4] : '',
      diabetesType: ['1 型糖尿病', '2 型糖尿病', '妊娠期高血糖', '糖耐量异常'][i % 4],
      status: accountStatus === 1 ? 'enabled' : 'disabled',
      accountStatus,
      registeredAt: daysAgo((i * 3) % 60),
      lastActiveAt: daysAgo(i % 5),
      recordCount: 2 + ((i * 13) % 200),
      mealCount: 1 + ((i * 9) % 120),
      compliance: 40 + ((i * 17) % 56)
    }
  })
  users.push(...cancelFixtures())

  const news: News[] = [
    {
      id: 1, title: '餐后血糖为什么会飙升？三步稳住波动', summary: '餐后血糖波动常见于精制主食过量与进餐过快。',
      channel: '控糖科普', type: 'article', coverUrl: '/img/news-1.svg', coverText: '科普', content:
        '一、先看主食：把精白米面换成杂粮饭或全麦，同样一碗，升糖更平缓。\n二、再看顺序：先吃菜、再吃肉、最后吃主食，能明显降低餐后峰值。\n三、最后看量：宁可少一点、慢一点，吃完再根据下一餐前的血糖微调。\n\n本文仅供健康管理参考，不构成医疗建议。',
      status: 'published', publishAt: '2026-09-18 09:20', views: 1286, likes: 86, collects: 42, createdAt: '2026-09-16 15:02', updatedAt: '2026-09-18 09:20'
    },
    {
      id: 2, title: '指血与 CGM 怎么配合使用更省心', summary: '指血校准准、CGM 看趋势。',
      channel: '设备新知', type: 'video', coverUrl: '/img/news-2.svg', coverText: '▶', videoUrl: '/video/demo.mp4',
      content: '指血血糖仪负责关键节点校准，CGM 负责观察 24 小时趋势。两者配合，早上空腹校准一次即可安心一整天。',
      status: 'published', publishAt: '2026-09-16 10:30', views: 864, likes: 52, collects: 18, createdAt: '2026-09-14 11:00', updatedAt: '2026-09-16 10:30'
    },
    {
      id: 3, title: '慧科未来发布控糖助手新版本', summary: '九时段记录与拍食物估糖全新体验上线。',
      channel: '企业动态', type: 'article', coverUrl: '/img/news-3.svg', coverText: '动态',
      content: '新版本围绕“记录—分析—建议—追踪”主循环升级：九时段血糖记录支持拍食物估算大概血糖，AI 对话更懂你的档案。',
      status: 'published', publishAt: '2026-09-12 08:00', views: 2410, likes: 168, collects: 90, createdAt: '2026-09-10 09:30', updatedAt: '2026-09-12 08:00'
    },
    {
      id: 4, title: '连续 7 天空腹血糖达标，这些习惯帮了大忙', summary: '一位 2 型糖友的控糖周记。',
      channel: '行业快讯', type: 'article', coverUrl: '/img/news-4.svg', coverText: '快讯',
      content: '固定的起床与用药时间、晚饭后散步 30 分钟、每餐前拍一张餐食照片做估糖对照，是他坚持下来的三个小习惯。',
      status: 'published', publishAt: '2026-09-08 14:00', views: 731, likes: 45, collects: 30, createdAt: '2026-09-07 16:20', updatedAt: '2026-09-08 14:00'
    },
    {
      id: 5, title: '拟上线：低 GI 主食专题栏目', summary: '内容团队正在筹备低 GI 主食测评专题。',
      channel: '企业动态', type: 'article', coverUrl: '/img/news-5.svg', coverText: '预告',
      content: '计划每周更新两款低 GI 主食的吃法与估糖对照，欢迎在意见反馈中告诉我们你想看的内容。',
      status: 'draft', publishAt: '', views: 0, likes: 0, collects: 0, createdAt: '2026-09-19 10:00', updatedAt: '2026-09-19 10:00'
    }
  ]

  const banners: Banner[] = [
    { id: 1, title: '拍食物 · 估血糖', image: '/img/banner-1.svg', linkType: 'article', linkValue: '3', sort: 1, enabled: true, remark: '引导页轮播' },
    { id: 2, title: 'AI 控糖助手 2.0', image: '/img/banner-2.svg', linkType: 'url', linkValue: 'https://example.com/guide', sort: 2, enabled: true, remark: '' },
    { id: 3, title: '控糖科普周报', image: '/img/banner-3.svg', linkType: 'article', linkValue: '1', sort: 3, enabled: true, remark: '' }
  ]

  const categories: FoodCategory[] = [
    { id: 1, name: '主食类', sort: 1 },
    { id: 2, name: '肉蛋类', sort: 2 },
    { id: 3, name: '蔬菜类', sort: 3 },
    { id: 4, name: '水果类', sort: 4 },
    { id: 5, name: '奶类', sort: 5 }
  ]

  const foods: FoodItem[] = [
    { id: 1, name: '米饭', categoryId: 1, categoryName: '主食类', carbs: 25.9, cal: 116, gi: 83, image: '/img/food-rice.svg', description: '熟米饭，约 100g/碗', enabled: true, updatedAt: daysAgo(3) },
    { id: 2, name: '燕麦', categoryId: 1, categoryName: '主食类', carbs: 66.3, cal: 367, gi: 55, image: '/img/food-oat.svg', description: '燕麦片（干重）', enabled: true, updatedAt: daysAgo(3) },
    { id: 3, name: '面条', categoryId: 1, categoryName: '主食类', carbs: 55.0, cal: 284, gi: 81, image: '/img/food-noodle.svg', description: '煮面条（湿重参考）', enabled: true, updatedAt: daysAgo(2) },
    { id: 4, name: '馒头', categoryId: 1, categoryName: '主食类', carbs: 47.0, cal: 221, gi: 88, image: '/img/food-bun.svg', description: '白面馒头', enabled: true, updatedAt: daysAgo(2) },
    { id: 5, name: '鸡胸肉', categoryId: 2, categoryName: '肉蛋类', carbs: 0, cal: 133, gi: null, image: '/img/food-chicken.svg', description: '熟鸡胸肉', enabled: true, updatedAt: daysAgo(6) },
    { id: 6, name: '鸡蛋', categoryId: 2, categoryName: '肉蛋类', carbs: 1.1, cal: 144, gi: null, image: '/img/food-egg.svg', description: '一个约 50g', enabled: true, updatedAt: daysAgo(6) },
    { id: 7, name: '西兰花', categoryId: 3, categoryName: '蔬菜类', carbs: 4.3, cal: 34, gi: 15, image: '/img/food-broccoli.svg', description: '清炒或白灼', enabled: true, updatedAt: daysAgo(4) },
    { id: 8, name: '苹果', categoryId: 4, categoryName: '水果类', carbs: 13.7, cal: 52, gi: 36, image: '/img/food-apple.svg', description: '中等大小 200g', enabled: true, updatedAt: daysAgo(1) },
    { id: 9, name: '香蕉', categoryId: 4, categoryName: '水果类', carbs: 22.8, cal: 89, gi: 52, image: '/img/food-banana.svg', description: '中等大小 120g', enabled: true, updatedAt: daysAgo(1) },
    { id: 10, name: '牛奶', categoryId: 5, categoryName: '奶类', carbs: 4.8, cal: 54, gi: 27, image: '/img/food-milk.svg', description: '纯牛奶 100ml', enabled: true, updatedAt: daysAgo(5) }
  ]

  /** 与 V128 + V138 种子一致的六个内置标签；foodCount 在 listFoodTags 里实时算。 */
  const foodTags: FoodTag[] = [
    { id: 1, tagCode: 'ADDED_SUGAR', tagName: '添加糖', tagGroup: 'SUGAR', direction: 'RISK', priority: 10, copyTpl: '检测到添加糖（{foodNames}），这类成分常见于餐后上升较快的餐次。', enabled: true, foodCount: 0, suitabilityTier: 'HIGH', suitabilityAdviceText: null, builtIn: true },
    { id: 2, tagCode: 'REFINED_CARB', tagName: '精制主食', tagGroup: 'CARB_QUALITY', direction: 'RISK', priority: 20, copyTpl: '检测到精制主食（{foodNames}），是餐后血糖上升的常见碳水来源。', enabled: true, foodCount: 0, suitabilityTier: 'HIGH', suitabilityAdviceText: null, builtIn: true },
    { id: 3, tagCode: 'HIGH_STARCH_VEG', tagName: '高淀粉蔬菜', tagGroup: 'CARB_QUALITY', direction: 'RISK', priority: 30, copyTpl: '检测到高淀粉蔬菜（{foodNames}），这类成分是容易被忽略的主食级碳水。', enabled: true, foodCount: 0, suitabilityTier: 'MODERATE', suitabilityAdviceText: null, builtIn: true },
    { id: 4, tagCode: 'FRIED', tagName: '油炸', tagGroup: 'FAT_PROTEIN', direction: 'RISK', priority: 40, copyTpl: '检测到油炸成分（{foodNames}），可能使餐后血糖延迟升高并持续较久。', enabled: true, foodCount: 0, suitabilityTier: 'HIGH', suitabilityAdviceText: null, builtIn: true },
    { id: 5, tagCode: 'HIGH_FAT_PROTEIN', tagName: '高蛋白', tagGroup: 'FAT_PROTEIN', direction: 'NEUTRAL', priority: 50, copyTpl: '该餐含高蛋白成分（{foodNames}），可能解释餐后血糖延迟升高或持续偏高。', enabled: true, foodCount: 0, suitabilityTier: null, suitabilityAdviceText: null, builtIn: true },
    { id: 6, tagCode: 'FIBER', tagName: '膳食纤维', tagGroup: 'FIBER', direction: 'POSITIVE', priority: 60, copyTpl: '该餐含膳食纤维（{foodNames}），有助于延缓餐后血糖上升。', enabled: true, foodCount: 0, suitabilityTier: null, suitabilityAdviceText: null, builtIn: true }
  ]

  // 给种子食物挂上人工标签，本地 mock 可直接验证 chip 展示与标签筛选
  const seedTagCodes: Record<number, string[]> = {
    1: ['REFINED_CARB'],
    4: ['REFINED_CARB'],
    5: ['HIGH_FAT_PROTEIN'],
    7: ['FIBER']
  }
  foods.forEach((food) => {
    const codes = seedTagCodes[food.id] || []
    food.tagCodes = codes
    food.tags = codes.map((code) => {
      const tag = foodTags.find((t) => t.tagCode === code)!
      return { tagCode: code, tagName: tag.tagName, direction: tag.direction as 'RISK' | 'NEUTRAL' | 'POSITIVE', enabled: tag.enabled }
    })
  })

  const feedback: Feedback[] = [
    { id: 1, userId: 3, userName: '陈师傅', type: '产品建议', content: '希望拍照估糖能区分“饭量大小”，我吃半碗和一碗估算应该不一样。', contact: '', status: 'received', reply: '', createdAt: '2026-09-19 09:12', processedAt: '' },
    { id: 2, userId: 6, userName: '刘姐', type: 'Bug问题', content: '九节点页面早餐后的图标点击没有反应，麻烦看下。', contact: '13800000006', status: 'done', reply: '已复现，正在修复该节点跳转问题。', createdAt: '2026-09-18 20:03', processedAt: '2026-09-19 10:00' },
    { id: 3, userId: 12, userName: '糖友1011', type: '功能诉求', content: '希望增加更丰富的控糖科普内容。', contact: '', status: 'done', reply: '已收录需求，感谢建议！', createdAt: '2026-09-15 11:40', processedAt: '2026-09-16 09:30' },
    { id: 4, userId: 8, userName: '孙女士', type: '其他', content: '导出数据的 Excel 里日期列格式有点乱。', contact: '13800000008', status: 'received', reply: '', createdAt: '2026-09-20 08:22', processedAt: '' }
  ]

  const exports: ExportTask[] = [
    { id: 1, userId: 3, userName: '陈师傅', rangeType: '7', startDate: '2026-09-13', endDate: '2026-09-19', status: 'done', fileUrl: '/download/export-1.xlsx', createdAt: '2026-09-19 20:01' },
    { id: 2, userId: 8, userName: '孙女士', rangeType: 'custom', startDate: '2026-08-01', endDate: '2026-08-31', status: 'pending', fileUrl: '', createdAt: '2026-09-20 09:15' }
  ]

  const media: MediaFile[] = [
    { id: 1, name: '资讯配图 #1', bizType: 'news', url: '/img/news-1.svg', size: 182340, mime: 'image/jpeg', uploader: 'editor01', createdAt: daysAgo(3) },
    { id: 3, name: '资讯视频 #3', bizType: 'news-video', url: '/img/news-upload.svg', size: 2_048_000, mime: 'video/mp4', uploader: 'editor02', createdAt: daysAgo(1) }
  ]

  const logs: OperationLog[] = [
    { id: 1, operator: 'admin', role: 'admin', module: '登录', action: '登录后台', detail: '账号 admin 登录成功', ip: '127.0.0.1', createdAt: daysAgo(0) },
    { id: 2, operator: 'editor01', role: 'editor', module: '资讯', action: '发布文章', detail: '《餐后血糖为什么会飙升》已发布', ip: '127.0.0.1', createdAt: daysAgo(2) },
    { id: 3, operator: 'admin', role: 'admin', module: '用户', action: '禁用用户', detail: '禁用用户 #23', ip: '127.0.0.1', createdAt: daysAgo(4) }
  ]

  return {
    accounts: [
      { id: 1, username: 'admin', password: 'admin123', nickname: '系统管理员', role: 'admin', status: 1, createdAt: '2026-08-01', lastLoginAt: daysAgo(0) },
      { id: 2, username: 'editor01', password: 'editor123', nickname: '内容运营小慧', role: 'editor', status: 1, createdAt: '2026-08-05', lastLoginAt: daysAgo(1) },
      { id: 3, username: 'editor02', password: 'editor123', nickname: '运营-小科', role: 'editor', status: 1, createdAt: '2026-08-12', lastLoginAt: daysAgo(6) }
    ],
    users, news, banners, media, categories, foods, foodTags, feedback, exports, logs,
    config: {
      glucose: { lowDanger: 3.9, warnStart: 7.8, dangerStart: 10 },
      text: {
        disclaimer: '本系统提供的血糖估算、饮食建议与 AI 问答仅供健康管理参考，不构成医疗诊断或治疗建议；如有不适请及时就医。',
        agreement: '用户协议：请在合法合规范围内使用本系统，尊重他人隐私与知识产权。',
        about: '控糖健康管理系统（AI控糖助手）由贵州慧科未来科技有限公司运营。',
        announcement: '欢迎使用新版控糖助手：九时段记录 + 拍食物估糖已上线。'
      },
      defaults: { theme: 'green', fontSize: '较大', notifyGlucose: true, notifyMeal: true, notifyNews: false }
    }
  }
}

function load(): DBShape {
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) {
      const saved = JSON.parse(raw) as DBShape
      const merged = { ...seed(), ...saved }
      // 兼容新增标签字典之前保存在浏览器里的旧 Mock 数据。
      if (!Array.isArray(merged.foodTags) || merged.foodTags.length === 0) {
        merged.foodTags = seed().foodTags
      }
      // 兼容新增 username 之前已经保存在浏览器里的旧 Mock 数据。
      merged.users = withCancelFixtures(
        (merged.users || []).map((user) => ({
          ...user,
          username: user.username || `user_${user.id}`,
          // 兼容新增 accountStatus 之前保存在浏览器里的旧 Mock 数据
          accountStatus: user.accountStatus ?? (user.status === 'enabled' ? 1 : 0)
        }))
      )
      return merged
    }
  } catch {
    /* ignore */
  }
  const fresh = seed()
  persist(fresh)
  return fresh
}

let db: DBShape = load()

function persist(state: DBShape = db) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(state))
  } catch {
    /* storage full/无权限时静默（演示） */
  }
}

function addLog(operator: string, role: Role, module: string, action: string, detail: string) {
  db.logs.unshift({
    id: ++seq, operator, role, module, action, detail, ip: '127.0.0.1', createdAt: new Date().toLocaleString('zh-CN', { hour12: false })
  })
  if (db.logs.length > 200) db.logs.pop()
  persist()
}

const NINE_SLOTS = [
  { code: 'before_breakfast', name: '早餐前', meal: false },
  { code: 'breakfast', name: '早餐', meal: true },
  { code: 'after_breakfast', name: '早餐后', meal: false },
  { code: 'before_lunch', name: '中餐前', meal: false },
  { code: 'lunch', name: '中餐', meal: true },
  { code: 'after_lunch', name: '中餐后', meal: false },
  { code: 'before_dinner', name: '晚餐前', meal: false },
  { code: 'dinner', name: '晚餐', meal: true },
  { code: 'after_dinner', name: '晚餐后', meal: false }
] as const

function mockNineSlotRows(startDate: string, endDate: string): NineSlotDayRow[] {
  const start = new Date(`${startDate}T00:00:00`)
  const end = new Date(`${endDate}T00:00:00`)
  const rows: NineSlotDayRow[] = []
  for (let dayOffset = 0; dayOffset < 12; dayOffset += 1) {
    const current = new Date(end)
    current.setDate(current.getDate() - dayOffset)
    if (current < start) break
    const recordDate = `${current.getFullYear()}-${d2(current.getMonth() + 1)}-${d2(current.getDate())}`
    for (let userOffset = 0; userOffset < 2; userOffset += 1) {
      const user = db.users[(dayOffset * 2 + userOffset) % db.users.length]
      const slots: Record<string, NineSlotRecord> = {}
      let glucoseCount = 0
      let mealCount = 0
      let glucoseTotal = 0
      NINE_SLOTS.forEach((node, nodeIndex) => {
        const recorded = (dayOffset + userOffset + nodeIndex) % 5 !== 0
        const glucoseValue = !node.meal && recorded
          ? Math.round((4.8 + ((dayOffset * 7 + userOffset * 3 + nodeIndex * 5) % 48) / 10) * 10) / 10
          : null
        if (recorded && node.meal) mealCount += 1
        if (glucoseValue !== null) {
          glucoseCount += 1
          glucoseTotal += glucoseValue
        }
        slots[node.code] = {
          nodeCode: node.code,
          nodeName: node.name,
          meal: node.meal,
          recorded,
          glucoseValue,
          sourceType: glucoseValue === null ? null : ((nodeIndex % 3) + 1),
          remark: glucoseValue === null ? null : (nodeIndex === 0 ? '晨起测量' : null),
          foodsText: node.meal && recorded ? ['燕麦、鸡蛋', '米饭、青菜、鸡胸肉', '杂粮饭、鱼肉'][nodeIndex === 1 ? 0 : nodeIndex === 4 ? 1 : 2] : null,
          carbsG: node.meal && recorded ? 38 + nodeIndex * 2 : null,
          recordedAt: recorded ? `${recordDate} ${nodeIndex < 3 ? '08' : nodeIndex < 6 ? '12' : '18'}:${d2(5 + nodeIndex * 3)}:00` : null
        }
      })
      rows.push({
        userId: String(user.id),
        username: user.username,
        nickname: user.nickname,
        recordDate,
        completedCount: glucoseCount + mealCount,
        glucoseCount,
        mealCount,
        avgGlucose: glucoseCount ? Math.round(glucoseTotal / glucoseCount * 10) / 10 : null,
        slots
      })
    }
  }
  return rows
}

/* ---------------- Mock API ---------------- */

export const api = {
  /* 认证 */
  async login(username: string, password: string) {
    await delay(240)
    const acc = db.accounts.find((a) => a.username === username && a.password === password && a.status === 1)
    if (!acc) throw new Error('账号或密码错误，或账号已被停用')
    acc.lastLoginAt = new Date().toLocaleString('zh-CN', { hour12: false })
    addLog(acc.username, acc.role, '登录', '登录后台', `账号 ${acc.username} 登录成功`)
    const { password: _pw, ...safe } = acc
    return safe
  },

  /* 看板 */
  async dashboardStats(): Promise<DashboardStats> {
    await delay()
    const today = new Date()
    const trend = Array.from({ length: 14 }, (_, i) => {
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13 + i)
      return {
        date: `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`,
        glucose: 120 + ((i * 37) % 160),
        meal: 80 + ((i * 53) % 130),
        users: 3 + ((i * 11) % 26)
      }
    })
    return {
      generatedAt: today.toISOString(),
      rangeStart: trend[0].date,
      rangeEnd: trend[13].date,
      foodCount: db.foods.length,
      users: { total: db.users.length, today: 12, active: 186 },
      records: { todayGlucose: 328, todayMeal: 214, monthTotal: 8230 },
      content: { newsViews: db.news.reduce((s, n) => s + n.views, 0), newsCount: db.news.length, feedbackPending: db.feedback.filter((f) => f.status !== 'done').length },
      trend,
      complianceDist: [
        { level: '达标率≥70%', value: db.users.filter((u) => u.compliance >= 70).length },
        { level: '达标率40%～<70%', value: db.users.filter((u) => u.compliance >= 40 && u.compliance < 70).length },
        { level: '达标率<40%', value: db.users.filter((u) => u.compliance < 40).length }
      ],
      channelDist: CHANNELS.map((c, i) => ({ channel: c, value: 240 + i * 137 + ((i * 97) % 200) })),
      nodeHeat: [
        { node: '早餐前', value: 96 }, { node: '早餐', value: 82 }, { node: '早餐后', value: 90 },
        { node: '中餐前', value: 74 }, { node: '中餐', value: 70 }, { node: '中餐后', value: 78 },
        { node: '晚餐前', value: 60 }, { node: '晚餐', value: 58 }, { node: '晚餐后', value: 66 }
      ]
    }
  },

  /* ------- 资讯 ------- */
  async listNews() { await delay(); return [...db.news].sort((a, b) => b.id - a.id) },
  async saveNews(n: News) {
    await delay()
    const i = db.news.findIndex((x) => x.id === n.id)
    if (i >= 0) {
      db.news[i] = { ...db.news[i], ...n, updatedAt: new Date().toLocaleString('zh-CN', { hour12: false }) }
    } else {
      n.id = ++seq
      n.createdAt = new Date().toLocaleString('zh-CN', { hour12: false })
      n.updatedAt = n.createdAt
      db.news.unshift(n)
    }
    persist(); return n
  },
  async removeNews(id: number) { await delay(); db.news = db.news.filter((x) => x.id !== id); persist() },
  async setNewsStatus(id: number, status: News['status']) { await delay(); const n = db.news.find((x) => x.id === id); if (n) { n.status = status; n.updatedAt = new Date().toLocaleString('zh-CN', { hour12: false }); persist() } },

  /* ------- 轮播 ------- */
  async listBanners() { await delay(); return [...db.banners].sort((a, b) => a.sort - b.sort) },
  async saveBanner(b: Banner) {
    await delay()
    const i = db.banners.findIndex((x) => x.id === b.id)
    if (i >= 0) db.banners[i] = { ...db.banners[i], ...b }
    else { b.id = ++seq; db.banners.push(b) }
    persist(); return b
  },
  async removeBanner(id: number) { await delay(); db.banners = db.banners.filter((x) => x.id !== id); persist() },

  /* ------- 媒体 ------- */
  async listMedia() { await delay(); return [...db.media].sort((a, b) => b.id - a.id) },
  async mockUpload(name: string, bizType: MediaFile['bizType'], uploader: string) {
    await delay(400)
    const m: MediaFile = {
      id: ++seq, name, bizType,
      url: bizType === 'meal_photo' ? '/img/meal-demo.svg' : bizType === 'news-video' ? '/img/news-upload.svg' : '/img/news-upload.svg',
      size: Math.round(120000 + Math.random() * 800000), mime: name.endsWith('.png') ? 'image/png' : 'image/jpeg',
      uploader, createdAt: new Date().toLocaleString('zh-CN', { hour12: false })
    }
    db.media.unshift(m); persist(); return m
  },
  async removeMedia(id: number) { await delay(); db.media = db.media.filter((x) => x.id !== id); persist() },

  /* ------- 营养库 ------- */
  async listCategories() { await delay(); return [...db.categories].sort((a, b) => a.sort - b.sort) },
  async saveCategory(c: FoodCategory) {
    await delay()
    const i = db.categories.findIndex((x) => x.id === c.id)
    if (i >= 0) db.categories[i] = { ...db.categories[i], ...c }
    else { c.id = ++seq; db.categories.push(c) }
    persist(); return c
  },
  async removeCategory(id: number) {
    await delay()
    if (db.foods.some((f) => f.categoryId === id)) throw new Error('该分类下仍有食物，请先移动或删除食物')
    db.categories = db.categories.filter((x) => x.id !== id); persist()
  },
  async listFoods() { await delay(); return [...db.foods] },
  async pageFoods(query: { pageNum: number; pageSize: number; keyword?: string; categoryId?: number; enabled?: boolean; tagCode?: string }) {
    await delay()
    const rows = [...db.foods]
      .filter((food) => !query.keyword || food.name.includes(query.keyword))
      .filter((food) => !query.categoryId || food.categoryId === query.categoryId)
      .filter((food) => query.enabled === undefined || food.enabled === query.enabled)
      .filter((food) => !query.tagCode || (food.tagCodes || []).includes(query.tagCode))
      .sort((a, b) => b.id - a.id)
    return pageOf(rows, query.pageNum, query.pageSize)
  },
  async saveFood(f: FoodItem) {
    await delay()
    const i = db.foods.findIndex((x) => x.id === f.id)
    f.categoryName = db.categories.find((c) => c.id === f.categoryId)?.name || ''
    // 与后端一致：tagCodes 以请求为准，回填展示名后返回
    f.tags = (f.tagCodes || []).map((code) => {
      const tag = db.foodTags.find((t) => t.tagCode === code)
      return {
        tagCode: code,
        tagName: tag?.tagName || code,
        direction: (tag?.direction || '') as 'RISK' | 'NEUTRAL' | 'POSITIVE',
        enabled: tag ? tag.enabled : false
      }
    })
    if (i >= 0) { db.foods[i] = { ...db.foods[i], ...f, updatedAt: new Date().toLocaleString('zh-CN', { hour12: false }) } }
    else { f.id = ++seq; f.updatedAt = new Date().toLocaleString('zh-CN', { hour12: false }); db.foods.push(f) }
    persist(); return f
  },
  async removeFood(id: number) { await delay(); db.foods = db.foods.filter((x) => x.id !== id); persist() },

  /* ------- 成分属性标签字典 ------- */
  async listFoodTags(includeDisabled = false) {
    await delay()
    return db.foodTags
      .filter((t) => includeDisabled || t.enabled)
      .map((t) => ({
        ...t,
        foodCount: db.foods.filter((f) => (f.tagCodes || []).includes(t.tagCode)).length
      }))
      .sort((a, b) => a.priority - b.priority || a.id - b.id)
  },
  async createFoodTag(payload: FoodTagSavePayload) {
    await delay()
    if (db.foodTags.some((t) => t.tagCode === payload.tagCode)) throw new Error('标签编码已存在')
    const tag: FoodTag = {
      id: ++seq,
      tagCode: payload.tagCode || '',
      tagName: payload.tagName,
      tagGroup: payload.tagGroup || 'CARB_QUALITY',
      direction: payload.direction || 'NEUTRAL',
      priority: payload.priority,
      copyTpl: payload.copyTpl || null,
      enabled: !!payload.enabled,
      foodCount: 0,
      suitabilityTier: (payload.suitabilityTier as FoodTag['suitabilityTier']) || null,
      suitabilityAdviceText: payload.suitabilityAdviceText || null,
      builtIn: false
    }
    db.foodTags.push(tag); persist(); return tag
  },
  async updateFoodTag(id: number, payload: FoodTagSavePayload) {
    await delay()
    const tag = db.foodTags.find((t) => t.id === id)
    if (!tag) throw new Error('标签不存在')
    tag.tagName = payload.tagName
    tag.priority = payload.priority
    tag.copyTpl = payload.copyTpl || null
    if (payload.enabled !== undefined) tag.enabled = payload.enabled
    persist(); return tag
  },
  async removeFoodTag(id: number) {
    await delay()
    const tag = db.foodTags.find((t) => t.id === id)
    if (!tag) throw new Error('标签不存在')
    if (tag.builtIn) throw new Error('内置标签编码不允许删除，请改为停用')
    if (db.foods.some((f) => (f.tagCodes || []).includes(tag.tagCode))) throw new Error('该标签仍被食物引用，请先取消关联或改为停用')
    db.foodTags = db.foodTags.filter((t) => t.id !== id); persist()
  },
  async saveFoodTagSuitability(id: number, tier: string | null, adviceText?: string | null) {
    await delay()
    const tag = db.foodTags.find((t) => t.id === id)
    if (!tag) throw new Error('标签不存在')
    tag.suitabilityTier = (tier as FoodTag['suitabilityTier']) || null
    tag.suitabilityAdviceText = adviceText || null
    persist(); return tag
  },

  /* ------- 用户与服务 ------- */
  async listUsers() { await delay(); return [...db.users] },
  async pageUsers(query: { pageNum: number; pageSize: number; keyword?: string; accountStatus?: number; cancelState?: 'recoverable' | 'expired' }) {
    await delay()
    const rows = [...db.users]
      .filter((user) => !query.keyword || user.username.includes(query.keyword) || user.nickname.includes(query.keyword) || user.phone.includes(query.keyword))
      // 与真实接口同口径：accountStatus 缺省时默认排除已注销(3)墓碑账号
      .filter((user) => query.accountStatus !== undefined || user.accountStatus !== 3)
      .filter((user) => query.accountStatus === undefined || user.accountStatus === query.accountStatus)
      .filter((user) => {
        if (!query.cancelState) return true
        if (user.accountStatus !== 4) return false
        const recoverable = user.cancelRecoverable === true
        return query.cancelState === 'recoverable' ? recoverable : !recoverable
      })
      .sort((a, b) => b.id - a.id)
    return pageOf(rows, query.pageNum, query.pageSize)
  },
  /** 详情：与真实 GET /admin/v1/users/{id} 同形（列表行 + 已注销账号的执行时间）。 */
  async getUserDetail(id: number) {
    await delay()
    const user = db.users.find((x) => x.id === id)
    if (!user) throw new Error('用户不存在')
    return {
      id: String(user.id),
      username: user.username,
      nickname: user.nickname,
      avatarText: user.avatarText,
      phone: user.phone,
      phoneMasked: user.phone ? user.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') : null,
      age: user.age,
      diabetesTypeText: user.diabetesType,
      accountStatus: user.accountStatus,
      registeredAt: user.registeredAt,
      lastActiveAt: user.lastActiveAt,
      recordCount: user.recordCount,
      mealCount: user.mealCount,
      complianceRate: user.compliance,
      cancelApplyTime: user.cancelApplyTime ?? null,
      cancelDeadlineAt: user.cancelDeadlineAt ?? null,
      cancelPurgeEligibleAt: user.cancelPurgeEligibleAt ?? null,
      cancelRecoverable: user.cancelRecoverable ?? null,
      cancelPurgeOverdue: user.cancelPurgeOverdue ?? null,
      recoverToStatus: user.recoverToStatus ?? null,
      cancelReasonCode: user.cancelReasonCode ?? null,
      cancelVerifyChannel: user.cancelVerifyChannel ?? null,
      cancelExecutedAt: user.cancelExecutedAt ?? null
    }
  },
  /** 注销记录：覆盖可恢复 / 已过期 / 已注销（含带备注的管理恢复记录）。 */
  async getUserCancellation(id: number): Promise<UserCancellationTrace> {
    await delay()
    const user = db.users.find((x) => x.id === id)
    if (!user) throw new Error('用户不存在')
    const requestedAt = user.cancelApplyTime ? new Date(user.cancelApplyTime.replace(' ', 'T')).getTime() : null
    const current = user.accountStatus === 4 && user.cancelDeadlineAt != null
      ? {
          cancellationId: user.id * 10 + 1,
          status: 0,
          mode: 2,
          reasonCode: user.cancelReasonCode ?? null,
          verifyChannel: user.cancelVerifyChannel ?? null,
          requestedAt,
          isolateUntil: user.cancelDeadlineAt ?? null,
          recoverable: user.cancelRecoverable === true,
          purgeEligibleAt: user.cancelPurgeEligibleAt ?? null,
          purgeOverdue: user.cancelPurgeOverdue === true,
          preStatus: user.recoverToStatus ?? 1
        }
      : null
    if (user.accountStatus === 3) {
      const executedAt = user.cancelExecutedAt ? new Date(user.cancelExecutedAt.replace(' ', 'T')).getTime() : null
      const appliedAt = executedAt == null ? null : executedAt - 7 * DAY_MS
      return {
        current: null,
        history: [{ cancellationId: user.id * 10 + 1, status: 2, requestedAt: appliedAt, recoveredAt: null, executedAt, reasonCode: 3 }],
        logs: [
          { actionType: 'APPLY', fromStatus: 1, toStatus: 4, operatorType: 'USER', operatorId: user.id, remark: null, createdAt: appliedAt },
          { actionType: 'SYSTEM_PURGE', fromStatus: 4, toStatus: 3, operatorType: 'SYSTEM', operatorId: null, remark: '冷静期结束，数据已清理，仅保留注销墓碑', createdAt: executedAt }
        ]
      }
    }
    if (!current) return { current: null, history: [], logs: [] }
    const history = [{ cancellationId: user.id * 10, status: 3, requestedAt: requestedAt == null ? null : requestedAt - 30 * DAY_MS, recoveredAt: requestedAt == null ? null : requestedAt - 29 * DAY_MS, executedAt: null, reasonCode: 2 }]
    const logs: UserCancellationTrace['logs'] = [
      { actionType: 'ADMIN_RECOVER', fromStatus: 4, toStatus: 1, operatorType: 'ADMIN', operatorId: 1001, remark: '用户来电核实本人，已恢复', createdAt: requestedAt == null ? null : requestedAt - 29 * DAY_MS },
      { actionType: 'APPLY', fromStatus: 1, toStatus: 4, operatorType: 'USER', operatorId: user.id, remark: null, createdAt: requestedAt }
    ]
    return { current, history, logs }
  },
  async pageNineSlotRecords(query: { pageNum: number; pageSize: number; startDate: string; endDate: string; keyword?: string }): Promise<NineSlotResult> {
    await delay()
    const allRows = mockNineSlotRows(query.startDate, query.endDate)
      .filter((row) => !query.keyword || row.username.includes(query.keyword) || row.nickname.includes(query.keyword))
    const glucoseValues = allRows.flatMap((row) => Object.values(row.slots))
      .map((slot) => slot.glucoseValue)
      .filter((value): value is number => value !== null)
    const targetCount = glucoseValues.filter((value) => value >= 3.9 && value < 7.8).length
    const dates: string[] = []
    const cursor = new Date(`${query.startDate}T00:00:00`)
    const end = new Date(`${query.endDate}T00:00:00`)
    while (cursor <= end) {
      dates.push(`${cursor.getFullYear()}-${d2(cursor.getMonth() + 1)}-${d2(cursor.getDate())}`)
      cursor.setDate(cursor.getDate() + 1)
    }
    const page = pageOf(allRows, query.pageNum, query.pageSize)
    return {
      startDate: query.startDate,
      endDate: query.endDate,
      overview: {
        activeUsers: new Set(allRows.map((row) => row.userId)).size,
        recordDays: allRows.length,
        glucoseRecords: glucoseValues.length,
        mealRecords: allRows.reduce((sum, row) => sum + row.mealCount, 0),
        totalRecords: allRows.reduce((sum, row) => sum + row.completedCount, 0),
        avgGlucose: glucoseValues.length ? Math.round(glucoseValues.reduce((a, b) => a + b, 0) / glucoseValues.length * 10) / 10 : null,
        complianceRate: glucoseValues.length ? Math.round(targetCount * 100 / glucoseValues.length) : 0,
        abnormalRecords: glucoseValues.length - targetCount,
        trend: dates.map((item) => {
          const dayRows = allRows.filter((row) => row.recordDate === item)
          const dayValues = dayRows.flatMap((row) => Object.values(row.slots))
            .map((slot) => slot.glucoseValue)
            .filter((value): value is number => value !== null)
          return {
            date: item,
            glucoseCount: dayValues.length,
            mealCount: dayRows.reduce((sum, row) => sum + row.mealCount, 0),
            avgGlucose: dayValues.length ? Math.round(dayValues.reduce((a, b) => a + b, 0) / dayValues.length * 10) / 10 : null
          }
        }),
        nodeStats: NINE_SLOTS.map((node) => {
          const slots = allRows.map((row) => row.slots[node.code]).filter((slot) => slot?.recorded)
          const values = slots.map((slot) => slot.glucoseValue).filter((value): value is number => value !== null)
          return {
            nodeCode: node.code,
            nodeName: node.name,
            meal: node.meal,
            recordCount: slots.length,
            avgGlucose: values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length * 10) / 10 : null
          }
        })
      },
      page
    }
  },
  async toggleUserStatus(id: number, enabled: boolean) {
    await delay()
    const u = db.users.find((x) => x.id === id)
    if (u) { u.status = enabled ? 'enabled' : 'disabled'; u.accountStatus = enabled ? 1 : 0; persist() }
  },
  /** Mock 仅用于联调演示：真实环境由后端 CAS + 审计控制，窗口外返回 409。 */
  async recoverUserCancellation(id: number, _remark?: string) {
    await delay()
    const u = db.users.find((x) => x.id === id)
    if (!u || u.accountStatus !== 4) throw { code: 40900, message: '该用户当前不在注销中状态' }
    if (u.cancelRecoverable === false) throw { code: 40900, message: '注销申请已过反悔期，账号等待系统清理' }
    const to = u.recoverToStatus ?? 1
    u.accountStatus = to
    u.status = to === 1 ? 'enabled' : 'disabled'
    u.cancelApplyTime = null
    u.cancelDeadlineAt = null
    u.cancelPurgeEligibleAt = null
    u.cancelRecoverable = undefined
    u.cancelPurgeOverdue = undefined
    persist()
    return { recovered: true, accountStatus: to, recoveredAt: new Date().toISOString().slice(0, 19) }
  },

  async listDevices(params?: {
    keyword?: string; deviceStatus?: number; provider?: string; deviceCategory?: string;
    bound?: boolean; cloudLinked?: boolean; pageNum?: number; pageSize?: number
  }): Promise<import('@/types').DevicePageResult> {
    await delay()
    return { records: [], total: 0, pageNum: params?.pageNum || 1, pageSize: params?.pageSize || 20 }
  },
  async saveDevice(d: import('@/types').DeviceItem) {
    await delay()
    return { ...d, id: d.id || Date.now() }
  },
  async toggleDeviceStatus(_id: number, _deviceStatus: number) { await delay() },
  async removeDevice(_id: number) { await delay() },
  async fetchDeviceSyncLogs(_id: number, _limit = 20): Promise<import('@/types').DeviceSyncLogItem[]> {
    await delay()
    return []
  },
  async fetchDeviceSyncSamples(_deviceId: number, _logId: string): Promise<import('@/types').DeviceSyncSamples> {
    throw new Error('设备同步样本需要连接后端后查看')
  },
  async fetchDeviceCloudAuth(_id: number): Promise<import('@/types').DeviceCloudAuthStatus> {
    await delay()
    return { linked: false }
  },
  async revokeDeviceCloudAuth(_id: number): Promise<void> {
    throw new Error('Mock模式不支持真实设备云授权操作，请连接后端')
  },
  async archiveOf(userId: number): Promise<HealthArchive> {
    await delay(300)
    const u = db.users.find((x) => x.id === userId)
    const trend = Array.from({ length: 7 }, (_, i) => ({
      date: date(Math.max(1, 14 - i)),
      avg: Math.round((5.2 + ((i * 13) % 28) / 10) * 10) / 10,
      okRate: 55 + ((i * 17) % 45)
    }))
    const nodeStats: HealthArchive['nodeStats'] = [
      { node: 'before_breakfast', nodeName: '早餐前', avg: 6.1, samples: 12 },
      { node: 'after_breakfast', nodeName: '早餐后', avg: 8.4, samples: 11 },
      { node: 'before_lunch', nodeName: '中餐前', avg: 6.6, samples: 10 },
      { node: 'after_lunch', nodeName: '中餐后', avg: 9.1, samples: 9 }
    ]
    return {
      userId,
      owner: {
        nickname: u?.nickname || `糖友${userId}`,
        phone: u?.phone || '',
        age: u?.age ?? null,
        gender: userId % 2 === 0 ? 2 : 1,
        genderText: userId % 2 === 0 ? '女' : '男',
        diabetesType: u?.diabetesType || '2 型糖尿病',
        registeredAt: u?.registeredAt || ''
      },
      profile: {
        birthDate: u?.birthDate || '',
        birthPrecision: u?.birthPrecision ?? 1,
        bloodType: u?.bloodType ?? 0,
        bloodTypeText: u?.bloodType == null ? '' : bloodTypeLabel(u.bloodType),
        residence: u?.residence || '',
        occupation: u?.occupation || '',
        height: 168,
        weight: 66,
        medication: u?.diabetesType === '1 型糖尿病' ? '门冬胰岛素' : '二甲双胍 0.5g bid',
        exercise: '每周快走 3 次',
        diagnosedAt: '2021-06'
      },
      trend,
      nodeStats,
      mealSummary: { recordDays: 12, avgCarbsG: 46, avgCal: 528, topFoods: ['米饭', '清炒西兰花', '鸡胸肉', '苹果'] },
      summary: `近 7 日空腹均值 6.1 mmol/L，餐后峰值偏高（${u?.nickname || ''}早餐后均值为 8.4）；主食定量与餐后散步对峰值改善明显，建议保持当前用药并继续记录。`
    }
  },
  async listFeedback() { await delay(); return [...db.feedback].sort((a, b) => a.id - b.id) },
  async feedbackTypeOptions() {
    await delay()
    return ['产品建议', 'Bug问题', '功能诉求', '其他', '设备支持']
      .map((name, index) => ({ id: index + 1, name, deviceRelated: index === 4 }))
      .sort((a, b) => (a.id === 5 ? 3.5 : a.id) - (b.id === 5 ? 3.5 : b.id))
  },
  async pageFeedback(query: { pageNum: number; pageSize: number; keyword?: string; feedbackType?: number; replyStatus?: number }) {
    await delay()
    const typeNames: Feedback['type'][] = ['产品建议', 'Bug问题', '功能诉求', '其他', '设备支持']
    const statusCodes: Record<Feedback['status'], number> = { received: 0, done: 2 }
    const rows = [...db.feedback]
      .filter((item) => !query.keyword || item.content.includes(query.keyword) || item.userName.includes(query.keyword))
      .filter((item) => query.feedbackType === undefined || item.type === typeNames[query.feedbackType - 1])
      .filter((item) => query.replyStatus === undefined || statusCodes[item.status] === query.replyStatus)
      .sort((a, b) => a.id - b.id)
    return pageOf(rows, query.pageNum, query.pageSize)
  },
  async replyFeedback(id: number, reply: string) {
    await delay()
    const f = db.feedback.find((x) => x.id === id)
    if (f) {
      f.reply = reply
      f.status = 'done'
      f.processedAt = new Date().toLocaleString('zh-CN', { hour12: false })
      persist()
    }
  },
  async listExports() { await delay(); return [...db.exports].sort((a, b) => b.id - a.id) },
  async finishExport(id: number) { await delay(); const t = db.exports.find((x) => x.id === id); if (t) { t.status = 'done'; t.fileUrl = `/download/export-${t.id}.xlsx`; persist() } },

  /* ------- 系统 ------- */
  async listAccounts() { await delay(); return [...db.accounts] },
  async saveAccount(a: AdminAccount) {
    await delay()
    const i = db.accounts.findIndex((x) => x.id === a.id)
    if (i >= 0) db.accounts[i] = { ...db.accounts[i], ...a }
    else { a.id = ++seq; a.createdAt = new Date().toLocaleString('zh-CN', { hour12: false }); db.accounts.push(a) }
    persist(); return a
  },
  async getConfig() { await delay(); return JSON.parse(JSON.stringify(db.config)) as SysConfig },
  async saveConfig(c: SysConfig) { await delay(); db.config = c; persist() },
  async listLogs() { await delay(); return [...db.logs] },

  /* 写操作日志（由视图调用，替代真实后端审计） */
  writeLog(operator: string, role: Role, module: string, action: string, detail: string) {
    addLog(operator, role, module, action, detail)
  }
}

export function resetDb() {
  localStorage.removeItem(DB_KEY)
  db = seed()
  persist()
}
