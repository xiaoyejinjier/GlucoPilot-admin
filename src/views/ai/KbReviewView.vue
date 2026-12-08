<template>
  <div class="page-wrap">
    <div class="head">
      <h2 class="page-title">知识库审阅</h2>
      <p class="text-muted description">
        只列出「待审阅」且<b>不是你自己提交</b>的版本，按提交时间先后排。通过即发布并投递索引任务；
        驳回必须写原因（至少 4 个字），版本会退回草稿、可继续修。
      </p>
    </div>

    <div class="kt-card">
      <div class="toolbar">
        <el-button :icon="Refresh" :loading="loading" @click="load">刷新</el-button>
        <span class="text-muted tip">共 {{ total }} 条待审</span>
      </div>

      <el-table v-loading="loading" :data="rows" class="review-table" empty-text="没有待审的文档">
        <el-table-column prop="docCode" label="编码" width="150" />
        <el-table-column prop="title" label="标题" min-width="220" show-overflow-tooltip />
        <el-table-column label="风险" width="80">
          <template #default="{ row }">
            <el-tag :type="riskTagType(row.riskLevel)" size="small">{{ row.riskLevel || '-' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="docVersion" label="版本" width="70" />
        <!-- 切片数在发布后由索引管道回写；待审阶段一律 0，直接显示 0 会让人误以为切不出块 -->
        <el-table-column label="切片" width="80">
          <template #default="{ row }">
            <span v-if="row.chunkCount">{{ row.chunkCount }}</span>
            <span v-else class="text-muted" title="发布后由索引管道切块">发布后</span>
          </template>
        </el-table-column>
        <el-table-column label="提交人" width="110">
          <template #default="{ row }">{{ row.submittedByName || row.submittedBy || '-' }}</template>
        </el-table-column>
        <el-table-column label="提交时间" width="160">
          <template #default="{ row }">{{ formatTime(row.submittedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="230" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDoc(row)">看块</el-button>
            <el-button link type="success" :loading="acting === keyOf(row)" @click="approve(row)">通过</el-button>
            <el-button link type="warning" :loading="acting === keyOf(row)" @click="reject(row)">驳回</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        v-if="total > pageSize"
        class="pager"
        layout="prev, pager, next"
        :current-page="pageNum"
        :page-size="pageSize"
        :total="total"
        @current-change="onPageChange"
      />
    </div>

    <!-- 审阅人只看不改：解析块与切片都在这个抽屉里看，不再跳到知识库管理页
         （医生角色进不了 /ai/kb，跳过去会被路由守卫弹回工作台，2026-12-08 用户报告） -->
    <el-drawer v-model="viewerOpen" size="62%" :title="viewerTitle" destroy-on-close>
      <div v-loading="viewerLoading" class="viewer">
        <div class="viewer-meta text-muted">
          <span>{{ viewerRow?.docCode || '-' }}</span>
          <span>v{{ viewerRow?.docVersion ?? '-' }}</span>
          <span>风险 {{ viewerRow?.riskLevel || '-' }}</span>
          <span v-if="viewerStats">{{ viewerStats }}</span>
        </div>

        <el-tabs v-model="viewerTab" class="viewer-tabs">
          <!-- 审阅的第一判据是"这篇内容对不对、能不能给用户看"，所以默认给连续排版的全文档；
               解析块表只用来定位（第几块、什么类型），切片只用来判断检索单元切得好不好 -->
          <el-tab-pane label="全文" name="full">
            <div class="doc-toolbar">
              <el-button size="small" :icon="DocumentCopy" :disabled="!viewerBlocks.length" @click="copyFullText">
                复制全文
              </el-button>
              <span class="text-muted">{{ viewerBlocks.length }} 块 · {{ viewerChars }} 字</span>
            </div>
            <div v-if="viewerBlocks.length" class="doc-body">
              <template v-for="block in viewerBlocks" :key="block.index">
                <h3 v-if="block.type === 'HEADING' && block.level === 1" class="doc-h1">{{ block.text }}</h3>
                <h4 v-else-if="block.type === 'HEADING' && block.level === 2" class="doc-h2">{{ block.text }}</h4>
                <h5 v-else-if="block.type === 'HEADING'" class="doc-h3">{{ block.text }}</h5>
                <pre v-else-if="block.type === 'TABLE'" class="doc-pre">{{ block.text }}</pre>
                <pre v-else-if="block.type === 'CODE'" class="doc-pre doc-code">{{ block.text }}</pre>
                <div v-else-if="block.type === 'IMAGE_REF'" class="doc-image">
                  图片{{ block.pageNum ? `（第 ${block.pageNum} 页）` : '' }}：{{ block.text }}
                </div>
                <div v-else-if="block.type === 'PAGE_BREAK'" class="doc-page">
                  —— 第 {{ block.pageNum ?? '-' }} 页 ——
                </div>
                <p v-else class="doc-p">{{ block.text }}</p>
              </template>
            </div>
            <el-empty v-else description="这个版本没有解析产物" />
          </el-tab-pane>

          <el-tab-pane label="解析块" name="blocks">
            <el-table v-if="viewerBlocks.length" :data="viewerBlocks" size="small" max-height="620">
              <el-table-column prop="index" label="#" width="52" />
              <el-table-column prop="type" label="类型" width="96" />
              <el-table-column label="层级" width="64">
                <template #default="{ row }">{{ row.level ?? '-' }}</template>
              </el-table-column>
              <el-table-column label="页" width="52">
                <template #default="{ row }">{{ row.pageNum ?? '-' }}</template>
              </el-table-column>
              <el-table-column prop="charCount" label="字数" width="68" />
              <el-table-column label="内容" min-width="420">
                <template #default="{ row }">
                  <div class="block-text">{{ row.text }}</div>
                </template>
              </el-table-column>
            </el-table>
            <el-empty v-else description="这个版本没有解析产物" />
            <p v-if="viewerBlockTotal > viewerBlocks.length" class="text-muted more">
              只显示前 {{ viewerBlocks.length }} 块，共 {{ viewerBlockTotal }} 块
            </p>
          </el-tab-pane>

          <el-tab-pane label="切片" name="chunks">
            <div v-if="viewerChunks.length" class="viewer-meta text-muted">
              共 {{ viewerChunkTotal }} 块，合计约 {{ viewerChunkTokens }} token
            </div>
            <el-table v-if="viewerChunks.length" :data="viewerChunks" size="small" max-height="600">
              <el-table-column prop="chunkIndex" label="#" width="52" />
              <el-table-column prop="strategy" label="策略" width="90" />
              <el-table-column prop="charCount" label="字数" width="64" />
              <el-table-column prop="tokenEstimate" label="token" width="70" />
              <el-table-column prop="headingPath" label="所属小节" min-width="180" show-overflow-tooltip />
              <el-table-column label="正文" min-width="360">
                <template #default="{ row }">
                  <div class="block-text">{{ row.passage }}</div>
                </template>
              </el-table-column>
            </el-table>
            <el-empty v-else description="还没有切片——发布后由索引管道切" />
          </el-tab-pane>
        </el-tabs>

        <p v-if="viewerWarning" class="viewer-warning">{{ viewerWarning }}</p>
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { DocumentCopy, Refresh } from '@element-plus/icons-vue'
import { kbDocApi } from '@/api'
import type { KbBlockView, KbChunkView, KbPendingReviewRow } from '@/types'

const loading = ref(false)
const acting = ref('')
const rows = ref<KbPendingReviewRow[]>([])
const total = ref(0)
const pageNum = ref(1)
const pageSize = 20

const viewerOpen = ref(false)
const viewerLoading = ref(false)
const viewerTab = ref<'full' | 'blocks' | 'chunks'>('full')
const viewerRow = ref<KbPendingReviewRow | null>(null)
const viewerBlocks = ref<KbBlockView[]>([])
const viewerBlockTotal = ref(0)
const viewerChunks = ref<KbChunkView[]>([])
const viewerChunkTotal = ref(0)
const viewerChunkTokens = ref(0)
const viewerWarning = ref('')
const viewerStats = ref('')

const viewerTitle = computed(() =>
  viewerRow.value ? `看块：${viewerRow.value.title} v${viewerRow.value.docVersion}` : '看块'
)

/** 「全文」页签用：把块按类型拼成可读的连续文本（复制出去贴到审阅意见里也不丢结构）。 */
const fullText = computed(() =>
  viewerBlocks.value
    .map((b) => {
      if (b.type === 'PAGE_BREAK') return ''
      if (b.type === 'IMAGE_REF') return `[图片] ${b.text}`
      return b.text
    })
    .filter((s) => s && s.trim())
    .join('\n\n')
)

/** 全文字数：用块自带的 charCount 求和，避免把表格补白也算进去。 */
const viewerChars = computed(() => viewerBlocks.value.reduce((sum, b) => sum + (b.charCount || 0), 0))

async function copyFullText() {
  const text = fullText.value
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success('全文已复制')
  } catch {
    // 非安全上下文（http + 非 localhost）没有 clipboard 权限，退化成让用户自己选中
    ElMessage.warning('当前环境不允许写剪贴板，请手动选中正文复制')
  }
}

const keyOf = (row: KbPendingReviewRow) => `${row.docId}-${row.docVersion}`

const riskTagType = (risk?: string) => (risk === 'L3' ? 'danger' : risk === 'L2' ? 'warning' : 'success')

const formatTime = (value?: string | null) => {
  if (!value) return '-'
  // 后端给的是 "2026-12-02T21:10:38"，直接换空格比 new Date() 更稳（时区不受浏览器影响）
  return value.replace('T', ' ').slice(0, 19)
}

async function load() {
  loading.value = true
  try {
    const data = await kbDocApi.pendingReviews({ pageNum: pageNum.value, pageSize })
    rows.value = data.records as KbPendingReviewRow[]
    total.value = data.total
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '待审队列加载失败')
    rows.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}

function onPageChange(page: number) {
  pageNum.value = page
  load()
}

/**
 * 打开「看块」抽屉：一次拉解析块与切片两个视图。
 *
 * <p>为什么不用深链跳 /ai/kb：那个页面属于知识库管理（`ai:kb:view` 但带上传/改块/发布按钮），
 * 医生角色不在它的白名单里，跳过去会被路由守卫弹回工作台。审阅人要的是"看清楚这一版到底是什么样"，
 * 只读抽屉刚好够，也不需要额外授权。</p>
 */
async function openDoc(row: KbPendingReviewRow) {
  viewerRow.value = row
  viewerOpen.value = true
  viewerTab.value = 'full'
  viewerLoading.value = true
  viewerBlocks.value = []
  viewerChunks.value = []
  viewerWarning.value = ''
  viewerStats.value = ''
  try {
    const [parse, chunks] = await Promise.all([
      kbDocApi.preview(row.docId, row.docVersion, { limit: 200 }),
      kbDocApi.chunkPreview(row.docId, row.docVersion, 200).catch(() => null)
    ])
    viewerBlocks.value = parse.blocks
    viewerBlockTotal.value = parse.total
    viewerWarning.value = parse.warnings.map((w) => w.message).join('；')
    const stats = parse.stats
    viewerStats.value = stats ? `${stats.blocks} 块 / ${stats.chars} 字 / ${stats.headings} 个标题` : ''
    if (chunks) {
      viewerChunks.value = chunks.chunks
      viewerChunkTotal.value = chunks.total
      viewerChunkTokens.value = chunks.totalTokens
      if (!viewerWarning.value && chunks.warning) viewerWarning.value = chunks.warning
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '解析产物加载失败')
  } finally {
    viewerLoading.value = false
  }
}

async function approve(row: KbPendingReviewRow) {
  try {
    await ElMessageBox.confirm(
      `确认通过「${row.title}」v${row.docVersion}？通过后立即发布并进入检索面。`,
      '通过审阅',
      { type: 'warning', confirmButtonText: '通过并发布' }
    )
  } catch {
    return
  }
  acting.value = keyOf(row)
  try {
    await kbDocApi.review(row.docId, row.docVersion, { approve: true })
    ElMessage.success('已发布，索引任务已投递')
    await load()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '审阅失败')
  } finally {
    acting.value = ''
  }
}

