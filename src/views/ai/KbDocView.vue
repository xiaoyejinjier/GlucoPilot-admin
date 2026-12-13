<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { DocumentCopy } from '@element-plus/icons-vue'
import { kbDocApi } from '@/api'
import { putFileWithProgress } from '@/api/cms-media'
import type { UploadError } from '@/api/cms-media'
import type {
  KbAudience,
  KbBlockOp,
  KbBlockView,
  KbChunkPreview,
  KbDocRow,
  KbDocVersionRow,
  KbIndexTaskRow,
  KbParsePreview
} from '@/types'

/**
 * 知识库管理（最小闭环）：建文档 → 传原文 → 解析预览 → 块级修订 → 切片预览 → 提交 → 医生通过 → 发布入库。
 *
 * 页面刻意只有两处"写"：上传原文（产生新版本）与块级修订（改这一版的结构与文字）。
 * 没有"整篇保存"——正文的每一次改动都要留下 reason，审计才读得懂谁把哪句改成了什么。
 */

const route = useRoute()

const CATEGORY_TEXT: Record<string, string> = { MEDICAL: '医学知识', PRODUCT: '产品说明书' }
const RISK_TEXT: Record<string, string> = { L1: 'L1 低', L2: 'L2 中', L3: 'L3 高' }
const AUDIENCE_TEXT: Record<string, string> = { USER: '给用户', DOCTOR: '给医生', BOTH: '两者' }
const AUDIENCE_TAG: Record<string, string> = { USER: 'primary', DOCTOR: 'warning', BOTH: 'success' }
const AUDIENCE_HINT: Record<string, string> = {
  USER: '只进用户对话检索（默认）',
  DOCTOR: '只进医生侧检索：原文含证据等级与研究方法，直接给患者看会被误读',
  BOTH: '两侧都能检索到'
}
const STATE_TEXT: Record<string, string> = {
  DRAFT: '草稿',
  IN_REVIEW: '待审阅',
  PUBLISHED: '已发布',
  ARCHIVED: '已下架'
}
const STATE_TAG: Record<string, string> = {
  DRAFT: 'info',
  IN_REVIEW: 'warning',
  PUBLISHED: 'success',
  ARCHIVED: 'danger'
}
const BLOCK_TEXT: Record<string, string> = {
  HEADING: '标题',
  PARAGRAPH: '正文',
  TABLE: '表格',
  CODE: '代码',
  IMAGE: '图片',
  PAGE_BREAK: '分页'
}

const loading = ref(false)
const rows = ref<KbDocRow[]>([])
const total = ref(0)
const query = reactive({ category: '', riskLevel: '', reviewState: '', audience: '', keyword: '', pageNum: 1, pageSize: 20 })

const drawerOpen = ref(false)
const detail = ref<{ doc: KbDocRow; remark: string | null; versions: KbDocVersionRow[] } | null>(null)
const activeVersion = ref<number | null>(null)
const workTab = ref<'full' | 'parse' | 'chunk' | 'index'>('full')

const preview = ref<KbParsePreview | null>(null)
const previewLoading = ref(false)
const chunks = ref<KbChunkPreview | null>(null)
const chunkLoading = ref(false)

// 「全文」页签：管理端打开一篇文档，先看到的是这篇内容本身，而不是一张块表。
// 后端单次预览上限 200 块（PREVIEW_MAX_LIMIT），长文要按 offset 翻页拼全。
const FULL_PAGE_SIZE = 200
const FULL_MAX_PAGES = 10
const fullBlocks = ref<KbBlockView[]>([])
const fullLoading = ref(false)
const fullComplete = ref(true)

const uploading = ref(false)

// 上传的四段状态：上传（0~100%）→ 校验（服务端算 sha256 去重）→ 解析（生成块）→ 完成
const uploadStage = ref<UploadStage>('idle')
const uploadPercent = ref(0)
const uploadError = ref<{ text: string; hint: string; retryable: boolean } | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const createVisible = ref(false)
const createForm = reactive({ docCode: '', category: 'MEDICAL', title: '', riskLevel: 'L1', audience: 'USER' as KbAudience, priority: 10, remark: '' })

const editVisible = ref(false)
const editForm = reactive({ blockIndex: -1, text: '', level: 0, splitAt: 0, reason: '', confirmLargeChange: false })
const editOp = ref<'' | 'UPDATE_TEXT' | 'UPDATE_LEVEL' | 'MERGE_NEXT' | 'DELETE_BLOCK' | 'SPLIT_BLOCK'>('')

const currentVersion = computed(() =>
  detail.value?.versions.find((item) => item.docVersion === activeVersion.value) || null
)

const canEdit = computed(() =>
  !!currentVersion.value && (currentVersion.value.reviewState === 'DRAFT' || currentVersion.value.reviewState === 'IN_REVIEW')
)

const canSubmit = computed(() => !!currentVersion.value && currentVersion.value.reviewState === 'DRAFT' && currentVersion.value.parsed)

// 只有「所有版本都还是草稿」的文档能删：一旦有版本进过审阅，删掉就等于抹掉审阅痕迹
const canDeleteDraft = computed(() => {
  const versions = detail.value?.versions || []
  return versions.length > 0 && versions.every((item) => item.reviewState === 'DRAFT')
})

async function loadList() {
  loading.value = true
  try {
    const page = await kbDocApi.list({ ...query })
    rows.value = page.records
    total.value = page.total
  } catch (error) {
    ElMessage.error(`加载失败：${(error as Error).message}`)
  } finally {
    loading.value = false
  }
}

function resetQuery() {
  query.category = ''
  query.riskLevel = ''
  query.reviewState = ''
  query.keyword = ''
  query.pageNum = 1
  loadList()
}

async function openDoc(row: KbDocRow) {
  drawerOpen.value = true
  await reloadDetail(row.id)
}

