<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import TablePagination from '@/components/TablePagination.vue'
import { getAccessToken } from '@/utils/request'
import {
  consultationRequests as api,
  type ConsultationRequest,
  type ConsultationEdit
} from '@/api/consultation-requests'
const labels: Record<string, string> = {
  WAITING: '待接诊',
  IN_PROGRESS: '接诊中',
  REPORT_READY: '已出具问诊单',
  CLOSED: '已结束'
}
const records = ref<ConsultationRequest[]>([]),
  status = ref(''),
  keyword = ref(''),
  total = ref(0),
  pageNum = ref(1),
  pageSize = ref(10)
const loading = ref(false),
  saving = ref(false),
  error = ref(''),
  visible = ref(false),
  detailLoading = ref(false),
  stale = ref(false)
const selected = ref<ConsultationRequest | null>(null),
  topics = ref<
    {
      code: string
      name: string
    }[]
  >([])
const form = ref<ConsultationEdit>({
  title: '',
  topic: '',
  symptoms: '',
  glucoseNote: '',
  medicationNote: '',
  anonymous: true,
  imageMediaIds: [],
  version: 0
})
let alive = true,
  epoch = 0,
  detailEpoch = 0
const editable = (row: ConsultationRequest | null) =>
  !!row && row.status === 'WAITING' && !row.doctorUserId
const current = (token: string) => alive && token === getAccessToken()
/** 所有筛选在服务端分页；迟到响应不能覆盖新查询或其它账号。 */
async function load() {
  const run = ++epoch,
    token = getAccessToken()
  loading.value = true
  error.value = ''
  try {
    const result = await api.page(status.value, keyword.value.trim(), pageNum.value, pageSize.value)
    if (!current(token) || run !== epoch) {
      return
    }
    records.value = result.records
    total.value = Number(result.total)
    if (!records.value.length && pageNum.value > 1 && total.value > 0) {
      pageNum.value = Math.max(1, Math.ceil(total.value / pageSize.value))
      await load()
    }
  } catch (e) {
    if (current(token) && run === epoch) {
      error.value = (e as Error).message
    }
  } finally {
    if (current(token) && run === epoch) {
      loading.value = false
    }
  }
}
function filter() {
  pageNum.value = 1
  void load()
}
/** 编辑和查看共用详情面板，接诊后的求助只读，不编辑医生问诊单。 */
async function open(row: ConsultationRequest) {
  const run = ++detailEpoch,
    token = getAccessToken()
  visible.value = true
  detailLoading.value = true
  selected.value = null
  stale.value = false
  try {
    const [detail, catalog] = await Promise.all([api.detail(row.id), api.topics()])
    if (!current(token) || run !== detailEpoch || !visible.value) {
      return
    }
    selected.value = detail.request
    topics.value = catalog
    const item = detail.request
    form.value = {
      title: item.title,
      topic: item.topic,
      symptoms: item.symptoms,
      glucoseNote: item.glucoseNote,
      medicationNote: item.medicationNote,
      anonymous: item.anonymous,
      imageMediaIds: detail.imageMediaIds,
      version: item.version
    }
  } catch (e) {
    if (current(token) && run === detailEpoch) {
      ElMessage.error((e as Error).message)
      visible.value = false
    }
  } finally {
    if (current(token) && run === detailEpoch) {
      detailLoading.value = false
    }
  }
}
/** 保存携带读取版本，冲突保留管理员输入，重新打开后再处理最新记录。 */
async function save() {
  if (!editable(selected.value) || saving.value || stale.value || !selected.value) {
    return
  }
  if (
    form.value.title.trim().length < 4 ||
    form.value.symptoms.trim().length < 10 ||
    !topics.value.some((t) => t.code === form.value.topic)
  ) {
    ElMessage.warning('请填写至少4字标题、10字描述并选择分类')
    return
  }
  const token = getAccessToken(),
    id = selected.value.id
  saving.value = true
  try {
    await api.update(id, { ...form.value })
    if (!current(token)) {
      return
    }
    visible.value = false
    ElMessage.success('问诊求助已修改')
    await load()
  } catch (e) {
    if (current(token)) {
      stale.value =
        (
          e as {
            code?: number
          }
        ).code === 40900
      ElMessage.error((e as Error).message)
    }
  } finally {
    if (current(token)) {
      saving.value = false
    }
  }
}
/** 管理员可按展示版本软删除各状态求助，关联问诊单、订单和流水保留。 */
async function remove(row: ConsultationRequest) {
  if (saving.value) {
    return
  }
  const token = getAccessToken()
  try {
    await ElMessageBox.confirm(
      `删除求助“${row.title}”？删除后不再展示，历史问诊单、订单和资金流水仍会保留。`,
      '删除问诊求助',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消'
      }
    )
  } catch {
    return
  }
  if (!current(token) || saving.value) {
    return
  }
  saving.value = true
  try {
    await api.remove(row.id, row.version)
    if (!current(token)) {
      return
    }
    ElMessage.success('已删除')
    await load()
  } catch (e) {
    if (current(token)) {
      ElMessage.error((e as Error).message)
      await load()
    }
  } finally {
    if (current(token)) {
      saving.value = false
    }
  }
}
onMounted(load)
onBeforeUnmount(() => {
  alive = false
  epoch++
  detailEpoch++
  selected.value = null
  records.value = []
})
</script>

