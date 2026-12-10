<template>
  <div class="page-wrap paginated-page admin-page">
    <div class="head admin-page-header admin-page-header--row">
      <div class="admin-heading-copy">
        <h2 class="page-title admin-page-title">用户管理</h2>
        <span class="text-muted admin-page-description">用户健康档案请在「健康档案」菜单中查看（仅管理员）</span>
      </div>
    </div>

    <div class="kt-card paginated-card">
      <div class="filter mb12 admin-toolbar">
        <el-input v-model="q.keyword" placeholder="用户名 / 昵称 / 手机号" clearable :prefix-icon="Search" style="width: 260px" @keyup.enter="search" @clear="search" />
        <el-select v-model="q.status" placeholder="状态" clearable style="width: 170px" @change="search">
          <el-option label="正常" value="1" />
          <el-option label="已禁用" value="0" />
          <!-- 4 里混着「还能救」和「救不回来」，筛选必须拆开，否则 total 与实际可操作人群不符 -->
          <el-option label="注销中 · 可恢复" value="recoverable" />
          <el-option label="注销中 · 已过期" value="expired" />
          <el-option label="已注销" value="3" />
        </el-select>
        <el-button type="primary" @click="search">查询</el-button>
        <el-button @click="reset">重置</el-button>
        <el-button link type="primary" style="margin-left: auto" @click="$router.push('/user-service/archives')">前往健康档案 →</el-button>
      </div>
      <el-table :data="users" v-loading="loading" row-key="id" height="100%" class="paginated-table">
        <el-table-column label="序号" width="70" align="center">
          <template #default="{ $index }">{{ (page.pageNum - 1) * page.pageSize + $index + 1 }}</template>
        </el-table-column>
        <el-table-column label="用户" min-width="180">
          <template #default="{ row }">
            <div class="user-cell">
              <el-avatar :size="30" class="avatar">{{ row.avatarText }}</el-avatar>
              <div>
                <div>{{ row.nickname }}</div>

              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="username" label="用户名" min-width="150" />
        <el-table-column label="手机号" min-width="150"><template #default="{row}">{{row.phone || '未绑定'}}</template></el-table-column>
        <el-table-column label="年龄" width="70">
          <template #default="{ row }">{{ row.age == null ? '—' : row.age }}</template>
        </el-table-column>
        <el-table-column prop="diabetesType" label="类型" width="130" />
        <el-table-column label="记录" width="140">
          <template #default="{ row }">血糖 {{ row.recordCount }} · 饮食 {{ row.mealCount }}</template>
        </el-table-column>
        <el-table-column label="达标率" width="170">
          <template #default="{ row }">
            <el-progress :percentage="row.compliance" :color="row.compliance >= 70 ? '#07c160' : row.compliance >= 40 ? '#fa9d3b' : '#fa5151'" :stroke-width="8" />
          </template>
        </el-table-column>
        <el-table-column label="状态" width="200">
          <template #default="{ row }">
            <el-tag size="small" :type="statusCell(row).tagType" effect="light">
              {{ statusCell(row).label }}
            </el-tag>
            <!-- 注销倒计时只用后端判定的 recoverable / overdue，不在前端推算 7 天窗口 -->
            <div v-if="statusCell(row).note" class="status-note" :class="{ overdue: statusCell(row).overdue }">
              {{ statusCell(row).note }}
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="registeredAt" label="注册时间" width="170" />
        <el-table-column v-if="canViewRecharges" label="充值记录" width="115" align="center" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openRecharges(row)">查看记录</el-button>
          </template>
        </el-table-column>
        <!-- 操作列按流式排布：统一 16px 间距，按钮少时也不留空槽位，避免出现"半截空白" -->
        <el-table-column label="操作" :width="canViewMemory ? 280 : 200" fixed="right">
          <template #default="{ row }">
            <div class="op-cell">
              <!-- 详情对所有状态只读开放 -->
              <el-button link type="primary" @click="openDetail(row)">详情</el-button>
              <!-- 无 ai:memory:view 权限时整条入口不出现（不做禁用态）；注销中/已注销账号也不出现 -->
              <el-button v-if="canViewMemory && showsMemoryEntry(row)" link type="primary" @click="openMemories(row)">AI 记忆</el-button>
              <!-- 注销中(4)：只给「取消注销」，不提供强制注销/清理，也不与禁用/解禁混用 -->
              <el-tooltip
                v-if="row.accountStatus === 4 && canRecoverCancel"
                :disabled="!recoverBlockedReason(row)"
                :content="recoverBlockedReason(row)"
                placement="top"
              >
                <span class="op-recover">
                  <el-button
                    link
                    type="warning"
                    :disabled="!!recoverBlockedReason(row)"
                    @click="recover(row)"
                  >取消注销</el-button>
                </span>
              </el-tooltip>
              <!-- 只有 0/1 才允许禁用/解禁；2/3 已进入注销流程，后端也会 409 拒绝 -->
              <template v-if="row.accountStatus === 0 || row.accountStatus === 1">
                <el-button v-if="row.accountStatus === 1" link type="danger" @click="toggle(row, false)">禁用</el-button>
                <el-button v-else link type="success" @click="toggle(row, true)">解禁</el-button>
              </template>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <TablePagination
        :page-num="page.pageNum"
        :page-size="page.pageSize"
        :total="page.total"
        :summary="pageSummary"
        :disabled="loading"
        @size-change="changeSize"
        @page-change="changePage"
      />
    </div>
    <UserRechargeDrawer v-model="rechargeVisible" :user="rechargeUser" />
    <el-drawer v-model="detailVisible" title="用户详情" :size="560" destroy-on-close>
      <div v-loading="detailLoading" class="user-detail-content">
        <el-alert v-if="detailError" :title="detailError" type="error" :closable="false" show-icon />
        <template v-if="detail">
          <div class="user-detail-heading">
            <el-avatar :size="56">{{ detail.avatarText || '用' }}</el-avatar>
            <div><h3>{{ detail.nickname }}</h3></div>
            <el-tag :type="accountStatusMeta(detail.accountStatus).tagType">{{ accountStatusMeta(detail.accountStatus).label }}</el-tag>
          </div>

          <!-- 已注销(3)：账号数据已清理，只展示注销时间，不再渲染档案与统计空壳 -->
          <el-alert
            v-if="isCancelled"
            :title="`该账号已注销于 ${detailDate(detail.cancelExecutedAt)}`"
            type="info"
            :closable="false"
            show-icon
          />

          <template v-else>
            <el-descriptions :column="1" border><el-descriptions-item label="用户名">{{detail.username || '未设置'}}</el-descriptions-item><el-descriptions-item label="手机号">{{detail.phone || '未绑定'}}</el-descriptions-item><el-descriptions-item label="年龄">{{detail.age == null ? '未填写' : detail.age+' 岁'}}</el-descriptions-item><el-descriptions-item label="糖尿病类型">{{detail.diabetesTypeText || '未填写'}}</el-descriptions-item><el-descriptions-item label="注册时间">{{detailDate(detail.registeredAt)}}</el-descriptions-item><el-descriptions-item label="最后活跃">{{detailDate(detail.lastActiveAt)}}</el-descriptions-item><el-descriptions-item label="血糖记录">{{detail.recordCount}} 条</el-descriptions-item><el-descriptions-item label="饮食记录">{{detail.mealCount}} 条</el-descriptions-item><el-descriptions-item label="达标率">{{detail.complianceRate}}%</el-descriptions-item></el-descriptions>

            <!-- 注销信息：剩余时间与是否可恢复全部读服务端字段，前端只做换算 -->
            <template v-if="cancellationInfo">
              <el-divider content-position="left">注销信息</el-divider>
              <el-descriptions :column="1" border>
                <el-descriptions-item label="当前阶段">{{ cancellationInfo.stage }}</el-descriptions-item>
                <el-descriptions-item label="注销原因">{{ cancelReasonLabel(detail.cancelReasonCode) }}</el-descriptions-item>
                <el-descriptions-item label="验证方式">{{ cancelChannelLabel(detail.cancelVerifyChannel) }}</el-descriptions-item>
                <el-descriptions-item label="申请时间">{{ detailDate(detail.cancelApplyTime) }}</el-descriptions-item>
                <el-descriptions-item label="可恢复截止">{{ cancellationInfo.deadlineText }}</el-descriptions-item>
                <el-descriptions-item label="剩余时间">{{ cancellationInfo.remainText }}</el-descriptions-item>
                <el-descriptions-item label="注销前状态">{{ detail.recoverToStatus === 0 ? '已禁用' : '正常' }}</el-descriptions-item>
                <el-descriptions-item label="清理可执行时间">{{ cancellationInfo.purgeText }}</el-descriptions-item>
              </el-descriptions>
            </template>

            <!-- 注销记录：只读时间线，SYSTEM_PURGE 不可逆需显式标注 -->
            <el-divider content-position="left">注销记录</el-divider>
            <el-timeline v-if="cancelLogs.length">
              <el-timeline-item
                v-for="log in cancelLogs"
                :key="`${log.actionType}-${log.createdAt}`"
                :timestamp="log.time"
                :type="log.type"
              >
                <div class="timeline-title">
                  {{ log.title }}
                  <el-tag v-if="log.irreversible" size="small" type="danger" effect="plain">不可逆</el-tag>
                </div>
                <div class="timeline-meta">{{ log.actor }}<span v-if="log.remark"> · {{ log.remark }}</span></div>
              </el-timeline-item>
            </el-timeline>
            <div v-else class="text-muted timeline-empty">
              {{ traceFailed ? '注销记录加载失败，请重新打开详情重试' : '暂无注销记录' }}
            </div>
          </template>
        </template>
      </div>
    </el-drawer>

    <!-- 用户长期记忆：与对话记录分开存储，删除的是"模型记住的用户信息"，不影响对话记录本身 -->
    <el-drawer v-model="memoryDrawer" :title="memoryTitle" size="min(1080px, 96vw)">
      <div class="memory-body">
        <el-alert
          class="mb12"
          type="info"
          :closable="false"
          show-icon
          title="长期记忆是模型在多轮对话中沉淀下来的用户信息（忌口、过敏、习惯等），与对话记录分开存储"
        />
        <div class="memory-head mb12">
          <span class="text-muted memory-count">{{ memoryCountText }}</span>
          <el-button
            v-if="canManageMemory"
            type="danger"
            plain
            :icon="Delete"
            :loading="removingAll"
            :disabled="memoryLoading || !memoryPage.total"
            @click="removeAllMemories"
          >删除全部记忆</el-button>
          <span v-else class="text-muted memory-count">仅查看（缺 ai:memory:manage）</span>
        </div>
        <el-table
          :data="memoryRecords"
          v-loading="memoryLoading"
          row-key="id"
          max-height="520"
          :empty-text="memoryEmptyText"
        >
          <el-table-column prop="memoryKey" label="记忆键" min-width="140" show-overflow-tooltip />
          <el-table-column prop="memoryText" label="内容" min-width="260" show-overflow-tooltip />
          <el-table-column label="置信度" width="100" align="center">
            <template #default="{ row }">
              <el-tag :type="confidenceType(row.confidence)" size="small" effect="light" disable-transitions>
                {{ row.confidence }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="来源会话" width="120">
            <template #default="{ row }">
              <span v-if="row.sourceSessionId">#{{ row.sourceSessionId }}</span>
              <span v-else class="text-muted">—</span>
            </template>
          </el-table-column>
          <el-table-column label="更新时间" width="170">
            <template #default="{ row }">{{ fmtTime(row.updatedAt) }}</template>
          </el-table-column>
          <el-table-column label="来源" width="110">
            <template #default="{ row }">
              <el-tag size="small" :type="row.isAuto ? 'primary' : 'info'" effect="plain" disable-transitions>
                {{ row.isAuto ? '自动抽取' : '人工/用户' }}
              </el-tag>
            </template>
          </el-table-column>
        </el-table>
        <TablePagination
          :page-num="memoryPage.pageNum"
          :page-size="memoryPage.pageSize"
          :total="memoryPage.total"
          :summary="memorySummary"
          :disabled="memoryLoading"
          @size-change="changeMemorySize"
          @page-change="changeMemoryPage"
        />
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Search } from '@element-plus/icons-vue'
import { aiMemoryApi, api } from '@/api'
import TablePagination from '@/components/TablePagination.vue'
import UserRechargeDrawer from '@/components/UserRechargeDrawer.vue'
import { useNow } from '@/composables/useNow'
import { useServerPagination } from '@/composables/useServerPagination'
import { useAuthStore } from '@/stores/auth'
import { fmtTime, cancelChannelLabel, cancelReasonLabel, remainDays, toEpochMs } from '@/utils/format'
import type { AiMemoryRow, AppUser, UserCancellationTrace } from '@/types'
import type { UserDetail } from '@/api/users'
import { getAccessToken } from '@/utils/request'

