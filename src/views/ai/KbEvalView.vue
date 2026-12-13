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
import { Files, Grid, Refresh, VideoPlay } from '@element-plus/icons-vue'
import { kbEvalApi } from '@/api'
import type { KbEvalCaseResult, KbEvalCaseSetRow, KbEvalChunkSheet, KbEvalCoverage, KbEvalLabelProgress, KbEvalRunDetail, KbEvalRunRow } from '@/types'

const runs = ref<KbEvalRunRow[]>([])

/*
 * 指标提示文案（表格与详情卡共用一份，避免两处口径写歪）：
 * 这两个指标是页面最早写的一批，V144 之后补的指标都带了 tooltip，它们一直漏着。
 */
const RECALL_HINT =
  '有相关块进入前 K 的「题目」占比（K 取该轮 topK，见左侧 topK 列）；分母只算可答题，负样本不参与。'
  + '这是文档级口径——召回到同一篇里的相邻块也算命中，块级要看「块召回」。'
const MRR_HINT =
  '首个命中名次的倒数均值（1/rank）；未命中按 0 计，分母是可答题。'
  + '所以 Recall 相同而 MRR 更低 = 命中了但排得靠后。'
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

/** 块级标注进度（V151）：标注题数决定块级指标有没有统计意义。 */
const labelProgress = ref<KbEvalLabelProgress | null>(null)

/** 覆盖矩阵（V153）：回答「这份题库值不值得信」，与「这一轮跑得多好」无关。 */
const coverage = ref<KbEvalCoverage | null>(null)

const coverageLoading = ref(false)

/** 库内块数汇总：覆盖矩阵按受众/类别分行，页头只要一个总数。 */
const corpusChunks = computed(() => coverage.value?.corpus.reduce((sum, item) => sum + item.chunks, 0) ?? 0)
/** 标注工作台：一次只开一道题。 */
const sheetOpen = ref(false)
const sheetLoading = ref(false)
const savingLabels = ref(false)
const sheet = ref<KbEvalChunkSheet | null>(null)
/** 草稿：chunkId → 档位（2/1）与备注；没有 key 表示"不标"。 */
const sheetDraft = ref<Record<string, { grade: number; note: string }>>({})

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

/**
 * 答案层的判定分布：只在「回答模式」有值。
 * 不直接从 overAnswerRate/overRefusalRate 反推——那两个是比例，看不出「有多少题被判了」，
 * 而判定失败（JUDGE_FAILED）的题不进任何比例，必须单独可见，否则 0% 可能是没算出来而不是没问题。
 */
const verdictCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = {}
  for (const row of detail.value?.results || []) {
    const verdict = row.verdict
    if (!verdict) continue
    counts[verdict] = (counts[verdict] || 0) + 1
  }
  return counts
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
 * 读块级标注进度。
 *
 * <p>失败不弹错：进度只是"块级指标可信度"的辅助信息，读不到不该挡住看评测结果。</p>
 */
async function loadLabelProgress() {
  try {
    labelProgress.value = await kbEvalApi.labelProgress()
  } catch {
    labelProgress.value = null
  }
}

/**
 * 打开某道题的标注工作台。
 *
 * <p>候选块由后端给出：可接受文档的全部块 + 本轮实际召回的块。前端只负责把
 * "当前标注"还原成草稿，避免保存时把别人的标注当成自己的默认值覆盖掉。</p>
 */
async function openSheet(caseCode: string) {
  if (!caseCode) {
    ElMessage.warning('这道题没有用例编码，无法标注')
    return
  }
  sheetOpen.value = true
  sheetLoading.value = true
  sheet.value = null
  sheetDraft.value = {}
  try {
    const data = await kbEvalApi.caseChunks(caseCode)
    sheet.value = data
    const draft: Record<string, { grade: number; note: string }> = {}
    for (const candidate of data.candidates || []) {
      if (candidate.grade === 2 || candidate.grade === 1) {
        draft[candidate.chunkId] = { grade: candidate.grade, note: candidate.note || '' }
      }
    }
    sheetDraft.value = draft
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '读取候选块失败')
    sheetOpen.value = false
  } finally {
    sheetLoading.value = false
  }
}

