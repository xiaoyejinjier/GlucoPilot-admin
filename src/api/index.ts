import type {
  AdminAccount, AiMemoryListData, AiMemoryPageResult, AiMemoryRawRow, AiMemoryRow,
  AiModelListMeta, AiModelRow, AiModelSavePayload, AiModelTestResult,
  AiPromptSaveResult, AiPromptScene, AiPromptTemplateListData, AiPromptTemplateRow,
  AiPromptTemplateSavePayload, AiSceneListData, AiSceneListResult, AiSceneModelOption, AiSceneRow,
  AiSceneSavePayload, AiUsageReport, AiChatSessionRow, AiChatMessageRow, AiChatMessageDetail,
  AiChatContextView, AiAuditToolCallRow,
  KbAudience, KbDocRow, KbRetrieveResultView, KbDocPage, KbDocDetail, KbDocVersionRow, KbParsePreview, KbChunkPreview, KbEditResult, KbUploadCredential, KbBlockOp,
  KbReviewQueue, KbIndexTaskRow, KbEvalRunRow, KbEvalRunDetail, KbEvalCaseSetRow,
  KbEvalChunkSheet, KbEvalLabelProgress, KbEvalCoverage,
  AiAuditMemoryRow, AiAuditSummaryRow, AiAuditOcrTaskRow, AiKbQueryRow,
ModerationHitAuditRow, LocalizationAuditRow,
  AccountStatus, AppUser, Banner, DashboardStats, DeviceCloudAuthStatus, DeviceItem, DevicePageResult, DeviceSyncLogItem,
  DeviceSyncSamples,
  Feedback, FeedbackStatus, FeedbackType, FoodCategory, FoodItem, FoodTag, FoodTagSavePayload,
  HealthArchive, MediaBizType, News, NineSlotResult, OpsAuditLogListData, OpsAuditLogPageResult,
  OpsAuditLogQuery, OpsAuditLogRawRow, OpsAuditLogRow, Role, UserCancellationTrace
} from '@/types'
import type { UserDetail } from '@/api/users'
import { api as mockApi } from '@/mock'
import { adminConfig } from '@/config'
import { cmsMediaApi } from '@/api/cms-media'
import { del, get, patch, post, put, setAccessToken } from '@/utils/request'
import { fmtTime, toEpochMs } from '@/utils/format'

function numId<T extends { id?: number | string }>(row: T): T & { id: number } {
  return { ...row, id: Number(row.id) }
}

interface AdminFeedbackRow {
  id: string
  userId: string
  userName: string
  contact?: string | null
  feedbackType: number
  feedbackTypeName?: string
  deviceId?: string | null
  deviceName?: string | null
  deviceDescription?: string | null
  contentText: string
  replyStatus: number
  officialReply?: string | null
  createdAt: string
  repliedAt?: string | null
}

interface PageData<T> {
  pageNum: number
  pageSize: number
  total: number
  pages: number
  records: T[]
}

function queryString(params: Record<string, string | number | boolean | null | undefined>) {
  const query = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) query.set(key, String(value))
  })
  return query.toString()
}

interface AdminUserRow {
  id: string
  username: string
  nickname: string
  avatarText?: string | null
  phoneMasked?: string | null
  phone?: string | null
  age?: number | null
  diabetesTypeText?: string | null
  accountStatus: number
  registeredAt?: string | null
  lastActiveAt?: string | null
  recordCount: number
  mealCount: number
  complianceRate: number
  /* 注销字段：仅 accountStatus=4 且存在活跃凭据时后端返回，其余为 null */
  cancelApplyTime?: string | null
  /* 后端把 Long 序列化成字符串，此处必须允许 string，否则 mapUser 里无法统一归一 */
  cancelDeadlineAt?: number | string | null
  cancelPurgeEligibleAt?: number | string | null
  cancelRecoverable?: boolean
  cancelPurgeOverdue?: boolean
  recoverToStatus?: number | null
  cancelReasonCode?: number | null
  cancelVerifyChannel?: number | null
  /** 仅详情接口、已注销(3)账号返回 */
  cancelExecutedAt?: string | null
}

const feedbackTypes: Record<number, FeedbackType> = {
  5: '设备支持',
  1: '产品建议',
  2: 'Bug问题',
  3: '功能诉求',
  4: '其他'
}

function feedbackStatus(reply: string | null | undefined): FeedbackStatus {
  return reply?.trim() ? 'done' : 'received'
}

function mapFood(f: FoodItem): FoodItem {
  return {
    ...numId(f),
    categoryId: Number(f.categoryId),
    carbs: Number(f.carbs),
    cal: Number(f.cal),
    gi: f.gi == null || f.gi === undefined ? null : Number(f.gi),
    giDemoValue: f.giDemoValue == null ? null : Number(f.giDemoValue),
    description: f.description || '',
    image: f.image || '',
    enabled: !!f.enabled,
    updatedAt: f.updatedAt || '',
    tagCodes: Array.isArray(f.tagCodes) ? f.tagCodes : [],
    tags: Array.isArray(f.tags) ? f.tags : []
  } as FoodItem
}

function mapUser(row: AdminUserRow): AppUser {
  return {
    id: Number(row.id),
    username: row.username || `user_${row.id}`,
    nickname: row.nickname || `用户#${row.id}`,
    avatarText: row.avatarText || (row.nickname ? row.nickname.slice(0, 1) : '用'),
    phone: row.phone || row.phoneMasked || '未绑定',
    age: row.age == null ? null : Number(row.age),
    diabetesType: row.diabetesTypeText || '未填写',
    // 注意：不能把 accountStatus !== 1 都折叠成 disabled，否则注销中(4)/已注销(3) 会被当成禁用并出现「解禁」
    status: Number(row.accountStatus) === 1 ? 'enabled' : 'disabled',
    accountStatus: (Number(row.accountStatus) || 0) as AccountStatus,
    registeredAt: row.registeredAt ? fmtTime(row.registeredAt) : '',
    lastActiveAt: row.lastActiveAt ? fmtTime(row.lastActiveAt) : '',
    recordCount: Number(row.recordCount) || 0,
    mealCount: Number(row.mealCount) || 0,
    compliance: Number(row.complianceRate) || 0,
    cancelApplyTime: row.cancelApplyTime ?? null,
    cancelDeadlineAt: toEpochMs(row.cancelDeadlineAt),
    cancelPurgeEligibleAt: toEpochMs(row.cancelPurgeEligibleAt),
    cancelRecoverable: row.cancelRecoverable,
    cancelPurgeOverdue: row.cancelPurgeOverdue,
    recoverToStatus: (row.recoverToStatus ?? null) as 0 | 1 | null,
    cancelReasonCode: row.cancelReasonCode ?? null,
    cancelVerifyChannel: row.cancelVerifyChannel ?? null,
    cancelExecutedAt: row.cancelExecutedAt ?? null
  }
}

/** 详情出参只做可空兜底与数字归一，展示口径仍由页面决定（未填写 vs 未绑定）。 */
function toUserDetail(row: AdminUserRow): UserDetail {
  return {
    id: String(row.id),
    username: row.username || '',
    nickname: row.nickname || `用户#${row.id}`,
    avatarText: row.avatarText || (row.nickname ? row.nickname.slice(0, 1) : '用'),
    phone: row.phone || null,
    phoneMasked: row.phoneMasked || null,
    age: row.age == null ? null : Number(row.age),
    diabetesTypeText: row.diabetesTypeText || '未填写',
    accountStatus: Number(row.accountStatus) || 0,
    registeredAt: row.registeredAt ?? null,
    lastActiveAt: row.lastActiveAt ?? null,
    recordCount: Number(row.recordCount) || 0,
    mealCount: Number(row.mealCount) || 0,
    complianceRate: Number(row.complianceRate) || 0,
    cancelApplyTime: row.cancelApplyTime ?? null,
    cancelDeadlineAt: toEpochMs(row.cancelDeadlineAt),
    cancelPurgeEligibleAt: toEpochMs(row.cancelPurgeEligibleAt),
    cancelRecoverable: row.cancelRecoverable ?? null,
    cancelPurgeOverdue: row.cancelPurgeOverdue ?? null,
    recoverToStatus: row.recoverToStatus ?? null,
    cancelReasonCode: row.cancelReasonCode ?? null,
    cancelVerifyChannel: row.cancelVerifyChannel ?? null,
    cancelExecutedAt: row.cancelExecutedAt ?? null
  }
}

function mapFeedback(row: AdminFeedbackRow): Feedback {
  return {
    id: Number(row.id),
    userId: Number(row.userId),
    userName: row.userName || `用户#${row.userId}`,
    type: row.feedbackTypeName || feedbackTypes[row.feedbackType] || '其他',
    deviceId: row.deviceId || undefined,
    deviceName: row.deviceName || '',
    deviceDescription: row.deviceDescription || '',
    content: row.contentText || '',
    contact: row.contact || '',
    status: feedbackStatus(row.officialReply),
    reply: row.officialReply || '',
    createdAt: fmtTime(row.createdAt),
    processedAt: row.repliedAt ? fmtTime(row.repliedAt) : ''
  }
}