const auth = useAuthStore()
const rechargeVisible = ref(false)
const rechargeUser = ref<AppUser | null>(null)
const canViewRecharges = computed(() => auth.hasPermission('user:manage'))

/** 从用户列表进入指定账号的只读充值抽屉，沿用用户管理权限。 */
function openRecharges(row: AppUser) {
  if (!canViewRecharges.value) return
  rechargeUser.value = row
  rechargeVisible.value = true
}

const detailVisible=ref(false),detailLoading=ref(false),detailError=ref(''),detail=ref<UserDetail|null>(null)
const cancellation=ref<UserCancellationTrace|null>(null),traceFailed=ref(false)
let detailRun=0,alive=true
const detailDate=(value:string|null)=>value?value.replace('T',' ').slice(0,19):'未记录'
const isCancelled=computed(()=>detail.value?.accountStatus===3)

/** 注销流程相关的账号才需要额外拉注销记录（普通账号不必多打一次只读接口）。 */
const CANCEL_STATUSES=[2,3,4]

async function openDetail(row:AppUser){
  const version=++detailRun,token=getAccessToken()
  detail.value=null;cancellation.value=null;traceFailed.value=false
  detailError.value='';detailVisible.value=true;detailLoading.value=true
  try{
    const saved=await api.getUserDetail(row.id)
    if(!(alive&&version===detailRun&&token===getAccessToken()))return
    detail.value=saved
    if(CANCEL_STATUSES.includes(saved.accountStatus)){
      try{
        const trace=await api.getUserCancellation(row.id)
        if(alive&&version===detailRun)cancellation.value=trace
      }catch{
        if(alive&&version===detailRun)traceFailed.value=true
      }
    }
  }catch(e){
    if(alive&&version===detailRun)detailError.value=(e as Error).message||'用户详情读取失败'
  }finally{
    if(alive&&version===detailRun)detailLoading.value=false
  }
}
onBeforeUnmount(()=>{alive=false;++detailRun})
const q = reactive<{ keyword: string; status: string | undefined }>({ keyword: '', status: '' })
type UserFilters = { keyword?: string; accountStatus?: number; cancelState?: 'recoverable' | 'expired' }
const { page, records: users, loading, pageSummary, load, search: applyFilters, changeSize, changePage } =
  useServerPagination<AppUser, UserFilters>(api.pageUsers, {}, { errorMessage: '用户列表加载失败' })
