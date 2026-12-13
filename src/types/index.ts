/* 后台管理系统公共类型定义（后续接后端时作为 DTO 对齐参考） */

export type Role = 'admin' | 'editor' | 'doctor'
export type ThemeId = 'green' | 'teal' | 'simple'

export interface AdminAccount {
  id: number
  username: string
  password: string
  nickname: string
  role: Role
  status: 1 | 0
  createdAt: string
  lastLoginAt: string
  /** RuoYi 后端下发的角色与权限，仅用于前端可见性控制。 */
  roles?: string[]
  permissions?: string[]
  menuPaths?: string[]
}

/* ------- C 端用户（后台被管对象） ------- */

/** 与后端 CodeEnum.AccountStatus 对齐：0 禁用 / 1 正常 / 2 历史中间态 / 3 已注销 / 4 注销中（可恢复）。 */
export type AccountStatus = 0 | 1 | 2 | 3 | 4

export interface AppUser {
  id: number
  username: string
  nickname: string
  avatarText: string
  phone: string
  /** 服务端按出生日期派生；null = 未填写且无生日可派生（禁止用 0 兜底） */
  age: number | null
  diabetesType: string
  /** 兼容旧逻辑的派生值；状态展示与操作一律用 accountStatus */
  status: 'enabled' | 'disabled'
  accountStatus: AccountStatus
  registeredAt: string
  lastActiveAt: string
  recordCount: number
  mealCount: number
  compliance: number // 血糖达标率 %

  /* 注销相关（仅 accountStatus=4 且后端存在活跃凭据时有值；否则为 null） */
  cancelApplyTime?: string | null
  /** 可恢复截止时间 epoch ms（服务端判定，前端不自行推算） */
  cancelDeadlineAt?: number | null
  /** Worker 可清理时间 epoch ms */
  cancelPurgeEligibleAt?: number | null
  cancelRecoverable?: boolean
  cancelPurgeOverdue?: boolean
  /** 恢复后的账号状态：0 禁用 / 1 正常 */
  recoverToStatus?: 0 | 1 | null
  /** 注销原因 1 不再使用 / 2 隐私 / 3 体验 / 4 其他；仅活跃凭据有值 */
  cancelReasonCode?: number | null
  /** 注销验证通道 1 短信 / 2 邮箱 / 3 微信；仅活跃凭据有值 */
  cancelVerifyChannel?: number | null
  /** 注销执行完成时间（ISO）；仅详情接口、已注销(3)账号有值 */
  cancelExecutedAt?: string | null
}

/** 当前活跃注销凭据；无活跃凭据时为 null */
export interface UserCancellationCurrent {
  cancellationId: number
  /** 0 待执行 / 1 执行中 / 2 已执行 / 3 已恢复 / 4 失败 */
  status: number
  /** 1 立即注销 / 2 七天可恢复 */
  mode: number
  reasonCode: number | null
  verifyChannel: number | null
  /** epoch ms */
  requestedAt: number | null
  isolateUntil: number | null
  recoverable: boolean
  purgeEligibleAt: number | null
  purgeOverdue: boolean
  preStatus: number | null
}

/** 历史注销凭据（含恢复/执行终态） */
export interface UserCancellationHistory {
  cancellationId: number
  status: number
  requestedAt: number | null
  recoveredAt: number | null
  executedAt: number | null
  reasonCode: number | null
}

/** 注销审计事件：只追加，operatorType 为 USER / ADMIN / SYSTEM */
export interface UserCancellationLog {
  /** APPLY / USER_RECOVER / ADMIN_RECOVER / SYSTEM_PURGE / SYSTEM_ABORT */
  actionType: string
  fromStatus: number | null
  toStatus: number | null
  operatorType: string
  operatorId: number | null
  remark: string | null
  /** epoch ms */
  createdAt: number | null
}

/** 注销记录（GET /admin/v1/users/{id}/cancellation）：纯只读 */
export interface UserCancellationTrace {
  current: UserCancellationCurrent | null
  history: UserCancellationHistory[]
  logs: UserCancellationLog[]
}

export interface ArchiveNodeStat {
  node: string
  nodeName: string
  avg: number
  samples: number
}

export interface HealthArchive {
  userId: number
  owner: {
    nickname: string
    phone: string
    age: number | null
    /** 0 未填写 / 1 男 / 2 女 */
    gender: number | null
    /** 服务端派生的性别文案，优先展示 */
    genderText: string
    diabetesType: string
    registeredAt: string
  }
  profile: {
    /** 出生日期 ISO（仅年月精度也补 -01）；展示按 birthPrecision 截断 */
    birthDate: string
    /** 0 仅年月 / 1 年月日 */
    birthPrecision: number
    /** 0 未知 / 1 A / 2 B / 3 AB / 4 O */
    bloodType: number
    /** 服务端派生的血型文案，优先展示 */
    bloodTypeText: string
    residence: string
    occupation: string
    height: number | null
    weight: number | null
    medication: string
    exercise: string
    diagnosedAt: string
  }
  trend: Array<{ date: string; avg: number; okRate: number }>
  nodeStats: ArchiveNodeStat[]
  mealSummary: { recordDays: number; avgCarbsG: number; avgCal: number; topFoods: string[] }
  summary: string
}

/* ------- 九时段记录看板 ------- */
export interface NineSlotRecord {
  nodeCode: string
  nodeName: string
  meal: boolean
  recorded: boolean
  glucoseValue: number | null
  sourceType: number | null
  remark: string | null
  foodsText: string | null
  carbsG: number | null
  recordedAt: string | null
}

export interface NineSlotDayRow {
  userId: string
  username: string
  nickname: string
  recordDate: string
  completedCount: number
  glucoseCount: number
  mealCount: number
  avgGlucose: number | null
  slots: Record<string, NineSlotRecord>
}

export interface NineSlotOverview {
  activeUsers: number
  recordDays: number
  glucoseRecords: number
  mealRecords: number
  totalRecords: number
  avgGlucose: number | null
  complianceRate: number
  abnormalRecords: number
  trend: Array<{ date: string; glucoseCount: number; mealCount: number; avgGlucose: number | null }>
  nodeStats: Array<{ nodeCode: string; nodeName: string; meal: boolean; recordCount: number; avgGlucose: number | null }>
}

