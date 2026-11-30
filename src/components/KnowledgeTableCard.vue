<script setup lang="ts">
import { useSlots } from 'vue'
import SkeletonTable from '@/components/SkeletonTable.vue'

defineProps<{
  loading: boolean
  error: string
  currentPage: number
  pageSize: number
  total: number
  // 首次加载且还没有任何数据：用骨架表占位，加载完直接换成真表格
  skeleton?: boolean
  // 去掉白色圆角板和描边，让卡片网格直接浮在画布上，不再"白板上放白卡"
  plain?: boolean
}>()
const emit = defineEmits<{ retry: []; pageChange: [page: number] }>()
const slots = useSlots()
</script>

<template>
  <!-- 标题行在白板上方；表格、骨架屏、分页都装在同一块白色圆角板里 -->
  <section class="knowledge-card" :class="{ 'is-plain': plain }">
    <header class="knowledge-heading">
      <slot name="heading" />
      <slot name="actions" />
    </header>
    <div class="data-panel">
      <div v-if="error" class="knowledge-list-error">
        <el-alert :title="error" type="error" :closable="false" show-icon />
        <el-button @click="emit('retry')">重试</el-button>
      </div>
      <template v-else>
        <SkeletonTable v-if="skeleton" :rows="6" :columns="4" label="正在加载列表" />
        <!-- 新手注意：空态不是"没有数据的表格"，而是告诉用户下一步做什么，所以单独给一个插槽 -->
        <slot v-else-if="total === 0 && slots.empty" name="empty" />
        <template v-else>
          <slot />
          <!-- 总数自己写成中文：组件库默认语言是英文，会显示成 "Total 2" -->
          <el-pagination v-if="total > 0" :current-page="currentPage" :page-size="pageSize" :total="total"
            :disabled="loading" layout="slot, prev, pager, next" @update:current-page="emit('pageChange', $event)">
            <span class="data-total">共 {{ total }} 条</span>
          </el-pagination>
        </template>
      </template>
    </div>
  </section>
</template>

<style scoped>
.knowledge-card {
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
}

.knowledge-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  margin-bottom: 20px;
}

/* 页面主标题：比正文大两档，是整页唯一的视觉重心 */
.knowledge-heading :deep(h1) {
  margin: 0;
  font-size: 26px;
  font-weight: 650;
  line-height: 1.25;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}

.knowledge-heading :deep(p) {
  margin: 6px 0 0;
  color: var(--color-text-muted);
  font-size: 14px;
}

.knowledge-list-error {
  display: grid;
  justify-items: start;
  gap: 12px;
  padding: 18px 0;
}

.knowledge-card.is-plain .data-panel {
  padding: 0;
  border: 0;
  background: transparent;
  overflow: visible;
}

/* 无外框时，分页上面那条分隔线没有依靠，改成只留间距 */
.knowledge-card.is-plain :deep(.el-pagination) {
  margin-top: 14px;
  padding: 10px 0 0;
  border-top: 0;
}

@media (max-width: 600px) {
  .knowledge-heading :deep(h1) {
    font-size: 22px;
  }

  /* 窄屏两侧留白收一点，表格才放得下 */
  .knowledge-card:not(.is-plain) :deep(.data-panel) {
    padding: 0 12px;
  }
}
</style>