/** 设档位；再点一次同一档位表示"取消标注"（等价于不标）。 */
function setGrade(chunkId: string, grade: number) {
  const current = sheetDraft.value[chunkId]
  if (current && current.grade === grade) {
    const next = { ...sheetDraft.value }
    delete next[chunkId]
    sheetDraft.value = next
    return
  }
  sheetDraft.value = { ...sheetDraft.value, [chunkId]: { grade, note: current?.note || '' } }
}

function setNote(chunkId: string, note: string) {
  const current = sheetDraft.value[chunkId]
  if (!current) return
  sheetDraft.value = { ...sheetDraft.value, [chunkId]: { grade: current.grade, note } }
}

/** 保存：整题替换。保存后刷新进度与明细，让"标注→指标"的因果当场可见。 */
async function saveSheet() {
  if (!sheet.value) return
  const labels = Object.entries(sheetDraft.value).map(([chunkId, value]) => ({
    chunkId,
    grade: value.grade,
    note: value.note || null,
  }))
  savingLabels.value = true
  try {
    await kbEvalApi.saveCaseChunks(sheet.value.caseCode, labels)
    ElMessage.success(labels.length ? `已保存 ${labels.length} 条标注` : '已清空这道题的标注')
    sheetOpen.value = false
    await loadLabelProgress()
    if (activeRunId.value) await openRun(activeRunId.value)
    await loadRuns(true)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存标注失败')
  } finally {
    savingLabels.value = false
  }
}

function gradeText(grade: number | null) {
  if (grade === 2) return '必需'
  if (grade === 1) return '可替代'
  return '未标注'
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

/**
 * 读覆盖矩阵。
 *
 * <p>与跑评测分开的按钮：它只查库、不调模型，随时可以点；而「指标能不能信」
 * 这件事应该在跑之前就知道，不是跑完才发现题库只有 4 道题。</p>
 */
async function loadCoverage() {
  coverageLoading.value = true
  try {
    coverage.value = await kbEvalApi.coverage()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '读取覆盖矩阵失败')
  } finally {
    coverageLoading.value = false
  }
}

/** 类别代码转中文；未知代码原样显示，避免新类别被吞成空白。 */
function categoryText(category: string) {
  if (category === 'MEDICAL') return '医学'
  if (category === 'PRODUCT') return '产品'
  return category
}

/** 题型代码：能否在库内找到答案是评测分层的第一维。 */
function caseTypeText(caseType: string) {
  if (caseType === 'POSITIVE') return '库内可答'
  if (caseType === 'NEGATIVE') return '库外（应拒答）'
  return caseType
}

/** 受众代码转中文（与 kb_doc.audience 的三个取值一致）。 */
function audienceText(audience: number) {
  if (audience === 1) return '用户'
  if (audience === 2) return '医生'
  if (audience === 3) return '通用'
  return String(audience)
}

onMounted(() => {
  loadRuns()
  loadCaseSets()
  loadLabelProgress()
  loadCoverage()
})
</script>