export interface NineSlotResult {
  startDate: string
  endDate: string
  overview: NineSlotOverview
  page: {
    pageNum: number
    pageSize: number
    total: number
    pages: number
    records: NineSlotDayRow[]
  }
}

/* ------- 内容 CMS ------- */
export type NewsType = 'article' | 'video'
export type NewsStatus = 'draft' | 'published' | 'unpublished'

export interface NewsTag {
  code: string
  name: string
}

export interface News {
  id: number
  title: string
  summary: string
  /** 兼容接口回传；新建/编辑以 tagCodes / customTags 为准 */
  channel?: string
  tagCodes?: string[]
  customTags?: string[]
  tags?: NewsTag[]
  type: NewsType
  coverUrl: string
  coverText: string
  videoUrl?: string
  content: string
  status: NewsStatus
  publishAt: string
  views: number
  likes: number
  collects: number
  createdAt: string
  updatedAt: string
}

export interface Banner {
  id: number
  title: string
  image: string
  linkType: 'article' | 'url'
  linkValue: string
  sort: number
  enabled: boolean
  remark: string
}

export type MediaBizType = 'news' | 'banner' | 'news-video' | 'meal_photo' | 'avatar'
export interface MediaFile {
  id: number
  name: string
  bizType: MediaBizType
  url: string
  /** 稳定相对路径，便于复制给资讯封面/正文 */
  fileUrl?: string
  size: number
  mime: string
  uploader: string
  createdAt: string
  widthPx?: number
  heightPx?: number
}

/* ------- 营养库 ------- */
export interface FoodCategory {
  id: number
  name: string
  sort: number
  image?: string
}

export interface FoodItem {
  id: number
  name: string
  categoryId: number
  categoryName: string
  carbs: number // 每 100g 碳水 g
  cal: number // 每 100g 热量 kcal
  gi: number | null
  /** Display-only simulated value; never send as the real GI. */
  giDemoValue?: number | null
  image: string
  description: string
  enabled: boolean
  updatedAt: string
  nutritionSource?: 'MANUAL' | 'AI_ESTIMATE' | 'AI_REVIEWED'
  sourceModel?: string | null
  reviewImage?: string | null // 只读：识别来源实拍预览，审核/上下架后保留，需运营鉴权
  /** 人工属性标签编码，按字典 priority 升序 */
  tagCodes?: string[]
  /** 标签展示信息；含已停用标签，前端灰显 */
  tags?: FoodTagBrief[]
}

/** 食物列表行内附带的标签展示信息 */
export interface FoodTagBrief {
  tagCode: string
  tagName: string
  direction: 'RISK' | 'NEUTRAL' | 'POSITIVE' | ''
  enabled: boolean
}

/** 成分属性标签字典行 */
export interface FoodTag {
  id: number
  tagCode: string
  tagName: string
  tagGroup: 'CARB_QUALITY' | 'SUGAR' | 'FAT_PROTEIN' | 'FIBER' | string
  direction: 'RISK' | 'NEUTRAL' | 'POSITIVE' | string
  priority: number
  copyTpl?: string | null
  enabled: boolean
  foodCount: number
  /** 对应 TAG 规则的适食档位；null 表示不参与判定 */
  suitabilityTier?: 'LOW' | 'MODERATE' | 'HIGH' | null
  suitabilityAdviceText?: string | null
  /** 内置六个编码禁止删除，只能停用 */
  builtIn: boolean
}

/** 标签字典更新/新建请求 */
export interface FoodTagSavePayload {
  tagCode?: string
  tagName: string
  tagGroup?: string
  direction?: string
  priority: number
  copyTpl?: string | null
  enabled?: boolean
  suitabilityTier?: string | null
  suitabilityAdviceText?: string | null
}


/* ------- 设备档案 ------- */
export type DeviceSyncHealth = 'OK' | 'NEVER' | 'STALE'

export type DeviceCategory =
  | 'CGM' | 'BGM' | 'PUMP' | 'PEN' | 'BAND' | 'WATCH' | 'RING'
  | 'HUB' | 'SCALE' | 'BP' | 'OXIMETER' | 'OTHER' | ''

export interface DeviceItem {
  id: number
  deviceSn: string
  deviceName: string
  provider: string
  deviceCategory?: DeviceCategory | string
  deviceModel?: string
  userId: string
  userMasked: string
  deviceStatus: number
  lastSyncAt: string
  createdAt?: string
  cloudLinked?: boolean
  syncHealth?: DeviceSyncHealth | string
}

export interface DeviceSyncLogItem {
  id: string
  provider: string
  sampleCount: number
  createdCount: number
  remark: string
  syncedAt: string
}

export interface DeviceSyncSamplePoint {
  recordedAt: string
  nodeCode: string
  glucoseValue: number
}

export interface DeviceSyncSamples {
  syncedAt: string
  sampleCount: number
  points: DeviceSyncSamplePoint[]
}

export interface DeviceCloudAuthStatus {
  linked: boolean
  expiresAt?: string
  scopes?: string
  vendorSubjectMasked?: string
}

export interface DevicePageResult {
  records: DeviceItem[]
  total: number
  pageNum: number
  pageSize: number
}

/* ------- 反馈 ------- */
export type FeedbackType = '产品建议' | 'Bug问题' | '功能诉求' | '其他' | '设备支持'
export interface FeedbackTypeOption { id: number; name: string; deviceRelated: boolean }
export type FeedbackStatus = 'received' | 'done'

export interface Feedback {
  id: number
  userId: number
  userName: string
  type: string
  deviceId?: string
  deviceName?: string
  deviceDescription?: string
  content: string
  contact: string
  status: FeedbackStatus
  reply: string
  createdAt: string
  processedAt: string
}

/* ------- 导出任务 ------- */
export type ExportStatus = 'pending' | 'done' | 'failed'
export interface ExportTask {
  id: number
  userId: number
  userName: string
  rangeType: '7' | '30' | '90' | 'custom'
  startDate: string
  endDate: string
  status: ExportStatus
  fileUrl: string
  createdAt: string
}