/** 真实后端 API（登录 + CMS + 营养库 + 运营账号 + 反馈闭环）；其余仍走 Mock */
const remote = {
  async dashboardStats(): Promise<DashboardStats> {
    const row = await get<DashboardStats>('/admin/v1/dashboard')
    const count = (value: unknown) => {
      const parsed = Number(value)
      if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error('看板统计数据格式异常，请刷新重试')
      return parsed
    }
    return {
      ...row,
      foodCount: count(row.foodCount),
      users: { total: count(row.users.total), today: count(row.users.today), active: count(row.users.active) },
      records: { todayGlucose: count(row.records.todayGlucose), todayMeal: count(row.records.todayMeal), monthTotal: count(row.records.monthTotal) },
      content: { newsCount: count(row.content.newsCount), newsViews: count(row.content.newsViews), feedbackPending: count(row.content.feedbackPending) },
      trend: row.trend.map(point => ({ date: point.date, glucose: count(point.glucose), meal: count(point.meal), users: count(point.users) })),
      complianceDist: row.complianceDist.map(item => ({ ...item, value: count(item.value) })),
      channelDist: row.channelDist.map(item => ({ ...item, value: count(item.value) })),
      nodeHeat: row.nodeHeat.map(item => ({ ...item, value: count(item.value) }))
    }
  },
  async listMedia() {
    return cmsMediaApi.list('all')
  },
  async mockUpload(_name: string, _bizType: MediaBizType, _uploader: string) {
    throw new Error('请在媒体素材页选择资讯配图或资讯视频后上传真实文件，不再支持模拟登记')
  },
  async removeMedia(id: number) {
    await cmsMediaApi.remove(id)
  },

  async login(username: string, password: string) {
    const data = await post<{
      accessToken: string
      expiresIn: number | string
      username: string
      nickname: string
      role: Role
      opsId: number | string
      roles?: string[]
      permissions?: string[]
      menus?: Array<{ path?: string | null }>
    }>('/admin/v1/auth/sessions', { username, password }, false)
    setAccessToken(data.accessToken)
    const acc: Omit<AdminAccount, 'password'> = {
      id: Number(data.opsId),
      username: data.username,
      nickname: data.nickname,
      role: data.role === 'doctor' ? 'doctor' : data.role === 'admin' ? 'admin' : 'editor',
      status: 1,
      createdAt: '',
      lastLoginAt: new Date().toLocaleString('zh-CN', { hour12: false }),
      roles: data.roles || [],
      permissions: data.permissions || [],
      menuPaths: (data.menus || []).map((menu) => menu.path).filter((path): path is string => Boolean(path))
    }
    return acc
  },

  async listNews() {
    const list = await get<News[]>('/admin/v1/news')
    return list.map((n) => numId(n))
  },
  async saveNews(n: News) {
    const body = {
      title: n.title,
      summary: n.summary,
      tagCodes: n.tagCodes || [],
      customTags: n.customTags || [],
      type: n.type,
      coverUrl: n.coverUrl,
      coverText: n.coverText,
      videoUrl: n.videoUrl,
      content: n.content,
      status: n.status,
      publishAt: n.publishAt
    }
    const saved = n.id && Number(n.id) > 0
      ? await put<News>(`/admin/v1/news/${n.id}`, body)
      : await post<News>('/admin/v1/news', body)
    return numId(saved)
  },
  async removeNews(id: number) {
    await del(`/admin/v1/news/${id}`)
  },
  async setNewsStatus(id: number, status: News['status']) {
    await put(`/admin/v1/news/${id}/status`, { status })
  },

  async listBanners() {
    const list = await get<Banner[]>('/admin/v1/banners')
    return list.map((b) => numId(b))
  },
  async saveBanner(b: Banner) {
    const body = {
      title: b.title,
      image: b.image,
      linkType: b.linkType,
      linkValue: b.linkValue,
      sort: b.sort,
      enabled: b.enabled,
      remark: b.remark
    }
    const saved = b.id && Number(b.id) > 0
      ? await put<Banner>(`/admin/v1/banners/${b.id}`, body)
      : await post<Banner>('/admin/v1/banners', body)
    return numId(saved)
  },
  async removeBanner(id: number) {
    await del(`/admin/v1/banners/${id}`)
  },

  async listCategories() {
    const list = await get<FoodCategory[]>('/admin/v1/food-categories')
    return list.map((c) => numId(c))
  },
  async saveCategory(c: FoodCategory) {
    const body = { name: c.name, sort: c.sort, image: c.image }
    const saved = c.id && Number(c.id) > 0
      ? await put<FoodCategory>(`/admin/v1/food-categories/${c.id}`, body)
      : await post<FoodCategory>('/admin/v1/food-categories', body)
    if (c.image !== undefined && (typeof saved.image !== 'string' || saved.image.trim() !== c.image.trim())) {
      throw new Error('分类图片未保存：当前后端未应用图片字段，请重启后端后重试')
    }
    return numId(saved)
  },
  async removeCategory(id: number) {
    await del(`/admin/v1/food-categories/${id}`)
  },

  async listFoods() {
    const data = await get<PageData<FoodItem> | FoodItem[]>('/admin/v1/foods?pageNum=1&pageSize=100')
    return (Array.isArray(data) ? data : (data.records || [])).map(mapFood)
  },
  async pageFoods(params: { pageNum: number; pageSize: number; keyword?: string; categoryId?: number; enabled?: boolean; pendingReview?: boolean; tagCode?: string }) {
    const page = await get<PageData<FoodItem>>(`/admin/v1/foods?${queryString(params)}`)
    if (!page || Array.isArray(page) || !Array.isArray(page.records) || !Number.isFinite(Number(page.total))) {
      throw new Error('食品接口未返回分页数据，请确认后端已更新并重启')
    }
    return { ...page, total: Number(page.total), records: page.records.map(mapFood) }
  },
  async saveFood(f: FoodItem) {
    const body = {
      name: f.name,
      categoryId: Number(f.categoryId),
      carbs: f.carbs,
      cal: f.cal,
      gi: f.gi,
      image: f.image,
      description: f.description,
      enabled: f.enabled,
      // null 表示不改标签；这里始终提交数组，等价于「以弹窗勾选结果为准」
      tagCodes: Array.isArray(f.tagCodes) ? f.tagCodes : []
    }
    const saved = f.id && Number(f.id) > 0
      ? await put<FoodItem>(`/admin/v1/foods/${f.id}`, body)
      : await post<FoodItem>('/admin/v1/foods', body)
    return {
      ...numId(saved),
      categoryId: Number(saved.categoryId),
      carbs: Number(saved.carbs),
      cal: Number(saved.cal),
      gi: saved.gi == null || saved.gi === undefined ? null : Number(saved.gi),
      description: saved.description || '',
      image: saved.image || '',
      enabled: !!saved.enabled,
      updatedAt: saved.updatedAt || '',
      tagCodes: Array.isArray(saved.tagCodes) ? saved.tagCodes : [],
      tags: Array.isArray(saved.tags) ? saved.tags : []
    } as FoodItem
  },
  async removeFood(id: number) {
    await del(`/admin/v1/foods/${id}`)
  },

  /* ------- 成分属性标签字典 ------- */
  async listFoodTags(includeDisabled = false) {
    const list = await get<FoodTag[]>(`/admin/v1/food-tags?includeDisabled=${includeDisabled}`)
    return (list || []).map((t) => numId(t))
  },
  async createFoodTag(payload: FoodTagSavePayload) {
    return numId(await post<FoodTag>('/admin/v1/food-tags', payload))
  },
  async updateFoodTag(id: number, payload: FoodTagSavePayload) {
    return numId(await put<FoodTag>(`/admin/v1/food-tags/${id}`, payload))
  },
  async removeFoodTag(id: number) {
    await del(`/admin/v1/food-tags/${id}`)
  },
  async saveFoodTagSuitability(id: number, tier: string | null, adviceText?: string | null) {
    return numId(await put<FoodTag>(`/admin/v1/food-tags/${id}/suitability`, { tier, adviceText: adviceText || null }))
  },

  async listUsers() {
    const page = await get<PageData<AdminUserRow>>('/admin/v1/users?pageNum=1&pageSize=100')
    return (page.records || []).map(mapUser)
  },
  async pageUsers(params: { pageNum: number; pageSize: number; keyword?: string; accountStatus?: number; cancelState?: 'recoverable' | 'expired' }) {
    const page = await get<PageData<AdminUserRow>>(`/admin/v1/users?${queryString(params)}`)
    return { ...page, records: (page.records || []).map(mapUser) }
  },
  async getUserDetail(id: number): Promise<UserDetail> {
    return toUserDetail(await get<AdminUserRow>(`/admin/v1/users/${encodeURIComponent(id)}`))
  },
  /** 注销记录（只读）：current + history + logs，时间戳为 epoch ms。 */
  async getUserCancellation(id: number): Promise<UserCancellationTrace> {
    const raw = await get<UserCancellationTrace>(`/admin/v1/users/${encodeURIComponent(id)}/cancellation`)
    const cur = raw?.current ?? null
    return {
      // Long → String 序列化同样作用于这四个时间戳，不归一会让详情页显示 NaN-NaN-NaN
      current: cur
        ? {
            ...cur,
            requestedAt: toEpochMs(cur.requestedAt),
            isolateUntil: toEpochMs(cur.isolateUntil),
            purgeEligibleAt: toEpochMs(cur.purgeEligibleAt)
          }
        : null,
      history: (raw?.history ?? []).map((h) => ({
        ...h,
        requestedAt: toEpochMs(h.requestedAt),
        recoveredAt: toEpochMs(h.recoveredAt),
        executedAt: toEpochMs(h.executedAt)
      })),
      logs: (raw?.logs ?? []).map((l) => ({ ...l, createdAt: toEpochMs(l.createdAt) }))
    }
  },
  async pageNineSlotRecords(params: { pageNum: number; pageSize: number; startDate: string; endDate: string; keyword?: string }) {
    return get<NineSlotResult>(`/admin/v1/health-records/nine-slot?${queryString(params)}`)
  },
  async toggleUserStatus(id: number, enabled: boolean) {
    await put(`/admin/v1/users/${id}/status`, { accountStatus: enabled ? 1 : 0 })
  },
  /**
   * 管理员取消注销：需要 user:cancel:recover 权限。
   * 仅恢复，不做强制注销/清理；重复、并发、超过反悔期由后端返回 40900。
   */
  async recoverUserCancellation(id: number, remark?: string) {
    return post<{ recovered: boolean; accountStatus: number; recoveredAt: string }>(
      `/admin/v1/users/${id}/cancellation/recover`,
      { remark: remark?.trim() || undefined }
    )
  },

  async listDevices(params?: {
    keyword?: string
    deviceStatus?: number
    provider?: string
    deviceCategory?: string
    bound?: boolean
    cloudLinked?: boolean
    pageNum?: number
    pageSize?: number
  }): Promise<DevicePageResult> {
    const page = await get<PageData<{
      id: string
      deviceSn: string
      deviceName: string
      provider: string
      deviceCategory?: string | null
      deviceModel?: string | null
      userId?: string | null
      userMasked?: string | null
      deviceStatus: number
      lastSyncAt?: string | null
      createdAt?: string | null
      cloudLinked?: boolean | null
      syncHealth?: string | null
    }>>(`/admin/v1/devices?${queryString({
      pageNum: params?.pageNum ?? 1,
      pageSize: params?.pageSize ?? 20,
      keyword: params?.keyword,
      deviceStatus: params?.deviceStatus,
      provider: params?.provider,
      deviceCategory: params?.deviceCategory,
      bound: params?.bound,
      cloudLinked: params?.cloudLinked
    })}`)
    return {
      pageNum: page.pageNum,
      pageSize: page.pageSize,
      total: page.total,
      records: (page.records || []).map((row) => ({
        id: Number(row.id),
        deviceSn: row.deviceSn || '',
        deviceName: row.deviceName || '',
        provider: row.provider || 'MOCK',
        deviceCategory: row.deviceCategory || '',
        deviceModel: row.deviceModel || '',
        userId: row.userId ? String(row.userId) : '',
        userMasked: row.userMasked || '未绑定',
        deviceStatus: Number(row.deviceStatus) === 1 ? 1 : 0,
        lastSyncAt: row.lastSyncAt ? fmtTime(row.lastSyncAt) : '',
        createdAt: row.createdAt ? fmtTime(row.createdAt) : '',
        cloudLinked: row.cloudLinked === true,
        syncHealth: row.syncHealth || (row.lastSyncAt ? 'OK' : 'NEVER')
      }) as DeviceItem)
    }
  },
  async saveDevice(d: DeviceItem) {
    const userId = d.userId && String(d.userId).trim() ? Number(d.userId) : null
    const deviceCategory = d.deviceCategory && String(d.deviceCategory).trim()
      ? String(d.deviceCategory).trim()
      : null
    const deviceModel = d.deviceModel && String(d.deviceModel).trim()
      ? String(d.deviceModel).trim()
      : null
    if (d.id && Number(d.id) > 0) {
      await put(`/admin/v1/devices/${d.id}`, {
        deviceName: d.deviceName.trim(),
        provider: (d.provider || 'MOCK').trim(),
        deviceCategory,
        deviceModel,
        userId
      })
      return d
    }
    const saved = await post<{ id: string }>(`/admin/v1/devices`, {
      deviceSn: d.deviceSn.trim(),
      deviceName: d.deviceName.trim(),
      provider: (d.provider || 'MOCK').trim(),
      deviceCategory,
      deviceModel,
      userId
    })
    return { ...d, id: Number(saved.id) } as DeviceItem
  },
  async toggleDeviceStatus(id: number, deviceStatus: number) {
    await put(`/admin/v1/devices/${id}/status`, { deviceStatus })
  },
  async removeDevice(id: number) {
    await del(`/admin/v1/devices/${id}`)
  },
  async fetchDeviceSyncLogs(id: number, limit = 20): Promise<DeviceSyncLogItem[]> {
    const list = await get<Array<{
      id: string
      provider?: string
      sampleCount?: number
      createdCount?: number
      remark?: string
      syncedAt?: string | null
    }>>(`/admin/v1/devices/${id}/sync-logs?limit=${limit}`)
    return (list || []).map((row) => ({
      id: String(row.id),
      provider: row.provider || '',
      sampleCount: row.sampleCount == null ? 0 : Number(row.sampleCount),
      createdCount: row.createdCount == null ? 0 : Number(row.createdCount),
      remark: row.remark || '',
      syncedAt: row.syncedAt ? fmtTime(row.syncedAt) : '—'
    }))
  },
  async fetchDeviceSyncSamples(deviceId: number, logId: string): Promise<DeviceSyncSamples> {
    const row = await get<{
      syncedAt?: string | null
      sampleCount?: number
      points?: Array<{
        recordedAt?: string | null
        nodeCode?: string
        glucoseValue?: number | string
      }>
    }>(`/admin/v1/devices/${deviceId}/sync-logs/${encodeURIComponent(logId)}/samples`)
    return {
      syncedAt: row?.syncedAt ? fmtTime(row.syncedAt) : '—',
      sampleCount: row?.sampleCount == null ? 0 : Number(row.sampleCount),
      points: (row?.points || []).map((p) => ({
        recordedAt: p.recordedAt ? fmtTime(p.recordedAt) : '—',
        nodeCode: p.nodeCode || '',
        glucoseValue: p.glucoseValue == null ? 0 : Number(p.glucoseValue)
      }))
    }
  },
  async fetchDeviceCloudAuth(id: number): Promise<DeviceCloudAuthStatus> {
    const row = await get<{
      linked?: boolean
      expiresAt?: string | null
      scopes?: string | null
      vendorSubjectMasked?: string | null
    }>(`/admin/v1/devices/${id}/cloud-auth`)
    return {
      linked: row?.linked === true,
      expiresAt: row?.expiresAt ? fmtTime(row.expiresAt) : '',
      scopes: row?.scopes || '',
      vendorSubjectMasked: row?.vendorSubjectMasked || ''
    }
  },
  async revokeDeviceCloudAuth(id: number) {
    await del(`/admin/v1/devices/${id}/cloud-auth`)
  },
  async archiveOf(userId: number) {
    const a = await get<{
      userId: string
      owner: {
        nickname: string
        phoneMasked?: string | null
        age?: number | null
        gender?: number | null
        genderText?: string | null
        diabetesTypeText?: string | null
        registeredAt?: string | null
      }
      profile: {
        birthDate?: string | null
        birthPrecision?: number | null
        bloodType?: number | null
        bloodTypeText?: string | null
        residence?: string | null
        occupation?: string | null
        height?: number | null
        weight?: number | null
        medication?: string | null
        exerciseHabit?: string | null
        diagnosedYm?: string | null
      }
      trend: Array<{ date: string; avg: number | null; okRate: number | null }>
      nodeStats: Array<{ node: string; nodeName: string; avg: number | null; samples: number | null }>
      mealSummary?: {
        recordDays?: number | null
        avgCarbsG?: number | null
        avgCal?: number | null
        topFoods?: string[] | null
      } | null
      summary?: string | null
    }>(`/admin/v1/users/${userId}/archive`)
    return {
      userId: Number(a.userId),
      owner: {
        nickname: a.owner.nickname,
        phone: a.owner.phoneMasked || '',
        age: a.owner.age ?? null,
        gender: a.owner.gender ?? null,
        genderText: a.owner.genderText || '',
        diabetesType: a.owner.diabetesTypeText || '未填写',
        registeredAt: a.owner.registeredAt ? fmtTime(a.owner.registeredAt) : ''
      },
      profile: {
        birthDate: a.profile.birthDate || '',
        birthPrecision: a.profile.birthPrecision ?? 1,
        bloodType: a.profile.bloodType ?? 0,
        bloodTypeText: a.profile.bloodTypeText || '',
        residence: a.profile.residence || '',
        occupation: a.profile.occupation || '',
        height: a.profile.height ?? null,
        weight: a.profile.weight ?? null,
        medication: a.profile.medication || '未填写',
        exercise: a.profile.exerciseHabit || '未填写',
        diagnosedAt: a.profile.diagnosedYm || '未填写'
      },
      trend: (a.trend || []).map((t) => ({
        date: t.date,
        avg: Number(t.avg) || 0,
        okRate: Number(t.okRate) || 0
      })),
      nodeStats: (a.nodeStats || []).map((n) => ({
        node: n.node,
        nodeName: n.nodeName,
        avg: Number(n.avg) || 0,
        samples: Number(n.samples) || 0
      })),
      mealSummary: {
        recordDays: Number(a.mealSummary?.recordDays) || 0,
        avgCarbsG: Number(a.mealSummary?.avgCarbsG) || 0,
        avgCal: Number(a.mealSummary?.avgCal) || 0,
        topFoods: a.mealSummary?.topFoods || []
      },
      // 后端暂无 AI 小结数据源（TODO）；此处仅占位提示，避免展示 Mock 文案
      summary: a.summary || '暂未生成 AI 档案小结，后续接入后自动展示。'
    } as HealthArchive
  },

  async listFeedback() {
    const page = await get<PageData<AdminFeedbackRow>>('/admin/v1/feedbacks?pageNum=1&pageSize=100')
    return (page.records || []).map(mapFeedback)
  },
  async feedbackTypeOptions() {
    return get<import('@/types').FeedbackTypeOption[]>('/admin/v1/feedbacks/types')
  },
  async pageFeedback(params: { pageNum: number; pageSize: number; keyword?: string; feedbackType?: number; replyStatus?: number }) {
    const page = await get<PageData<AdminFeedbackRow>>(`/admin/v1/feedbacks?${queryString(params)}`)
    return { ...page, records: (page.records || []).map(mapFeedback) }
  },
  async replyFeedback(id: number, reply: string) {
    await put(`/admin/v1/feedbacks/${id}/reply`, {
      replyStatus: 2,
      officialReply: reply.trim()
    })
  },

  async listAccounts() {
    const list = await get<AdminAccount[]>('/admin/v1/ops-accounts')
    return list.map((a) => ({
      ...numId(a),
      password: '',
      nickname: a.nickname || a.username,
      role: a.role === 'admin' ? 'admin' : 'editor',
      status: (Number(a.status) === 1 ? 1 : 0) as 1 | 0,
      createdAt: a.createdAt || '',
      lastLoginAt: a.lastLoginAt || ''
    }) as AdminAccount)
  },
  async saveAccount(a: AdminAccount) {
    if (a.id && Number(a.id) > 0) {
      const body: { nickname: string; role: Role; status: number; password?: string } = {
        nickname: a.nickname,
        role: a.role === 'admin' ? 'admin' : 'editor',
        status: a.status
      }
      if (a.password) body.password = a.password
      const saved = await put<AdminAccount>(`/admin/v1/ops-accounts/${a.id}`, body)
      return {
        ...numId(saved),
        password: '',
        role: saved.role === 'admin' ? 'admin' : 'editor',
        status: (Number(saved.status) === 1 ? 1 : 0) as 1 | 0
      } as AdminAccount
    }
    const saved = await post<AdminAccount>('/admin/v1/ops-accounts', {
      username: a.username,
      password: a.password,
      nickname: a.nickname,
      role: a.role === 'admin' ? 'admin' : 'editor',
      status: a.status
    })
    return {
      ...numId(saved),
      password: '',
      role: saved.role === 'admin' ? 'admin' : 'editor',
      status: (Number(saved.status) === 1 ? 1 : 0) as 1 | 0
    } as AdminAccount
  }
}