onMounted(load)

/** 后端读写分离：查看长期记忆要 ai:memory:view，清空要 ai:memory:manage。 */
const canViewMemory = computed(() => auth.hasPermission('ai:memory:view'))
const canManageMemory = computed(() => auth.hasPermission('ai:memory:manage'))
/** 取消注销是独立权限点：默认只授予 super_admin，能看用户不等于能改注销状态。 */
const canRecoverCancel = computed(() => auth.hasPermission('user:cancel:recover'))

/* ---------------- 账号状态与注销倒计时 ---------------- */

const now = useNow()
const DAY_MS = 86_400_000
type StatusTagType = 'success' | 'danger' | 'warning' | 'info'

function accountStatusMeta(status?: number | null): { label: string; tagType: StatusTagType } {
  switch (status) {
    case 0:
      return { label: '已禁用', tagType: 'danger' }
    case 1:
      return { label: '正常', tagType: 'success' }
    case 3:
      return { label: '已注销', tagType: 'info' }
    case 4:
      return { label: '注销中', tagType: 'warning' }
    case 2:
      return { label: '注销中(历史)', tagType: 'info' }
    default:
      return { label: '未知', tagType: 'info' }
  }
}

/**
 * 状态列渲染模型。倒计时以服务端字段为准：
 * 是否超期看 cancelPurgeOverdue，是否还能恢复看 cancelRecoverable，
 * 前端只负责把 epoch ms 换算成 X 天，不自行用申请时间 +7d 推算窗口。
 */