/* ------- 系统配置 ------- */
export interface SysConfig {
  glucose: { lowDanger: number; warnStart: number; dangerStart: number }
  text: { disclaimer: string; agreement: string; about: string; announcement: string }
  defaults: {
    theme: ThemeId
    fontSize: '较大' | '标准' | '较小'
    notifyGlucose: boolean
    notifyMeal: boolean
    notifyNews: boolean
  }
}

/* ------- 操作日志 ------- */
export interface OperationLog {
  id: number
  operator: string
  role: Role
  module: string
  action: string
  detail: string
  ip: string
  createdAt: string
}

/* ------- AI 模型配置（/admin/v1/ai/models，字段命名与后端冻结契约一致，除 id 外均可能为 null） ------- */

/**
 * 厂商编码：1=DeepSeek 自研；2=OpenAI 兼容；3=通义千问；4=文心一言；5=其他。
 * 契约文档写的是"2/3/4=OpenAI 兼容"，后端实际 PROVIDER_TEXT 为上面这套，
 * 因此展示一律优先用后端下发的 providerText，本映射只用于编辑弹窗的下拉选项。
 */
export type AiProviderCode = 1 | 2 | 3 | 4 | 5

/** 密钥来源：db=后台已单独配置；yaml=沿用环境变量/yaml；none=两边都没有 */
export type AiKeySource = 'db' | 'yaml' | 'none'

/** 这条配置当前是否真的在生效：db=数据库生效；yaml=仅是回落值 */
export type AiConfigSource = 'db' | 'yaml'

/**
 * 事实上的角色（与 isDefault/isEnabled 的"意愿"区分开）：
 * text-default=当前文本对话实际在用；vision=当前视觉实际在用；null=启用了但没在供能
 */
export type AiEffectiveRole = 'text-default' | 'vision'

/** 文本默认值是"怎么选出来的"，与后端 AiRuntimeConfigService 的判据常量对齐 */
export type AiDefaultReason = '默认标记' | '唯一启用的文本模型' | '最近修改的文本模型' | 'yaml 兜底'

/** 连通性测试分类，与后端 AiModelTestResult.category 对齐 */
export type AiTestCategory =
  | 'OK'
  | 'AUTH'
  | 'MODEL_NOT_FOUND'
  | 'BAD_REQUEST'
  | 'RATE_LIMIT'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'UNKNOWN'

export interface AiModelRow {
  /** Long 序列化为字符串，务必按 string 处理，不要再 Number() 转换 */
  id: string
  /** 引用键，新增必填，修改时不可变更 */
  modelCode: string
  modelName: string
  providerCode: AiProviderCode | number
  /** 后端下发的展示文案，优先用它渲染 */
  providerText: string
  /** 模型能力集合（逗号分隔：text/vision/tool/stream）。历史行可能为空，按 text 处理 */
  capability?: string | null
  /** 后端下发的能力文案（如「文本 / 工具 / 流式」） */
  capabilityText?: string
  /** 向量维度（仅能力含 embed 时有效）；null = 后端用 ai.kb.embed.dim 兜底 */
  embeddingDim?: number | null
  apiBaseUrl?: string | null
  /** 真正发给 provider 的模型名 */
  modelEndpoint: string
  temperature?: number | null
  topP?: number | null
  maxTokens?: number | null
  /** 仅 DeepSeek 自研模型有意义 */
  thinking?: boolean | null
  timeoutMs?: number | null
  isDefault: number
  isEnabled: number
  /** 形如 sk-****klmn，可能为空字符串；禁止回填到输入框 */
  apiKeyMasked: string
  apiKeySource: AiKeySource
  /** 修改时必须原样回传，后端做乐观锁校验 */
  configVersion: number
  source: AiConfigSource
  /** 当前真的在给哪个通道供能；null/undefined 表示启用了但没被选中 */
  effectiveRole?: AiEffectiveRole | null
  lastTestAt?: string | null
  lastTestOk?: boolean | null
  lastTestMessage?: string | null
  /** 保存时跳过了连通性校验的原因（V51）。null/undefined = 保存时校验过 */
  verifySkippedReason?: string | null
  remark?: string | null
  updatedAt?: string | null
}

/** 列表接口附带的"当前生效情况"，用来解释"为什么用的是这个模型" */
/** AI 用量报表的一行：某一天 × 某个场景 × 某个模型（数据源 ai_call_log）。 */
export interface AiUsageRow {
  /** yyyy-MM-dd */
  date: string
  /** 场景编码（CHAT / SUMMARY / MEMORY / ...）；空串＝未归属（框架内部调用、启动探活） */
  sceneCode: string
  /** 场景中文名；未知编码回显编码本身，空串显示「（未归属）」 */
  sceneLabel: string
  /** 模型编码；历史行没记模型时为「（未记录）」 */
  modelCode: string
  promptTokens: number
  completionTokens: number
  /** 缓存命中 / 未命中的 token；两列都为 0 表示上游没上报过 */
  cacheHitTokens: number
  cacheMissTokens: number
  /** 命中率 0~1（后端保留 4 位）；null 表示「没上报」，与 0% 是两回事 */
  cacheHitRate: number | null
  totalTokens: number
  /** 调用次数（账本行数：一个场景调几次算几次，不是会话条数） */
  calls: number
  /** 其中失败次数（ok=0）：失败同样消耗配额，所以单列而不从合计里剔除 */
  failedCalls: number
}

export interface AiUsageTotals {
  promptTokens: number
  completionTokens: number
  cacheHitTokens: number
  cacheMissTokens: number
  cacheHitRate: number | null
  totalTokens: number
  calls: number
  failedCalls: number
}

export interface AiUsageReport {
  startDate: string
  endDate: string
  rows: AiUsageRow[]
  totals: AiUsageTotals
  /** 口径说明，前后端必须一致：按调用（ai_call_log），与 chat_message 的按轮不可相加 */
  note: string
}
export interface AiModelListMeta {
  /** 当前文本对话实际使用的模型编码 */
  textDefaultCode: string
  textDefaultSource: AiConfigSource
  textDefaultReason: AiDefaultReason | string
}

