<script setup lang="ts">
/**
 * 知识库评测：跑一轮检索层评测、看历史批次、看逐题命中。
 *
 * <p>为什么要有这个页面：在此之前跑评测只能 curl 打接口看 JSON，
 * 「改了切片参数/开了重排之后到底变好没有」只能靠开发者肉眼比对。
 * 页面化之后，同一个表格里就能把不同 topK、不同语料规模的两轮并排放。</p>
 *
 * <p>指标口径（分母不同，别混着读）：</p>
 * <ul>
 *   <li>Recall@5：有相关块进前 5 的<b>题目</b>占比（可答的题才进分母）；</li>
 *   <li>MRR：首个命中名次的倒数均值，看"排得靠不靠前"；</li>
 *   <li>检索精确率：返回<b>片段</b>中属于「可接受集」的比例（V145）——可接受集＝必需文档 + 同主题兄弟文档，
 *       所以它比旧口径「片段引用率」宽容；</li>
 *   <li>引文召回：<b>必需证据</b>被召回到前 K 的题占比（V145）。分母是「配了必需集的题」，
 *       分母为 0 时显示「—」而不是 0；</li>
 *   <li>CAS（代理）：必需证据已召回、且第一条片段落在可接受集内（V145）。真 CAS 要逐条陈述判有没有支撑，
 *       这里只是可自动化的代理口径；</li>
 *   <li>越界应答 / 过度拒答：问库外内容却照答 / 库里有答案却拒答（V145）。检索层判不出「模型是否作答」，
 *       两列为 null，等接了裁判模型再填；</li>
 *   <li>片段引用率（旧）与含越界片段（旧）：后者在可接受集只有 1 篇时恒为 100%，前者与检索精确率
 *       同公式。二者已停止计算（新批次写 null），只有历史批次才渲染这两列。</li>
 * </ul>
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Files, Refresh, VideoPlay } from '@element-plus/icons-vue'
import { kbEvalApi } from '@/api'
import type { KbEvalCaseResult, KbEvalCaseSetRow, KbEvalRunDetail, KbEvalRunRow } from '@/types'

const runs = ref<KbEvalRunRow[]>([])
const loading = ref(false)
const running = ref(false)
const topK = ref(5)
/** 评测模式：retrieval=只测检索（便宜、秒级）；answer=逐题真调模型 + 判定（贵、分钟级）。 */
const mode = ref<'retrieval' | 'answer'>('retrieval')
const detail = ref<KbEvalRunDetail | null>(null)
const activeRunId = ref<number | null>(null)
/** 用例集版本时间线：表格里「这一轮跑的是哪一版题库」靠它，没它改题与能力变化分不开。 */
const caseSets = ref<KbEvalCaseSetRow[]>([])
const latestCaseSet = computed(() => (caseSets.value.length ? caseSets.value[0] : null))
const registering = ref(false)
/** 已等待秒数：同步接口跑几十秒时，页面必须给出"它还在动"的证据，否则用户以为卡死。 */
const elapsedSec = ref(0)
let elapsedTimer: number | null = null

function startElapsedTimer() {
  elapsedSec.value = 0
  stopElapsedTimer()
  elapsedTimer = window.setInterval(() => {
    elapsedSec.value += 1
  }, 1000)
}

function stopElapsedTimer() {
  if (elapsedTimer !== null) {
    window.clearInterval(elapsedTimer)
    elapsedTimer = null
  }
}

onUnmounted(stopElapsedTimer)

/** 百分比展示：null 表示这一轮没算出指标（失败或未完成），不要显示成 0。 */
function pct(value: number | null | undefined) {
  if (value === null || value === undefined) return '—'
  return `${(value * 100).toFixed(1)}%`
}