async function reject(row: KbPendingReviewRow) {
  let note = ''
  try {
    const result = await ElMessageBox.prompt(
      `驳回「${row.title}」v${row.docVersion}，请写明需要修改什么（至少 4 个字）`,
      '驳回',
      {
        type: 'warning',
        inputType: 'textarea',
        inputPlaceholder: '例如：禁忌症章节缺少肾功能不全的剂量调整',
        inputValidator: (value: string) => (value && value.trim().length >= 4) || '原因至少 4 个字'
      }
    )
    note = result.value
  } catch {
    return
  }
  acting.value = keyOf(row)
  try {
    await kbDocApi.review(row.docId, row.docVersion, { approve: false, note: note.trim() })
    ElMessage.success('已驳回，版本已退回草稿')
    await load()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '驳回失败')
  } finally {
    acting.value = ''
  }
}

onMounted(load)
</script>

<style scoped>
.head {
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

.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.tip {
  font-size: 12px;
}

.pager {
  margin-top: 12px;
  justify-content: flex-end;
}
.viewer-meta {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 12px;
  margin-bottom: 8px;
}
.viewer-tabs :deep(.el-tabs__content) {
  padding-top: 4px;
}
/* 块/切片正文要保留原换行与缩进，否则表格与代码块会糊成一行 */
.block-text {
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
  line-height: 1.65;
  color: #333;
}
.more {
  margin-top: 8px;
  font-size: 12px;
}
.viewer-warning {
  margin-top: 12px;
  font-size: 12px;
  color: #b88230;
}

/* ---- 「全文」页签：按块类型排版成一份可读的文档 ---- */
.doc-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}
.doc-body {
  border: 1px solid var(--kt-border, #eef0f3);
  border-radius: 8px;
  padding: 20px 24px;
  max-height: 620px;
  overflow: auto;
  background: #fff;
}
.doc-h1 {
  font-size: 19px;
  font-weight: 600;
  margin: 22px 0 10px;
  color: #1f2329;
}
.doc-h1:first-child {
  margin-top: 0;
}
.doc-h2 {
  font-size: 16px;
  font-weight: 600;
  margin: 18px 0 8px;
  color: #1f2329;
}
.doc-h3 {
  font-size: 14px;
  font-weight: 600;
  margin: 14px 0 6px;
  color: #333;
}
.doc-p {
  font-size: 13.5px;
  line-height: 1.85;
  margin: 0 0 10px;
  color: #333;
  white-space: pre-wrap;
  word-break: break-word;
}
.doc-pre {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.7;
  background: #f7f8fa;
  border-radius: 6px;
  padding: 10px 12px;
  margin: 0 0 12px;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
.doc-code {
  background: #f6f8fa;
  border-left: 3px solid #d0d7de;
}
.doc-image {
  font-size: 12.5px;
  color: #8a9099;
  border: 1px dashed #d9dde3;
  border-radius: 6px;
  padding: 10px 12px;
  margin: 0 0 12px;
}
.doc-page {
  font-size: 12px;
  color: #b3b9c1;
  text-align: center;
  margin: 18px 0;
  letter-spacing: 1px;
}
</style>