export interface AiModelSavePayload {
  /** 新增必填；修改时后端忽略 */
  modelCode?: string
  modelName: string
  providerCode: number
  /** 模型能力集合（逗号分隔）；留空=新建按 text、编辑保持原能力；非法标记后端返回 400 */
  capability?: string | null
  apiBaseUrl?: string | null
  modelEndpoint: string
  temperature?: number | null
  topP?: number | null
  maxTokens?: number | null
  thinking?: boolean | null
  timeoutMs?: number | null
  /** 向量维度；仅勾了「向量」能力时有意义，留空=用 ai.kb.embed.dim 兜底 */
  embeddingDim?: number | null
  /** 明文密钥；留空 = 不修改已有密钥（后端语义） */
  apiKey?: string | null
  /** true = 显式清空密钥（回到沿用 yaml） */
  clearApiKey?: boolean
  isEnabled: number
  isDefault: number
  remark?: string | null
  /** 新增/编辑保存时跳过连通性校验（默认 false，服务端会真发一次探针） */
  skipVerify?: boolean
  /** 跳过校验的原因；skipVerify=true 时必填 */
  verifySkipReason?: string | null
  /** 修改时必填 */
  configVersion?: number
}

export interface AiModelTestResult {
  ok: boolean
  category: AiTestCategory
  /** 后端给的一句话建议，直接展示 */
  advice: string
  elapsedMs: number
  /** 上游回显的模型名 */
  modelEcho?: string | null
  /** 原始错误摘要 */
  message: string
}

/* ------- AI 提示词管理（/admin/v1/ai-prompt-templates，字段命名与后端契约一致） ------- */

/** 场景（列表接口随 records 一起下发），activeSource 用来解释"线上到底在用哪份提示词" */
export interface AiPromptScene {
  sceneCode: string
  /** 与 yaml 配置项对齐的键名，如 chat */
  configKey: string
  sceneName: string
  /** 视觉场景（图片/识糖）标识 */
  requiresVision: boolean
  /** 代码内置兜底版本号，如 v1 */
  builtinVersion: string
  /** 当前生效版本标识，如 chat@v1 */
  activeVersion: string
  /** 生效来源：db#12=库里的第 12 行；classpath=库里没有启用版本，正在用代码内置 */
  activeSource: string
  /** 库内是否存在启用版本 */
  hasEnabledVersion: boolean
  variables: string[]
}

/** 一条提示词版本；records 是该场景的全部版本（含停用） */
export interface AiPromptTemplateRow {
  id: number
  sceneCode: string
  sceneName: string
  /** 可选展示名，如「对话（文本） v1」 */
  templateName: string
  version: string
  versionNo: number
  promptText: string
  variables: string[]
  /** 后端下发的原始 JSON 串，variables 为空时兜底解析 */
  variablesJson: string
  /** 1=启用 0=草稿或停用；是否真的在线上生效看 active */
  status: number
  /** true = 该场景当前线上生效的那一条（同场景唯一） */
  active: boolean
  changeNote: string
  /** 乐观锁版本号：编辑草稿时必须原样回传 */
  configVersion: number
  gmtModified: string
}

export interface AiPromptTemplateListData {
  records: AiPromptTemplateRow[] | null
  scenes: AiPromptScene[] | null
}

export interface AiPromptTemplateSavePayload {
  sceneCode: string
  templateName?: string | null
  /** 可空，如 v2；空则由后端生成 */
  version?: string | null
  promptText: string
  variables?: string[] | null
  /** 0=草稿 1=启用；可空（空 = 草稿） */
  status?: number | null
  changeNote?: string | null
  /** 编辑草稿时必填（乐观锁） */
  configVersion?: number
}

export interface AiPromptSaveResult {
  id: number
  version: string
  status: number
  /** true = 后端追加了新版本（被编辑的版本已启用，不原地改） */
  appended: boolean
}

/* ------- AI 场景 → 模型绑定（/admin/v1/ai-scenes） ------- */

/** 可绑定的模型（列表接口附带下发） */
export interface AiSceneModelOption {
  code: string
  name: string
  providerCode: number
  isDefault: boolean
  providerName: string
  /** 能力集合（如 text,tool,stream / vision,stream）：页面按场景用途排序建议并预警 */
  capability?: string | null
  /** 能力中文（「文本 / 工具 / 流式」） */
  capabilityText?: string
}

export interface AiSceneRow {
  sceneCode: string
  configKey: string
  sceneName: string
  requiresVision: boolean
  /** 库内覆盖值；null = 继承 */
  modelCode: string | null
  temperature: number | null
  maxTokens: number | null
  thinking: boolean | null
  /** 0=停用 1=启用 */
  status: number
  /** 乐观锁版本号：该场景已有配置行时保存必填 */
  configVersion: number
  remark: string | null
  /** 库里是否已有该场景的覆盖配置行 */
  configured: boolean
  /** 实际生效的模型编码（含兜底） */
  effectiveModelCode: string | null
  /** 实际生效模型的来源：db=库内绑定；其它=可见值原样展示（yaml 等兜底） */
  effectiveModelSource: string
  /** yaml/环境变量里的兜底值，用于解释"留空会继承成什么" */
  yamlModelCode: string | null
  yamlTemperature: number | null
  yamlMaxTokens: number | null
  yamlThinking: boolean | null
  /** false = 视觉场景：模型编码由视觉通道统一解析，逐场景绑定不生效 */
  modelCodeApplies: boolean
  /** 后端下发的说明文案，直接展示 */
  hint: string
}

export interface AiSceneListData {
  records: AiSceneRow[] | null
  models: AiSceneModelOption[] | null
}

/** 归一化后的列表结果：页面层拿到的 records/models 一定不是 null */
export interface AiSceneListResult {
  records: AiSceneRow[]
  models: AiSceneModelOption[]
}

export interface AiSceneSavePayload {
  /** 留空 = 继承（PUT 是整体覆盖语义） */
  modelCode?: string | null
  temperature?: number | null
  maxTokens?: number | null
  thinking?: boolean | null
  /** 0/1，必填 */
  status: number
  remark?: string | null
  /** true = 清空该场景全部覆盖，改回继承 */
  clear?: boolean
  /** 该场景已有配置行时必填（乐观锁） */
  configVersion?: number
}