export const api = adminConfig.useMock
  ? mockApi
  : ({
      ...mockApi,
      ...remote
    } as typeof mockApi)

/** 完整若依管理模块只使用真实后端；Mock 模式会明确提示，避免演示数据被误当成权限配置。 */
export type RuoYiRow = Record<string, unknown> & { id: number | string }

function requireRemote() {
  if (adminConfig.useMock) throw new Error('若依系统管理需要连接后端，请将 VITE_USE_MOCK 关闭后重试')
}

export const ruoyiApi = {
  async list<T = RuoYiRow>(resource: string): Promise<T[]> {
    requireRemote()
    return get<T[]>(`/admin/v1/ruoyi/${resource}`)
  },
  async create<T = RuoYiRow>(resource: string, data: unknown): Promise<T> {
    requireRemote()
    return post<T>(`/admin/v1/ruoyi/${resource}`, data)
  },
  async getOne<T = Record<string, unknown>>(resource: string): Promise<T> {
    requireRemote()
    return get<T>(`/admin/v1/ruoyi/${resource}`)
  },
  async update<T = RuoYiRow>(resource: string, id: number | string, data: unknown): Promise<T> {
    requireRemote()
    return put<T>(`/admin/v1/ruoyi/${resource}/${id}`, data)
  },
  async remove(resource: string, id: number | string): Promise<void> {
    requireRemote()
    await del(`/admin/v1/ruoyi/${resource}/${id}`)
  },
  async runJob(id: number | string): Promise<void> {
    requireRemote()
    await post(`/admin/v1/ruoyi/jobs/${id}/run`)
  },
  async generatorTables() {
    requireRemote()
    return get<RuoYiRow[]>('/admin/v1/ruoyi/generator/tables')
  },
  async syncGeneratorTable(name: string) {
    requireRemote()
    return post<Record<string, unknown>>(`/admin/v1/ruoyi/generator/tables/${encodeURIComponent(name)}/sync`)
  },
  async previewGeneratorTable(id: number | string) {
    requireRemote()
    return get<Record<string, unknown>>(`/admin/v1/ruoyi/generator/tables/${id}/preview`)
  }
}