async function reloadDetail(docId = detail.value?.doc.id) {
  if (!docId) return
  try {
    detail.value = await kbDocApi.detail(docId)
    const versions = detail.value.versions
    if (!versions.some((item) => item.docVersion === activeVersion.value)) {
      activeVersion.value = versions.length ? versions[0].docVersion : null
    }
    await Promise.all([loadPreview(), loadFullText()])
  } catch (error) {
    ElMessage.error(`读取详情失败：${(error as Error).message}`)
  }
}

async function loadPreview() {
  const docId = detail.value?.doc.id
  if (!docId || !activeVersion.value) {
    preview.value = null
    chunks.value = null
    return
  }
  previewLoading.value = true
  try {
    preview.value = await kbDocApi.preview(docId, activeVersion.value, { limit: 200 })
  } catch (error) {
    preview.value = null
    // 未解析的版本没有块序列，这不是错误
    if ((error as Error).message && !String((error as Error).message).includes('未解析')) {
      ElMessage.warning(`解析预览不可用：${(error as Error).message}`)
    }
  } finally {
    previewLoading.value = false
  }
}

/**
 * 拉「全文」页签的数据。
 *
 * <p>为什么翻页：`PREVIEW_MAX_LIMIT=200`，一份 300 块的说明书只取第一页就会"少一半"，
 * 而这恰恰是用户反馈「想看见完整正文」时最容易被忽略的情况。这里按 offset 一直取到 total，
 * 上限 10 页（2000 块）——再长的文档说明本身已经不适合一次性渲染，页面会提示"只显示前 N 块"。</p>
 */
async function loadFullText() {
  const docId = detail.value?.doc.id
  if (!docId || !activeVersion.value) {
    fullBlocks.value = []
    fullComplete.value = true
    return
  }
  fullLoading.value = true
  try {
    const collected: KbBlockView[] = []
    let total = 0
    for (let page = 0; page < FULL_MAX_PAGES; page++) {
      const chunk = await kbDocApi.preview(docId, activeVersion.value, {
        offset: collected.length,
        limit: FULL_PAGE_SIZE
      })
      total = chunk.total
      collected.push(...chunk.blocks)
      if (!chunk.hasMore || collected.length >= total || !chunk.blocks.length) break
    }
    fullBlocks.value = collected
    fullComplete.value = collected.length >= total
  } catch (error) {
    fullBlocks.value = []
    fullComplete.value = true
    // 未解析的版本没有块序列，这不是错误
    if ((error as Error).message && !String((error as Error).message).includes('未解析')) {
      ElMessage.warning(`完整正文加载失败：${(error as Error).message}`)
    }
  } finally {
    fullLoading.value = false
  }
}

/** 切换版本：解析预览、切片、全文三个视图都要跟着换，否则会出现"正文是 v1、切块是 v2"。 */
async function onVersionChange() {
  await Promise.all([loadPreview(), loadFullText()])
  if (workTab.value === 'chunk') await loadChunks()
  if (workTab.value === 'index') await loadIndexTasks()
}

/** 「全文」页签用：把块拼成可读的连续文本（复制出去贴到审阅意见里也不丢结构）。 */
const fullText = computed(() =>
  fullBlocks.value
    .map((b) => {
      if (b.type === 'PAGE_BREAK') return ''
      if (b.type === 'IMAGE_REF') return `[图片] ${b.text}`
      return b.text
    })
    .filter((s) => s && s.trim())
    .join('\n\n')
)

/** 全文字数：用块自带的 charCount 求和，避免把表格补白也算进去。 */
const fullChars = computed(() => fullBlocks.value.reduce((sum, b) => sum + (b.charCount || 0), 0))

async function copyFullText() {
  const text = fullText.value
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success('全文已复制')
  } catch {
    // 非安全上下文（http + 非 localhost）没有剪贴板权限，退化成让用户自己选中
    ElMessage.warning('当前环境不允许写剪贴板，请手动选中正文复制')
  }
}

async function runParse() {
  const docId = detail.value?.doc.id
  if (!docId || !activeVersion.value) return
  previewLoading.value = true
  try {
    preview.value = await kbDocApi.parse(docId, activeVersion.value)
    ElMessage.success(`解析完成：${preview.value.stats?.blocks ?? 0} 块 / ${preview.value.stats?.chars ?? 0} 字`)
    await reloadDetail()
  } catch (error) {
    ElMessage.error(`解析失败：${(error as Error).message}`)
  } finally {
    previewLoading.value = false
  }
}

async function loadChunks() {
  const docId = detail.value?.doc.id
  if (!docId || !activeVersion.value) return
  chunkLoading.value = true
  try {
    chunks.value = await kbDocApi.chunkPreview(docId, activeVersion.value, 30)
  } catch (error) {
    chunks.value = null
    ElMessage.warning(`切片预览不可用：${(error as Error).message}`)
  } finally {
    chunkLoading.value = false
  }
}

function onTabChange(name: string | number) {
  if (name === 'full' && !fullBlocks.value.length) loadFullText()
  if (name === 'chunk') loadChunks()
  if (name === 'index') loadIndexTasks()
}

// ------------------------------------------------------------------ 索引任务（T1）

const indexTasks = ref<KbIndexTaskRow[]>([])
const indexLoading = ref(false)
const reindexing = ref(false)

const canReindex = computed(
  () => !!activeVersion.value && currentVersion.value?.reviewState === 'PUBLISHED',
)

const INDEX_STATUS_LABEL: Record<string, string> = {
  PENDING: '排队中',
  RUNNING: '进行中',
  SUCCESS: '成功',
  FAILED: '失败',
  CANCELLED: '已取消',
}

function statusLabel(status: string) {
  return INDEX_STATUS_LABEL[status] ?? status
}

function statusTagType(status: string) {
  switch (status) {
    case 'SUCCESS':
      return 'success'
    case 'FAILED':
      return 'danger'
    case 'RUNNING':
      return 'primary'
    case 'CANCELLED':
      return 'info'
    default:
      return 'warning'
  }
}