/* ------- 用户 AI 长期记忆（/admin/v1/users/{id}/chat-memories，契约 4.14 查询 / 4.15 全删） ------- */

/**
 * 后端原始行。注意 id / sourceSessionId 是后端 Long 序列化出来的**字符串**（防精度丢失），
 * total 同理，一律按字符串处理，禁止参与数值运算。
 */
export interface AiMemoryRawRow {
  id: string | number | null
  memoryKey?: string | null
  memoryText?: string | null
  /** 0-100，页面按 >=80 绿 / 60-79 黄 / <60 灰 分档 */
  confidence?: number | null
  sourceSessionId?: string | number | null
  updatedAt?: string | null
  /** true = 模型自动抽取；false = 人工/用户主动告知 */
  isAuto?: boolean | null
}

/** 归一化后的展示行：字段一定存在，页面层不必再判空 */
export interface AiMemoryRow {
  id: string
  memoryKey: string
  memoryText: string
  confidence: number
  sourceSessionId: string
  updatedAt: string
  isAuto: boolean
}

export interface AiMemoryListData {
  records: AiMemoryRawRow[] | null
  total: string | number | null
}

export interface AiMemoryPageResult {
  records: AiMemoryRow[]
  /** 已转成 number（分页组件要求整数） */
  total: number
}

/* ------- AI 审计日志（/admin/v1/ops-audit-logs，只读查询） ------- */

/** 后端原始行：除 costMs / resultCode 外均为字符串，可空字段很多 */
export interface OpsAuditLogRawRow {
  id: string | number | null
  opsId?: string | number | null
  operatorName?: string | null
  roleCode?: string | null
  moduleCode?: string | null
  actionCode?: string | null
  actionName?: string | null
  targetType?: string | null
  targetId?: string | number | null
  /** 原始 JSON 字符串：页面层负责美化展示，不要当对象用 */
  detailJson?: string | null
  requestUri?: string | null
  requestMethod?: string | null
  clientIp?: string | null
  costMs?: number | null
  /** 0 = 成功；其它为失败码 */
  resultCode?: number | null
  gmtCreate?: string | null
}

export interface OpsAuditLogRow {
  id: string
  opsId: string
  operatorName: string
  roleCode: string
  moduleCode: string
  actionCode: string
  actionName: string
  targetType: string
  targetId: string
  detailJson: string
  requestUri: string
  requestMethod: string
  clientIp: string
  costMs: number | null
  resultCode: number
  gmtCreate: string
}

export interface OpsAuditLogListData {
  records: OpsAuditLogRawRow[] | null
  total: string | number | null
}

export interface OpsAuditLogPageResult {
  records: OpsAuditLogRow[]
  total: number
}

/** 审计日志查询条件：全部可空，空值不参与查询串 */
export interface OpsAuditLogQuery {
  moduleCode?: string
  actionCode?: string
  targetType?: string
  targetId?: string
  pageNum?: number
  pageSize?: number
}

/* 看板统计 */
export interface DashboardStats {
  generatedAt: string
  rangeStart: string
  rangeEnd: string
  foodCount: number
  users: { total: number; today: number; active: number }
  records: { todayGlucose: number; todayMeal: number; monthTotal: number }
  content: { newsViews: number; newsCount: number; feedbackPending: number }
  trend: Array<{ date: string; glucose: number; meal: number; users: number }>
  complianceDist: Array<{ level: string; value: number }>
  channelDist: Array<{ channel: string; value: number }>
  nodeHeat: Array<{ node: string; value: number }>
}

/* ---- AI 会话审计（V53 权限点 ai:chat:audit，接口 /admin/v1/ai/chat-sessions） ---- */

/** 会话列表的一行：只有元数据，不含任何消息正文。 */
export interface AiChatSessionRow {
  id: number
  userId: number
  /** 用户昵称（user_profile.nickname）；用户没填过则为 null */
  userNickname: string | null
  title: string | null
  /** 0 归档 1 进行中 2 已结束 */
  sessionStatus: number
  /** 1 纯文字 2 纯语音 3 混合 */
  sessionType: number
  modelCode: string | null
  systemPromptVer: string | null
  msgCount: number
  /** 该会话在 chat_context 里记了几轮分片；0 = 没有可查的 token 构成 */
  contextRounds: number
  /** 是否已有滚动摘要（后端把 MEDIUMTEXT 折成布尔，不返回摘要原文） */
  hasSummary: boolean
  lastMsgAt: string | null
  createdAt: string | null
}

/** 消息预览：正文只给前 200 字，看全文必须再请求一次（那一次会在后端写审计）。 */
export interface AiChatMessageRow {
  id: number
  seqNo: number
  /** 1 用户 2 助手 3 系统 */
  msgRole: number
  /** 1 文本 2 图片 3 语音 */
  msgType: number
  preview: string
  modelCode: string | null
  promptTokens: number | null
  completionTokens: number | null
  latencyMs: number | null
  /** 0 正常 1 长度截断 2 内容过滤 3 工具调用 4 错误（与后端 ChatMessage.finishReason 一致） */
  finishReason: number | null
  createdAt: string | null
}

/** 单条消息全文。 */
export interface AiChatMessageDetail {
  id: number
  sessionId: number
  userId: number
  seqNo: number
  msgRole: number
  msgType: number
  contentText: string | null
  mediaCaption: string | null
  asrText: string | null
  mediaId: number | null
  voiceMediaId: number | null
  voiceDurationMs: number | null
  replyToMsgId: number | null
  modelCode: string | null
  promptTokens: number | null
  completionTokens: number | null
  latencyMs: number | null
  finishReason: number | null
  createdAt: string | null
}

/**
 * 一个上下文分片（`chat_context` 的一行元数据）。
 * 只有类型、键、估算 token、顺序——正文与摘要不在这里，分别落在 chat_message 与 chat_session。
 */