/** 后端列表返回 { records, textDefaultCode, textDefaultReason, ... }（AdminAiModelDtos.ModelList）；同时兼容裸数组，避免契约微调时前端直接崩。 */
type AiModelListData =
  | AiModelRow[]
  | {
      records?: AiModelRow[] | null
      list?: AiModelRow[] | null
      textDefaultCode?: string | null
      textDefaultSource?: string | null
      textDefaultReason?: string | null
    }
  | null

/** 列表 + "当前生效情况"：页面要能说清"现在真正在用哪个模型、为什么是它"。 */
export interface AiModelListResult {
  rows: AiModelRow[]
  meta: AiModelListMeta
}

/** 后端字段几乎都可空，这里统一补齐默认值，页面层只需处理业务展示。 */
function normalizeAiModelRow(row: AiModelRow): AiModelRow {
  return {
    ...row,
    id: String(row.id ?? ''),
    modelCode: row.modelCode || '',
    modelName: row.modelName || '',
    providerCode: Number(row.providerCode) || 0,
    providerText: row.providerText || '',
    // 能力：历史行 capability 为空 → 按「只有文本」展示（与后端"NULL 视为 text"对齐）
    capability: (row.capability || '').trim() || 'text',
    capabilityText: row.capabilityText || '文本',
    modelEndpoint: row.modelEndpoint || '',
    isDefault: Number(row.isDefault) === 1 ? 1 : 0,
    isEnabled: Number(row.isEnabled) === 1 ? 1 : 0,
    apiKeyMasked: row.apiKeyMasked || '',
    apiKeySource: row.apiKeySource || 'none',
    // 保存时跳过了连通性校验的说明；null 表示保存时校验过（或早于 V51 的历史行）
    verifySkippedReason: row.verifySkippedReason || null,
    configVersion: Number(row.configVersion) || 0,
    source: row.source === 'db' ? 'db' : 'yaml'
  }
}

