<template>
  <el-drawer
    :model-value="modelValue"
    :title="title"
    size="min(1120px, 96vw)"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="recharge-content">
      <div class="recharge-toolbar">
        <el-select v-model="status" placeholder="全部状态" clearable @change="search">
          <el-option label="待支付" value="PENDING" />
          <el-option label="已支付" value="PAID" />
          <el-option label="已关闭" value="CLOSED" />
          <el-option label="退款中" value="REFUNDING" />
          <el-option label="已退款" value="REFUNDED" />
        </el-select>
        <el-button :icon="Refresh" :loading="loading" @click="load">刷新记录</el-button>
        <span class="text-muted">充值后余额为该笔订单的入账快照</span>
      </div>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
      <el-table
        v-loading="loading"
        :data="rows"
        row-key="orderNo"
        class="recharge-table"
        :empty-text="error ? '记录加载失败，请刷新重试' : '暂无充值记录'"
      >
        <el-table-column label="订单号" min-width="265" show-overflow-tooltip>
          <template #default="{ row }"><span class="order-no">{{ row.orderNo }}</span></template>
        </el-table-column>
        <el-table-column label="充值金额" width="125" align="right">
          <template #default="{ row }">{{ rechargeMoney(row.amountCents) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="110" align="center">
          <template #default="{ row }">
            <el-tag :type="rechargeStatus(row.status).type" size="small">
              {{ rechargeStatus(row.status).label }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="充值后余额" width="145" align="right">
          <template #default="{ row }">{{ rechargeMoney(row.balanceAfterCents) }}</template>
        </el-table-column>
        <el-table-column label="创建时间" width="175">
          <template #default="{ row }">{{ row.createdAt ? fmtTime(row.createdAt) : '—' }}</template>
        </el-table-column>
        <el-table-column label="支付时间" width="175">
          <template #default="{ row }">{{ row.paidAt ? fmtTime(row.paidAt) : '—' }}</template>
        </el-table-column>
        <el-table-column label="到账时间" width="175">
          <template #default="{ row }">{{ row.creditedAt ? fmtTime(row.creditedAt) : '—' }}</template>
        </el-table-column>
        <el-table-column label="关闭时间" width="175">
          <template #default="{ row }">{{ row.closedAt ? fmtTime(row.closedAt) : '—' }}</template>
        </el-table-column>
      </el-table>
      <TablePagination
        :page-num="page.pageNum"
        :page-size="page.pageSize"
        :page-sizes="[10, 20, 50]"
        :total="page.total"
        :summary="pageSummary"
        :disabled="loading"
        @page-change="changePage"
        @size-change="changeSize"
      />
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { listUserRecharges, rechargeMoney, rechargeStatus } from '@/api/recharges'
import type { UserRechargeOrder } from '@/api/recharges'
import { getAccessToken } from '@/utils/request'
import { fmtTime } from '@/utils/format'
import TablePagination from '@/components/TablePagination.vue'

const props = defineProps<{
  modelValue: boolean
  user: { id: string | number; nickname: string } | null
}>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const rows = ref<UserRechargeOrder[]>([])
const loading = ref(false)
const error = ref('')
const status = ref('')
const page = reactive({ pageNum: 1, pageSize: 10, total: 0 })
let alive = true
let requestVersion = 0

const title = computed(() => props.user
  ? `充值记录 · ${props.user.nickname}（ID ${props.user.id}）`
  : '充值记录')
const pageSummary = computed(() => page.total
  ? `共 ${page.total} 条充值记录 · 第 ${page.pageNum} / ${Math.ceil(page.total / page.pageSize)} 页`
  : '暂无充值记录')

/** 切换用户或重新打开时清空上一人的数据和筛选，同时使未完成请求失效。 */
watch(() => [props.modelValue, props.user?.id], () => {
  ++requestVersion
  rows.value = []
  loading.value = false
  error.value = ''
  status.value = ''
  page.pageNum = 1
  page.total = 0
  if (props.modelValue && props.user) void load()
}, { immediate: true })

onBeforeUnmount(() => { alive = false; ++requestVersion })

/** 按当前用户、状态和页码查询；关窗、换账号或后发请求后不回填旧数据。 */
async function load() {
  const userId = String(props.user?.id ?? '')
  if (!props.modelValue || !alive) return
  if (!/^[1-9]\d*$/.test(userId)) {
    error.value = '用户编号无效，请重新打开充值记录'
    return
  }
  const version = ++requestVersion
  const token = getAccessToken()
  const current = () => alive && props.modelValue && version === requestVersion
    && String(props.user?.id ?? '') === userId && token === getAccessToken()
  loading.value = true
  error.value = ''
  try {
    const result = await listUserRecharges(userId, {
      pageNum: page.pageNum,
      pageSize: page.pageSize,
      status: status.value || undefined
    })
    if (!current()) return
    const total = Number(result?.total)
    if (!result || !Array.isArray(result.records) || !Number.isSafeInteger(total)
        || total < 0 || result.records.length > page.pageSize) {
      throw new Error('充值记录格式不正确，请确认后端已更新')
    }
    const lastPage = Math.max(1, Math.ceil(total / page.pageSize))
    if (page.pageNum > lastPage) {
      page.pageNum = lastPage
      await load()
      return
    }
    rows.value = result.records
    page.total = total
  } catch (cause) {
    if (!current()) return
    rows.value = []
    page.total = 0
    error.value = cause instanceof Error ? cause.message : '充值记录加载失败，请重试'
  } finally {
    if (current()) loading.value = false
  }
}

/** 状态筛选从第一页重新读取，不在当前页数据上做前端过滤。 */
function search() {
  page.pageNum = 1
  return load()
}

/** 切换页码仍使用当前选中的用户和状态。 */
function changePage(value: number) {
  page.pageNum = value
  return load()
}

/** 切换分页大小时回到第一页，选项与后端每页50条上限保持一致。 */
function changeSize(value: number) {
  page.pageSize = value
  return search()
}
</script>

<style scoped>
.recharge-content { display: flex; flex-direction: column; gap: 16px; min-height: 360px; }
.recharge-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.recharge-toolbar .el-select { width: 160px; }
.recharge-toolbar .text-muted { margin-left: auto; font-size: 12px; }
.recharge-table { min-height: 220px; }
.order-no { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; }
</style>
