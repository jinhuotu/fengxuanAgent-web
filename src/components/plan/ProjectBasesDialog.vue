<script setup lang="ts">
/**
 * 计划挂资料库：一个计划可以挂多个知识库，整体替换。
 * 为什么放在工作进度里而不是知识库页：用户想到"这个项目要参考哪些资料"时，
 * 人是在项目卡片前面，不在资料管理页。
 */
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { listKnowledgeBases } from '@/api/knowledge'
import { getProjectBases, setProjectBases } from '@/api/plan'
import type { KnowledgeBase } from '@/types/knowledge'
import { loadKnowledgeBasePages } from '@/utils/knowledgePages'

const props = defineProps<{
  visible: boolean
  projectId: number
  projectTitle: string
}>()
const emit = defineEmits<{ 'update:visible': [visible: boolean]; saved: [count: number] }>()

// 与后端 PROJECT_BASE_LIMIT 一致
const BASE_LIMIT = 10
const PAGE_SIZE = 50
const MAX_PAGES = 4

const bases = ref<KnowledgeBase[]>([])
const selectedIds = ref<number[]>([])
const loading = ref(false)
const saving = ref(false)
const loadError = ref('')
const truncated = ref(false)

const reachedLimit = computed(() => selectedIds.value.length >= BASE_LIMIT)

// 做什么：读取可选知识库和这个计划已经挂上的编号
// 入参：无，使用传入的计划编号
// 返回：无；失败时弹窗里给出重试
async function load(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const [page, linked] = await Promise.all([
      loadKnowledgeBasePages((p, size) => listKnowledgeBases(p, size), PAGE_SIZE, MAX_PAGES),
      getProjectBases(props.projectId),
    ])
    bases.value = page.items
    truncated.value = page.truncated
    // 只保留仍存在的库，避免已删除的编号被原样提交回去
    const available = new Set(page.items.map((base) => base.id))
    selectedIds.value = linked.filter((id) => available.has(id))
  } catch {
    loadError.value = '加载资料库失败，请重试'
  } finally {
    loading.value = false
  }
}

// 做什么：在勾选变化时守住上限
// 入参：勾选后的编号列表
// 返回：无；超限时回退并提示
function onSelectionChange(next: number[]): void {
  if (next.length > BASE_LIMIT) {
    ElMessage.warning(`一个计划最多关联 ${BASE_LIMIT} 个资料库`)
    selectedIds.value = next.slice(0, BASE_LIMIT)
    return
  }
  selectedIds.value = next
}

// 做什么：整体替换保存
// 入参：无，读取勾选状态
// 返回：无；成功后关闭并通知父组件刷新数量
async function save(): Promise<void> {
  if (saving.value) return
  saving.value = true
  try {
    const ids = await setProjectBases(props.projectId, selectedIds.value)
    ElMessage.success(ids.length ? `已关联 ${ids.length} 个资料库` : '已清空关联资料库')
    emit('saved', ids.length)
    emit('update:visible', false)
  } catch {
    ElMessage.error('保存关联失败，请重试')
  } finally {
    saving.value = false
  }
}

// 做什么：每次打开都重新取一次，避免用上一次的旧数据
// 入参：弹窗可见性和计划编号
// 返回：无
watch(() => [props.visible, props.projectId], ([visible]) => {
  if (visible) void load()
}, { immediate: true })
</script>

<template>
  <el-dialog :model-value="visible" :title="`关联资料 · ${projectTitle}`" width="520px"
    @update:model-value="emit('update:visible', $event)">
    <section v-if="loading" class="dialog-state">正在加载资料库…</section>
    <section v-else-if="loadError" class="dialog-state">
      <p>{{ loadError }}</p>
      <el-button @click="load">重新加载</el-button>
    </section>
    <template v-else>
      <p class="dialog-hint">
        勾选这个计划要参考的资料库，最多 {{ BASE_LIMIT }} 个。对话选中该计划时，资料就从这里来。
      </p>
      <el-checkbox-group :model-value="selectedIds" class="base-list" @update:model-value="onSelectionChange($event as number[])">
        <el-checkbox v-for="base in bases" :key="base.id" :value="base.id" class="base-item"
          :disabled="reachedLimit && !selectedIds.includes(base.id)">
          <span class="base-name">{{ base.name }}</span>
          <span class="base-count">{{ base.document_count }} 篇</span>
        </el-checkbox>
      </el-checkbox-group>
      <p v-if="!bases.length" class="dialog-state">还没有资料库，先去知识库页建一个。</p>
      <p v-else-if="truncated" class="dialog-hint">资料库较多，这里只列出前 {{ bases.length }} 个。</p>
      <p v-else class="dialog-hint">已选 {{ selectedIds.length }} / {{ BASE_LIMIT }}</p>
    </template>
    <template #footer>
      <el-button @click="emit('update:visible', false)">取消</el-button>
      <el-button class="ink-button" :loading="saving" :disabled="loading || !!loadError" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.dialog-state {
  padding: 28px 0;
  text-align: center;
  color: var(--color-text-muted);
}

.dialog-hint {
  margin: 0 0 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-muted);
}

.base-list {
  display: grid;
  gap: 2px;
  max-height: 320px;
  overflow-y: auto;
}

.base-item {
  display: flex;
  align-items: center;
  width: 100%;
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--radius-control);
}

.base-item:hover {
  background: var(--color-hover);
}

.base-name {
  font-size: 13px;
  color: var(--color-text);
}

.base-count {
  margin-left: 8px;
  font-size: 11px;
  color: var(--color-text-faint);
}
</style>