/** AI 模型配置：只走真实后端（不参与 Mock 分支），密钥不回传明文，仅给出掩码与来源。 */
export const aiModelApi = {
  /** 列表 + 当前生效情况（textDefault* 三个字段由后端按"默认标记→唯一启用→最近修改→yaml"选出）。 */
  async list(): Promise<AiModelListResult> {
    requireRemote()
    const data = await get<AiModelListData>('/admin/v1/ai/models')
    const rows = Array.isArray(data) ? data : data?.records || data?.list || []
    const meta: AiModelListMeta = {
      textDefaultCode: (Array.isArray(data) ? '' : data?.textDefaultCode) || '',
      textDefaultSource: (Array.isArray(data) ? 'yaml' : data?.textDefaultSource) === 'db' ? 'db' : 'yaml',
      textDefaultReason: (Array.isArray(data) ? '' : data?.textDefaultReason) || ''
    }
    return { rows: rows.filter(Boolean).map(normalizeAiModelRow), meta }
  },
  async getOne(id: string): Promise<AiModelRow> {
    requireRemote()
    return normalizeAiModelRow(await get<AiModelRow>(`/admin/v1/ai/models/${id}`))
  },
  async create(payload: AiModelSavePayload): Promise<AiModelRow> {
    requireRemote()
    return normalizeAiModelRow(await post<AiModelRow>('/admin/v1/ai/models', payload))
  },
  /** 修改必须带 configVersion，后端据此做乐观锁校验。 */
  async update(id: string, payload: AiModelSavePayload): Promise<AiModelRow> {
    requireRemote()
    return normalizeAiModelRow(await put<AiModelRow>(`/admin/v1/ai/models/${id}`, payload))
  },
  async setEnabled(id: string, enabled: number): Promise<AiModelRow> {
    requireRemote()
    return normalizeAiModelRow(await post<AiModelRow>(`/admin/v1/ai/models/${id}/enabled`, { enabled: enabled ? 1 : 0 }))
  },
  /** 后端会顺便把其它行的默认标记清掉，调用方需要重新拉列表。 */
  async setDefault(id: string): Promise<AiModelRow> {
    requireRemote()
    return normalizeAiModelRow(await post<AiModelRow>(`/admin/v1/ai/models/${id}/default`))
  },
  /** 后端会真的发一次最小请求（上限 30s），所以把前端超时放宽到 35s——否则前端先超时会给出误导性提示。 */
  async test(id: string): Promise<AiModelTestResult> {
    requireRemote()
    return post<AiModelTestResult>(`/admin/v1/ai/models/${id}/test`, undefined, { timeout: 35000 })
  }
}

/* ---------------- AI 提示词管理（/admin/v1/ai-prompt-templates） ---------------- */

/** 列表返回 records（该场景的全部版本，含停用）+ scenes（场景与生效来源），字段可能为 null。 */
export interface AiPromptListResult {
  rows: AiPromptTemplateRow[]
  scenes: AiPromptScene[]
}

function normalizePromptScene(scene: AiPromptScene): AiPromptScene {
  return {
    ...scene,
    sceneCode: scene.sceneCode || '',
    configKey: scene.configKey || '',
    sceneName: scene.sceneName || scene.sceneCode || '未命名场景',
    requiresVision: scene.requiresVision === true,
    builtinVersion: scene.builtinVersion || '',
    activeVersion: scene.activeVersion || '',
    activeSource: scene.activeSource || '',
    hasEnabledVersion: scene.hasEnabledVersion === true,
    variables: Array.isArray(scene.variables) ? scene.variables : []
  }
}

/** 后端字段几乎都可空，统一补齐默认值；variablesJson 留到页面层兜底解析。 */
function normalizePromptRow(row: AiPromptTemplateRow): AiPromptTemplateRow {
  return {
    ...row,
    id: Number(row.id) || 0,
    sceneCode: row.sceneCode || '',
    sceneName: row.sceneName || '',
    templateName: row.templateName || '',
    version: row.version || '',
    versionNo: Number(row.versionNo) || 0,
    promptText: row.promptText || '',
    variables: Array.isArray(row.variables) ? row.variables : [],
    variablesJson: row.variablesJson || '',
    status: Number(row.status) === 1 ? 1 : 0,
    active: row.active === true,
    changeNote: row.changeNote || '',
    configVersion: Number(row.configVersion) || 0,
    gmtModified: row.gmtModified || ''
  }
}

/** 用量报表：只走真实后端（不参与 Mock 分支）。读权限 ai:usage:view。 */
export const aiUsageApi = {
  /**
   * 用量报表：区间为空时后端默认最近 7 天（上限 92 天）。
   * 口径是「天 × 场景 × 模型」的**模型调用流水**（ai_call_log）：摘要、记忆抽取、审核、翻译都入账，
   * 与 chat_message 上「按轮」的 token 不可相加——后端返回的 note 会原样展示这句。
   */
  async report(startDate?: string, endDate?: string): Promise<AiUsageReport> {
    requireRemote()
    const qs = new URLSearchParams()
    if (startDate) qs.set('startDate', startDate)
    if (endDate) qs.set('endDate', endDate)
    const suffix = qs.toString()
    const raw = await get<AiUsageReport>(`/admin/v1/ai/usage${suffix ? `?${suffix}` : ''}`)
    // 后端把 Long 序列化成字符串（避免 JS 精度丢失），这里统一转回数字：
    // 否则表格里 toLocaleString 作用在字符串上，千分位不生效，排序与求和也是字符串语义。
    // cacheHitRate 例外：null 表示「上游没上报」，不能被 Number(null ?? 0) 洗成 0（那会读成 0%）。
    const rate = (value: number | null | undefined): number | null =>
      value === null || value === undefined ? null : Number(value)
    return {
      ...raw,
      rows: (raw.rows || []).map((row) => ({
        ...row,
        promptTokens: Number(row.promptTokens ?? 0),
        completionTokens: Number(row.completionTokens ?? 0),
        cacheHitTokens: Number(row.cacheHitTokens ?? 0),
        cacheMissTokens: Number(row.cacheMissTokens ?? 0),
        cacheHitRate: rate(row.cacheHitRate),
        totalTokens: Number(row.totalTokens ?? 0),
        calls: Number(row.calls ?? 0),
        failedCalls: Number(row.failedCalls ?? 0)
      })),
      totals: {
        promptTokens: Number(raw.totals?.promptTokens ?? 0),
        completionTokens: Number(raw.totals?.completionTokens ?? 0),
        cacheHitTokens: Number(raw.totals?.cacheHitTokens ?? 0),
        cacheMissTokens: Number(raw.totals?.cacheMissTokens ?? 0),
        cacheHitRate: rate(raw.totals?.cacheHitRate),
        totalTokens: Number(raw.totals?.totalTokens ?? 0),
        calls: Number(raw.totals?.calls ?? 0),
        failedCalls: Number(raw.totals?.failedCalls ?? 0)
      }
    }
  }
}
export const aiPromptApi = {
  /** sceneCode / status 都可空；不改动 filters 时后端返回全部场景与全部版本。 */
  async list(params: { sceneCode?: string; status?: number | null } = {}): Promise<AiPromptListResult> {
    requireRemote()
    const qs = queryString({ sceneCode: params.sceneCode, status: params.status ?? undefined })
    const data = await get<AiPromptTemplateListData | null>(`/admin/v1/ai-prompt-templates${qs ? `?${qs}` : ''}`)
    return {
      rows: (data?.records || []).filter(Boolean).map(normalizePromptRow),
      scenes: (data?.scenes || []).filter(Boolean).map(normalizePromptScene)
    }
  },
  /** 新增版本；status 空 = 草稿。 */
  async create(payload: AiPromptTemplateSavePayload): Promise<AiPromptSaveResult> {
    requireRemote()
    return post<AiPromptSaveResult>('/admin/v1/ai-prompt-templates', payload)
  },
  /**
   * 编辑：草稿原地更新；已启用版本不会被原地改，后端自动追加一个新版本（appended=true），
   * 旧版本保留用于回滚。编辑草稿必须带 configVersion。
   */
  async update(id: number, payload: AiPromptTemplateSavePayload): Promise<AiPromptSaveResult> {
    requireRemote()
    return patch<AiPromptSaveResult>(`/admin/v1/ai-prompt-templates/${id}`, payload)
  },
  /** 启用某个版本；后端会把同场景其它版本自动停用。 */
  async activate(id: number): Promise<void> {
    requireRemote()
    await patch<null>(`/admin/v1/ai-prompt-templates/${id}/activate`)
  },
  /**
   * 删除草稿版本（逻辑删除）。**只能删草稿**：生效中的那一版删掉会让该场景静默回落到代码内置提示词，
   * 后端会用 40001 拒绝；想换掉线上版本请用 activate(其它版本)。
   * 带上 configVersion 可防并发覆盖（后端可选校验）。
   */
  async remove(id: number, configVersion?: number): Promise<void> {
    requireRemote()
    const qs = queryString({ configVersion })
    await del<null>(`/admin/v1/ai-prompt-templates/${id}${qs ? `?${qs}` : ''}`)
  }
}

/* ---------------- AI 场景 → 模型绑定（/admin/v1/ai-scenes） ---------------- */

