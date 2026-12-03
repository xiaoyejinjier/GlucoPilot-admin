<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { doctorKbApi } from '@/api'
import type { KbPassageView } from '@/types'

/**
 * 医生门户的知识库检索（库 B 的消费者）。
 *
 * 只读、只查：检索面由后端按入口写死为 DOCTOR + BOTH，本页拿不到用户侧文档，
 * 也没有任何写操作——医生在这里确认「出处怎么说」，改写仍走运营的块级修订。
 */

const CATEGORY_TEXT: Record<string, string> = { MEDICAL: '医学知识', PRODUCT: '产品说明书' }

const query = ref('')
const category = ref('')
const limit = ref(5)
const loading = ref(false)
const result = ref<{ passages: KbPassageView[]; lexicalHits: number; vectorHits: number; degraded: boolean; note: string | null } | null>(null)
const asked = ref(false)

async function search() {
  const keyword = query.value.trim()
  if (keyword.length < 2) {
    ElMessage.warning('至少输入 2 个字')
    return
  }
  loading.value = true
  asked.value = true
  try {
    result.value = await doctorKbApi.search({ query: keyword, category: category.value || undefined, limit: limit.value })
  } catch (error) {
    result.value = null
    ElMessage.error(`检索失败：${(error as Error).message}`)
  } finally {
    loading.value = false
  }
}

function reset() {
  query.value = ''
  category.value = ''
  limit.value = 5
  result.value = null
  asked.value = false
}

/** 复制出处：优先用 Clipboard API，不可用时退回提示（iframe 里常见）。 */
async function copyCite(passage: KbPassageView) {
  const text = cite(passage)
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success('出处已复制')
  } catch {
    ElMessage.warning('请手动复制：' + text)
  }
}

/** 引用用：把「出处 + 小节」拼成一句话，方便医生复制到问诊回复里。 */
function cite(passage: KbPassageView) {
  const section = passage.headingPath ? ` · ${passage.headingPath}` : ''
  return `《${passage.title}》${section}（v${passage.docVersion}）`
}
</script>

<template>
  <div class="page-wrap">
    <div class="head">
      <h2 class="page-title">知识库检索</h2>
      <p class="text-muted description">
        检索的是「给医生」的知识库：权威原文、指标解释、禁忌与证据等级。用户对话里查不到这些内容，
        所以这里查到的出处可以直接引用到问诊回复里。
      </p>
    </div>

    <el-card class="kt-card" shadow="never">
      <div class="toolbar">
        <el-input
          v-model="query"
          placeholder="例如：二甲双胍 禁忌症 / 低血糖 处理"
          clearable
          style="width: 320px"
          @keyup.enter="search"
        />
        <el-select v-model="category" placeholder="全部类目" clearable style="width: 140px">
          <el-option label="医学知识" value="MEDICAL" />
          <el-option label="产品说明书" value="PRODUCT" />
        </el-select>
        <el-select v-model="limit" style="width: 110px">
          <el-option :value="3" label="3 条" />
          <el-option :value="5" label="5 条" />
          <el-option :value="8" label="8 条" />
        </el-select>
        <el-button type="primary" :loading="loading" @click="search">检索</el-button>
        <el-button @click="reset">重置</el-button>
      </div>

      <el-alert
        v-if="result?.degraded"
        class="degraded"
        type="warning"
        :closable="false"
        title="向量检索不可用，本次只用了关键词召回"
        description="结果可能偏少或偏旧；等向量库恢复后重试一次更稳。"
      />

      <div v-if="result" class="stat-line text-muted">
        关键词召回 {{ result.lexicalHits }} 条 · 向量召回 {{ result.vectorHits }} 条 · 返回 {{ result.passages.length }} 条
      </div>

      <div v-if="result && result.passages.length" class="passage-list">
        <div v-for="item in result.passages" :key="item.chunkId" class="passage">
          <div class="passage-head">
            <span class="passage-title">{{ item.title }}</span>
            <el-tag size="small" type="info">{{ CATEGORY_TEXT[item.category] || item.category }}</el-tag>
            <span class="text-muted passage-cite">{{ cite(item) }}</span>
            <span class="spacer" />
            <el-button link type="primary" @click="copyCite(item)">复制出处</el-button>
          </div>
          <div class="passage-text">{{ item.text }}<span v-if="item.truncated" class="text-muted">…</span></div>
        </div>
      </div>

      <el-empty
        v-else-if="asked && !loading"
        :description="result?.note || '没有查到相关内容，换个说法或更短的关键词再试'"
      />
    </el-card>
  </div>
</template>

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
  flex-wrap: wrap;
}
.degraded {
  margin-top: 12px;
}
.stat-line {
  margin-top: 12px;
  font-size: 12px;
}
.passage-list {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.passage {
  border: 1px solid var(--kt-line);
  border-radius: 8px;
  padding: 12px 14px;
  background: var(--kt-surface);
}
.passage-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.passage-title {
  font-weight: 600;
  color: var(--kt-ink);
}
.passage-cite {
  font-size: 12px;
}
.passage-text {
  margin-top: 8px;
  font-size: 13px;
  line-height: 1.75;
  color: var(--kt-ink);
  white-space: pre-wrap;
}
.spacer {
  flex: 1;
}
</style>
