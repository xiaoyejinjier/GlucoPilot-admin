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
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import { kbDocApi } from '@/api'
import type { KbPendingReviewRow } from '@/types'

const router = useRouter()
const loading = ref(false)
const acting = ref('')
const rows = ref<KbPendingReviewRow[]>([])
const total = ref(0)
const pageNum = ref(1)
const pageSize = 20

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

function openDoc(row: KbPendingReviewRow) {
  // 深链：文档页读到 docId 就自动打开抽屉，医生不必再在列表里找一遍
  router.push({ path: '/ai/kb', query: { docId: String(row.docId), docVersion: String(row.docVersion) } })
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
</style>