function normalizeSceneModel(model: AiSceneModelOption): AiSceneModelOption {
  return {
    ...model,
    code: model.code || '',
    name: model.name || model.code || '',
    providerCode: Number(model.providerCode) || 0,
    isDefault: model.isDefault === true,
    providerName: model.providerName || '',
    // 历史行后端会按 text 兜底，这里同样兜底，避免老数据让下拉全空
    capability: (model.capability || '').trim() || 'text',
    capabilityText: model.capabilityText || '文本'
  }
}

/** 覆盖值全部保留 null 语义：null = 继承（不是 0/false）。 */
function normalizeSceneRow(row: AiSceneRow): AiSceneRow {
  return {
    ...row,
    sceneCode: row.sceneCode || '',
    configKey: row.configKey || '',
    sceneName: row.sceneName || row.sceneCode || '未命名场景',
    requiresVision: row.requiresVision === true,
    modelCode: row.modelCode ?? null,
    temperature: row.temperature ?? null,
    maxTokens: row.maxTokens ?? null,
    thinking: row.thinking ?? null,
    status: Number(row.status) === 0 ? 0 : 1,
    configVersion: Number(row.configVersion) || 0,
    remark: row.remark ?? null,
    configured: row.configured === true,
    effectiveModelCode: row.effectiveModelCode ?? null,
    effectiveModelSource: row.effectiveModelSource || '',
    yamlModelCode: row.yamlModelCode ?? null,
    yamlTemperature: row.yamlTemperature ?? null,
    yamlMaxTokens: row.yamlMaxTokens ?? null,
    yamlThinking: row.yamlThinking ?? null,
    modelCodeApplies: row.modelCodeApplies !== false,
    hint: row.hint || ''
  }
}

/** 场景绑定：只走真实后端。PUT 是整体覆盖语义，留空即继承。 */
export const aiSceneApi = {
  async list(): Promise<AiSceneListResult> {
    requireRemote()
    const data = await get<AiSceneListData | null>('/admin/v1/ai-scenes')
    return {
      records: (data?.records || []).filter(Boolean).map(normalizeSceneRow),
      models: (data?.models || []).filter(Boolean).map(normalizeSceneModel)
    }
  },
  /** 保存绑定；成功后返回保存后的那一行（configVersion 已 +1，必须用它覆盖本地）。 */
  async save(sceneCode: string, payload: AiSceneSavePayload): Promise<AiSceneRow> {
    requireRemote()
    return normalizeSceneRow(await put<AiSceneRow>(`/admin/v1/ai-scenes/${encodeURIComponent(sceneCode)}`, payload))
  },
  /**
   * 清空覆盖：改回继承（clear:true 时其余覆盖字段由后端一并清掉）。
   * status 必须带上：PUT 是整体覆盖语义，省略会被后端当成"未提交"；
   * 这里沿用该场景当前的启停状态，避免"清空覆盖"顺带把停用场景重新启用。
   */
  async clear(sceneCode: string, params: { configVersion?: number; status?: number } = {}): Promise<AiSceneRow> {
    requireRemote()
    const body: AiSceneSavePayload = {
      clear: true,
      status: Number(params.status) === 0 ? 0 : 1,
      configVersion: params.configVersion
    }
    return normalizeSceneRow(await put<AiSceneRow>(`/admin/v1/ai-scenes/${encodeURIComponent(sceneCode)}`, body))
  }
}


/* ---------------- 用户 AI 长期记忆（/admin/v1/users/{id}/chat-memories，契约 4.14 / 4.15） ---------------- */

/** 后端 Long → 字符串（防精度丢失）：只做字符串化，绝不 Number() 成数值参与运算。 */
function longText(value: string | number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}

/** 分页 total 是后端 Long 的字符串形式，转成非负整数喂给分页组件；非法值一律按 0 处理。 */
function pageTotal(value: string | number | null | undefined): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0
}

function normalizeMemoryRow(row: AiMemoryRawRow): AiMemoryRow {
  return {
    ...row,
    id: longText(row.id),
    memoryKey: row.memoryKey || '',
    memoryText: row.memoryText || '',
    confidence: Number(row.confidence) || 0,
    sourceSessionId: longText(row.sourceSessionId),
    updatedAt: row.updatedAt || '',
    isAuto: row.isAuto === true
  }
}

/** 用户 AI 长期记忆：只走真实后端（不参与 Mock 分支）。删除是**逻辑删除全部**，成功后必须重拉列表。 */
export const aiMemoryApi = {
  /** 分页查询某用户的长期记忆；id / sourceSessionId / total 都是字符串，页面层只做展示。 */
  async list(userId: number | string, params: { pageNum: number; pageSize: number }): Promise<AiMemoryPageResult> {
    requireRemote()
    const qs = queryString(params)
    const data = await get<AiMemoryListData | null>(
      `/admin/v1/users/${encodeURIComponent(String(userId))}/chat-memories${qs ? `?${qs}` : ''}`
    )
    return {
      records: (data?.records || []).filter(Boolean).map(normalizeMemoryRow),
      total: pageTotal(data?.total)
    }
  },
  /**
   * 契约 4.15：逻辑删除该用户的**全部**长期记忆（对话记录/对话记忆不受影响）。
   * 后端会写审计日志，前端删除成功后需要刷新列表。
   */
  async removeAll(userId: number | string): Promise<void> {
    requireRemote()
    await del<null>(`/admin/v1/users/${encodeURIComponent(String(userId))}/chat-memories`)
  }
}

/* ---------------- AI 审计日志（/admin/v1/ops-audit-logs，只读） ---------------- */

function normalizeAuditRow(row: OpsAuditLogRawRow): OpsAuditLogRow {
  const costMs = Number(row.costMs)
  const resultCode = Number(row.resultCode)
  return {
    ...row,
    id: longText(row.id),
    opsId: longText(row.opsId),
    operatorName: row.operatorName || '',
    roleCode: row.roleCode || '',
    moduleCode: row.moduleCode || '',
    actionCode: row.actionCode || '',
    actionName: row.actionName || '',
    targetType: row.targetType || '',
    targetId: longText(row.targetId),
    detailJson: row.detailJson || '',
    requestUri: row.requestUri || '',
    requestMethod: row.requestMethod || '',
    clientIp: row.clientIp || '',
    costMs: row.costMs === null || row.costMs === undefined || !Number.isFinite(costMs) ? null : costMs,
    resultCode: Number.isFinite(resultCode) ? resultCode : 0,
    gmtCreate: row.gmtCreate || ''
  }
}

/** 审计日志：只读接口，后端未提供修改/删除，页面也不做任何写操作。 */
export const opsAuditApi = {
  /** 筛选参数（moduleCode / actionCode / targetType / targetId）全部可空，空值不拼进查询串。 */
  async list(params: OpsAuditLogQuery = {}): Promise<OpsAuditLogPageResult> {
    requireRemote()
    const qs = queryString({
      moduleCode: params.moduleCode,
      actionCode: params.actionCode,
      targetType: params.targetType,
      targetId: params.targetId,
      pageNum: params.pageNum,
      pageSize: params.pageSize
    })
    const data = await get<OpsAuditLogListData | null>(`/admin/v1/ops-audit-logs${qs ? `?${qs}` : ''}`)
    return {
      records: (data?.records || []).filter(Boolean).map(normalizeAuditRow),
      total: pageTotal(data?.total)
    }
  }
}

/**
 * AI 会话审计：只读三接口。
 *
 * 拆成「列表 / 预览 / 全文」三级是后端的有意设计：列表与预览不写审计，
 * 只有读全文会留一条 ops_audit_log（ai_chat_audit_view）。所以页面必须
 * 让「展开原文」成为一次显式点击，不能打开抽屉时批量预取全文。
 */
export const aiChatAuditApi = {
  async list(params: { userId?: number; status?: number; keyword?: string; pageNum?: number; pageSize?: number } = {}) {
    requireRemote()
    const qs = queryString({
      userId: params.userId,
      status: params.status,
      keyword: params.keyword,
      pageNum: params.pageNum,
      pageSize: params.pageSize
    })
    const data = await get<PageData<AiChatSessionRow>>(`/admin/v1/ai/audit/sessions${qs ? `?${qs}` : ''}`)
    return { records: (data?.records || []).map(numId), total: pageTotal(data?.total) }
  },

  async messages(sessionId: number, params: { beforeSeq?: number; pageNum?: number; pageSize?: number } = {}) {
    requireRemote()
    const qs = queryString({ beforeSeq: params.beforeSeq, pageNum: params.pageNum, pageSize: params.pageSize })
    const data = await get<PageData<AiChatMessageRow>>(
      `/admin/v1/ai/audit/sessions/${sessionId}/messages${qs ? `?${qs}` : ''}`
    )
    return { records: (data?.records || []).map(numId), total: pageTotal(data?.total) }
  },

  async messageDetail(sessionId: number, messageId: number): Promise<AiChatMessageDetail> {
    requireRemote()
    return await get<AiChatMessageDetail>(`/admin/v1/ai/audit/sessions/${sessionId}/messages/${messageId}`)
  },

  /**
   * 会话的上下文分片（每轮 prompt 由哪些分片拼成、各占多少 token）。
   * 只有元数据、没有正文，因此不写审计——展开这个区块不算「查看用户内容」。
   * 不传 round 时返回全部轮次。
   */
  async context(sessionId: number, round?: number): Promise<AiChatContextView> {
    requireRemote()
    const qs = queryString({ round })
    return await get<AiChatContextView>(`/admin/v1/ai/audit/sessions/${sessionId}/context${qs ? `?${qs}` : ''}`)
  }
}