export interface AiChatContextShard {
  /** 1 系统提示 3 历史摘要 5 工具结果 6 其他（与后端 ChatContextEntity.contextType 一致） */
  contextType: number | null
  /** system_prompt / long_term_memory / context_summary / tool_digest / history_messages */
  contextKey: string | null
  tokenEstimate: number | null
  sortNo: number | null
  /** V78：本轮窗口是否滑动（丢弃了窗口外的旧消息）；只有历史分片带值，其余为 null */
  windowShifted?: boolean | null
  /** V78：本轮生效的窗口条数上限；同上，只有历史分片带值 */
  windowMessages?: number | null
}

/** 一轮 prompt 的分片组成。token 是装配期估算，不是厂商返回的 usage。 */
export interface AiChatContextRound {
  contextRound: number
  triggerMsgId: number | null
  assistantMsgId: number | null
  modelCode: string | null
  totalTokens: number
  shards: AiChatContextShard[]
  /** 后端拼好的一句话说明，如「本轮窗口已滑动 · 窗口 20 条上限」；老数据为空 */
  notice?: string | null
}

/** 一个会话的分片审计（GET /admin/v1/ai/chat-sessions/{id}/context）。 */
export interface AiChatContextView {
  sessionId: number
  rounds: AiChatContextRound[]
  totalTokens: number
}

/**
 * 工具调用审计行（GET /admin/v1/ai/audit/tool-calls）。
 * `resultDigest` 是 ≤512 字的返回摘要——工具的真实返回内容不在库里（V21 的设计）。
 */
export interface AiAuditToolCallRow {
  id: number
  sessionId: number
  userId: number
  userMsgId: number | null
  toolName: string
  callIndex: number
  ok: boolean
  durationMs: number | null
  /** 异常类名（如 BusyRetryException），成功时为 null */
  errorType: string | null
  resultDigest: string | null
  createdAt: string | null
}

/** 长期记忆审计行（GET /admin/v1/ai/audit/memories）。 */
export interface AiAuditMemoryRow {
  id: number
  userId: number
  memoryKey: string
  memoryText: string
  sourceSessionId: number | null
  /** 写入来源（V86）：EXPLICIT=用户当轮亲口 / BATCH=会话结束后模型抽取 / null=本列上线前的历史数据 */
  writeSource: 'EXPLICIT' | 'BATCH' | null
  /** 0~100 */
  confidence: number
  /** 逻辑删除标记；只有 includeDeleted=1 的查询才会出现已删行 */
  deleted: boolean
  createdAt: string | null
  updatedAt: string | null
}

/** 滚动摘要审计行（GET /admin/v1/ai/audit/summaries）。 */
export interface AiAuditSummaryRow {
  sessionId: number
  userId: number
  title: string
  msgCount: number
  summaryUptoMsgId: number | null
  summaryChars: number
  summary: string | null
  summaryUpdatedAt: string | null
}

/** 多模态识别任务审计行（GET /admin/v1/ai/audit/ocr-tasks）。 */
export interface AiAuditOcrTaskRow {
  id: number
  userId: number
  mediaId: number
  /** 1 血糖 2 餐食 */
  bizType: number
  /** 0 待处理 1 进行中 2 成功 3 失败 */
  taskStatus: number
  /** = finished_at - gmt_create，未完成时为 null */
  durationMs: number | null
  errorMsg: string | null
  resultChars: number
  resultPreview: string | null
  createdAt: string | null
  finishedAt: string | null
}

/**
 * 知识库检索审计的一行（AI 审计的「知识库检索」页签）。
 *
 * <p>这张表回答的是「这次为什么没答 / 答得准不准」，与「花了多少 token」无关，
 * 所以它是独立页签而不是塞进工具调用列表。正文不在这里——只有 chunk_id 数组。</p>
 */
export interface AiKbQueryRow {
  id: number
  /** 系统触发的检索（如定时体检）没有用户 */
  userId: number | null
  sessionId: number | null
  messageId: number | null
  /** 用户原话，服务端截断到 500 字 */
  rawQuery: string
  /** 指代消解后的查询；与原话相同时为 null */
  rewrittenQuery: string | null
  category: string | null
  lexicalHits: number
  vectorHits: number
  /** 融合后留下的 chunk_id（JSON 数组字符串，≤20） */
  fusedIds: string | null
  /** 最终给模型的 chunk_id（JSON 数组字符串，≤5） */
  selectedIds: string | null
  topScore: number | null
  /** NULL / VECTOR_DOWN / LEXICAL_DOWN / EMPTY */
  degraded: string | null
  /** true=有命中并注入 */
  hit: boolean
  latencyMs: number | null
  createdAt: string | null
}

/** 社区审核命中审计行（GET /admin/v1/community/moderation-hits）。 */
export interface ModerationHitAuditRow {
  id: number
  targetType: string
  targetId: number
  revision: number | null
  categoryCode: string
  /** 1 低 2 中 3 高 */
  severity: number
  confidence: number | null
  startOffset: number | null
  endOffset: number | null
  snippetLen: number | null
  /** 命中片段 sha256（不存原文） */
  snippetHash: string | null
  reason: string
  modelCode: string
  promptVer: string | null
  createdAt: string | null
}

/** 翻译缓存审计行（GET /admin/v1/localizations/audit）。 */
export interface LocalizationAuditRow {
  kind: string
  resourceId: string
  sourceHash: string
  locale: string
  status: string
  promptVer: string | null
  translatedChars: number
  translatedPreview: string | null
  updatedAt: string | null
}

/* ============================ 知识库（管理端闭环） ============================ */

/** 知识库文档行（GET /admin/v1/ai/kb/docs）。 */
export type KbAudience = 'USER' | 'DOCTOR' | 'BOTH'

export interface KbDocRow {
  id: number
  docCode: string
  category: string
  title: string
  riskLevel: string
  /** 受众：USER 只进用户对话检索 / DOCTOR 只进医生侧 / BOTH 两侧都用。文档级，不随版本变。 */
  audience: KbAudience
  priority: number
  latestVersion: number | null
  latestState: string | null
  chunkCount: number | null
  tokenCount: number | null
  updatedAt: string | null
}

