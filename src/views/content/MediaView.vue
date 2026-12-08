<template>
  <div class="page-wrap media-page">
    <div class="media-heading">
      <div>
        <h2 class="page-title">媒体素材</h2>
        <p>管理资讯配图（JPG/PNG，≤5MB）与资讯视频（MP4，≤100MB）。存储走后端 local / MinIO / OSS。</p>
      </div>
      <div class="heading-actions">
        <el-button :loading="loading" @click="reload">刷新</el-button>
        <el-button type="primary" :icon="Upload" :loading="uploading" @click="startUpload">上传素材</el-button>
      </div>
    </div>

    <div class="kt-card media-table-card">
      <div class="media-filters">
        <div class="filter-field">
          <span class="filter-label">用途</span>
          <el-select v-model="query.purpose" placeholder="全部用途" @change="search">
            <el-option v-for="item in purposeOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </div>
        <div class="filter-field filter-keyword">
          <span class="filter-label">关键词</span>
          <el-input
            v-model="query.keyword"
            placeholder="搜索 ID / 名称 / 上传人"
            maxlength="64"
            clearable
            @keyup.enter="search"
            @clear="search"
          />
        </div>
        <div class="filter-actions">
          <el-button type="primary" @click="search">搜索</el-button>
          <el-button @click="resetFilters">重置</el-button>
        </div>
      </div>

      <div v-if="uploading" class="upload-progress-row">
        <el-progress :percentage="uploadPercent" :stroke-width="6" />
        <span class="text-muted tip">{{ tip }}</span>
      </div>
      <el-alert v-else-if="tip" :title="tip" type="info" :closable="false" show-icon class="media-tip" />
      <el-alert v-if="error" :title="error" type="error" :closable="false" class="table-error" />

      <div class="filter-result">
        <span>用途：<strong>{{ appliedPurposeLabel }}</strong><template v-if="applied.keyword"> · 关键词：<strong>{{ applied.keyword }}</strong></template></span>
        <span>共 <strong>{{ page.total }}</strong> 条</span>
      </div>

      <el-table v-loading="loading" :data="pageRows" empty-text="暂无素材" row-key="id">
        <el-table-column label="预览" width="110">
          <template #default="{ row }">
            <button type="button" class="thumb-btn" @click="openPreview(row)">
              <video v-if="isVideo(row)" :src="row.url" class="thumb" muted />
              <img v-else :src="row.url" class="thumb" alt="" />
            </button>
          </template>
        </el-table-column>
        <el-table-column prop="name" label="名称" min-width="160" />
        <el-table-column label="用途" width="120">
          <template #default="{ row }">
            <el-tag :type="row.bizType === 'news-video' ? 'warning' : 'primary'" effect="plain">
              {{ purposeLabel(row.bizType) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="尺寸" width="110">
          <template #default="{ row }">{{ dimensionText(row) }}</template>
        </el-table-column>
        <el-table-column label="大小" width="100">
          <template #default="{ row }">{{ humanSize(row.size) }}</template>
        </el-table-column>
        <el-table-column prop="mime" label="MIME" width="120" />
        <el-table-column prop="uploader" label="上传人" width="120" />
        <el-table-column prop="createdAt" label="上传时间" width="170" />
        <el-table-column label="操作" width="210" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openPreview(row)">预览</el-button>
            <el-button link type="primary" @click="copyUrl(row)">复制链接</el-button>
            <el-button link type="danger" :disabled="removingId === row.id" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <TablePagination
        :page-num="page.pageNum"
        :page-size="page.pageSize"
        :total="page.total"
        :summary="pageSummary"
        :disabled="loading"
        :page-sizes="[10, 20, 50]"
        @page-change="onPageChange"
        @size-change="onSizeChange"
      />
    </div>

    <el-dialog v-model="uploadOpen" title="上传素材" width="420px" :close-on-click-modal="!uploading">
      <el-form label-position="top">
        <el-form-item label="用途">
          <el-select v-model="uploadPurpose" style="width: 100%" :disabled="uploading">
            <el-option label="资讯配图" value="news" />
            <el-option label="资讯视频" value="news-video" />
          </el-select>
        </el-form-item>
        <p class="upload-hint">{{ uploadHint }}</p>
      </el-form>
      <template #footer>
        <el-button :disabled="uploading" @click="uploadOpen = false">取消</el-button>
        <el-upload
          :show-file-list="false"
          :http-request="doUpload"
          :accept="uploadPurpose === 'news-video' ? 'video/mp4' : 'image/jpeg,image/png'"
          :disabled="uploading"
        >
          <el-button type="primary" :loading="uploading">选择文件</el-button>
        </el-upload>
      </template>
    </el-dialog>

    <el-dialog v-model="previewOpen" :title="preview?.name || '预览'" width="720px" destroy-on-close @closed="preview = null">
      <div v-if="preview" class="preview-body">
        <video v-if="isVideo(preview)" :src="preview.url" class="preview-media" controls />
        <img v-else :src="preview.url" class="preview-media" alt="" />
        <p class="preview-meta">
          {{ purposeLabel(preview.bizType) }} · {{ preview.mime }} · {{ humanSize(preview.size) }}
          <template v-if="dimensionText(preview) !== '—'"> · {{ dimensionText(preview) }}</template>
        </p>
      </div>
    </el-dialog>

    <input ref="hiddenFile" class="hidden-file" type="file" :accept="directAccept" @change="onHiddenFile" />
  </div>
</template>

<script setup lang="ts">
/**
 * 内容媒体素材页：对接 /admin/v1/cms-media；用途仅资讯配图 / 资讯视频。
 */
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Upload } from '@element-plus/icons-vue'
import TablePagination from '@/components/TablePagination.vue'
import { cmsMediaApi, type CmsUploadPurpose } from '@/api/cms-media'
import { adminConfig } from '@/config'
import { filterMediaRows, paginateRows, type CmsListPurpose } from '@/utils/cms-media-list'
import { humanSize } from '@/utils/format'
import { getAccessToken } from '@/utils/request'
import type { MediaFile } from '@/types'

const purposeOptions = [
  { value: 'all' as const, label: '全部用途' },
  { value: 'news' as const, label: '资讯配图' },
  { value: 'news-video' as const, label: '资讯视频' }
]

const query = reactive({ purpose: 'all' as CmsListPurpose, keyword: '' })
const applied = reactive({ purpose: 'all' as CmsListPurpose, keyword: '' })
const allRows = ref<MediaFile[]>([])
const loading = ref(false)
const error = ref('')
const uploading = ref(false)
const uploadPercent = ref(0)
const removingId = ref<number | null>(null)
const pageNum = ref(1)
const pageSize = ref(10)

const uploadOpen = ref(false)
const uploadPurpose = ref<CmsUploadPurpose>('news')
const previewOpen = ref(false)
const preview = ref<MediaFile | null>(null)
const hiddenFile = ref<HTMLInputElement | null>(null)

let alive = true
let run = 0

const tip = computed(() => {
  if (adminConfig.useMock) return '演示模式未接通对象存储，请关闭 Mock 后使用真实上传'
  if (uploading.value) {
    return uploadPurpose.value === 'news-video'
      ? '正在上传资讯视频…'
      : '正在上传资讯配图…'
  }
  return ''
})

const uploadHint = computed(() =>
  uploadPurpose.value === 'news-video'
    ? '请选择 MP4，最大 100MB；稳定地址 /api/v1/cms/videos/{id}'
    : '请选择 JPG/PNG，最大 5MB；稳定地址 /api/v1/cms/images/{id}'
)

const directAccept = computed(() =>
  uploadPurpose.value === 'news-video' ? 'video/mp4' : 'image/jpeg,image/png'
)

const filteredRows = computed(() =>
  filterMediaRows(allRows.value, { purpose: applied.purpose, keyword: applied.keyword })
)

const page = computed(() => paginateRows(filteredRows.value, pageNum.value, pageSize.value))
const pageRows = computed(() => page.value.records)
const pageSummary = computed(() => {
  const { pageNum: num, pageSize: size, total } = page.value
  if (!total) return '共 0 条'
  const start = (num - 1) * size + 1
  const end = Math.min(num * size, total)
  return `第 ${start}-${end} 条 / 共 ${total} 条`
})

const appliedPurposeLabel = computed(() => {
  if (applied.purpose === 'news-video') return '资讯视频'
  if (applied.purpose === 'news') return '资讯配图'
  return '全部用途'
})

function purposeLabel(bizType: string) {
  if (bizType === 'news-video') return '资讯视频'
  if (bizType === 'news') return '资讯配图'
  return bizType
}

function isVideo(row: MediaFile) {
  return row.mime === 'video/mp4' || row.bizType === 'news-video'
}

function dimensionText(row: MediaFile) {
  if (row.widthPx && row.heightPx) return `${row.widthPx}×${row.heightPx}`
  return '—'
}

function current(token: string) {
  return alive && getAccessToken() === token
}

async function load() {
  const id = ++run
  const token = getAccessToken()
  loading.value = true
  error.value = ''
  try {
    const purpose = applied.purpose === 'all' ? 'all' : applied.purpose
    const list = await cmsMediaApi.list(purpose)
    if (!current(token) || id !== run) return
    allRows.value = list
    const paged = paginateRows(
      filterMediaRows(list, { purpose: applied.purpose, keyword: applied.keyword }),
      pageNum.value,
      pageSize.value
    )
    if (paged.pageNum !== pageNum.value) pageNum.value = paged.pageNum
  } catch (e) {
    if (current(token) && id === run) {
      error.value = e instanceof Error ? e.message : '加载素材失败'
      allRows.value = []
    }
  } finally {
    if (current(token) && id === run) loading.value = false
  }
}

function search() {
  applied.purpose = query.purpose
  applied.keyword = query.keyword.trim()
  pageNum.value = 1
  void load()
}

function resetFilters() {
  query.purpose = 'all'
  query.keyword = ''
  search()
}

function reload() {
  applied.purpose = query.purpose
  applied.keyword = query.keyword.trim()
  pageNum.value = 1
  void load()
}

function onPageChange(num: number) {
  pageNum.value = num
}

function onSizeChange(size: number) {
  pageSize.value = size
  pageNum.value = 1
}

function startUpload() {
  if (adminConfig.useMock) {
    ElMessage.warning('演示模式未接通对象存储，请关闭 Mock 后使用')
    return
  }
  if (applied.purpose === 'news' || applied.purpose === 'news-video') {
    uploadPurpose.value = applied.purpose
    hiddenFile.value?.click()
    return
  }
  uploadPurpose.value = 'news'
  uploadOpen.value = true
}

function onHiddenFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  void runUpload(file, uploadPurpose.value)
}