function statusCell(row: AppUser) {
  const meta = accountStatusMeta(row.accountStatus)
  if (row.accountStatus === 3) {
    return { ...meta, note: '', overdue: false }
  }
  if (row.accountStatus === 2) {
    return { ...meta, note: '历史状态 · 无活跃注销凭据', overdue: false }
  }
  if (row.accountStatus !== 4) {
    return { ...meta, note: '', overdue: false }
  }
  const deadline = toEpochMs(row.cancelDeadlineAt)
  if (deadline == null) {
    return { ...meta, note: '历史状态 · 无活跃注销凭据', overdue: true }
  }
  const applyMs = row.cancelApplyTime ? new Date(row.cancelApplyTime.replace(' ', 'T')).getTime() : NaN
  const elapsed = Number.isFinite(applyMs)
    ? `已申请 ${Math.max(0, Math.floor((now.value - applyMs) / DAY_MS))} 天 · `
    : ''
  if (row.cancelPurgeOverdue) {
    return { ...meta, note: `${elapsed}超期未清理 · 等待系统补跑`, overdue: true }
  }
  if (row.cancelRecoverable === false) {
    return { ...meta, note: `${elapsed}已过期，等待清理`, overdue: false }
  }
  return { ...meta, note: `${elapsed}剩 ${remainDays(deadline, now.value)} 天`, overdue: false }
}