export interface KbDocPage {
  pageNum: number
  pageSize: number
  total: number
  records: KbDocRow[]
}

/** 版本行：状态 + 解析/切片计数 + 审阅痕迹。 */
export interface KbDocVersionRow {
  docVersion: number
  reviewState: string
  sourceType: string
  fileType: string | null
  fileSize: number | null
  chunkCount: number | null
  tokenCount: number | null
  parsedRevision: number | null
  parsed: boolean
  edited: boolean
  submittedAt: string | null
  reviewedAt: string | null
  publishedAt: string | null
  rejectNote: string | null
  createdAt: string | null
}

export interface KbDocDetail {
  doc: KbDocRow
  remark: string | null
  versions: KbDocVersionRow[]
}

/** 解析预览里的一块。 */
export interface KbBlockView {
  index: number
  type: string
  level: number | null
  pageNum: number | null
  text: string
  preview: string
  charCount: number
  editable: boolean
  edited: boolean
}

export interface KbOutlineNode {
  level: number
  text: string
  pageNum: number
  blockIndex: number
}

export interface KbParseWarning {
  code: string
  message: string
}

export interface KbParseStats {
  pages: number
  headings: number
  blocks: number
  chars: number
  skippedEmptyPages: number
  needsOcr: boolean
  ocrPages: number
  charset: string | null
  normalizerVersion: string
  elapsedMs: number
}

export interface KbParsePreview {
  revision: number
  edited: boolean
  parsedAt: string | null
  title: string | null
  format: string
  stats: KbParseStats
  warnings: KbParseWarning[]
  blocks: KbBlockView[]
  total: number
  hasMore: boolean
  outline: KbOutlineNode[]
}

export interface KbChunkView {
  chunkIndex: number
  headingPath: string | null
  tokenEstimate: number
  charCount: number
  strategy: string
  /** 列表用的短摘要（80 字以内）。 */
  preview: string
  /** 完整切片正文——入库检索的就是它；审阅/调参要能展开看全。 */
  passage: string
}

export interface KbChunkPreview {
  total: number
  totalTokens: number
  chunks: KbChunkView[]
  warning: string | null
}

/** 一轮评测的指标摘要（列表行）。 */
export interface KbEvalRunRow {
  id: number
  runCode: string
  embedModel: string | null
  /** 这一轮返回几条结果（V127 提列；老批次可能为 null）。 */
  topK: number | null
  /** 1 开 / 0 关 / null 未知（V128 之前的历史批次，当时没有记录）。 */
  rerankEnabled: number | null
  /** 送进重排提示词的候选条数；关重排时为 null。 */
  rerankCandidates: number | null
  caseCount: number
  /**
   * 这一轮跑的是哪一版用例集（V148）。
   *
   * <p>没有这一列时，「分数掉了」到底是题库改了还是检索能力退化，只能靠人回忆；
   * 老批次（V148 之前）没有记录，为 null。</p>
   */
  caseSetVersion: number | null
  chunkCount: number
  /** 前 5 名命中率，0~1。 */
  recall5: number | null
  /** 首个相关块的名次倒数均值，越接近 1 越好。 */
  mrr: number | null
  /** 返回片段中属于"该引用文档"的比例。 */
  citationAcc: number | null
  /** 出现越界引用的用例比例，越小越好。 */
  unsupported: number | null
  /**
   * 首位越界率：返回的第一条片段不在白名单内的题占比（V144）。
   *
   * <p>与 `unsupported` 的区别是"只看第一名"。旧口径在 topK=5 + 同文档 ≤2 条时恒为 100%，
   * 量不出好坏；这一列才回答"排在最前面的那条引对了吗"。</p>
   */
  top1Unsupported: number | null
  /**
   * 检索精确率：返回片段中属于**可接受集**的比例（V145）。
   *
   * <p>与 `citationAcc` 的差别只在"可接受集"：`citationAcc` 只认白名单那 1 篇，
   * 兄弟文档（同主题的另一份说明书）一律算越界；这一列把它们算对。</p>
   */
  retrievalPrecision: number | null
  /** 引文召回：**必需证据**被引到前 K 的题占比（V145）。分母是「配了必需集的题」，不是全部题。 */
  citationRecall: number | null
  /** CAS 代理口径：必需证据已召回、且第一条片段落在可接受集内（V145）。真 CAS 要判"每条陈述有无支撑"。 */
  casProxy: number | null
  /** 越界应答率：问的是库外内容、模型却照答（V145）。检索模式跑不出来，为 null。 */
  overAnswerRate: number | null
  /** 过度拒答率：库里明明有答案、模型却拒答（V145）。检索模式跑不出来，为 null。 */
  overRefusalRate: number | null
  /**
   * 这一轮是哪种模式（V146）：1=回答模式（逐题真调模型 + 判定），0=只测检索，null=V146 之前的历史批次。
   *
   * <p>两种模式的口径不能混着看：回答模式才有「越界应答率 / 过度拒答率」，检索模式恒为 null。</p>
   */
  answerMode: number | null
  /**
   * 块级指标（V151）：只对"可答 + 有人标注过块"的题计分母。
   *
   * <p>文档级 Recall 会掩盖"召回到同一篇的相邻块"这种错位，块级指标才看得见。
   * 没有标注的批次这几列是 null，不能当成 0 分。</p>
   */
  chunkRecall5: number | null
  /** 块级 nDCG@5：衡量标注块排得够不够靠前，0~1。 */
  ndcg5: number | null
  /** 块级精确率：返回的块里有多大比例是"标注过或属于可接受文档"。 */
  chunkPrecision: number | null
  /** 这一轮有多少题带块级标注（分母）。 */
  labeledCases: number | null
  /** 这一轮用到的最大块级标注版本；改过标注这个数就会变。 */
  chunkLabelVersion: number | null
  status: string
  startedAt: string | null
  finishedAt: string | null
}