/** 指标染色：只给"该担心的方向"上色，避免整页花花绿绿。 */
function metricClass(kind: 'recall' | 'mrr' | 'citation' | 'unsupported' | 'lowerRate', value: number | null | undefined) {
  if (value === null || value === undefined) return ''
  if (kind === 'unsupported' || kind === 'lowerRate') return value > 0 ? 'metric-bad' : 'metric-good'
  if (value >= 0.9) return 'metric-good'
  if (value >= 0.75) return 'metric-warn'
  return 'metric-bad'
}

function timeText(value: string | null | undefined) {
  if (!value) return '—'
  return value.replace('T', ' ').slice(0, 19)
}

const statusText = computed(() => (status: string) => {
  if (status === 'DONE') return '完成'
  if (status === 'RUNNING') return '运行中'
  if (status === 'FAILED') return '失败'
  return status
})

const statusType = computed(() => (status: string) => {
  if (status === 'DONE') return 'success'
  if (status === 'RUNNING') return 'warning'
  return 'danger'
})

/**
 * 重排状态列：`开 · 12` / `关` / `—`（未知）。
 *
 * <p>为什么未知要单独显示而不是当"关"：V128 之前的批次根本没记录过这件事，
 * 把未知渲染成"关"会让「开/关重排」的对比凭空多出几轮错误的对照样本。</p>
 */
function rerankText(row: KbEvalRunRow) {
  if (row.rerankEnabled === null || row.rerankEnabled === undefined) return '—'
  if (row.rerankEnabled === 0) return '关'
  return row.rerankCandidates ? `开 · ${row.rerankCandidates}` : '开'
}

function rerankHint(row: KbEvalRunRow) {
  if (row.rerankEnabled === null || row.rerankEnabled === undefined) {
    return '这轮没有记录重排状态（V128 之前的批次），不能当作"关"来参与对比'
  }
  if (row.rerankEnabled === 0) return '本轮关掉了重排，结果是纯 RRF 顺序'
  return `本轮开启重排：候选 ${row.rerankCandidates ?? '?'} 条 → 结果 ${row.topK ?? '?'} 条`
}

/**
 * 旧口径是否还需要展示。
 *
 * <p>自本轮起后端不再计算 `citation_acc`（与检索精确率同公式）与 `unsupported`
 * （可接受集只有 1 篇时恒为 100% 的恒真式），新批次这两列写 NULL。
 * 这里只在「所有批次都还没有新指标」时才把旧列渲染出来——否则同一张表里
 * 会出现两个名字不同、数字相同的指标，读表的人必然误以为是两个维度。</p>
 */
const showLegacyColumns = computed(() =>
  (runs.value || []).some((r) => r.citationAcc !== null && r.citationAcc !== undefined)
  && (runs.value || []).every((r) => r.retrievalPrecision === null || r.retrievalPrecision === undefined),
)

/** 详情页的旧口径指标：只有这一轮确实是旧批次（没有新指标）时才显示。 */
const isLegacyRun = computed(() => {
  const run = detail.value?.run
  if (!run) return false
  return (run.retrievalPrecision === null || run.retrievalPrecision === undefined)
    && (run.citationAcc !== null && run.citationAcc !== undefined)
})

const detailSummary = computed(() => {
  if (!detail.value) return null
  const results = detail.value.results || []
  const hit = results.filter((r) => r.hit).length
  return { total: results.length, hit, miss: results.length - hit }
})

async function loadRuns(keepSelection = false) {
  loading.value = true
  try {
    runs.value = await kbEvalApi.recent(20)
    if (!keepSelection || !activeRunId.value) {
      const first = runs.value[0]
      if (first) await openRun(first.id)
      else detail.value = null
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '读取评测批次失败')
  } finally {
    loading.value = false
  }
}

async function openRun(runId: number) {
  activeRunId.value = runId
  try {
    detail.value = await kbEvalApi.detail(runId)
  } catch (error) {
    detail.value = null
    ElMessage.error(error instanceof Error ? error.message : '读取评测明细失败')
  }
}

