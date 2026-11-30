<script lang="ts">
import type { KnowledgeDocument } from '@/types/knowledge'

// 新手注意：表格行 = 后端文档 + 页面预先算好的文案；表格只负责画，不自己拼字符串
export interface DocumentRow extends KnowledgeDocument {
  statusLabel: { text: string; tone: string }
  typeLabel: string
  subLabel: string
  sizeText: string
  sizeHint: string
  failureText: string
}
</script>

<script setup lang="ts">
import { formatKnowledgeTime } from '@/utils/knowledgeStatus'

defineProps<{ rows: DocumentRow[]; deletingIds: Set<number>; retryingIds: Set<number> }>()
const emit = defineEmits<{
  preview: [row: DocumentRow]
  rename: [row: DocumentRow]
  retry: [row: DocumentRow]
  remove: [row: DocumentRow]
}>()
const statusTagType = { ready: 'success', pending: 'info', failed: 'danger' } as const
</script>

<template>
  <!-- 六列：标题下带副行（来源 · 文件名，失败时再带原因），大小与字数合一，类型、状态、时间、操作各一列 -->
  <el-table :data="rows" row-key="id" class="data-table" empty-text="这个知识库还没有文档">
    <el-table-column label="标题" min-width="220">
      <template #default="{ row }">
        <span class="doc-title">{{ row.title }}</span>
        <span class="doc-sub">{{ row.subLabel }}</span>
        <!-- 新手注意：失败原因直接写在行里，用户不用逐行悬停或点开详情也能知道为什么失败 -->
        <span v-if="row.failureText" class="doc-failure" :title="row.failureText">{{ row.failureText }}</span>
      </template>
    </el-table-column>
    <el-table-column label="类型" width="90">
      <template #default="{ row }">{{ row.typeLabel }}</template>
    </el-table-column>
    <el-table-column label="大小 / 字数" width="120" class-name="is-faint">
      <template #default="{ row }">
        <span :title="row.sizeHint">{{ row.sizeText }}</span>
      </template>
    </el-table-column>
    <el-table-column label="状态" width="110">
      <template #default="{ row }">
        <el-tooltip :content="row.failureText" :disabled="!row.failureText" placement="top">
          <el-tag :type="statusTagType[row.statusLabel.tone as keyof typeof statusTagType]">
            {{ row.statusLabel.text }}
          </el-tag>
        </el-tooltip>
      </template>
    </el-table-column>
    <el-table-column label="创建时间" width="160" class-name="is-faint">
      <template #default="{ row }">{{ formatKnowledgeTime(row.created_at) }}</template>
    </el-table-column>
    <el-table-column label="操作" width="240">
      <template #default="{ row }">
        <!-- 新手注意：只有可检索（5）的文档才有切片，处理中的文档点开只会看到空列表 -->
        <el-button link type="primary" :disabled="row.status !== 5"
          :title="row.status === 5 ? '' : '解析完成后可查看原文'"
          @click="emit('preview', row)">查看原文</el-button>
        <!-- 改名只在可检索 / 处理失败时可用：处理中的文档后端会返回 409/4013 -->
        <el-button link :disabled="!(row.status === 5 || row.status === 6)"
          :title="row.status === 5 || row.status === 6 ? '' : '文档处理中，暂不能改名'"
          @click="emit('rename', row)">改名</el-button>
        <!-- 只有失败行能重试：后端对处理中的文档会返回 409/4013 -->
        <el-button v-if="row.status === 6" link class="doc-retry" :loading="retryingIds.has(row.id)"
          @click="emit('retry', row)">重试</el-button>
        <el-button link type="danger" :loading="deletingIds.has(row.id)" @click="emit('remove', row)">删除</el-button>
      </template>
    </el-table-column>
  </el-table>
</template>

<style scoped>
.doc-title,
.doc-sub,
.doc-failure {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.doc-title {
  font-weight: 500;
}

.doc-sub {
  margin-top: 2px;
  color: var(--color-text-faint);
  font-size: 12px;
}

.doc-failure {
  margin-top: 2px;
  color: var(--color-danger);
  font-size: 12px;
}

/* 重试用强调色而不是默认警示色，和整页的墨色 / 陶土色保持同一套语言 */
:deep(.doc-retry) {
  --el-button-text-color: var(--color-accent);
  --el-button-hover-link-text-color: var(--color-ink);
}
</style>