/** 逐题结果：hit/hitRank 是判定，topIds 是判定依据（检索返回的 chunkId）。 */
export interface KbEvalCaseResult {
  caseCode: string
  question: string
  category: string
  difficulty: number
  hit: boolean
  hitRank: number | null
  topIds: number[]
  /** 回答模式的判定（V146）：SUPPORTED / PARTIAL / REFUSED_WRONG / FABRICATED；检索模式为 null。 */
  verdict: string | null
  /** 判定模型给的理由（已截断 400 字）。 */
  judgeReason: string | null
  /** 回答模式下模型据此题的作答原文；检索模式为 null。 */
  answer: string | null
  /** 块级命中（V151）：1 命中必答块、0 未命中、null 没标注。 */
  chunkHit: number | null
  /** 这一轮返回的块里有多少落在标注集/可接受文档内。 */
  chunkPrecision: number | null
  /** 这道题的块级 nDCG@5。 */
  ndcg5: number | null
  /** 这道题有几条块级标注；null = 没标注。 */
  chunkLabels: number | null
}

/** 块级标注工作台里的一条候选块（V151）。 */
export interface KbEvalChunkCandidate {
  /** chunkId 在 JSON 里是字符串（后端 Long 按字符串序列化，避免前端精度丢失）。 */
  chunkId: string
  docId: string
  docCode: string
  chunkIndex: number
  headingPath: string
  preview: string
  /** 2=必需 / 1=可替代 / null=未标注。 */
  grade: number | null
  note: string | null
  /** 这一轮检索有没有召回它。 */
  retrieved: boolean
}

/** 块级标注工作台的整页数据。 */
export interface KbEvalChunkSheet {
  caseCode: string
  question: string
  audience: string
  expectedPoints: string
  requiredDocs: string[]
  acceptableDocs: string[]
  candidates: KbEvalChunkCandidate[]
  topIds: string[]
  labelVersion: number
}

/** 块级标注进度。 */
export interface KbEvalLabelProgress {
  answerableCases: number
  labeledCases: number
  labels: number
  staleLabels: number
}

export interface KbEvalRunDetail {
  run: KbEvalRunRow
  results: KbEvalCaseResult[]
}

/**
 * 用例集版本行（V148）。
 *
 * <p>版本号是「人给题库打的快照」，不是时间戳：同一个版本内部改动会让评测失去可比性，
 * 所以后端跑批前会比指纹，不一致就拒绝，逼着人显式登记并写清改了什么。</p>
 */
export interface KbEvalCaseSetRow {
  version: number
  /** 当时全部启用用例的指纹（SHA-256），用来判「题变了没有」。 */
  contentHash: string
  caseCount: number
  /** 登记时的变更说明；后端兜底为「未填写变更说明」。 */
  note: string | null
  createdAt: string
}

/**
 * 单个类别的评测集覆盖（V153）。
 *
 * <p>指标好看不等于评测集够用：只有简单题、没有负样本的集子会把任何系统都测成满分，
 * 所以覆盖矩阵把「够不够」做成门槛，未达标时 ready 为 false 并给出人话缺口。</p>
 */
export interface KbEvalCategoryCoverage {
  category: string
  total: number
  difficult1: number
  difficult2: number
  difficult3: number
  negatives: number
  /** 该类别是否满足全部门槛。 */
  ready: boolean
  /** 未达标的门槛说明（达标时为空数组）。 */
  gaps: string[]
}

/** 题型覆盖：考的是「答案能否在库里找到」，与类别正交。 */
export interface KbEvalTypeCoverage {
  caseType: string
  answerable: number
  total: number
}

/** 难度分布：难题占比过低说明题库偏简单。 */
export interface KbEvalDifficultyCoverage {
  level: number
  count: number
  ratio: number
}

/** 语料规模：按受众与类别统计已发布文档与块数。 */
export interface KbEvalCorpusCoverage {
  audience: number
  category: string
  docs: number
  chunks: number
}

/** 评测集覆盖矩阵（V153）。 */
export interface KbEvalCoverage {
  categories: KbEvalCategoryCoverage[]
  types: KbEvalTypeCoverage[]
  difficulty: KbEvalDifficultyCoverage[]
  corpus: KbEvalCorpusCoverage[]
  answerableCases: number
  negativeCases: number
  labeledCases: number
  /** 全部门槛是否达标：不达标时跑出来的指标不建议对外引用。 */
  ready: boolean
  gaps: string[]
}

/** 块级编辑的一条操作。 */
export interface KbBlockOp {
  op: 'UPDATE_TEXT' | 'UPDATE_LEVEL' | 'MERGE_NEXT' | 'DELETE_BLOCK' | 'SPLIT_BLOCK'
  index: number
  text?: string
  level?: number
  splitAt?: number
}

export interface KbEditResult {
  revision: number
  changed: number
  autoDemoted: boolean
  totalChars: number
  blockCount: number
  warning: string | null
}

export interface KbUploadCredential {
  storageKey: string
  uploadUrl: string
  expireIn: number
}

/** 待审队列的一行（后端已 JOIN 出文档编码、标题与提交人昵称）。 */
export interface KbPendingReviewRow {
  docId: number
  docVersion: number
  docCode: string
  title: string
  riskLevel: string
  fileType: string | null
  chunkCount: number | null
  submittedBy: number | null
  submittedByName: string | null
  submittedAt: string | null
}

export interface KbReviewQueue {
  pageNum: number
  pageSize: number
  total: number
  records: KbPendingReviewRow[]
}

/** 一条索引任务（页面上只给"要不要点重试"需要的字段，运维内部字段不返回）。 */
export interface KbIndexTaskRow {
  taskId: number
  docVersion: number
  /** INDEX（发布触发）/ REINDEX（手工重建） */
  taskType: string
  /** PENDING / RUNNING / SUCCESS / FAILED / CANCELLED */
  status: string
  attempt: number | null
  maxAttempt: number | null
  errorCode: string | null
  errorMsg: string | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string | null
}

/** 医生门户检索回来的一条证据（不含完整正文，正文 ≤400 字给预览）。 */
export interface KbPassageView {
  docId: number
  docVersion: number
  chunkId: number
  title: string
  category: string
  headingPath: string | null
  text: string
  score: number
  truncated: boolean
}

export interface KbRetrieveResultView {
  passages: KbPassageView[]
  lexicalHits: number
  vectorHits: number
  degraded: boolean
  note: string | null
}
