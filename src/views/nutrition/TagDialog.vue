<template>
  <el-dialog
    :model-value="modelValue"
    :title="isEdit ? '编辑属性标签' : '新建属性标签'"
    width="580px"
    :close-on-click-modal="false"
    @update:model-value="(visible: boolean) => emit('update:modelValue', visible)"
  >
    <el-form label-width="96px" class="tag-form">
      <el-form-item label="标签编码" required>
        <el-input
          v-model="form.tagCode"
          :disabled="isEdit"
          maxlength="28"
          placeholder="如 SPICY_OIL：大写字母开头，可含数字/下划线"
        />
        <div class="field-hint">
          {{
            isEdit
              ? '编码创建后不可修改：它同时是 food_tag_rel 与 TAG_ 规则的关联键'
              : '创建后不可修改；实际规则编码会自动加 TAG_ 前缀，总长不超过 32'
          }}
        </div>
      </el-form-item>

      <el-form-item label="名称" required>
        <el-input v-model="form.tagName" maxlength="32" placeholder="展示给运营与小程序的名字" />
      </el-form-item>

      <el-form-item label="分组">
        <el-select v-model="form.tagGroup" :disabled="isEdit" style="width: 100%">
          <el-option v-for="group in GROUPS" :key="group.value" :label="group.label" :value="group.value" />
        </el-select>
        <div class="field-hint">分组用于筛选与统计口径，二期暂只读</div>
      </el-form-item>

      <el-form-item label="方向">
        <el-radio-group v-model="form.direction" :disabled="isEdit">
          <el-radio value="RISK">风险</el-radio>
          <el-radio value="NEUTRAL">中立</el-radio>
          <el-radio value="POSITIVE">正向</el-radio>
        </el-radio-group>
        <div class="field-hint">风险标签会直接决定「明确风险」归因；中立/正向用于正面陈述</div>
      </el-form-item>

      <el-form-item label="优先级" required>
        <el-input-number v-model="form.priority" :min="1" :max="9999" controls-position="right" />
        <span class="field-hint inline">数值越小越先命中，会同步到 TAG_ 规则</span>
      </el-form-item>

      <el-form-item label="归因文案">
        <el-input
          v-model="form.copyTpl"
          type="textarea"
          :rows="2"
          maxlength="255"
          placeholder="如：{foodNames}含添加糖，升糖较快"
        />
        <div class="field-hint">必须包含 {foodNames} 占位符，展示时替换为命中的成分名</div>
      </el-form-item>

      <el-form-item label="适食档位">
        <el-select v-model="form.suitabilityTier" clearable placeholder="不参与适食判定" style="width: 220px">
          <el-option v-for="tier in TIERS" :key="tier.value" :label="tier.label" :value="tier.value" />
        </el-select>
        <span class="field-hint inline">风险标签必须先配档位才能启用</span>
      </el-form-item>

      <el-form-item v-if="form.suitabilityTier" label="建议文案">
        <el-input
          v-model="form.suitabilityAdviceText"
          type="textarea"
          :rows="2"
          maxlength="255"
          placeholder="留空则使用引擎按档位生成的默认建议"
        />
      </el-form-item>

      <el-form-item label="启用">
        <el-switch v-model="form.enabled" />
        <span class="field-hint inline">停用不回溯历史：历史餐次仍按原快照展示</span>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '@/api'
import type { FoodTag } from '@/types'

const props = defineProps<{
  modelValue: boolean
  tag: FoodTag | null
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', visible: boolean): void
  (e: 'saved'): void
}>()

const GROUPS = [
  { value: 'CARB_QUALITY', label: '碳水质量' },
  { value: 'SUGAR', label: '糖' },
  { value: 'FAT_PROTEIN', label: '脂肪 / 蛋白' },
  { value: 'FIBER', label: '膳食纤维' }
]
const TIERS = [
  { value: 'LOW', label: '适宜（LOW）' },
  { value: 'MODERATE', label: '适量（MODERATE）' },
  { value: 'HIGH', label: '避免（HIGH）' }
]

const saving = ref(false)
const isEdit = ref(false)
const form = reactive({
  id: 0,
  tagCode: '',
  tagName: '',
  tagGroup: 'CARB_QUALITY',
  direction: 'RISK',
  priority: 100,
  copyTpl: '',
  enabled: false,
  suitabilityTier: '' as string,
  suitabilityAdviceText: ''
})

// 每次打开按传入标签重置表单，避免残留上一次的编辑内容。
watch(
  () => [props.modelValue, props.tag] as const,
  () => {
    if (!props.modelValue) return
    const tag = props.tag
    isEdit.value = !!tag
    form.id = tag?.id || 0
    form.tagCode = tag?.tagCode || ''
    form.tagName = tag?.tagName || ''
    form.tagGroup = tag?.tagGroup || 'CARB_QUALITY'
    form.direction = tag?.direction || 'RISK'
    form.priority = tag?.priority ?? 100
    form.copyTpl = tag?.copyTpl || ''
    form.enabled = tag?.enabled ?? false
    form.suitabilityTier = tag?.suitabilityTier || ''
    form.suitabilityAdviceText = tag?.suitabilityAdviceText || ''
  },
  { immediate: true }
)

async function submit() {
  if (saving.value) return
  if (!form.tagName.trim()) return ElMessage.warning('请输入标签名称')
  if (!isEdit.value && !form.tagCode.trim()) return ElMessage.warning('请输入标签编码')
  const copyTpl = form.copyTpl.trim()
  if (copyTpl && !copyTpl.includes('{foodNames}')) {
    return ElMessage.warning('归因文案必须包含 {foodNames} 占位符')
  }
  saving.value = true
  try {
    const tier = form.suitabilityTier || null
    if (isEdit.value) {
      await api.updateFoodTag(form.id, {
        tagCode: form.tagCode,
        tagName: form.tagName.trim(),
        priority: form.priority,
        copyTpl: copyTpl || null,
        enabled: form.enabled,
        suitabilityTier: tier,
        suitabilityAdviceText: form.suitabilityAdviceText.trim() || null
      })
      // 档位单独落规则表：更新接口只改字典字段，规则映射走专用接口
      await api.saveFoodTagSuitability(form.id, tier, form.suitabilityAdviceText.trim() || null)
    } else {
      await api.createFoodTag({
        tagCode: form.tagCode.trim().toUpperCase(),
        tagName: form.tagName.trim(),
        tagGroup: form.tagGroup,
        direction: form.direction,
        priority: form.priority,
        copyTpl: copyTpl || null,
        enabled: form.enabled,
        suitabilityTier: tier,
        suitabilityAdviceText: form.suitabilityAdviceText.trim() || null
      })
    }
    ElMessage.success('已保存')
    emit('update:modelValue', false)
    emit('saved')
  } catch (error) {
    ElMessage.error((error as Error).message || '标签保存失败，请重试')
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.field-hint {
  margin-top: 2px;
  width: 100%;
  font-size: 12px;
  line-height: 1.5;
  color: #97a49b;
}
.field-hint.inline {
  display: inline;
  width: auto;
  margin: 0 0 0 8px;
}
</style>