async function doUpload(options: { file: File; onSuccess: (body: unknown) => void; onError: (e: Error) => void }) {
  try {
    const uploaded = await runUpload(options.file, uploadPurpose.value)
    options.onSuccess(uploaded)
  } catch (e) {
    options.onError(e as Error)
  }
}

async function runUpload(file: File, purpose: CmsUploadPurpose) {
  const token = getAccessToken()
  uploading.value = true
  uploadPercent.value = 0
  try {
    const uploaded = await cmsMediaApi.upload(file, purpose, (percent) => {
      uploadPercent.value = percent
    })
    if (!current(token)) return uploaded
    ElMessage.success('上传成功')
    uploadOpen.value = false
    pageNum.value = 1
    await load()
    return uploaded
  } catch (e) {
    if (current(token)) ElMessage.error(e instanceof Error ? e.message : '上传失败')
    throw e
  } finally {
    if (current(token)) {
      uploading.value = false
      uploadPercent.value = 0
    }
  }
}

function openPreview(row: MediaFile) {
  preview.value = row
  previewOpen.value = true
}

async function copyUrl(row: MediaFile) {
  const text = row.fileUrl || row.url
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success('已复制链接')
  } catch {
    ElMessage.error('复制失败，请手动选择地址')
  }
}

async function remove(row: MediaFile) {
  const token = getAccessToken()
  try {
    await ElMessageBox.confirm(
      `删除「${row.name}」为软删除，仅本人上传的素材可删。若资讯仍引用该图/视频，前台将无法访问。确定删除吗？`,
      '删除素材',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  if (!current(token)) return
  removingId.value = row.id
  try {
    await cmsMediaApi.remove(row.id)
    if (!current(token)) return
    ElMessage.success('已删除')
    await load()
  } catch (e) {
    if (current(token)) ElMessage.error(e instanceof Error ? e.message : '删除失败')
  } finally {
    if (current(token)) removingId.value = null
  }
}

onBeforeUnmount(() => {
  alive = false
  run++
})
void load()
</script>

<style scoped>
.media-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 20px;
  margin-bottom: 20px;
}
.media-heading p {
  margin: 8px 0 0;
  color: var(--kt-text-secondary, #7c8798);
  line-height: 1.7;
}
.page-title {
  margin: 0;
  font-size: 18px;
  color: var(--kt-ink);
}
.heading-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  flex-shrink: 0;
}
.media-table-card {
  padding: 22px;
}
.media-filters {
  display: grid;
  grid-template-columns: 180px minmax(200px, 1fr) auto;
  align-items: end;
  gap: 16px;
  margin-bottom: 18px;
}
.filter-label {
  display: block;
  font-size: 12px;
  font-weight: 500;
  color: var(--kt-muted);
  margin-bottom: 8px;
}
.filter-field :deep(.el-select),
.filter-field :deep(.el-input) {
  width: 100%;
}
.filter-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.filter-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.media-tip,
.table-error,
.upload-progress-row {
  margin-bottom: 16px;
}
.filter-result {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 14px 0 18px;
  border-top: 1px solid var(--kt-line);
  color: var(--kt-muted);
  font-size: 12px;
}
.filter-result strong {
  color: var(--kt-ink);
  font-weight: 600;
}
.upload-progress-row {
  display: flex;
  align-items: center;
  gap: 14px;
}
.upload-progress-row :deep(.el-progress) {
  flex: 1;
  max-width: 280px;
}
.tip {
  font-size: 12px;
}
.thumb-btn {
  border: 0;
  padding: 0;
  background: none;
  cursor: pointer;
}
.thumb {
  width: 72px;
  height: 44px;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid var(--kt-line);
  background: #fff;
  display: block;
}
.upload-hint {
  margin: 0;
  color: var(--kt-muted);
  font-size: 12px;
  line-height: 1.6;
}
.preview-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
}
.preview-media {
  max-width: 100%;
  max-height: 60vh;
  border-radius: 8px;
  border: 1px solid var(--kt-line);
  background: #000;
}
.preview-meta {
  margin: 0;
  color: var(--kt-muted);
  font-size: 12px;
}
.hidden-file {
  display: none;
}
@media (max-width: 760px) {
  .media-heading {
    align-items: flex-start;
    flex-direction: column;
  }
  .media-table-card {
    padding: 14px;
  }
  .media-filters {
    grid-template-columns: 1fr;
  }
  .filter-actions {
    justify-content: flex-start;
  }
}
</style>