/**
 * AI 审计的四张只读列表（工具调用 / 长期记忆 / 滚动摘要 / 多模态任务）。
 *
 * 会话列表与消息仍走 `aiChatAuditApi`：那三支接口有「读正文要留痕」的两段式语义，
 * 与这里的「一眼看完」不是同一类，刻意不合并。
 */
export const aiAuditApi = {
  async toolCalls(
    params: { userId?: number; sessionId?: number; toolName?: string; ok?: boolean; pageNum?: number; pageSize?: number } = {}
  ) {
    requireRemote()
    const qs = queryString({
      userId: params.userId,
      sessionId: params.sessionId,
      toolName: params.toolName,
      ok: params.ok,
      pageNum: params.pageNum,
      pageSize: params.pageSize
    })
    const data = await get<PageData<AiAuditToolCallRow>>(`/admin/v1/ai/audit/tool-calls${qs ? `?${qs}` : ''}`)
    return { records: (data?.records || []).map(numId), total: pageTotal(data?.total) }
  },

  async memories(
    params: {
      userId?: number
      memoryKey?: string
      keyword?: string
      includeDeleted?: boolean
      pageNum?: number
      pageSize?: number
    } = {}
  ) {
    requireRemote()
    const qs = queryString({
      userId: params.userId,
      memoryKey: params.memoryKey,
      keyword: params.keyword,
      includeDeleted: params.includeDeleted,
      pageNum: params.pageNum,
      pageSize: params.pageSize
    })
    const data = await get<PageData<AiAuditMemoryRow>>(`/admin/v1/ai/audit/memories${qs ? `?${qs}` : ''}`)
    return { records: (data?.records || []).map(numId), total: pageTotal(data?.total) }
  },

  async summaries(params: { userId?: number; keyword?: string; pageNum?: number; pageSize?: number } = {}) {
    requireRemote()
    const qs = queryString({
      userId: params.userId,
      keyword: params.keyword,
      pageNum: params.pageNum,
      pageSize: params.pageSize
    })
    const data = await get<PageData<AiAuditSummaryRow>>(`/admin/v1/ai/audit/summaries${qs ? `?${qs}` : ''}`)
    return { records: (data?.records || []).map((row) => row), total: pageTotal(data?.total) }
  },

  async ocrTasks(
    params: { userId?: number; bizType?: number; taskStatus?: number; pageNum?: number; pageSize?: number } = {}
  ) {
    requireRemote()
    const qs = queryString({
      userId: params.userId,
      bizType: params.bizType,
      taskStatus: params.taskStatus,
      pageNum: params.pageNum,
      pageSize: params.pageSize
    })
    const data = await get<PageData<AiAuditOcrTaskRow>>(`/admin/v1/ai/audit/ocr-tasks${qs ? `?${qs}` : ''}`)
    return { records: (data?.records || []).map(numId), total: pageTotal(data?.total) }
  },

  /**
   * 知识库检索审计（「知识库检索」页签）。
   *
   * <p>只回元数据：原话/改写、双路召回条数、融合与最终 chunk_id、阈值、降级原因、耗时。
   * 命中正文要按 chunk_id 去 `kb_chunk` 查，不在这个接口里给——审计页不展示正文。</p>
   */
  async kbQueries(
    params: { userId?: number; hit?: boolean; pageNum?: number; pageSize?: number } = {}
  ) {
    requireRemote()
    const qs = queryString({
      userId: params.userId,
      hit: params.hit,
      pageNum: params.pageNum,
      pageSize: params.pageSize
    })
    const data = await get<PageData<AiKbQueryRow>>(`/admin/v1/ai/audit/kb-queries${qs ? `?${qs}` : ''}`)
    return { records: (data?.records || []).map(numId), total: pageTotal(data?.total) }
  }
}

/** 社区审核命中明细（AI 审计的「内容审核」页签）。 */
export const moderationHitAuditApi = {
  async list(
    params: { targetType?: string; categoryCode?: string; severity?: number; pageNum?: number; pageSize?: number } = {}
  ) {
    requireRemote()
    const qs = queryString({
      targetType: params.targetType,
      categoryCode: params.categoryCode,
      severity: params.severity,
      pageNum: params.pageNum,
      pageSize: params.pageSize
    })
    const data = await get<PageData<ModerationHitAuditRow>>(`/admin/v1/ai/audit/moderation-hits${qs ? `?${qs}` : ''}`)
    return { records: (data?.records || []).map(numId), total: pageTotal(data?.total) }
  }
}

/** 中英翻译缓存审计（AI 审计的「翻译」页签）。 */
export const localizationAuditApi = {
  async list(params: { kind?: string; status?: string; pageNum?: number; pageSize?: number } = {}) {
    requireRemote()
    const qs = queryString({
      kind: params.kind,
      status: params.status,
      pageNum: params.pageNum,
      pageSize: params.pageSize
    })
    const data = await get<PageData<LocalizationAuditRow>>(`/admin/v1/ai/audit/translations${qs ? `?${qs}` : ''}`)
    // 翻译表主键是四列组合（kind + resourceId + sourceHash + locale），没有 id
    return { records: data?.records || [], total: pageTotal(data?.total) }
  }
}
export { resetDb } from '@/mock'

/**
 * 知识库管理（最小闭环：上传 → 解析预览 → 块级修订 → 提交 → 审阅 → 发布入库）。
 *
 * 上传是两步：先要预签名凭证直传对象存储，再把 storageKey 交给建版本接口——
 * 正文不进应用进程，所以这里没有 multipart 上传。
 */
