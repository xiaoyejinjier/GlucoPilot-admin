<template>
  <div class="page-wrap">
    <div class="head">
      <div>
        <h2 class="page-title">AI 用量</h2>
        <p class="text-muted description">
          一次<strong>模型请求</strong>一行（摘要、记忆抽取、内容审核、翻译都算），失败的也计入；口径细节与「不可相加」的原因见表格末尾。
        </p>
      </div>
    </div>

    <div class="kt-card">
      <div class="filter mb12">
        <el-date-picker
          v-model="range"
          type="daterange"
          value-format="YYYY-MM-DD"
          range-separator="至"
          start-placeholder="开始日期"
          end-placeholder="结束日期"
          :clearable="true"
          style="width: 260px"
          @change="load"
        />
        <el-button type="primary" @click="load">查询</el-button>
        <el-button @click="useLastDays(7)">最近 7 天</el-button>
        <el-button @click="useLastDays(30)">最近 30 天</el-button>
        <span class="text-muted filter-tip">清空日期 = 默认最近 7 天；单次最多查询 92 天。</span>
      </div>

      <div class="stat-row mb12">
        <div class="stat-card">
          <div class="stat-label">调用次数</div>
          <div class="stat-value">{{ fmtNum(report?.totals.calls) }}</div>
          <div class="stat-sub" :class="{ 'is-warn': (report?.totals.failedCalls || 0) > 0 }">
            失败 {{ fmtNum(report?.totals.failedCalls) }} 次
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-label">输入 token</div>
          <div class="stat-value">{{ fmtNum(report?.totals.promptTokens) }}</div>
          <div class="stat-sub">
            命中 {{ fmtNum(report?.totals.cacheHitTokens) }} · 未命中
            {{ fmtNum(report?.totals.cacheMissTokens) }}
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-label">输出 token</div>
          <div class="stat-value">{{ fmtNum(report?.totals.completionTokens) }}</div>
          <div class="stat-sub">合计 {{ fmtNum(report?.totals.totalTokens) }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">缓存命中率</div>
          <div class="stat-value">{{ fmtRate(report?.totals.cacheHitRate) }}</div>
          <div class="stat-sub">未命中部分按 30 倍计价（这才是成本）</div>
        </div>
      </div>

      <el-table
        :data="report?.rows || []"
        v-loading="loading"
        empty-text="所选区间内没有调用记录"
      >
        <el-table-column label="日期" width="110" prop="date" />
        <el-table-column label="场景" min-width="130" show-overflow-tooltip>
          <template #default="{ row }">
            <el-tag v-if="!row.sceneCode" size="small" type="info" effect="plain" disable-transitions>
              {{ row.sceneLabel }}
            </el-tag>
            <span v-else>{{ row.sceneLabel }}</span>
          </template>
        </el-table-column>
        <el-table-column label="模型" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">
            <el-tag v-if="row.modelCode === UNKNOWN_MODEL" size="small" type="info" effect="plain" disable-transitions>
              {{ row.modelCode }}
            </el-tag>
            <span v-else>{{ row.modelCode }}</span>
          </template>
        </el-table-column>
        <el-table-column label="调用" width="80" align="right">
          <template #default="{ row }">{{ fmtNum(row.calls) }}</template>
        </el-table-column>
        <el-table-column label="失败" width="70" align="right">
          <template #default="{ row }">
            <span :class="{ 'is-warn': row.failedCalls > 0 }">{{ fmtNum(row.failedCalls) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="输入 token" width="110" align="right">
          <template #default="{ row }">{{ fmtNum(row.promptTokens) }}</template>
        </el-table-column>
        <el-table-column label="未命中 token" width="110" align="right">
          <!-- 未命中 = 按全价计的部分。DeepSeek 命中/未命中是 1:30，所以这一列才是钱 -->
          <template #default="{ row }">
            <span :class="{ 'is-warn': (row.cacheMissTokens || 0) > 0 }">
              {{ fmtNum(row.cacheMissTokens) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="输出 token" width="110" align="right">
          <template #default="{ row }">{{ fmtNum(row.completionTokens) }}</template>
        </el-table-column>
        <el-table-column label="命中率" width="90" align="right">
          <template #default="{ row }">{{ fmtRate(row.cacheHitRate) }}</template>
        </el-table-column>
        <el-table-column label="合计 token" width="110" align="right">
          <template #default="{ row }">{{ fmtNum(row.totalTokens) }}</template>
        </el-table-column>
      </el-table>

      <div class="text-muted note-line">{{ report?.note || '' }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { aiUsageApi } from '@/api'
import type { AiUsageReport } from '@/types'

/** 与后端 AiUsageDtos.UNKNOWN_MODEL 保持一致：历史行没记模型编码。 */
const UNKNOWN_MODEL = '（未记录）'

const loading = ref(false)
const report = ref<AiUsageReport | null>(null)
/** el-date-picker 的 daterange 值是 [start, end] 字符串数组。 */
const range = ref<[string, string] | null>(null)

onMounted(() => {
  useLastDays(7)
})

function useLastDays(days: number) {
  const end = new Date()
  const start = new Date()
  start.setDate(end.getDate() - (days - 1))
  range.value = [isoDate(start), isoDate(end)]
  load()
}

function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

async function load() {
  loading.value = true
  try {
    report.value = await aiUsageApi.report(range.value?.[0], range.value?.[1])
  } catch (e) {
    // request 层已经把后端 message 抛成 Error，这里只补一条提示，不吞掉控制台堆栈
    ElMessage.error((e as Error)?.message || '用量查询失败')
  } finally {
    loading.value = false
  }
}

function fmtNum(value?: number | null) {
  return (value ?? 0).toLocaleString('zh-CN')
}

/** null = 上游没上报，显示「—」而不是 0%：两者含义完全不同。 */
function fmtRate(value?: number | null) {
  if (value === null || value === undefined) return '—'
  return `${(value * 100).toFixed(1)}%`
}
</script>

<style scoped>
/* 与其它管理页同名结构（content/*、ai/ChatSessionView 都是 .head + .page-title + .description） */
.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 16px;
}
.page-title {
  margin: 0;
  font-size: 18px;
  color: var(--kt-ink);
}
.description {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.7;
}
.filter-tip {
  margin-left: 8px;
  font-size: 12px;
}
.stat-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.stat-card {
  border: 1px solid var(--kt-line);
  border-radius: 10px;
  background: var(--kt-surface);
  padding: 14px 16px;
}
.stat-label {
  font-size: 12px;
  color: var(--kt-muted);
}
.stat-value {
  margin-top: 6px;
  font-size: 22px;
  font-weight: 600;
  color: var(--kt-ink);
  font-variant-numeric: tabular-nums;
}
.stat-sub {
  margin-top: 4px;
  font-size: 12px;
  color: var(--kt-muted);
  font-variant-numeric: tabular-nums;
}
.stat-sub.is-warn,
.is-warn {
  color: var(--kt-warn);
}
.note-line {
  margin-top: 12px;
  font-size: 12px;
  line-height: 1.6;
}
/* 明细表与其它页一样给行一点纵向呼吸，避免满屏密排 */
.paginated-table :deep(.el-table__cell) {
  padding-top: 10px;
  padding-bottom: 10px;
}
</style>
