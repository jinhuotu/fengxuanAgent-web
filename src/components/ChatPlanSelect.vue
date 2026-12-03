<script setup lang="ts">
import { computed } from 'vue'
import type { PlanProject } from '@/types/plan'
import { buildPlanOptions } from '@/utils/planSelectView'

const props = defineProps<{
  projects: PlanProject[]
  selectedId: number | null
  disabled: boolean
  loading: boolean
  failed: boolean
  error: string
}>()
const emit = defineEmits<{ change: [projectId: number | null] }>()
const selection = computed(planOptions)
const hasPick = computed(hasSelection)

// 做什么：整理可选计划和失效的选中项
// 入参：无，使用组件传入的计划列表和选中编号
// 返回：按服务端顺序排列的选项和失效标记
function planOptions() {
  return buildPlanOptions(props.projects, props.selectedId)
}

// 做什么：判断计划胶囊是否使用选中底色
// 入参：无，使用当前选中编号和加载失败状态
// 返回：已选计划且加载成功时为 true
function hasSelection(): boolean {
  return !props.failed && props.selectedId !== null
}

// 做什么：把选择或清除动作交给页面保存
// 入参：计划编号或空值
// 返回：无，服务端确认后由页面更新选中值
function changeSelection(value: number | null | undefined): void {
  emit('change', value ?? null)
}
</script>

<template>
  <div class="plan-bar">
    <el-select :model-value="failed ? null : selectedId"
      :placeholder="failed ? '计划加载失败' : '选择计划'"
      :disabled="disabled || loading || failed" :loading="loading" :value-on-clear="null" filterable
      aria-label="计划" class="plan-select" :class="{ 'is-picked': hasPick }" clearable
      placement="top-start" @change="changeSelection">
      <template #prefix>
        <svg class="plan-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 21V3m0 2c5-4 9 4 15 0v10c-6 4-10-4-15 0" />
        </svg>
      </template>
      <el-option v-if="!loading && !failed && selection.orphan && selectedId !== null"
        :value="selectedId" label="已失效的计划" disabled />
      <el-option v-for="option in selection.options" :key="option.value" :value="option.value" :label="option.label" />
    </el-select>
    <p v-if="!loading && !failed && !projects.length" class="plan-note"><RouterLink to="/plan">还没有计划，去新建一个</RouterLink></p>
    <p v-if="error" class="plan-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.plan-bar {
  position: relative;
  flex-shrink: 0;
  font-size: 13px;
}

.plan-select {
  width: auto;
  /* 禁用态下 Element 把文字换成绝对定位的占位层，宽度会塌成图标宽，这里兜住最小宽度 */
  min-width: 116px;
  max-width: 220px;
}

.plan-select :deep(.el-select__wrapper) {
  min-height: 32px;
  padding: 0 10px;
  gap: 6px;
  border-radius: var(--radius-pill);
  background: var(--color-canvas);
  box-shadow: none;
  font-size: 13px;
  transition: background .15s;
}

.plan-select :deep(.el-select__wrapper:hover),
.plan-select :deep(.el-select__wrapper.is-focused) {
  background: var(--color-hover);
  box-shadow: none;
}

.plan-select :deep(.el-select__wrapper.is-focused .el-select__cursor) {
  display: none;
}

.plan-select :deep(.el-select__selected-item),
.plan-select :deep(.el-select__placeholder) {
  overflow: hidden;
  color: var(--color-text-muted);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.plan-select :deep(.el-select__caret) {
  color: var(--color-text-faint);
  font-size: 12px;
}

.plan-icon {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--color-text-faint);
}

.plan-select.is-picked :deep(.el-select__wrapper) {
  background: var(--color-accent-soft);
}

.plan-select.is-picked :deep(.el-select__selected-item) {
  color: var(--color-text);
  font-weight: 500;
}

.plan-select.is-picked .plan-icon {
  color: var(--color-accent);
}

.plan-select.is-disabled :deep(.el-select__wrapper) {
  opacity: .6;
  cursor: not-allowed;
}

.plan-note,
.plan-error {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  z-index: 3;
  width: max-content;
  max-width: 320px;
  margin: 0;
  padding: 6px 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
  background: var(--color-surface);
  box-shadow: var(--shadow-float);
  font-size: 12px;
  line-height: 1.6;
}

.plan-error {
  color: var(--color-danger);
}

@media (max-width: 600px) {
  .plan-select {
    max-width: 140px;
  }
}
</style>