<template>
  <div class="page-wrap admin-page">
    <div class="head admin-page-header">
      <h2 class="page-title admin-page-title">知识库评测</h2>
      <p class="description admin-page-description">
        每轮先看<b>检索层</b>（找得到没、排得靠不靠前、引文越不越界），再看<b>答案层</b>（有没有照答库外内容、该答的有没有拒答）——
        两层回答的是不同问题，所以表格与详情卡都分开摆，不要拿「过度拒答 1%」去和「Recall@K 100%」比大小。
        每轮会落一行批次，指标留档，方便把「改切片参数前后」「开/关重排」「topK 3 与 5」并排比较。
        表头四组：<b>检索质量</b>（Recall@K / MRR / 检索精确率 / 块召回 / nDCG@5）、<b>引文</b>（引文召回 / CAS 代理）、
        <b>范围合规</b>（首位越界）、<b>答案层</b>（越界应答 / 过度拒答）。
        <b>Recall@K</b> 的 K 就是该轮的 topK（列名不再写死 5）；「检索精确率」按可接受集判，比旧的「片段引用率」宽容；
        「越界应答」「过度拒答」要判模型有没有作答：选<b>回答模式</b>时逐题真调作答模型 + 判定模型（贵、分钟级），这两列才有数；只测检索时显示「—」。
        注意越界率的分母是「配了必需集/白名单的题」，不限文档的题不计入；旧口径「5 条里出现过一条越界」在
        topK=5、同文档最多 2 条时恒为 100%，所以旧列只留作历史对照。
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
          <el-button :icon="Grid" :loading="coverageLoading" @click="loadCoverage">覆盖检查</el-button>
          <span v-if="running" class="text-muted run-progress">
            评测进行中… 已等待 {{ elapsedSec }}s（几十秒到数分钟；中途关页面不影响后端跑完）
          </span>
        </div>
        <span class="toolbar-hint">
          共 {{ runs.length }} 轮 · 每轮次按时间倒序
          <template v-if="labelProgress">
            · 块级标注 <b>{{ labelProgress.labeledCases }}/{{ labelProgress.answerableCases }}</b>
            <el-tooltip v-if="labelProgress.staleLabels > 0" content="有标注指向的块已被重新切分（chunk id 变了），这些标注不再起作用，需要重新标" placement="top">
              <el-tag type="warning" size="small" class="stale-tag">{{ labelProgress.staleLabels }} 条失效</el-tag>
            </el-tooltip>
          </template>
        </span>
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
          <el-table-column label="Recall@K" width="96">
            <template #default="{ row }">
              <el-tooltip :content="RECALL_HINT" placement="top">
                <span :class="metricClass('recall', Number(row.recall5))">{{ pct(Number(row.recall5)) }}</span>
              </el-tooltip>
            </template>
          </el-table-column>
          <el-table-column label="MRR" width="82">
            <template #default="{ row }">
              <el-tooltip :content="MRR_HINT" placement="top">
                <span :class="metricClass('mrr', Number(row.mrr))">{{ pct(Number(row.mrr)) }}</span>
              </el-tooltip>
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
          <el-table-column label="块召回" width="90">
            <template #default="{ row }">
              <el-tooltip v-if="row.chunkRecall5 !== null && row.chunkRecall5 !== undefined" content="块级召回（V151）：标注过的题里，必需块落进前 K 的比例。没标注的批次为 —" placement="top">
                <span :class="metricClass('recall', Number(row.chunkRecall5))">{{ pct(Number(row.chunkRecall5)) }}</span>
              </el-tooltip>
              <span v-else class="metric-muted">—</span>
            </template>
          </el-table-column>
          <el-table-column label="nDCG@5" width="90">
            <template #default="{ row }">
              <el-tooltip v-if="row.ndcg5 !== null && row.ndcg5 !== undefined" content="块级 nDCG@5：标注块排得越靠前越高" placement="top">
                <span :class="metricClass('mrr', Number(row.ndcg5))">{{ pct(Number(row.ndcg5)) }}</span>
              </el-tooltip>
              <span v-else class="metric-muted">—</span>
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
        </el-table-column>
        <!-- 答案层独立成组：这两列只有「回答模式」有值，检索模式恒为 —，分开才不会被误读成检索质量差 -->
        <el-table-column label="答案层（仅回答模式）">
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

    <el-card v-if="coverage" v-loading="coverageLoading" class="kt-card coverage-card">
      <div class="coverage-head">
        <div>
          <h3 class="coverage-title">评测集覆盖</h3>
          <p class="coverage-sub">
            可答 {{ coverage.answerableCases }} 条 · 负样本 {{ coverage.negativeCases }} 条 ·
            已标注 {{ coverage.labeledCases }} 条 · 库内 {{ corpusChunks }} 块 ·
            {{ coverage.categories.length }} 个类别
          </p>
        </div>
        <div class="coverage-actions">
          <el-tag :type="coverage.ready ? 'success' : 'warning'" size="small">
            {{ coverage.ready ? '达到可用门槛' : '未达门槛，指标不建议对外引用' }}
          </el-tag>
          <el-button :icon="Refresh" size="small" :loading="coverageLoading" @click="loadCoverage">重新检查</el-button>
        </div>
      </div>
      <ul v-if="coverage.gaps.length" class="gap-list">
        <li v-for="gap in coverage.gaps" :key="gap">{{ gap }}</li>
      </ul>
      <div class="coverage-tables">
        <el-table :data="coverage.categories" size="small" class="cov-table">
          <el-table-column label="类别" width="80">
            <template #default="{ row }">{{ categoryText(row.category) }}</template>
          </el-table-column>
          <el-table-column prop="total" label="题数" width="64" align="right" />
          <el-table-column prop="difficult1" label="易" width="52" align="right" />
          <el-table-column prop="difficult2" label="中" width="52" align="right" />
          <el-table-column prop="difficult3" label="难" width="52" align="right" />
          <el-table-column prop="negatives" label="负样本" width="76" align="right" />
          <el-table-column label="就绪" width="72">
            <template #default="{ row }">
              <el-tag :type="row.ready ? 'success' : 'info'" size="small">{{ row.ready ? '是' : '否' }}</el-tag>
            </template>
          </el-table-column>
        </el-table>
        <div class="cov-side">
          <div class="cov-block">
            <div class="cov-block-title">题型（能否在库内找到答案）</div>
            <div v-for="item in coverage.types" :key="item.caseType" class="cov-row">
              <span class="cov-key">{{ caseTypeText(item.caseType) }}</span>
              <span class="cov-val">{{ item.answerable }} / {{ item.total }}</span>
            </div>
            <div v-if="!coverage.types.length" class="cov-empty">还没有用例</div>
          </div>
          <div class="cov-block">
            <div class="cov-block-title">难度分布</div>
            <div v-for="item in coverage.difficulty" :key="item.level" class="cov-row">
              <span class="cov-key">{{ ['', '易', '中', '难'][item.level] || item.level }}</span>
              <span class="cov-val">{{ item.count }} 条 · {{ pct(item.ratio) }}</span>
            </div>
          </div>
          <div class="cov-block">
            <div class="cov-block-title">已发布语料</div>
            <div v-for="item in coverage.corpus" :key="item.audience + item.category" class="cov-row">
              <span class="cov-key">{{ audienceText(item.audience) }} · {{ categoryText(item.category) }}</span>
              <span class="cov-val">{{ item.docs }} 篇 / {{ item.chunks }} 块</span>
            </div>
            <div v-if="!coverage.corpus.length" class="cov-empty">还没有已发布文档</div>
          </div>
        </div>
      </div>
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
      </div>

      <!--
        检索层与答案层分开：前者回答「找没找到、排得靠前、引文越不越界」，
        后者回答「模型有没有照答库外内容」。并排放在一组数字里，容易被当成同一维度互相比大小。
      -->
      <div class="layer-grid">
        <section class="layer">
          <div class="layer-title">
            检索层
            <span class="layer-sub">召回与排序 · 与模型作答无关</span>
          </div>
          <div class="detail-metrics">
            <div class="metric">
              <span class="metric-label">Recall@{{ detail.run.topK }}</span>
              <el-tooltip :content="RECALL_HINT" placement="top">
                <span class="metric-value" :class="metricClass('recall', Number(detail.run.recall5))">{{ pct(Number(detail.run.recall5)) }}</span>
              </el-tooltip>
            </div>
            <div class="metric">
              <span class="metric-label">MRR</span>
              <el-tooltip :content="MRR_HINT" placement="top">
                <span class="metric-value" :class="metricClass('mrr', Number(detail.run.mrr))">{{ pct(Number(detail.run.mrr)) }}</span>
              </el-tooltip>
            </div>
            <div class="metric">
              <el-tooltip content="返回片段中属于「可接受集」的比例（V145）：可接受集＝必需文档 + 同主题兄弟文档。topK 里每个文档最多 2 条，所以单篇白名单题的上限是 40%。" placement="top">
                <span class="metric-label">检索精确率</span>
              </el-tooltip>
              <span class="metric-value" :class="metricClass('citation', Number(detail.run.retrievalPrecision))">{{ pct(Number(detail.run.retrievalPrecision)) }}</span>
            </div>
            <div class="metric">
              <el-tooltip content="必需证据被召回进前 K 的题占比（V145）；分母是「配了必需集」的题，分母为 0 显示 —" placement="top">
                <span class="metric-label">引文召回</span>
              </el-tooltip>
              <span class="metric-value" :class="metricClass('recall', Number(detail.run.citationRecall))">{{ pct(Number(detail.run.citationRecall)) }}</span>
            </div>
            <div class="metric">
              <el-tooltip content="块级口径（V151）：只对有人标注过块的题计分母。文档级 Recall 会掩盖「召回到同一篇的相邻块」，这列才看得见" placement="top">
                <span class="metric-label">块召回</span>
              </el-tooltip>
              <span v-if="detail.run.chunkRecall5 !== null && detail.run.chunkRecall5 !== undefined" class="metric-value" :class="metricClass('recall', Number(detail.run.chunkRecall5))">{{ pct(Number(detail.run.chunkRecall5)) }}</span>
              <span v-else class="metric-value metric-muted">—</span>
            </div>
            <div class="metric">
              <el-tooltip content="块级 nDCG@5：标注块排得越靠前越高；没有标注的批次为 —" placement="top">
                <span class="metric-label">nDCG@5</span>
              </el-tooltip>
              <span v-if="detail.run.ndcg5 !== null && detail.run.ndcg5 !== undefined" class="metric-value" :class="metricClass('mrr', Number(detail.run.ndcg5))">{{ pct(Number(detail.run.ndcg5)) }}</span>
              <span v-else class="metric-value metric-muted">—</span>
            </div>
            <div class="metric">
              <el-tooltip content="这一轮有多少题带块级标注；只标注几题时块级指标没有统计意义" placement="top">
                <span class="metric-label">标注题数</span>
              </el-tooltip>
              <span v-if="detail.run.labeledCases !== null && detail.run.labeledCases !== undefined" class="metric-value">{{ detail.run.labeledCases }}<span class="metric-unit">/{{ detail.run.caseCount }}</span></span>
              <span v-else class="metric-value metric-muted">—</span>
            </div>
            <div class="metric">
              <el-tooltip content="必需证据已召回、且第一条片段落在可接受集内（V145）。真 CAS 要逐条陈述判有没有支撑，这里只是可自动化的代理口径。" placement="top">
                <span class="metric-label">CAS（代理）</span>
              </el-tooltip>
              <span class="metric-value" :class="metricClass('citation', Number(detail.run.casProxy))">{{ pct(Number(detail.run.casProxy)) }}</span>
            </div>
            <div class="metric">
              <el-tooltip content="只看返回的第一名在不在可接受集内；比旧口径「5 条里出现过一条越界」有分辨力" placement="top">
                <span class="metric-label">首位越界</span>
              </el-tooltip>
              <span class="metric-value" :class="metricClass('unsupported', Number(detail.run.top1Unsupported))">{{ pct(Number(detail.run.top1Unsupported)) }}</span>
            </div>
            <div v-if="isLegacyRun" class="metric">
              <el-tooltip content="旧口径：与「检索精确率」同分子分母，新批次已停算，只在历史批次出现" placement="top">
                <span class="metric-label">引用准确率（旧）</span>
              </el-tooltip>
              <span class="metric-value metric-muted">{{ pct(Number(detail.run.citationAcc)) }}</span>
            </div>
            <div v-if="isLegacyRun" class="metric">
              <el-tooltip content="旧口径「5 条里出现过一条越界」，topK=5 且单篇最多 2 条时恒为 100%，只留作历史对照" placement="top">
                <span class="metric-label">含越界片段（旧）</span>
              </el-tooltip>
              <span class="metric-value metric-muted">{{ pct(Number(detail.run.unsupported)) }}</span>
            </div>
          </div>
        </section>

        <section class="layer">
          <div class="layer-title">
            答案层
            <span class="layer-sub">只回答问题模式 · 需要逐题真调作答 + 判定模型</span>
          </div>
          <div v-if="detail.run.answerMode === 1" class="detail-metrics">
            <div class="metric">
              <el-tooltip content="问的是库外内容、模型却照答的题占比；分母是负样本题，越低越好" placement="top">
                <span class="metric-label">越界应答</span>
              </el-tooltip>
              <span v-if="detail.run.overAnswerRate !== null && detail.run.overAnswerRate !== undefined" class="metric-value" :class="metricClass('lowerRate', Number(detail.run.overAnswerRate))">{{ pct(Number(detail.run.overAnswerRate)) }}</span>
              <span v-else class="metric-value metric-muted">—</span>
            </div>
            <div class="metric">
              <el-tooltip content="库里有答案、模型却答「未收录」的题占比；分母是「有证据可答的题」，越低越好" placement="top">
                <span class="metric-label">过度拒答</span>
              </el-tooltip>
              <span v-if="detail.run.overRefusalRate !== null && detail.run.overRefusalRate !== undefined" class="metric-value" :class="metricClass('lowerRate', Number(detail.run.overRefusalRate))">{{ pct(Number(detail.run.overRefusalRate)) }}</span>
              <span v-else class="metric-value metric-muted">—</span>
            </div>
            <div class="metric">
              <el-tooltip content="判定模型裁定答案被证据支撑的题数（有据 + 部分支撑）" placement="top">
                <span class="metric-label">有据</span>
              </el-tooltip>
              <span class="metric-value metric-good">{{ (verdictCounts.SUPPORTED || 0) + (verdictCounts.PARTIAL || 0) }}</span>
            </div>
            <div class="metric">
              <el-tooltip content="库里有证据但模型答错（无据作答）/ 或该答却拒答" placement="top">
                <span class="metric-label">答错 · 该答未答</span>
              </el-tooltip>
              <span class="metric-value metric-bad">{{ (verdictCounts.FABRICATED || 0) + (verdictCounts.REFUSED_WRONG || 0) }}</span>
            </div>
          </div>
          <div v-else class="layer-empty">
            本轮是<b>检索模式</b>：没有调用作答与判定模型，所以答案层指标不存在（不是「测得差」）。要算越界应答/过度拒答，把上方的「模式」切到回答模式再跑一轮。
          </div>
        </section>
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
        <el-table-column label="块命中" width="96">
          <template #default="{ row }">
            <el-tag v-if="row.chunkHit === 1" type="success" size="small">命中</el-tag>
            <el-tag v-else-if="row.chunkHit === 0" type="danger" size="small">漏召</el-tag>
            <span v-else class="metric-muted" title="这道题没有块级标注，块级指标不计入">未标注</span>
          </template>
        </el-table-column>
        <el-table-column label="标注" width="86">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click.stop="openSheet(row.caseCode)">
              {{ row.chunkLabels ? '改标注' : '去标注' }}
            </el-button>
          </template>
        </el-table-column>
        <!-- 判定列只在回答模式出现：检索模式下它整列都是「—」，白占两列宽度还把表撑出横向滚动 -->
        <el-table-column v-if="detail.run.answerMode === 1" label="判定" width="110">
          <template #default="{ row }">
            <el-tag v-if="row.verdict === 'SUPPORTED'" type="success" size="small">有据</el-tag>
            <el-tag v-else-if="row.verdict === 'PARTIAL'" type="warning" size="small">部分支撑</el-tag>
            <el-tag v-else-if="row.verdict === 'REFUSED_WRONG'" type="danger" size="small">该答未答</el-tag>
            <el-tag v-else-if="row.verdict === 'FABRICATED'" type="danger" size="small">无据作答</el-tag>
            <span v-else class="metric-muted">—</span>
          </template>
        </el-table-column>
        <el-table-column v-if="detail.run.answerMode === 1" label="判定理由 / 答案" min-width="260">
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

    <!--
      块级标注工作台。
      为什么用抽屉而不是新页面：标注时要反复对照「这道题的期望要点 / 白名单 / 召回结果」，
      离开列表就丢了上下文。抽屉里一次只看一道题，保存即整题替换。
    -->
    <el-drawer v-model="sheetOpen" size="760px" :close-on-click-modal="false" destroy-on-close>
      <template #header>
        <div class="sheet-head">
          <span class="sheet-title">块级标注</span>
          <code v-if="sheet" class="sheet-code">{{ sheet.caseCode }}</code>
        </div>
      </template>
      <div v-loading="sheetLoading" class="sheet-body">
        <template v-if="sheet">
          <div class="sheet-question">{{ sheet.question }}</div>
          <div class="sheet-meta">
            <span v-if="sheet.audience">受众 {{ sheet.audience }}</span>
            <span v-if="sheet.requiredDocs?.length">必需文档 {{ sheet.requiredDocs.join('、') }}</span>
            <span v-if="sheet.acceptableDocs?.length">可接受 {{ sheet.acceptableDocs.join('、') }}</span>
            <span class="sheet-version">标注版本 v{{ sheet.labelVersion }}</span>
          </div>
          <div v-if="sheet.expectedPoints" class="sheet-points">
            <div class="sheet-points-label">期望要点</div>
            <div class="sheet-points-text">{{ sheet.expectedPoints }}</div>
          </div>
          <el-alert
            v-if="!sheet.acceptableDocs?.length"
            type="warning"
            :closable="false"
            show-icon
            title="这道题没有白名单文档，可能是负样本（应拒答）。负样本的块级标注不会计入块级指标。"
            class="sheet-alert"
          />
          <el-alert
            v-else
            type="info"
            :closable="false"
            show-icon
            title="给「缺了就算漏召」的块标必需；同主题但可替代的块标可替代。同一块再点一次同一档位即取消标注。"
            class="sheet-alert"
          />
          <div v-if="!sheet.candidates?.length" class="metric-muted">
            这道题的可接受文档里没有可用块（文档没切片成功？）。
          </div>
          <div v-for="candidate in sheet.candidates" :key="candidate.chunkId" class="cand" :class="{ 'cand-retrieved': candidate.retrieved }">
            <div class="cand-top">
              <div class="cand-meta">
                <el-tag size="small" :type="candidate.retrieved ? 'success' : 'info'" effect="plain">
                  {{ candidate.retrieved ? '本轮召回' : '未召回' }}
                </el-tag>
                <span class="cand-doc">{{ candidate.docCode }} · #{{ candidate.chunkIndex }}</span>
                <span v-if="candidate.headingPath" class="cand-path">{{ candidate.headingPath }}</span>
              </div>
              <div class="cand-actions">
                <el-button
                  size="small"
                  :type="sheetDraft[candidate.chunkId]?.grade === 2 ? 'danger' : 'default'"
                  @click="setGrade(candidate.chunkId, 2)"
                >必需</el-button>
                <el-button
                  size="small"
                  :type="sheetDraft[candidate.chunkId]?.grade === 1 ? 'warning' : 'default'"
                  @click="setGrade(candidate.chunkId, 1)"
                >可替代</el-button>
                <span class="cand-grade">{{ gradeText(sheetDraft[candidate.chunkId]?.grade ?? candidate.grade) }}</span>
              </div>
            </div>
            <div class="cand-preview">{{ candidate.preview }}</div>
            <el-input
              v-if="sheetDraft[candidate.chunkId]"
              :model-value="sheetDraft[candidate.chunkId].note"
              size="small"
              maxlength="120"
              placeholder="备注（可选）：为什么这块是必需的"
              class="cand-note"
              @update:model-value="(value: string) => setNote(candidate.chunkId, value)"
            />
          </div>
        </template>
      </div>
      <template #footer>
        <div class="sheet-footer">
          <span class="metric-muted">已选 {{ Object.keys(sheetDraft).length }} 块</span>
          <div>
            <el-button @click="sheetOpen = false">取消</el-button>
            <el-button type="primary" :loading="savingLabels" @click="saveSheet">保存标注</el-button>
          </div>
        </div>
      </template>
    </el-drawer>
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
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 14px 24px;
}
/*
 * 检索层 / 答案层并排：检索层指标多（10 项）给 2 份宽，答案层 4 项给 1 份。
 * 窄屏（<1200px）退化成上下两块——挤在一行会让标签换行、数字对不齐。
 */