/** AI 记忆入口只对正常/禁用账号出现：注销中(4) 数据正被隔离、已注销(3) 已清理，入口没有意义 */
function showsMemoryEntry(row: AppUser): boolean {
  return row.accountStatus === 0 || row.accountStatus === 1
}

/** 取消注销不可用的原因：置灰按钮时通过 tooltip 说明，避免客服点出注定 409 的请求。 */
function recoverBlockedReason(row: AppUser): string {
  if (row.accountStatus !== 4) return '仅注销中账号可取消注销'
  if (!row.cancelDeadlineAt) return '无活跃注销凭据，无法恢复'
  if (row.cancelPurgeOverdue) return '已超期未清理，需先由运维核对清理任务'
  if (row.cancelRecoverable === false) return '已过 7 天冷静期，等待系统清理'
  return ''
}

/* ---------------- 注销信息与注销记录（只读） ---------------- */

const ACTION_LABEL: Record<string, string> = {
  APPLY: '提交注销申请',
  USER_RECOVER: '用户登录撤销注销',
  ADMIN_RECOVER: '管理员取消注销',
  SYSTEM_PURGE: '系统清理账号数据',
  SYSTEM_ABORT: '到期中止注销'
}

function epochText(value: number | string | null | undefined): string {
  const ms = toEpochMs(value)
  if (ms == null) return '—'
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 注销信息：阶段/剩余/清理时间以服务端 current 为准，缺 current 时退回 UserItem 字段。 */
const cancellationInfo = computed(() => {
  const d = detail.value
  if (!d || (d.accountStatus !== 2 && d.accountStatus !== 4)) return null
  const cur = cancellation.value?.current ?? null
  const deadline = cur?.isolateUntil ?? d.cancelDeadlineAt ?? null
  const recoverable = cur ? cur.recoverable : d.cancelRecoverable === true
  const overdue = cur ? cur.purgeOverdue : d.cancelPurgeOverdue === true
  const purgeAt = cur?.purgeEligibleAt ?? d.cancelPurgeEligibleAt ?? null
  let stage = '注销中 · 可恢复'
  if (!cur && d.accountStatus === 2) {
    stage = '历史状态 · 无活跃注销凭据'
  } else if (overdue) {
    stage = '注销中 · 超期未清理（等待系统补跑）'
  } else if (!recoverable) {
    stage = '注销中 · 已过期，等待系统清理'
  }
  return {
    stage,
    deadlineText: epochText(deadline),
    purgeText: epochText(purgeAt),
    remainText: recoverable ? `剩 ${remainDays(deadline, now.value)} 天` : '已不可恢复'
  }
})

/** 审计事件渲染模型：时间倒序由服务端保证，前端只做文案映射。 */
const cancelLogs = computed(() =>
  (cancellation.value?.logs ?? []).map((log) => ({
    actionType: log.actionType,
    createdAt: log.createdAt,
    title: ACTION_LABEL[log.actionType] || log.actionType,
    time: epochText(log.createdAt),
    actor: log.operatorType === 'USER' ? '用户' : log.operatorType === 'ADMIN' ? '管理员' : '系统',
    remark: log.remark || '',
    irreversible: log.actionType === 'SYSTEM_PURGE',
    type: (log.actionType === 'SYSTEM_PURGE'
      ? 'danger'
      : log.actionType === 'ADMIN_RECOVER'
        ? 'warning'
        : 'primary') as 'danger' | 'warning' | 'primary'
  }))
)

/** 管理员取消注销：备注必填 8–200 字（trim 后），与后端校验同口径；备注只进审计。 */
async function recover(row: AppUser) {
  const target = row.recoverToStatus === 0 ? '已禁用' : '正常'
  let remark = ''
  try {
    const { value } = await ElMessageBox.prompt(
      `将把「${row.nickname}」（ID ${row.id}）恢复为「${target}」。恢复后用户可重新登录，本次操作会写入审计日志。`,
      '取消注销',
      {
        type: 'warning',
        confirmButtonText: '确认恢复',
        cancelButtonText: '取消',
        inputType: 'textarea',
        inputPlaceholder: '请填写恢复备注（必填 8–200 字，仅记入审计）',
        inputValidator: (input: string) => {
          const text = (input || '').trim()
          if (text.length < 8) return '备注至少 8 字'
          if (text.length > 200) return '备注不能超过 200 字'
          return true
        }
      }
    )
    remark = (value || '').trim()
  } catch {
    // 用户取消：不做任何操作
    return
  }
  try {
    await api.recoverUserCancellation(row.id, remark)
    if (auth.account) api.writeLog(auth.account.username, auth.account.role, '用户', '取消注销', `${row.nickname}(${row.id})`)
    ElMessage.success(`已恢复为「${target}」`)
    await load()
    // 抽屉可能正开着同一用户：重拉详情与注销信息，避免展示已过期的操作入口
    if (detailVisible.value && detail.value?.id === String(row.id)) {
      try {
        detail.value = await api.getUserDetail(row.id)
        cancellation.value = null
      } catch {
        detailVisible.value = false
      }
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '取消注销失败，请刷新后重试')
    // 409 说明状态已被并发登录恢复 / Worker 清理 / 已过反悔期，重拉拿最新状态，避免继续展示过期操作
    await load()
  }
}

/* ---------------- 「AI 记忆」抽屉 ---------------- */

const memoryDrawer = ref(false)
/** 当前抽屉对应的用户：抽屉内的分页请求靠它定位 /users/{id}/chat-memories */
const memoryUser = ref<AppUser | null>(null)
const removingAll = ref(false)
/** 加载失败时不能沿用空态文案，否则会把"接口挂了"说成"没有记忆" */
const memoryFailed = ref(false)

const {
  page: memoryPage,
  records: memoryRecords,
  loading: memoryLoading,
  pageSummary: memorySummary,
  search: searchMemories,
  changeSize: changeMemorySize,
  changePage: changeMemoryPage
} = useServerPagination<AiMemoryRow, Record<string, never>>(
  (query) => {
    const user = memoryUser.value
    if (!user) return Promise.reject(new Error('未选择用户'))
    return aiMemoryApi.list(user.id, query)
  },
  {},
  {
    errorMessage: 'AI 长期记忆加载失败',
    onLoaded: () => { memoryFailed.value = false },
    onError: () => { memoryFailed.value = true }
  }
)

const memoryTitle = computed(() =>
  memoryUser.value ? `AI 长期记忆 · ${memoryUser.value.nickname}（ID ${memoryUser.value.id}）` : 'AI 长期记忆'
)
const memoryCountText = computed(() =>
  memoryUser.value ? `共 ${memoryPage.total} 条长期记忆` : ''
)
const memoryEmptyText = computed(() => (memoryFailed.value ? '记忆加载失败，请重新打开或重试' : '该用户还没有 AI 长期记忆'))

/** 置信度分档：>=80 绿、60-79 黄、<60 灰 */
function confidenceType(value: number): 'success' | 'warning' | 'info' {
  if (value >= 80) return 'success'
  if (value >= 60) return 'warning'
  return 'info'
}

function openMemories(row: AppUser) {
  memoryUser.value = row
  memoryDrawer.value = true
  return searchMemories({})
}

async function removeAllMemories() {
  const user = memoryUser.value
  if (!user || removingAll.value) return
  try {
    await ElMessageBox.confirm(
      '将删除该用户全部 AI 长期记忆（对话记忆不受影响），删除后模型不再记得这些信息，且此操作会记入审计日志。',
      `删除「${user.nickname}」（ID ${user.id}）的全部长期记忆`,
      { type: 'warning', confirmButtonText: '确认删除', cancelButtonText: '取消', confirmButtonClass: 'el-button--danger' }
    )
  } catch {
    // 用户取消：不做任何操作
    return
  }
  removingAll.value = true
  try {
    await aiMemoryApi.removeAll(user.id)
    ElMessage.success('已删除该用户的全部 AI 长期记忆')
    // 全删后页码可能越界，统一回到第一页重拉
    await searchMemories({})
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败，请重试')
  } finally {
    removingAll.value = false
  }
}

function search() {
  const status = q.status ? String(q.status) : ''
  // 注销中拆成两个筛选项：这两个值走 cancelState，其余走 accountStatus（含已注销=3）
  const cancelState = status === 'recoverable' || status === 'expired' ? status : undefined
  return applyFilters({
    keyword: q.keyword.trim() || undefined,
    accountStatus: !status || cancelState ? undefined : Number(status),
    cancelState
  })
}

function reset() {
  q.keyword = ''
  q.status = ''
  return search()
}

async function toggle(row: AppUser, enabled: boolean) {
  try {
    await api.toggleUserStatus(row.id, enabled)
    if (auth.account) api.writeLog(auth.account.username, auth.account.role, '用户', enabled ? '解禁用户' : '禁用用户', `${row.nickname}(${row.id})`)
    ElMessage.success(enabled ? '已解禁' : '已禁用')
    await load()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '用户状态更新失败')
  }
}
</script>