async function loadIndexTasks() {
  const docId = detail.value?.doc.id
  if (!docId) return
  indexLoading.value = true
  try {
    indexTasks.value = await kbDocApi.indexTasks(docId, 20)
  } catch (error) {
    indexTasks.value = []
    ElMessage.warning(`索引任务不可用：${(error as Error).message}`)
  } finally {
    indexLoading.value = false
  }
}

async function reindex() {
  const docId = detail.value?.doc.id
  const version = activeVersion.value
  if (!docId || !version) return
  reindexing.value = true
  try {
    const taskId = await kbDocApi.reindex(docId, version)
    ElMessage.success(`已排入索引队列（任务 #${taskId}），稍后刷新查看结果`)
    // 立即刷新一次拿到 PENDING 行，让运营看到"确实排上了"
    await loadIndexTasks()
  } catch (error) {
    ElMessage.error(`重建索引失败：${(error as Error).message}`)
  } finally {
    reindexing.value = false
  }
}

function startEdit(block: KbBlockView, op: NonNullable<typeof editOp.value>) {
  editOp.value = op
  editForm.blockIndex = block.index
  editForm.text = block.text
  editForm.level = block.level ?? 0
  editForm.splitAt = Math.max(1, Math.floor(block.charCount / 2))
  editForm.reason = ''
  editForm.confirmLargeChange = false
  editVisible.value = true
}

async function submitEdit() {
  const docId = detail.value?.doc.id
  if (!docId || !activeVersion.value || !preview.value || !editOp.value) return
  if (editForm.reason.trim().length < 4) {
    ElMessage.warning('修订理由至少 4 个字——半年后回看时，这是唯一能解释"为什么改"的东西')
    return
  }
  const op: KbBlockOp = { op: editOp.value, index: editForm.blockIndex }
  if (editOp.value === 'UPDATE_TEXT') op.text = editForm.text
  if (editOp.value === 'UPDATE_LEVEL') op.level = editForm.level
  if (editOp.value === 'SPLIT_BLOCK') op.splitAt = editForm.splitAt

  try {
    const result = await kbDocApi.editBlocks(docId, activeVersion.value, {
      baseRevision: preview.value.revision,
      ops: [op],
      reason: editForm.reason.trim(),
      confirmLargeChange: editForm.confirmLargeChange
    })
    editVisible.value = false
    if (result.autoDemoted) ElMessage.warning('版本已进入待审阅状态，本次修改把它打回了草稿')
    if (result.warning) ElMessage.warning(result.warning)
    else ElMessage.success(`已保存，修订号 → ${result.revision}`)
    await reloadDetail()
  } catch (error) {
    ElMessage.error(`修订失败：${(error as Error).message}`)
  }
}

type UploadStage = 'idle' | 'uploading' | 'verifying' | 'parsing' | 'done'

const UPLOAD_STAGE_LABEL: Record<UploadStage, string> = {
  idle: '',
  uploading: '正在上传文件',
  verifying: '正在校验文件（服务端计算 sha256 去重）',
  parsing: '正在解析，生成块结构',
  done: '已完成'
}

const UPLOAD_TIMEOUT_MS = 120_000

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return '未知'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * 把直传失败翻译成「哪一步、为什么、怎么办」。
 *
 * <p>服务端已经区分了三种失败（410 凭证失效 / 422 字节数不符 / 500 存储故障），这里再加两类前端侧成因
 * （网络中断、登录失效）。区分它们的意义：410 与网络中断重试就行，422 必须让用户重新选文件，
 * 401/403 重试多少次都不会成功。</p>
 */
function explainUploadFailure(error: unknown): { text: string; hint: string; retryable: boolean } {
  const failure = error as UploadError
  let body: { message?: string; declared?: number; actual?: number } = {}
  try {
    body = failure.body ? JSON.parse(failure.body) : {}
  } catch {
    body = {}
  }
  if (failure.status === 410) {
    return { text: '上传凭证已过期', hint: '正在自动重新申请凭证重传；如果仍然失败，请刷新页面后再试', retryable: true }
  }
  if (failure.status === 422) {
    const detail =
      body.declared && body.actual
        ? `（声明 ${formatBytes(body.declared)}，实际 ${formatBytes(body.actual)}）`
        : ''
    return {
      text: `文件大小与凭证不一致${detail}`,
      hint: '文件在选中之后可能被改动过，请重新选择文件再上传',
      retryable: true
    }
  }
  if (failure.status === 500) {
    return { text: body.message || '存储写入失败', hint: '这是存储侧的临时故障，稍后重试通常就能成功', retryable: true }
  }
  if (failure.status === 401 || failure.status === 403) {
    return { text: '登录状态已失效', hint: '请重新登录后再上传（重试不会成功）', retryable: false }
  }
  if (!failure.status) {
    return {
      text: failure.message || '上传中断',
      hint: '单次直传无法续传，网络闪断就是整份重传；换个网络或稍后再试',
      retryable: true
    }
  }
  return { text: body.message || failure.message || '上传失败', hint: '可重试；反复失败请把浏览器控制台报错发给开发', retryable: true }
}

async function uploadVersion(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  const docId = detail.value?.doc.id
  if (!file || !docId) return
  uploading.value = true
  uploadError.value = null
  uploadPercent.value = 0
  uploadStage.value = 'uploading'
  try {
    // 凭证是一次性的（服务端 remove 后校验），410 时重新取一张即可，不必让用户手动重来
    for (let attempt = 0; ; attempt += 1) {
      const credential = await kbDocApi.uploadCredential(docId, file.name, file.size)
      try {
        await putFileWithProgress(credential.uploadUrl, file, UPLOAD_TIMEOUT_MS, (percent) => {
          uploadPercent.value = percent
        })
        uploadStage.value = 'verifying'
        const version = await kbDocApi.createVersion(docId, {
          storageKey: credential.storageKey,
          fileName: file.name
        })
        uploadStage.value = 'parsing'
        await kbDocApi.parse(docId, version.docVersion)
        uploadStage.value = 'done'
        ElMessage.success(`已建版本 v${version.docVersion}，解析完成`)
        activeVersion.value = version.docVersion
        await reloadDetail(docId)
        workTab.value = 'parse'
        await loadPreview()
        return
      } catch (error) {
        const status = (error as UploadError).status
        const credentialGone = status === 410 || status === 400
        if (attempt === 0 && credentialGone) {
          uploadStage.value = 'uploading'
          uploadPercent.value = 0
          continue
        }
        throw error
      }
    }
  } catch (error) {
    uploadStage.value = 'idle'
    uploadError.value = explainUploadFailure(error)
    ElMessage.error(`上传失败：${uploadError.value.text}`)
  } finally {
    uploading.value = false
    input.value = ''
  }
}