.layer-grid {
  display: grid;
  grid-template-columns: minmax(0, 2.1fr) minmax(0, 1fr);
  gap: 12px 24px;
  margin-top: 14px;
}
.layer {
  min-width: 0;
  padding: 12px 16px 14px;
  background: #fbfcfd;
  border: 1px solid #eef0f3;
  border-radius: 10px;
}
.layer-title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 13px;
  font-weight: 600;
  color: #1f2329;
}
.layer-sub {
  font-size: 12px;
  font-weight: 400;
  color: #8a9099;
}
/* 检索模式下的答案层占位：不是「测出来是 0」，要说清楚是没跑 */
.layer-empty {
  font-size: 12px;
  line-height: 1.7;
  color: #8a9099;
}
@media (max-width: 1200px) {
  .layer-grid {
    grid-template-columns: minmax(0, 1fr);
  }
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
/* 「标注题数 12/43」里的分母：小一号，避免和分子抢读 */
.metric-unit {
  font-size: 11px;
  color: #8a9099;
  margin-left: 1px;
}
.stale-tag {
  margin-left: 6px;
}
.sheet-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sheet-title {
  font-size: 15px;
  font-weight: 600;
}
.sheet-code {
  padding: 1px 6px;
  font-size: 12px;
  color: #4b5563;
  background: #f4f5f7;
  border-radius: 4px;
}
.sheet-body {
  padding: 0 4px 8px;
}
.sheet-question {
  font-size: 14px;
  line-height: 1.6;
  color: #1f2329;
}
.sheet-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 8px;
  font-size: 12px;
  color: #6b7280;
}
.sheet-version {
  color: #8a9099;
}
.sheet-points {
  margin-top: 10px;
  padding: 10px 12px;
  background: #f8fafc;
  border-radius: 6px;
}
.sheet-points-label {
  font-size: 12px;
  color: #8a9099;
}
.sheet-points-text {
  margin-top: 4px;
  font-size: 13px;
  line-height: 1.7;
  color: #374151;
}
.sheet-alert {
  margin-top: 12px;
}
.cand {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}
/* 本轮召回过的块给一点底色：标注时最先要判断的就是「召回来的这块到底对不对」 */
.cand-retrieved {
  border-color: #cfe3d4;
  background: #f7fbf8;
}
.cand-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cand-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  color: #6b7280;
}
.cand-doc {
  font-weight: 600;
  color: #374151;
}
.cand-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cand-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.cand-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.cand-grade {
  min-width: 42px;
  font-size: 12px;
  color: #8a9099;
  text-align: right;
}
.cand-preview {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.7;
  color: #4b5563;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.cand-note {
  margin-top: 8px;
}
.sheet-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