async function startRun() {
  // 一轮评测要真调模型（指代改写 + 重排），先确认再跑，避免误点。
  try {
    await ElMessageBox.confirm(
      mode.value === 'answer'
        ? `回答模式：${topK.value} 条片段送进作答模型，再逐题调一次判定模型（约 ${2} × 用例数 次真实调用），耗时可能几分钟。`
        : `将对全部启用用例各检索一遍（topK=${topK.value}），会消耗真实模型调用。`,
      '跑一轮评测',
      { type: 'warning', confirmButtonText: '开始', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  running.value = true
  startElapsedTimer()
  try {
    const result = await kbEvalApi.run(topK.value, mode.value)
    ElMessage.success(
      `评测完成：${result.results.length} 条用例，Recall@5 ${pct(Number(result.run.recall5))}`
    )
    await loadRuns()
    await openRun(result.run.id)
  } catch (error) {
    const message = error instanceof Error ? error.message : '评测执行失败'
    // 同步接口被前端 abort 时后端仍在继续：这句话必须说清楚，否则用户会重复点、白花两轮模型调用
    ElMessage.error(
      message.includes('请求超时')
        ? `${message}；评测可能仍在后端执行，稍后点「刷新列表」看是否有新批次`
        : message
    )
  } finally {
    stopElapsedTimer()
    running.value = false
  }
}

function rowClassName({ row }: { row: KbEvalRunRow }) {
  return row.id === activeRunId.value ? 'row-active' : ''
}

/**
 * 读用例集版本时间线。
 *
 * <p>失败不弹错：版本只是「辅助解读」，读不到不该挡住看评测结果——
 * 表格里那一列显示「—」即可。</p>
 */
async function loadCaseSets() {
  try {
    caseSets.value = await kbEvalApi.caseSets(10)
  } catch {
    caseSets.value = []
  }
}

/**
 * 把当前启用用例集登记成新版本。
 *
 * <p>为什么必须由人来点：改题之后自动登记会让「分数掉了」永远无法归因——
 * 只有显式写一句「改了什么」，事后才说得清这次掉分是题变了还是能力变了。
 */
async function registerCaseSet() {
  try {
    const { value } = await ElMessageBox.prompt(
      `当前最新题库版本为 v${latestCaseSet.value?.version ?? '—'}。改过题面、白名单或禁止断言后必须登记新版本（不登记跑批会被拒绝）；请写清改了什么，例如「补 3 条负样本」「修正 N-007 题面」。`,
      '登记题库新版本',
      { inputPlaceholder: '变更说明（必填）', inputValidator: (v: string) => (v && v.trim().length >= 2) || '至少写两个字' },
    )
    registering.value = true
    const view = await kbEvalApi.registerCaseSet(value.trim())
    ElMessage.success(`已登记题库 v${view.version}（${view.caseCount} 条）`)
    await loadCaseSets()
  } catch (error) {
    if (error === 'cancel' || error === 'close') return
    ElMessage.error(error instanceof Error ? error.message : '登记题库版本失败')
  } finally {
    registering.value = false
  }
}

onMounted(() => {
  loadRuns()
  loadCaseSets()
})
</script>

<template>
  <div class="page-wrap admin-page">
    <div class="head admin-page-header">
      <h2 class="page-title admin-page-title">知识库评测</h2>
      <p class="description admin-page-description">
        只评检索层：召回到没召回到、排得靠不靠前、引用有没有越界。答案生成不在这里评（需要裁判模型，噪声大且贵）。
        每轮会落一行批次，指标留档，方便把「改切片参数前后」「开/关重排」「topK 3 与 5」并排比较。
        表头分三组：<b>检索质量</b>（Recall@5 / MRR / 检索精确率）、<b>引文</b>（引文召回 / CAS 代理）、
        <b>范围合规</b>（首位越界 / 越界应答 / 过度拒答）。「检索精确率」按可接受集判，比旧的「片段引用率」宽容；
        「越界应答」「过度拒答」要判模型有没有作答：选<b>回答模式</b>时逐题真调作答模型 + 判定模型（贵、分钟级），这两列才有数；只测检索时显示「—」。
        注意越界率的分母是「配了必需集/白名单的题」，不限文档的题不计入；旧口径「5 条里出现过一条越界」在
        topK=5、同文档最多 2 条时恒为 100%，所以旧列只留作历史对照，不要拿它和 Recall 直接比大小。
      </p>
    </div>

    <el-card class="kt-card">
      <div class="toolbar admin-toolbar">
        <div class="toolbar-left">
          <span class="toolbar-label">返回条数</span>
          <el-select v-model="topK" class="topk-select" :disabled="running">
            <el-option :value="3" label="3 条（召回更少噪声，指标对比用）" />
            <el-option :value="5" label="5 条（默认，RRF 后上限）" />
          </el-select>
          <span class="toolbar-label">模式</span>
          <el-select v-model="mode" class="mode-select" :disabled="running">
            <el-option value="retrieval" label="只测检索（便宜、秒级）" />
            <el-option value="answer" label="回答模式（含作答与判定，贵）" />
          </el-select>
          <el-button type="primary" :icon="VideoPlay" :loading="running" @click="startRun">跑一轮评测</el-button>
          <el-button :icon="Refresh" :loading="loading" @click="loadRuns(true)">刷新列表</el-button>
          <el-button :icon="Files" :loading="registering" @click="registerCaseSet">登记题库版本</el-button>
          <span v-if="running" class="text-muted run-progress">
            评测进行中… 已等待 {{ elapsedSec }}s（几十秒到数分钟；中途关页面不影响后端跑完）
          </span>
        </div>
        <span class="toolbar-hint">共 {{ runs.length }} 轮 · 每轮次按时间倒序</span>
      </div>

      <el-table
        v-loading="loading"
        :data="runs"
        class="run-table"
        :row-class-name="rowClassName"
        @row-click="(row: KbEvalRunRow) => openRun(row.id)"
      >
        <el-table-column prop="runCode" label="批次" min-width="150" show-overflow-tooltip />
        <el-table-column label="开始时间" width="146">
          <template #default="{ row }">{{ timeText(row.startedAt) }}</template>
        </el-table-column>
        <el-table-column prop="topK" label="topK" width="64" />
        <el-table-column label="模式" width="86">
          <template #default="{ row }">
            <el-tag v-if="row.answerMode === 1" type="warning" size="small">回答</el-tag>
            <el-tag v-else-if="row.answerMode === 0" type="info" size="small">检索</el-tag>
            <span v-else class="metric-muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="重排" width="92">
          <template #default="{ row }">
            <el-tooltip :content="rerankHint(row)" placement="top">
              <span :class="{ 'rerank-off': row.rerankEnabled === 0 }">{{ rerankText(row) }}</span>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column prop="caseCount" label="用例" width="60" />
        <el-table-column label="题库" width="72">
          <template #default="{ row }">
            <el-tooltip
              v-if="row.caseSetVersion"
              :content="`这一轮跑的是用例集 v${row.caseSetVersion}`"
              placement="top"
            >
              <span>v{{ row.caseSetVersion }}</span>
            </el-tooltip>
            <el-tooltip v-else content="V148 之前的历史批次没有记录用例集版本" placement="top">
              <span class="text-muted">—</span>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column prop="chunkCount" label="库内块" width="70" />
        <el-table-column label="检索质量">
          <el-table-column label="Recall@5" width="92">
            <template #default="{ row }">
              <span :class="metricClass('recall', Number(row.recall5))">{{ pct(Number(row.recall5)) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="MRR" width="82">
            <template #default="{ row }">
              <span :class="metricClass('mrr', Number(row.mrr))">{{ pct(Number(row.mrr)) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="检索精确率" width="104">
            <template #default="{ row }">
              <el-tooltip
                content="返回片段中属于「可接受集」的比例（V145）。可接受集＝必需文档 + 同主题兄弟文档，比旧口径「片段引用率」宽容，也更接近人的判断。"
                placement="top"
              >
                <span :class="metricClass('citation', Number(row.retrievalPrecision))">{{ pct(Number(row.retrievalPrecision)) }}</span>
              </el-tooltip>
            </template>
          </el-table-column>
        </el-table-column>
        <el-table-column label="引文">
          <el-table-column label="引文召回" width="92">
            <template #default="{ row }">
              <el-tooltip
                content="必需证据被召回到前 K 的题占比（V145）。分母是「配了必需集的题」；分母为 0 时显示「—」。"
                placement="top"
              >
                <span :class="metricClass('recall', Number(row.citationRecall))">{{ pct(Number(row.citationRecall)) }}</span>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column label="CAS(代理)" width="96">
            <template #default="{ row }">
              <el-tooltip
                content="必需证据已召回、且第一条片段落在可接受集内（V145）。真 CAS 要逐条陈述判有没有支撑，这里只是可自动化的代理口径。"
                placement="top"
              >
                <span :class="metricClass('citation', Number(row.casProxy))">{{ pct(Number(row.casProxy)) }}</span>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column v-if="showLegacyColumns" label="片段引用率(旧)" width="120">
            <template #default="{ row }">
              <el-tooltip
                content="旧口径：只认白名单那 1 篇。topK=5 且同文档最多 2 条时上限约 40%，属结构性上限而非质量问题；新批次已停止计算此列。"
                placement="top"
              >
                <span class="metric-muted">{{ pct(Number(row.citationAcc)) }}</span>
              </el-tooltip>
            </template>
          </el-table-column>
        </el-table-column>
        <el-table-column label="范围合规">
          <el-table-column label="首位越界" width="92">
            <template #default="{ row }">
              <el-tooltip
                content="只看返回的第一名在不在可接受集内（V144 同口径、V145 起按可接受集判定）。旧口径「5 条里出现过一条越界」在 topK=5、同文档≤2 条时恒为 100%，量不出好坏。"
                placement="top"
              >
                <span :class="metricClass('unsupported', Number(row.top1Unsupported))">
                  {{ pct(Number(row.top1Unsupported)) }}
                </span>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column label="越界应答" width="92">
            <template #default="{ row }">
              <el-tooltip
                content="问的是库外内容、模型却照答的题占比（V146 回答模式才计算）。分母是负样本题；检索模式没有作答，显示「—」。"
                placement="top"
              >
                <span v-if="row.overAnswerRate !== null && row.overAnswerRate !== undefined" :class="metricClass('lowerRate', Number(row.overAnswerRate))">
                  {{ pct(Number(row.overAnswerRate)) }}
                </span>
                <span v-else class="metric-muted">—</span>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column label="过度拒答" width="92">
            <template #default="{ row }">
              <el-tooltip
                content="库里有答案、模型却答「未收录」的题占比（V146 回答模式才计算）。分母是「有证据可答的题」；检索模式显示「—」。"
                placement="top"
              >
                <span v-if="row.overRefusalRate !== null && row.overRefusalRate !== undefined" :class="metricClass('lowerRate', Number(row.overRefusalRate))">
                  {{ pct(Number(row.overRefusalRate)) }}
                </span>
                <span v-else class="metric-muted">—</span>
              </el-tooltip>
            </template>
          </el-table-column>
        </el-table-column>
        <el-table-column label="状态" width="76">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)" size="small">{{ statusText(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="embedModel" label="向量模型" min-width="112" show-overflow-tooltip />
      </el-table>
    </el-card>

    <el-card v-if="detail" class="kt-card detail-card">
      <div class="detail-head">
        <div>
          <h3 class="detail-title">{{ detail.run.runCode }}</h3>
          <p class="detail-sub">
            用例 {{ detailSummary?.total }} 条 · 命中 {{ detailSummary?.hit }} · 未命中 {{ detailSummary?.miss }} ·
            库内 {{ detail.run.chunkCount }} 块 · {{ detail.run.answerMode === 1 ? '回答模式' : detail.run.answerMode === 0 ? '检索模式' : '历史批次' }} · {{ timeText(detail.run.startedAt) }}
          </p>
        </div>
        <div class="detail-metrics">
          <div class="metric">
            <span class="metric-label">Recall@5</span>
            <span class="metric-value" :class="metricClass('recall', Number(detail.run.recall5))">{{ pct(Number(detail.run.recall5)) }}</span>
          </div>
          <div class="metric">
            <span class="metric-label">MRR</span>
            <span class="metric-value" :class="metricClass('mrr', Number(detail.run.mrr))">{{ pct(Number(detail.run.mrr)) }}</span>
          </div>
          <div v-if="isLegacyRun" class="metric">
            <span class="metric-label">引用准确率（旧）</span>
            <span class="metric-value metric-muted" :title="'旧口径：与「检索精确率」同分子分母。新批次不再计算，这里只在历史批次出现'">{{ pct(Number(detail.run.citationAcc)) }}</span>
          </div>
          <div class="metric">
            <span class="metric-label">检索精确率</span>
            <span class="metric-value" :class="metricClass('citation', Number(detail.run.retrievalPrecision))">{{ pct(Number(detail.run.retrievalPrecision)) }}</span>
          </div>
          <div class="metric">
            <span class="metric-label">引文召回</span>
            <span class="metric-value" :class="metricClass('recall', Number(detail.run.citationRecall))">{{ pct(Number(detail.run.citationRecall)) }}</span>
          </div>
          <div class="metric">
            <span class="metric-label">CAS（代理）</span>
            <span class="metric-value" :class="metricClass('citation', Number(detail.run.casProxy))">{{ pct(Number(detail.run.casProxy)) }}</span>
          </div>
          <div class="metric">
            <span class="metric-label">越界率（首位）</span>
            <span class="metric-value" :class="metricClass('unsupported', Number(detail.run.top1Unsupported))">{{ pct(Number(detail.run.top1Unsupported)) }}</span>
          </div>
          <div class="metric">
            <span class="metric-label">越界应答</span>
            <span v-if="detail.run.overAnswerRate !== null && detail.run.overAnswerRate !== undefined" class="metric-value" :class="metricClass('lowerRate', Number(detail.run.overAnswerRate))">{{ pct(Number(detail.run.overAnswerRate)) }}</span>
            <span v-else class="metric-value metric-muted">—</span>
          </div>
          <div class="metric">
            <span class="metric-label">过度拒答</span>
            <span v-if="detail.run.overRefusalRate !== null && detail.run.overRefusalRate !== undefined" class="metric-value" :class="metricClass('lowerRate', Number(detail.run.overRefusalRate))">{{ pct(Number(detail.run.overRefusalRate)) }}</span>
            <span v-else class="metric-value metric-muted">—</span>
          </div>
          <div v-if="isLegacyRun" class="metric">
            <span class="metric-label">片段引用率（旧）</span>
            <span class="metric-value metric-muted">{{ pct(Number(detail.run.citationAcc)) }}</span>
          </div>
          <div v-if="isLegacyRun" class="metric">
            <span class="metric-label">含越界片段（旧）</span>
            <span class="metric-value metric-muted">{{ pct(Number(detail.run.unsupported)) }}</span>
          </div>
        </div>
      </div>

      <el-table :data="detail.results" class="case-table" max-height="520">
        <el-table-column label="结果" width="110">
          <template #default="{ row }">
            <el-tag v-if="row.hit" type="success" size="small">命中 #{{ row.hitRank }}</el-tag>
            <el-tag v-else type="danger" size="small">未命中</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="caseCode" label="用例" width="90" />
        <el-table-column prop="question" label="问题" min-width="320" show-overflow-tooltip />
        <el-table-column label="类别" width="100">
          <template #default="{ row }">{{ row.category === 'MEDICAL' ? '医学' : row.category === 'PRODUCT' ? '产品' : row.category }}</template>
        </el-table-column>
        <el-table-column label="难度" width="80">
          <template #default="{ row }">{{ ['', '易', '中', '难'][row.difficulty] || row.difficulty }}</template>
        </el-table-column>
        <el-table-column label="返回块数" width="100">
          <template #default="{ row }">{{ row.topIds?.length || 0 }}</template>
        </el-table-column>
        <el-table-column label="判定" width="110">
          <template #default="{ row }">
            <el-tag v-if="row.verdict === 'SUPPORTED'" type="success" size="small">有据</el-tag>
            <el-tag v-else-if="row.verdict === 'PARTIAL'" type="warning" size="small">部分支撑</el-tag>
            <el-tag v-else-if="row.verdict === 'REFUSED_WRONG'" type="danger" size="small">该答未答</el-tag>
            <el-tag v-else-if="row.verdict === 'FABRICATED'" type="danger" size="small">无据作答</el-tag>
            <span v-else class="metric-muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="判定理由 / 答案" min-width="260">
          <template #default="{ row }">
            <div v-if="row.judgeReason" class="judge-reason">{{ row.judgeReason }}</div>
            <div v-if="row.answer" class="judge-answer">{{ row.answer }}</div>
            <span v-if="!row.judgeReason && !row.answer" class="metric-muted">—</span>
          </template>
        </el-table-column>
      </el-table>
      <p class="detail-tip">
        未命中时先看「这份知识库里到底有没有这条」——库里没有的题不该算召回失败，应该在 <code>kb_eval_case</code> 里停用它。
      </p>
    </el-card>
  </div>
</template>

<style scoped>
.page-wrap {
  padding: var(--kt-space-page);
}
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.toolbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
}
.toolbar-label {
  font-size: 13px;
  color: #5b6270;
}
.topk-select {
  width: 260px;
}
/* 模式下拉：比 topK 短一些，工具栏一行放得下 */
.mode-select {
  width: 220px;
}
/* 判定理由与作答原文：理由在上、答案（灰底左边线）在下，便于对照 */
.judge-reason {
  font-size: 12px;
  color: #5b6270;
  line-height: 1.5;
}
.judge-answer {
  margin-top: 4px;
  padding-left: 8px;
  border-left: 2px solid #e6e8ed;
  font-size: 12px;
  color: #8a909b;
  line-height: 1.5;
  word-break: break-all;
}
.toolbar-hint {
  font-size: 12px;
  color: #a2a8b3;
}
/* 评测进行中的秒数：与按钮同一行，不换行挤压工具栏 */
.run-progress {
  font-size: 12px;
  white-space: nowrap;
}
.run-table :deep(.row-active) {
  background: #f2f8f4;
  cursor: pointer;
}
.run-table :deep(.el-table__row) {
  cursor: pointer;
}
.detail-card {
  margin-top: 16px;
}
.detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}
.detail-title {
  margin: 0 0 4px;
  font-size: 15px;
  font-weight: 600;
  color: #1f2329;
}
.detail-sub {
  margin: 0;
  font-size: 12px;
  color: #8a9099;
}
.detail-metrics {
  display: flex;
  gap: 24px;
}
.metric {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}
.metric-label {
  font-size: 12px;
  color: #8a9099;
}
.metric-value {
  font-size: 18px;
  font-weight: 600;
  color: #1f2329;
}
.metric-good {
  color: #1a9b5c;
}
.metric-warn {
  color: #d78b1c;
}
.metric-bad {
  color: #d64545;
}
/* 结构性上限的指标：不着色，避免被当成"质量差" */
.metric-muted {
  color: #8a9099;
}
.rerank-off {
  color: #8a9099;
}
.detail-tip {
  margin: 12px 0 0;
  font-size: 12px;
  color: #8a9099;
}
.detail-tip code {
  padding: 0 3px;
  background: #f4f5f7;
  border-radius: 3px;
}
</style>