<style scoped>
.head { flex: none; }
.filter { display: flex; flex: none; flex-wrap: wrap; align-items: center; }
.user-cell { display: flex; align-items: center; gap: 8px; }
.avatar { background: var(--kt-brand); color: #fff; flex: none; }
.status-note { margin-top: 4px; font-size: 12px; color: var(--kt-muted); line-height: 1.4; }
.status-note.overdue { color: #fa5151; font-weight: 500; }
/* 操作列流式排布：统一 16px 间距（覆盖 el-button+el-button 的 12px 外边距），按钮少时不留空槽 */
.op-cell { display: flex; align-items: center; gap: 16px; }
.op-cell .el-button + .el-button { margin-left: 0; }
.op-recover { display: inline-flex; align-items: center; }
.timeline-title { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.timeline-meta { margin-top: 4px; font-size: 12px; color: var(--kt-muted); line-height: 1.5; }
.timeline-empty { font-size: 13px; }
.user-detail-content{padding:4px 0;min-height:220px}.user-detail-heading{display:flex;gap:16px;align-items:center;margin:0 0 28px}.user-detail-heading h3{margin:0 0 8px;font-size:21px}.user-detail-heading span{color:var(--kt-muted);font-size:13px}.user-detail-heading .el-tag{margin-left:auto}

.memory-body { display: flex; flex-direction: column; }
.memory-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.memory-count { font-size: 12px; }
</style>