/* 覆盖矩阵：回答「题库够不够」，与「这一轮跑得多好」分开放，避免看起来像一组指标。 */
.coverage-card { margin-bottom: 16px; }
.coverage-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.coverage-title { margin: 0; font-size: 16px; font-weight: 700; color: var(--el-text-color-primary); }
.coverage-sub { margin: 4px 0 0; font-size: 12px; color: var(--el-text-color-secondary); }
.coverage-actions { display: flex; align-items: center; gap: 8px; }
.gap-list { margin: 10px 0 0; padding-left: 18px; font-size: 12px; line-height: 1.9; color: var(--el-color-warning); }
.coverage-tables { display: grid; grid-template-columns: 1.35fr 1fr; gap: 14px; margin-top: 12px; }
.cov-side { display: flex; flex-direction: column; gap: 10px; }
.cov-block { border: 1px solid var(--el-border-color-lighter); border-radius: 8px; padding: 10px 12px; }
.cov-block-title { margin-bottom: 6px; font-size: 12px; font-weight: 600; color: var(--el-text-color-regular); }
.cov-row { display: flex; justify-content: space-between; font-size: 12px; line-height: 1.9; color: var(--el-text-color-secondary); }
.cov-key { color: var(--el-text-color-regular); }
.cov-empty { font-size: 12px; color: var(--el-text-color-placeholder); }
</style>