/** 列表行上的删除：只有草稿文档才有这个按钮，服务端还会二次校验（有 IN_REVIEW/PUBLISHED 版本回 409）。 */
async function deleteRow(row: KbDocRow) {
  try {
    await ElMessageBox.confirm(
      `删除文档「${row.title}」？编码会释放，可以重新使用；删掉后无法恢复。`,
      '删除草稿',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  try {
    await kbDocApi.deleteDraft(row.id)
    ElMessage.success('已删除')
    await loadList()
  } catch (error) {
    ElMessage.error((error as Error).message || '删除失败')
  }
}
async function deleteDraft() {
  const doc = detail.value?.doc
  if (!doc) return
  try {
    await ElMessageBox.confirm(
      `删除文档「${doc.title}」？只有还没有提交审阅的内容可以删除；删除后编码会释放，可以重新使用。`,
      '删除草稿',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  try {
    await kbDocApi.deleteDraft(doc.id)
    ElMessage.success('已删除')
    drawerOpen.value = false
    await loadList()
  } catch (error) {
    // 服务端在有 IN_REVIEW / PUBLISHED 版本时回 409，这里直接把它的话术透出去
    ElMessage.error((error as Error).message || '删除失败')
  }
}


async function submitReview(approve: boolean) {
  const docId = detail.value?.doc.id
  if (!docId || !activeVersion.value) return
  let note = ''
  if (!approve) {
    try {
      const result = await ElMessageBox.prompt('驳回必须说明原因（≥4 字），运营会看到这句话', '驳回', {
        inputPlaceholder: '例如：禁忌症一节缺少妊娠期说明',
        inputValidator: (value: string) => (value && value.trim().length >= 4 ? true : '至少 4 个字')
      })
      note = result.value.trim()
    } catch {
      return
    }
  }
  try {
    const version = await kbDocApi.review(docId, activeVersion.value, { approve, note })
    ElMessage.success(approve ? '已发布，索引任务已投递' : `已驳回：${version.rejectNote || ''}`)
    await reloadDetail(docId)
    await loadList()
  } catch (error) {
    ElMessage.error(`审阅失败：${(error as Error).message}`)
  }
}

async function submitForReview() {
  const docId = detail.value?.doc.id
  if (!docId || !activeVersion.value) return
  try {
    await kbDocApi.submit(docId, activeVersion.value)
    ElMessage.success('已提交，等待医生审阅')
    await reloadDetail(docId)
    await loadList()
  } catch (error) {
    ElMessage.error(`提交失败：${(error as Error).message}`)
  }
}

const audienceVisible = ref(false)
const audienceForm = reactive({ audience: 'USER' as KbAudience, reason: '' })

function openAudience() {
  if (!detail.value) return
  audienceForm.audience = detail.value.doc.audience
  audienceForm.reason = ''
  audienceVisible.value = true
}

async function changeAudience() {
  const docId = detail.value?.doc.id
  if (!docId) return
  if (audienceForm.reason.trim().length < 4) {
    ElMessage.warning('请写清改受众的理由（≥4 字），这句话会进审计')
    return
  }
  if (audienceForm.audience === detail.value?.doc.audience) {
    audienceVisible.value = false
    return
  }
  try {
    await kbDocApi.changeAudience(docId, { audience: audienceForm.audience, reason: audienceForm.reason.trim() })
    audienceVisible.value = false
    // 受众不进向量库，过滤发生在检索回源的 SQL 上，所以改完立刻生效、不用重新索引
    ElMessage.success('已改受众，检索面立即生效（不需要重新索引）')
    await reloadDetail(docId)
    await loadList()
  } catch (error) {
    ElMessage.error(`改受众失败：${(error as Error).message}`)
  }
}
async function archiveVersion() {
  const docId = detail.value?.doc.id
  if (!docId || !activeVersion.value) return
  try {
    await ElMessageBox.confirm(
      '下架是整篇下线：这篇文档所有已发布的版本会一起失效，向量也会被清理，不会回滚到旧版本。确认？',
      '下架',
      { type: 'warning' }
    )
  } catch {
    return
  }
  try {
    await kbDocApi.archive(docId, activeVersion.value)
    ElMessage.success('已下架')
    await reloadDetail(docId)
    await loadList()
  } catch (error) {
    ElMessage.error(`下架失败：${(error as Error).message}`)
  }
}

async function createDoc() {
  if (!createForm.docCode.trim() || !createForm.title.trim()) {
    ElMessage.warning('编码与标题都必填')
    return
  }
  try {
    const docId = await kbDocApi.create({
      docCode: createForm.docCode.trim(),
      category: createForm.category,
      title: createForm.title.trim(),
      riskLevel: createForm.riskLevel,
      audience: createForm.audience,
      priority: createForm.priority,
      remark: createForm.remark || undefined
    })
    createVisible.value = false
    createForm.docCode = ''
    createForm.title = ''
    createForm.audience = 'USER'
    createForm.remark = ''
    await loadList()
    ElMessage.success('已建文档，接着上传原文')
    drawerOpen.value = true
    activeVersion.value = null
    await reloadDetail(docId)
  } catch (error) {
    ElMessage.error(`新建失败：${(error as Error).message}`)
  }
}

function pickFile() {
  fileInput.value?.click()
}

function onPageChange(page: number) {
  query.pageNum = page
  loadList()
}

onMounted(async () => {
  await loadList()
  // 深链：审阅队列点「看块」会带 ?docId=&docVersion= 过来，直接打开那一版
  const queryDocId = Number(route.query.docId)
  if (!queryDocId) return
  const queryVersion = Number(route.query.docVersion)
  drawerOpen.value = true
  activeVersion.value = queryVersion > 0 ? queryVersion : null
  await reloadDetail(queryDocId)
})
</script>

<template>
  <div class="page-wrap kb-page admin-page">
    <div class="head admin-page-header">
      <h2 class="page-title admin-page-title">AI 知识库</h2>
      <p class="text-muted description admin-page-description">
        知识库内容只有「发布」之后才会进入检索：上传原文 → 解析预览 → 块级修订 → 提交 → 医生通过 → 发布入库（落索引任务）。
        正文只能一块一块改，每次都要写理由——审计读的就是这句话。
      </p>
    </div>

    <el-card class="kt-card" shadow="never">
      <div class="toolbar admin-toolbar">
        <el-select v-model="query.category" placeholder="全部类目" clearable style="width: 140px">
          <el-option label="医学知识" value="MEDICAL" />
          <el-option label="产品说明书" value="PRODUCT" />
        </el-select>
        <el-select v-model="query.riskLevel" placeholder="全部风险" clearable style="width: 120px">
          <el-option label="L1 低" value="L1" />
          <el-option label="L2 中" value="L2" />
          <el-option label="L3 高" value="L3" />
        </el-select>
        <el-select v-model="query.reviewState" placeholder="全部状态" clearable style="width: 130px">
          <el-option label="草稿" value="DRAFT" />
          <el-option label="待审阅" value="IN_REVIEW" />
          <el-option label="已发布" value="PUBLISHED" />
          <el-option label="已下架" value="ARCHIVED" />
        </el-select>
        <el-select v-model="query.audience" placeholder="全部受众" clearable style="width: 130px">
          <el-option label="给用户" value="USER" />
          <el-option label="给医生" value="DOCTOR" />
          <el-option label="两者" value="BOTH" />
        </el-select>
        <el-input v-model="query.keyword" placeholder="搜索编码或标题" clearable style="width: 220px" @keyup.enter="loadList" />
        <el-button type="primary" @click="loadList">搜索</el-button>
        <el-button @click="resetQuery">重置</el-button>
        <span class="spacer" />
        <el-button type="primary" plain @click="createVisible = true">新建文档</el-button>
      </div>

      <el-table :data="rows" v-loading="loading" stripe size="small" empty-text="还没有知识库文档">
        <el-table-column prop="id" label="ID" width="60" />
        <el-table-column prop="docCode" label="编码" min-width="140" show-overflow-tooltip />
        <el-table-column prop="title" label="标题" min-width="220" show-overflow-tooltip />
        <el-table-column label="类目" width="110">
          <template #default="{ row }">{{ CATEGORY_TEXT[row.category] || row.category }}</template>
        </el-table-column>
        <el-table-column label="风险" width="80">
          <template #default="{ row }">{{ RISK_TEXT[row.riskLevel] || row.riskLevel }}</template>
        </el-table-column>
        <el-table-column label="受众" width="90">
          <template #default="{ row }">
            <el-tag :type="AUDIENCE_TAG[row.audience] || 'info'" size="small">
              {{ AUDIENCE_TEXT[row.audience] || row.audience }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="最新状态" width="100">
          <template #default="{ row }">
            <el-tag v-if="row.latestState" :type="STATE_TAG[row.latestState] || 'info'" size="small">
              {{ STATE_TEXT[row.latestState] || row.latestState }}
            </el-tag>
            <span v-else class="text-muted">未建版本</span>
          </template>
        </el-table-column>
        <el-table-column prop="latestVersion" label="版本" width="70" />
        <el-table-column prop="chunkCount" label="切片" width="70" />
        <el-table-column prop="updatedAt" label="更新时间" width="170" />
        <el-table-column label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDoc(row)">打开</el-button>
            <el-button v-if="row.latestReviewState === 'DRAFT'" link type="danger" @click="deleteRow(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        class="pager"
        layout="total, prev, pager, next"
        :total="total"
        :page-size="query.pageSize"
        :current-page="query.pageNum"
        @current-change="onPageChange"
      />
    </el-card>

    <el-drawer v-model="drawerOpen" size="62%" title="知识库文档">
      <template v-if="detail">
        <div class="doc-head">
          <div class="doc-title">{{ detail.doc.title }}</div>
          <div class="doc-meta text-muted">
            {{ detail.doc.docCode }} · {{ CATEGORY_TEXT[detail.doc.category] || detail.doc.category }} ·
            {{ RISK_TEXT[detail.doc.riskLevel] || detail.doc.riskLevel }}
          </div>
          <div class="doc-audience">
            <el-tag :type="AUDIENCE_TAG[detail.doc.audience] || 'info'" size="small">
              {{ AUDIENCE_TEXT[detail.doc.audience] || detail.doc.audience }}
            </el-tag>
            <span class="text-muted">{{ AUDIENCE_HINT[detail.doc.audience] }}</span>
            <el-button link type="primary" @click="openAudience">改受众</el-button>
          </div>
          <div v-if="detail.remark" class="text-muted doc-remark">备注：{{ detail.remark }}</div>
        </div>

        <div class="version-bar">
          <el-select v-model="activeVersion" placeholder="选择版本" style="width: 220px" @change="onVersionChange">
            <el-option
              v-for="item in detail.versions"
              :key="item.docVersion"
              :value="item.docVersion"
              :label="`v${item.docVersion} · ${STATE_TEXT[item.reviewState] || item.reviewState}${item.edited ? ' · 已修订' : ''}`"
            />
          </el-select>
          <el-button :loading="uploading" @click="pickFile">上传新版本</el-button>
          <input ref="fileInput" type="file" class="hidden-file" @change="uploadVersion" />
          <el-button v-if="canSubmit" type="primary" plain @click="submitForReview">提交审阅</el-button>
          <el-button v-if="currentVersion?.reviewState === 'IN_REVIEW'" type="success" @click="submitReview(true)">通过并发布</el-button>
          <el-button v-if="currentVersion?.reviewState === 'IN_REVIEW'" type="warning" plain @click="submitReview(false)">驳回</el-button>
          <el-button v-if="currentVersion?.reviewState === 'PUBLISHED'" type="danger" plain @click="archiveVersion">下架</el-button>
          <el-button v-if="canEdit" type="primary" @click="runParse" :loading="previewLoading">重新解析</el-button>
          <el-button v-if="canDeleteDraft" type="danger" plain @click="deleteDraft">删除草稿</el-button>
        </div>

        <!-- 四段状态：单次 PUT ≤30MB（典型 1~5MB），进度条只跑 1~2 秒，所以要把「校验/解析」也显示出来，
             否则用户会以为卡住了。失败时把「哪一步、为什么、怎么办」写在按钮下方。 -->
        <div v-if="uploading || uploadError" class="upload-state">
          <el-progress
            v-if="uploading"
            :percentage="uploadPercent"
            :stroke-width="10"
            :status="uploadPercent === 100 ? 'success' : undefined"
          />
          <div v-if="uploading" class="upload-stage text-muted">
            <span>{{ UPLOAD_STAGE_LABEL[uploadStage] }}</span>
            <span v-if="uploadStage === 'uploading'">{{ uploadPercent }}%</span>
            <span v-else-if="uploadStage === 'verifying'">已传输完成，服务端正在核对字节数与内容指纹</span>
            <span v-else-if="uploadStage === 'parsing'">解析 30MB 以内的 PDF 通常 1~3 秒</span>
          </div>
          <el-alert
            v-if="uploadError && !uploading"
            type="error"
            :closable="false"
            :title="uploadError.text"
            :description="uploadError.hint"
          />
        </div>

        <el-alert
          v-if="currentVersion?.rejectNote"
          class="reject-note"
          type="warning"
          :closable="false"
          :title="`驳回原因：${currentVersion.rejectNote}`"
        />

        <el-tabs v-model="workTab" class="work-tabs" @tab-change="onTabChange">
          <!-- 默认页签是「全文」：打开一篇文档，第一眼要能读这篇内容本身。
               块表（解析预览）用来定位"第几块、什么类型"，切片用来判断检索单元切得好不好，
               所以它们排在后面。2026-12-13 用户反馈「打开文档看不见完整正文」。 -->
          <el-tab-pane name="full" label="全文">
            <div class="doc-toolbar">
              <el-button size="small" :icon="DocumentCopy" :disabled="!fullBlocks.length" @click="copyFullText">
                复制全文
              </el-button>
              <span class="text-muted">
                {{ fullBlocks.length }} 块 · {{ fullChars }} 字
                <template v-if="preview?.stats?.headings"> · {{ preview.stats.headings }} 个标题</template>
              </span>
              <span v-if="fullLoading" class="text-muted">正在加载…</span>
              <span v-if="!preview && !fullLoading" class="text-muted">这个版本还没有解析结果</span>
            </div>
            <div v-loading="fullLoading" class="doc-body">
              <template v-for="block in fullBlocks" :key="block.index">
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
              <el-empty v-if="!fullLoading && !fullBlocks.length" description="这个版本没有解析产物——先上传原文或点「重新解析」" />
            </div>
            <p v-if="!fullComplete" class="doc-truncated">
              这篇太长，只显示前 {{ fullBlocks.length }} 块——用「解析预览」按块翻看，或先把文档拆小一些。
            </p>
          </el-tab-pane>

          <el-tab-pane name="parse" label="解析预览">
            <div v-if="preview" class="parse-head">
              <span>修订号 <b>{{ preview.revision }}</b></span>
              <span>{{ preview.stats?.blocks ?? 0 }} 块 / {{ preview.stats?.chars ?? 0 }} 字</span>
              <span>{{ preview.stats?.headings ?? 0 }} 个标题</span>
              <span v-if="preview.stats?.needsOcr" class="warn">含扫描页 {{ preview.stats?.ocrPages ?? 0 }} 页，需要 OCR</span>
              <span v-if="preview.edited" class="warn">已人工修订</span>
            </div>
            <el-alert
              v-for="warn in preview?.warnings || []"
              :key="warn.code + warn.message"
              class="parse-warn"
              type="warning"
              :closable="false"
              :title="`${warn.code}：${warn.message}`"
            />

            <el-table v-if="preview" :data="preview.blocks" v-loading="previewLoading" size="small" row-key="index">
              <el-table-column prop="index" label="#" width="56" />
              <el-table-column label="类型" width="80">
                <template #default="{ row }">
                  <el-tag size="small" effect="plain">{{ BLOCK_TEXT[row.type] || row.type }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="层级" width="70">
                <template #default="{ row }">{{ row.level ?? '-' }}</template>
              </el-table-column>
              <el-table-column prop="pageNum" label="页" width="60" />
              <el-table-column prop="charCount" label="字数" width="70" />
              <el-table-column label="内容" min-width="360">
                <template #default="{ row }">
                  <span :class="{ 'edited-mark': row.edited }">{{ row.preview }}</span>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="200" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" :disabled="!canEdit" @click="startEdit(row, 'UPDATE_TEXT')">改正文</el-button>
                  <el-button link type="primary" :disabled="!canEdit" @click="startEdit(row, 'UPDATE_LEVEL')">改层级</el-button>
                  <el-dropdown trigger="click" :disabled="!canEdit">
                    <el-button link type="primary">更多</el-button>
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item @click="startEdit(row, 'SPLIT_BLOCK')">从此块拆分</el-dropdown-item>
                        <el-dropdown-item @click="startEdit(row, 'MERGE_NEXT')">与下一块合并</el-dropdown-item>
                        <el-dropdown-item @click="startEdit(row, 'DELETE_BLOCK')">删除此块</el-dropdown-item>
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </template>
              </el-table-column>
            </el-table>
            <el-empty v-else description="这个版本还没有解析结果——先点「重新解析」" />
          </el-tab-pane>

          <el-tab-pane name="chunk" label="切片预览">
            <div v-if="chunks" class="parse-head">
              <span>共 <b>{{ chunks.total }}</b> 块</span>
              <span>合计约 {{ chunks.totalTokens }} token</span>
              <span class="hint">点每行行首的箭头可以展开该切片的完整正文</span>
              <span v-if="chunks.warning" class="warn">{{ chunks.warning }}</span>
            </div>
            <el-table v-if="chunks" :data="chunks.chunks" v-loading="chunkLoading" size="small">
              <el-table-column type="expand">
                <template #default="{ row }">
                  <div class="chunk-passage">
                    <div class="chunk-passage-head">
                      第 {{ row.chunkIndex }} 块 · {{ row.strategy }} · {{ row.charCount }} 字 · 约 {{ row.tokenEstimate }} token
                    </div>
                    <pre class="chunk-passage-body">{{ row.passage || '（这一块没有正文）' }}</pre>
                  </div>
                </template>
              </el-table-column>
              <el-table-column prop="chunkIndex" label="#" width="56" />
              <el-table-column prop="strategy" label="策略" width="90" />
              <el-table-column prop="tokenEstimate" label="token" width="80" />
              <el-table-column prop="charCount" label="字数" width="80" />
              <el-table-column prop="headingPath" label="所属小节" min-width="200" show-overflow-tooltip />
              <el-table-column prop="preview" label="正文预览" min-width="380" show-overflow-tooltip />
            </el-table>
            <el-empty v-else description="切一下看看检索单元长什么样（点开这个页签会自动算）" />
          </el-tab-pane>

          <el-tab-pane name="index" label="索引">
            <div class="parse-head">
              <span>共 <b>{{ indexTasks.length }}</b> 条任务</span>
              <span v-if="!canReindex" class="muted">只有已发布的版本可以重建索引</span>
              <el-button v-if="canReindex" size="small" :loading="reindexing" @click="reindex">
                重新索引
              </el-button>
              <el-button size="small" text @click="loadIndexTasks">刷新</el-button>
            </div>
            <el-table :data="indexTasks" v-loading="indexLoading" size="small">
              <el-table-column prop="taskId" label="# " width="70" />
              <el-table-column label="类型" width="90">
                <template #default="{ row }">
                  <el-tag size="small" :type="row.taskType === 'REINDEX' ? 'warning' : 'info'">
                    {{ row.taskType === 'REINDEX' ? '手工重建' : '发布触发' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="docVersion" label="版本" width="70" />
              <el-table-column label="状态" width="100">
                <template #default="{ row }">
                  <el-tag size="small" :type="statusTagType(row.status)">{{ statusLabel(row.status) }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="尝试" width="80">
                <template #default="{ row }">{{ row.attempt }} / {{ row.maxAttempt }}</template>
              </el-table-column>
              <el-table-column label="错误" min-width="260">
                <template #default="{ row }">
                  <span v-if="row.errorCode" class="warn">{{ row.errorCode }}</span>
                  <span v-if="row.errorMsg" class="muted"> · {{ row.errorMsg }}</span>
                  <span v-if="!row.errorCode" class="muted">—</span>
                </template>
              </el-table-column>
              <el-table-column prop="createdAt" label="创建" width="170" />
              <el-table-column prop="finishedAt" label="结束" width="170" />
            </el-table>
            <div class="parse-tip">
              失败可重试；每次重试都新建一行，历史保留 30 天（成功/取消）以便回溯"上次为什么没进去"。
            </div>
          </el-tab-pane>
        </el-tabs>
      </template>
    </el-drawer>

    <el-dialog v-model="createVisible" title="新建知识库文档" width="520px">
      <el-form label-width="90px">
        <el-form-item label="文档编码" required>
          <el-input v-model="createForm.docCode" placeholder="如 DM-DRUG-001（发布后不建议改）" />
        </el-form-item>
        <el-form-item label="标题" required>
          <el-input v-model="createForm.title" placeholder="如 二甲双胍用药说明" />
        </el-form-item>
        <el-form-item label="类目">
          <el-select v-model="createForm.category" style="width: 100%">
            <el-option label="医学知识" value="MEDICAL" />
            <el-option label="产品说明书" value="PRODUCT" />
          </el-select>
        </el-form-item>
        <el-form-item label="风险级">
          <el-select v-model="createForm.riskLevel" style="width: 100%">
            <el-option label="L1 低（科普、说明）" value="L1" />
            <el-option label="L2 中（含指标解释）" value="L2" />
            <el-option label="L3 高（含剂量、禁忌）" value="L3" />
          </el-select>
        </el-form-item>
        <el-form-item label="受众">
          <el-select v-model="createForm.audience" style="width: 100%">
            <el-option label="给用户（只进用户对话检索）" value="USER" />
            <el-option label="给医生（只进医生侧检索）" value="DOCTOR" />
            <el-option label="两者" value="BOTH" />
          </el-select>
        </el-form-item>
        <el-form-item label="优先级">
          <el-input-number v-model="createForm.priority" :min="1" :max="99" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="createForm.remark" type="textarea" :rows="2" placeholder="来源、适用范围等（运营可见）" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" @click="createDoc">创建</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="audienceVisible" title="改受众" width="480px">
      <el-alert
        class="audience-tip"
        type="info"
        :closable="false"
        title="受众只决定「能不能被检索到」：不进向量库，改完立即生效，不需要重新索引。"
        description="改成「给医生」后，用户对话里立刻查不到这一篇（含已缓存的向量行，因为过滤在回源 SQL 上）。"
      />
      <el-form label-width="70px" class="audience-form">
        <el-form-item label="受众">
          <el-select v-model="audienceForm.audience" style="width: 100%">
            <el-option label="给用户（只进用户对话检索）" value="USER" />
            <el-option label="给医生（只进医生侧检索）" value="DOCTOR" />
            <el-option label="两者" value="BOTH" />
          </el-select>
        </el-form-item>
        <el-form-item label="理由" required>
          <el-input
            v-model="audienceForm.reason"
            type="textarea"
            :rows="2"
            placeholder="≥4 字，例如：原文含 A 级证据与研究方法，不宜直接给患者看"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="audienceVisible = false">取消</el-button>
        <el-button type="primary" @click="changeAudience">确认修改</el-button>
      </template>
    </el-dialog>
    <el-dialog v-model="editVisible" :title="`块级修订 · #${editForm.blockIndex}`" width="640px">
      <el-form label-width="90px">
        <el-form-item v-if="editOp === 'UPDATE_TEXT'" label="正文">
          <el-input v-model="editForm.text" type="textarea" :rows="6" />
        </el-form-item>
        <el-form-item v-if="editOp === 'UPDATE_LEVEL'" label="层级">
          <el-select v-model="editForm.level" style="width: 100%">
            <el-option label="一级标题" :value="1" />
            <el-option label="二级标题" :value="2" />
            <el-option label="三级标题" :value="3" />
            <el-option label="改为正文" :value="0" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="editOp === 'SPLIT_BLOCK'" label="切分位置">
          <el-input-number v-model="editForm.splitAt" :min="1" />
          <span class="text-muted hint">从第几个字符切开（不算标题前缀）</span>
        </el-form-item>
        <el-form-item v-if="editOp === 'MERGE_NEXT'" label="提示">
          <span class="text-muted">这一块会与下一块合并成一块，正文用换行连接。</span>
        </el-form-item>
        <el-form-item v-if="editOp === 'DELETE_BLOCK'" label="提示">
          <span class="text-muted">删除后全量重切；医学类文档若删掉含剂量/药名的段落会被拦下。</span>
        </el-form-item>
        <el-form-item label="修订理由" required>
          <el-input v-model="editForm.reason" type="textarea" :rows="2" placeholder="至少 4 个字，写清为什么改" />
        </el-form-item>
        <el-form-item label="二次确认">
          <el-checkbox v-model="editForm.confirmLargeChange">总字数变化超过 30% 时我已确认</el-checkbox>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" @click="submitEdit">保存修订</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}
.spacer {
  flex: 1;
}
.pager {
  margin-top: 12px;
  justify-content: flex-end;
}
.doc-head {
  margin-bottom: 12px;
}
.doc-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--kt-ink);
}
.doc-meta {
  font-size: 13px;
  margin-top: 4px;
}
.doc-audience {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: 13px;
}
.doc-audience .el-button {
  margin-left: 4px;
}
.audience-tip {
  margin-bottom: 12px;
}
.audience-form {
  margin-top: 4px;
}.upload-state {
  margin: 4px 0 12px;
}

.upload-stage {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 6px;
  font-size: 12px;
}

.upload-state .el-alert {
  margin-top: 4px;
}

.doc-remark {
  font-size: 13px;
  margin-top: 4px;
}
.version-bar {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.hidden-file {
  display: none;
}
.reject-note {
  margin-bottom: 12px;
}
.work-tabs {
  margin-top: 4px;
}
.parse-head {
  display: flex;
  gap: 16px;
  font-size: 13px;
  color: var(--kt-muted);
  margin-bottom: 8px;
  flex-wrap: wrap;
}
.parse-head .warn {
  color: #b88230;
}
.parse-warn {
  margin-bottom: 8px;
}
.edited-mark {
  color: #b88230;
}
.hint {
  margin-left: 8px;
  font-size: 12px;
}

/* 切片全文：pre 保留原换行/缩进，横向不换行会撑破抽屉，所以交给 pre-wrap */
.chunk-passage {
  padding: 12px 16px 12px 48px;
  background: #f7f8fa;
}
.chunk-passage-head {
  font-size: 12px;
  color: var(--kt-muted);
  margin-bottom: 6px;
}
.chunk-passage-body {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  color: #333;
}

/* ---- 「全文」页签：把块按类型排成一份可读的文档（与审阅抽屉同一套排版） ---- */
.doc-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 32px;
  margin-bottom: 4px;
}
.doc-body {
  max-height: calc(100vh - 320px);
  overflow-y: auto;
  padding: 4px 8px 12px 0;
  border-top: 1px solid var(--kt-border, #ebeef5);
  min-height: 120px;
}
.doc-h1 {
  font-size: 19px;
  margin: 18px 0 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--kt-border, #ebeef5);
}
.doc-h2 {
  font-size: 16px;
  margin: 16px 0 6px;
}
.doc-h3 {
  font-size: 14px;
  margin: 14px 0 6px;
  color: #333;
}
.doc-p {
  margin: 8px 0;
  font-size: 13.5px;
  line-height: 1.85;
  color: #333;
  white-space: pre-wrap;
  word-break: break-word;
}
.doc-pre {
  margin: 10px 0;
  padding: 10px 12px;
  background: #f7f8fa;
  border-radius: 4px;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12.5px;
  line-height: 1.6;
  color: #333;
}
.doc-code {
  background: #f4f6f9;
}
.doc-image {
  margin: 8px 0;
  padding: 8px 12px;
  border-left: 3px solid var(--kt-border, #ebeef5);
  font-size: 12.5px;
  color: var(--kt-muted);
}
.doc-page {
  margin: 14px 0;
  text-align: center;
  font-size: 12px;
  color: var(--kt-muted);
}
.doc-truncated {
  margin: 8px 0 0;
  font-size: 12px;
  color: #e6a23c;
}
</style>