<template>
  <section class="page-wrap paginated-page consultation-requests admin-page">
    <header class="head admin-page-header admin-page-header--row">
      <div class="admin-heading-copy">
        <h2 class="page-title admin-page-title">问诊管理</h2>
        <p class="text-muted admin-page-description">待接诊求助可修改；管理员可删除各状态求助，保留历史问诊单、订单和资金流水。</p>
      </div>
      <el-button :disabled="saving" @click="load">刷新</el-button>
    </header>
    <div class="kt-card paginated-card">
      <div class="filters admin-toolbar">
        <div class="filter-field">
          <label for="consultation-status">问诊状态</label>
          <el-select
            id="consultation-status"
            v-model="status"
            placeholder="全部状态"
            class="status-filter"
            @change="filter"
          >
            <el-option label="全部状态" value="" />
            <el-option v-for="(label, value) in labels" :key="value" :label="label" :value="value" />
          </el-select>
        </div>
        <div class="filter-field keyword-field">
          <label for="consultation-keyword">关键词</label>
          <el-input
            id="consultation-keyword"
            v-model="keyword"
            clearable
            maxlength="80"
            placeholder="搜索标题或患者昵称"
            class="keyword-filter"
            @keyup.enter="filter"
            @clear="filter"
          />
        </div>
        <el-button type="primary" @click="filter">查询</el-button>
      </div>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon class="mb16" />
      <el-table
        v-loading="loading"
        :data="records"
        row-key="id"
        height="100%"
        class="paginated-table"
        empty-text="暂无问诊求助"
        stripe
      >
        <el-table-column prop="id" label="编号" width="90" />
        <el-table-column prop="title" label="求助标题" min-width="230" show-overflow-tooltip />
        <el-table-column label="发布人" min-width="150">
          <template #default="{ row }">{{ row.patientName || `用户${row.patientId}` }}</template>
        </el-table-column>
        <el-table-column prop="topicName" label="分类" min-width="110" />
        <el-table-column label="状态" min-width="140">
          <template #default="{ row }">
            <el-tag :type="row.status === 'WAITING' ? 'warning' : 'info'">
              {{ labels[row.status] || row.status }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="发布时间" min-width="170">
          <template #default="{ row }">
            {{ row.createdAt?.replace('T', ' ').slice(0, 19) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="180" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="saving" @click="open(row)">
              {{ editable(row) ? '查看 / 修改' : '查看' }}
            </el-button>
            <el-button link type="danger" :disabled="saving" @click="remove(row)">
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <TablePagination
        :page-num="pageNum"
        :page-size="pageSize"
        :total="total"
        :page-sizes="[10, 20, 50]"
        :disabled="loading || saving"
        :summary="`共 ${total} 条求助`"
        @size-change="
          (size) => {
            pageSize = size
            filter()
          }
        "
        @page-change="
          (page) => {
            pageNum = page
            load()
          }
        "
      />
    </div>
    <el-dialog
      v-model="visible"
      :title="editable(selected) ? '查看 / 修改求助' : '问诊求助详情'"
      width="min(680px, 94vw)"
      top="5vh"
      :close-on-click-modal="false"
      :show-close="!saving"
      :close-on-press-escape="!saving"
      @closed="
        () => {
          detailEpoch++
          selected = null
        }
      "
    >
      <div v-loading="detailLoading" class="case-detail-body">
        <template v-if="selected">
          <el-alert
            v-if="!editable(selected)"
            title="已接诊的求助内容不可修改，可在列表中删除；历史问诊单、订单和资金流水保留。"
            type="info"
            :closable="false"
          />
          <el-alert
            v-if="stale"
            title="记录已更新，当前输入已保留。请关闭后重新打开最新记录。"
            type="warning"
            :closable="false"
          />
          <el-form
            label-width="110px"
            :disabled="saving || !editable(selected) || stale"
            class="case-form"
          >
            <el-form-item label="问题标题" required>
              <el-input v-model="form.title" maxlength="80" show-word-limit />
            </el-form-item>
            <el-form-item label="问题分类" required>
              <el-select v-model="form.topic">
                <el-option
                  v-if="!topics.some((t) => t.code === form.topic)"
                  :label="selected.topicName || form.topic"
                  :value="form.topic"
                  disabled
                />
                <el-option
                  v-for="topic in topics"
                  :key="topic.code"
                  :label="topic.name"
                  :value="topic.code"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="详细描述" required>
              <el-input
                v-model="form.symptoms"
                type="textarea"
                :rows="5"
                maxlength="3000"
                show-word-limit
              />
            </el-form-item>
            <el-form-item label="血糖情况">
              <el-input
                v-model="form.glucoseNote"
                type="textarea"
                :rows="2"
                maxlength="300"
                show-word-limit
              />
            </el-form-item>
            <el-form-item label="用药与过敏">
              <el-input
                v-model="form.medicationNote"
                type="textarea"
                :rows="3"
                maxlength="1000"
                show-word-limit
              />
            </el-form-item>
            <el-form-item label="匿名展示"><el-switch v-model="form.anonymous" /></el-form-item>
          </el-form>
        </template>
      </div>
      <template #footer>
        <el-button :disabled="saving" @click="visible = false">关闭</el-button>
        <el-button
          v-if="editable(selected)"
          type="primary"
          :loading="saving"
          :disabled="stale || detailLoading"
          @click="save"
        >
          保存修改
        </el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.head {
  flex-shrink: 0;
}
.head > div {
  min-width: 0;
}
.filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}
.filter-field {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  max-width: 100%;
}
.filter-field label {
  flex-shrink: 0;
}
.status-filter {
  width: 180px;
}
.keyword-filter {
  width: 260px;
  min-width: 0;
}
.case-detail-body {
  min-height: 140px;
  max-height: calc(85vh - 140px);
  overflow-y: auto;
  padding-right: 8px;
}
.case-form {
  margin-top: 0;
}
.case-detail-body .el-alert {
  margin-bottom: 16px;
}
.case-form .el-select {
  width: 100%;
}
@media (max-width: 900px) {
  .head {
    align-items: flex-start;
    flex-direction: column;
  }
}
@media (max-width: 600px) {
  .keyword-field {
    flex: 1 1 100%;
  }
  .keyword-filter {
    flex: 1;
    width: auto;
  }
}
</style>