export const kbDocApi = {
  async list(params: {
    category?: string
    riskLevel?: string
    reviewState?: string
    audience?: string
    keyword?: string
    pageNum?: number
    pageSize?: number
  } = {}) {
    requireRemote()
    const qs = queryString({
      category: params.category,
      riskLevel: params.riskLevel,
      reviewState: params.reviewState,
      audience: params.audience,
      keyword: params.keyword,
      pageNum: params.pageNum ?? 1,
      pageSize: params.pageSize ?? 20
    })
    const data = await get<KbDocPage>(`/admin/v1/ai/kb/docs?${qs}`)
    return { records: (data?.records || []).map(numId), total: pageTotal(data?.total) }
  },

  async create(payload: {
    docCode: string
    category: string
    title: string
    riskLevel: string
    audience?: string
    priority?: number
    remark?: string
  }) {
    requireRemote()
    return post<number>('/admin/v1/ai/kb/docs', payload)
  },

  /**
   * 改受众：文档级治理动作，后端要 ≥4 字理由并写审计。
   * 受众不进向量库，过滤在检索回源的 SQL 上，所以改完立即生效、不需要重新索引。
   */
  async changeAudience(docId: number, payload: { audience: KbAudience; reason: string }) {
    requireRemote()
    return post<KbDocRow>(`/admin/v1/ai/kb/docs/${docId}/audience`, payload)
  },
  async detail(docId: number) {
    requireRemote()
    return get<KbDocDetail>(`/admin/v1/ai/kb/docs/${docId}`)
  },

  async uploadCredential(docId: number, fileName: string, sizeBytes: number) {
    requireRemote()
    const qs = queryString({ fileName, sizeBytes })
    return post<KbUploadCredential>(`/admin/v1/ai/kb/docs/${docId}/upload-credential?${qs}`)
  },

  async createVersion(docId: number, payload: { storageKey: string; fileName: string; appVersionLabel?: string }) {
    requireRemote()
    return post<KbDocVersionRow>(`/admin/v1/ai/kb/docs/${docId}/versions`, payload)
  },

  async parse(docId: number, docVersion: number) {
    requireRemote()
    return post<KbParsePreview>(`/admin/v1/ai/kb/docs/${docId}/versions/${docVersion}/parse`)
  },

  /**
   * 删除文档（只允许「还没提交审阅」的文档）。
   *
   * <p>服务端窄条件：存在 IN_REVIEW / PUBLISHED 版本时回 409；删除是软删 + 释放编码
   * （编码改成 `原编码#文档ID`），所以同一编码可以重新使用。</p>
   */
  async deleteDraft(docId: number) {
    requireRemote()
    return del<void>(`/admin/v1/ai/kb/docs/${docId}`)
  },

  async preview(docId: number, docVersion: number, params: { offset?: number; limit?: number; q?: string } = {}) {
    requireRemote()
    const qs = queryString({ offset: params.offset ?? 0, limit: params.limit ?? 50, q: params.q })
    return get<KbParsePreview>(`/admin/v1/ai/kb/docs/${docId}/versions/${docVersion}/parse/preview?${qs}`)
  },

  async editBlocks(
    docId: number,
    docVersion: number,
    payload: { baseRevision: number; ops: KbBlockOp[]; reason: string; confirmLargeChange?: boolean }
  ) {
    requireRemote()
    return put<KbEditResult>(`/admin/v1/ai/kb/docs/${docId}/versions/${docVersion}/block-edits`, payload)
  },

  async chunkPreview(docId: number, docVersion: number, limit = 20) {
    requireRemote()
    return get<KbChunkPreview>(`/admin/v1/ai/kb/docs/${docId}/versions/${docVersion}/chunks/preview?limit=${limit}`)
  },

  async submit(docId: number, docVersion: number) {
    requireRemote()
    return post<KbDocVersionRow>(`/admin/v1/ai/kb/docs/${docId}/versions/${docVersion}/submit`)
  },

  async review(docId: number, docVersion: number, payload: { approve: boolean; note?: string }) {
    requireRemote()
    return post<KbDocVersionRow>(`/admin/v1/ai/kb/docs/${docId}/versions/${docVersion}/review`, payload)
  },

  async archive(docId: number, docVersion: number) {
    requireRemote()
    return post<KbDocVersionRow>(`/admin/v1/ai/kb/docs/${docId}/versions/${docVersion}/archive`)
  },

  /**
   * 待我审：后端已排除"自己提交的"，前端不再过滤一次（两处过滤迟早口径不一致）。
   */
  async pendingReviews(params: { pageNum?: number; pageSize?: number } = {}) {
    requireRemote()
    const qs = queryString({ pageNum: params.pageNum ?? 1, pageSize: params.pageSize ?? 20 })
    const data = await get<KbReviewQueue>(`/admin/v1/ai/kb/docs/reviews/pending?${qs}`)
    // 队列行没有 id（主键是 docId+docVersion），不能套 numId，只把两个数字字段转成 number
    const records = (data?.records || []).map((row) => ({
      ...row,
      docId: Number(row.docId),
      docVersion: Number(row.docVersion)
    }))
    return { records, total: pageTotal(data?.total) }
  },

  /**
   * 某篇文档的索引任务历史（新的在前）。
   *
   * <p>只给排障用：运营看到"上次失败在 EMBED_RATE_LIMIT"才知道该等一会儿还是找人。</p>
   */
  async indexTasks(docId: number, limit = 20) {
    requireRemote()
    const rows = await get<KbIndexTaskRow[]>(`/admin/v1/ai/kb/docs/${docId}/index-tasks?limit=${limit}`)
    return (rows || []).map((row) => ({ ...row, taskId: Number(row.taskId), docVersion: Number(row.docVersion) }))
  },

  /**
   * 重建已发布版本的索引：后端新建一条 REINDEX 任务并投递，返回新任务 id。
   *
   * <p>不重置旧任务行——历史失败原因是排查依据，覆盖掉就再也答不出"上次为什么没进去"。</p>
   */
  async reindex(docId: number, docVersion: number) {
    requireRemote()
    const taskId = await post<number>(`/admin/v1/ai/kb/docs/${docId}/versions/${docVersion}/reindex`)
    return Number(taskId)
  }
}

/**
 * 知识库评测一轮的最长等待时间（10 分钟）。
 *
 * <p>评测是**同步**接口：后端逐条检索完才返回，36 条用例几十秒到数分钟。前端默认 15s 会先 abort，
 * 于是出现「提示请求超时、但后端其实跑完了还落了一行批次」的错位。这里给足 10 分钟，
 * 并让页面显示已等待秒数，用户至少知道它还在跑。
 */
const EVAL_RUN_TIMEOUT = { timeout: 600_000 }

/**
 * 知识库评测：跑一轮、看历史、看逐题明细。
 *
 * <p>评测只测检索层（召回/名次/引用范围），不测答案生成——所以这里的指标都能
 * 从「检索返回了哪些块」直接算出来，不需要裁判模型。</p>
 */
export const kbEvalApi = {
  /**
   * 跑一轮。同步执行，几十条用例秒级到分钟级；topK 后端会夹到 [1,5]。
   *
   * <p>必须显式放宽超时：默认 15s 是给「点一下就读」的管理接口用的，而评测要逐条真检索
   * （指代改写 + 向量 + 可选重排），36 条用例实测几十秒到数分钟。用默认超时会在前端主动 abort，
   * 用户看到「请求超时(15s)」，而后端其实还在跑完并落库——既误导又浪费一次真实模型调用。
   */
  async run(topK: number, mode: 'retrieval' | 'answer' = 'retrieval') {
    requireRemote()
    return post<KbEvalRunDetail>(
      `/admin/v1/ai/kb/eval/runs?topK=${topK}&mode=${mode}`,
      undefined,
      EVAL_RUN_TIMEOUT
    )
  },
  async recent(limit = 10) {
    requireRemote()
    const data = await get<KbEvalRunRow[]>(`/admin/v1/ai/kb/eval/runs?limit=${limit}`)
    return (data || []).map((row) => ({ ...row, id: Number(row.id) }))
  },
  async detail(runId: number) {
    requireRemote()
    return get<KbEvalRunDetail>(`/admin/v1/ai/kb/eval/runs/${runId}`)
  },
  /** 用例集版本时间线（新→旧），表格里「这一轮跑的是哪一版题库」靠它。 */
  async caseSets(limit = 10) {
    requireRemote()
    return get<KbEvalCaseSetRow[]>(`/admin/v1/ai/kb/eval/case-sets?limit=${limit}`)
  },
  /**
   * 登记题库新版本（指纹未变时后端直接返回最新版本，不会产生空版本）。
   *
   * <p>为什么要人手写说明：自动登记会把「换了题」伪装成「能力变化」，
   * 事后追分差时无法把原因拆开。</p>
   */
  async registerCaseSet(note: string) {
    requireRemote()
    return post<KbEvalCaseSetRow>('/admin/v1/ai/kb/eval/case-sets', { note })
  },
  /**
   * 打开某道题的块级标注工作台（V151）。
   *
   * <p>候选块 = 这道题的全部可接受文档里的块 + 这一轮实际召回的块。只给"标注过的"
   * 不够用：标注时最需要判断的是"该召回的块是不是压根没被召回"。</p>
   */
  async caseChunks(caseCode: string) {
    requireRemote()
    return get<KbEvalChunkSheet>(`/admin/v1/ai/kb/eval/cases/${encodeURIComponent(caseCode)}/chunks`)
  },
  /**
   * 保存一道题的块级标注（整题替换，后端会把该题的标注版本 +1）。
   *
   * <p>grade：2=必需（缺它就算漏召）、1=可替代（有更好，没有不算错）。传空数组 = 清空标注。</p>
   */
  async saveCaseChunks(caseCode: string, labels: Array<{ chunkId: string; grade: number; note?: string | null }>) {
    requireRemote()
    return post<number>(`/admin/v1/ai/kb/eval/cases/${encodeURIComponent(caseCode)}/chunks`, { labels })
  },
  /** 块级标注进度：可答题总数 / 已标注题数 / 标注条数 / 失效标注（块已被重切）条数。 */
  async labelProgress() {
    requireRemote()
    return get<KbEvalLabelProgress>('/admin/v1/ai/kb/eval/label-progress')
  },
  /**
   * 评测集覆盖矩阵（V153）：类别 × 难度、题型 × 可否作答、语料规模与未达标缺口。
   *
   * <p>它回答的是「这份题库值不值得信」，不是「这一轮跑得多好」——指标再高，
   * 题库不够（题目太少、没有难题、没有负样本）也只是把系统测成了满分。</p>
   */
  async coverage() {
    requireRemote()
    return get<KbEvalCoverage>('/admin/v1/ai/kb/eval/coverage')
  }
}

/**
 * 医生门户的知识库检索：库 B（audience 为 DOCTOR/BOTH）的消费者。
 *
 * 受众由后端按入口写死（DOCTOR+BOTH），前端不传——否则迟早有人把 DOCTOR 文档漏进患者对话。
 */
export const doctorKbApi = {
  async search(params: { query: string; category?: string; limit?: number }) {
    requireRemote()
    const qs = queryString({
      query: params.query,
      category: params.category,
      limit: params.limit ?? 5
    })
    return get<KbRetrieveResultView>(`/admin/v1/doctor/kb/search?${qs}`)
  }
}