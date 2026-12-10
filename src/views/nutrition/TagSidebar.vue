<template>
  <aside class="category-column">
    <div class="kt-card tag-card">
      <div class="block-title flex-between">
        <span class="tag-heading">
          属性标签 <span class="tag-heading-count">{{ items.length }}</span>
        </span>
        <el-button link type="primary" :icon="Plus" @click="emit('create')">新增</el-button>
      </div>
      <div class="tag-list" tabindex="0" aria-label="属性标签，可上下滚动">
        <div
          v-for="tag in items"
          :key="tag.id"
          class="tag-row"
          :class="{ active: selected === tag.tagCode }"
          @click="emit('select', tag.tagCode)"
        >
          <span class="tag-main">
            <i class="tag-dot" :class="`dot-${(tag.direction || 'NEUTRAL').toLowerCase()}`"></i>
            <span class="tag-name" :class="{ 'is-off': !tag.enabled }" :title="tagTitle(tag)">
              {{ tag.tagName }}
            </span>
            <span v-if="!tag.enabled" class="tag-off-flag">停用</span>
          </span>
          <span class="tag-side">
            <span class="tag-count" :title="`被 ${tag.foodCount} 个食物引用`">{{ tag.foodCount }}</span>
            <span class="tag-ops">
              <button type="button" class="tag-icon" :aria-label="`编辑${tag.tagName}`" @click.stop="emit('edit', tag)">
                <el-icon><Edit /></el-icon>
              </button>
              <el-popconfirm
                :title="tag.builtIn ? '内置标签不允许删除，只能停用' : '确认删除该标签编码？'"
                :disabled="tag.builtIn"
                @confirm="emit('delete', tag)"
              >
                <template #reference>
                  <button
                    type="button"
                    class="tag-icon tag-icon-danger"
                    :disabled="tag.builtIn"
                    :aria-label="`删除${tag.tagName}`"
                    @click.stop
                  >
                    <el-icon><Delete /></el-icon>
                  </button>
                </template>
              </el-popconfirm>
            </span>
          </span>
        </div>
      </div>
      <el-button
        class="all-btn"
        :class="{ 'can-reset': !!selected }"
        text
        size="small"
        @click="emit('select', '')"
        >查看全部食物</el-button
      >
    </div>
  </aside>
</template>

<script setup lang="ts">
import { Delete, Edit, Plus } from '@element-plus/icons-vue'
import type { FoodTag } from '@/types'

defineProps<{
  items: FoodTag[]
  selected: string
}>()

const emit = defineEmits<{
  (e: 'select', tagCode: string): void
  (e: 'create'): void
  (e: 'edit', tag: FoodTag): void
  (e: 'delete', tag: FoodTag): void
}>()

/** 悬停提示里带上分组与判定档位，运营不用点开弹窗也能判断这个标签的作用。 */
function tagTitle(tag: FoodTag) {
  const parts = [tag.tagCode, `优先级 ${tag.priority}`]
  if (tag.suitabilityTier) parts.push(`适食档位 ${tag.suitabilityTier}`)
  if (!tag.enabled) parts.push('已停用（不再参与新识别）')
  return parts.join(' · ')
}
</script>

<style scoped>
.tag-card {
  display: flex;
  flex: 1;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  min-height: 0;
  padding: var(--kt-space-page);
  box-sizing: border-box;
  border-color: #e5ebe7;
  border-radius: 14px;
  box-shadow: 0 2px 8px rgba(32, 57, 43, 0.025);
}
.block-title {
  flex: none;
  padding: 0 6px;
  margin-bottom: 12px;
  font-size: var(--kt-font-section-title);
}
.tag-heading {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.tag-heading-count {
  color: #97a49b;
  font-size: 12px;
  font-weight: 400;
}
.tag-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  scrollbar-width: thin;
  scrollbar-color: #d1ddd5 transparent;
}
.tag-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px 8px;
  border-radius: 10px;
  cursor: pointer;
  transition: background 0.15s;
}
.tag-row:hover {
  background: #f4f8f5;
}
.tag-row.active {
  background: #e8f5ee;
}
.tag-main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.tag-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
  background: #b0bdb5;
}
.dot-risk {
  background: #e2703a;
}
.dot-positive {
  background: #3f9e6a;
}
.dot-neutral {
  background: #8a9a90;
}
.tag-name {
  font-size: 13px;
  color: #24382c;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tag-name.is-off {
  color: #9aa7a0;
  text-decoration: line-through;
}
.tag-off-flag {
  flex: none;
  padding: 0 4px;
  font-size: 10px;
  color: #9aa7a0;
  border: 1px solid #dfe7e2;
  border-radius: 4px;
}
.tag-side {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.tag-count {
  font-size: 12px;
  color: #8b988f;
  min-width: 14px;
  text-align: right;
}
.tag-ops {
  display: none;
  gap: 2px;
}
.tag-row:hover .tag-ops {
  display: inline-flex;
}
.tag-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #6f7f76;
  cursor: pointer;
}
.tag-icon:hover {
  background: #e4ede7;
  color: #2f5c43;
}
.tag-icon-danger:hover {
  background: #fdecec;
  color: #d2544a;
}
.tag-icon:disabled {
  color: #cfd8d3;
  cursor: not-allowed;
  background: transparent;
}
.all-btn {
  flex: none;
  margin-top: 10px;
  width: 100%;
  color: #7d8b83;
}
.all-btn.can-reset {
  color: var(--kt-brand);
}
</style>
