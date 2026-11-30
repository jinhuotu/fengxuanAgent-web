<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { listKnowledgeFileTypes } from '@/api/knowledge'
import { KNOWLEDGE_FILE_ACCEPT, useKnowledgeFileUpload } from '@/composables/useKnowledgeFileUpload'
import type { KnowledgeFileType } from '@/types/knowledge'
import { isVideoFilename, VIDEO_PARSE_MINUTES, VIDEO_QUEUE_MINUTES } from '@/utils/knowledgeFileType'

// 新手注意：面板常驻页面；expanded 预留给以后想收起的场景，上传进行中无论怎么设都会强制显示进度
const props = withDefaults(
  defineProps<{ knowledgeBaseId: number; disabled?: boolean; expanded?: boolean }>(), { expanded: true },
)
const emit = defineEmits<{ uploaded: [] }>()
const fileInput = ref<HTMLInputElement>()
const fileTypes = ref<KnowledgeFileType[]>([])
const typesError = ref('')
const dragging = ref(false)
const { fileUploading, uploadProgress, uploadingName, selectKnowledgeFile, uploadFile } = useKnowledgeFileUpload(
  () => props.knowledgeBaseId, async () => { emit('uploaded') },
)
const visible = computed(() => props.expanded || fileUploading.value)
const enabledTypes = computed(() => fileTypes.value.filter((item) => item.enabled))
const disabledTypes = computed(() => fileTypes.value.filter((item) => !item.enabled))
// 视频仍要排队等转写名额，只有这一档需要额外说明等待时长
const uploadingVideo = computed(() => isVideoFilename(uploadingName.value))

// 做什么：读取后端类型清单，让提示与真实解析能力一致
// 入参：无
// 返回：无；失败时只提示，不挡手动选择文件
async function loadFileTypes(): Promise<void> {
  try {
    fileTypes.value = await listKnowledgeFileTypes()
  } catch {
    typesError.value = '文件类型清单加载失败，可直接选择已支持的文件'
  }
}

// 做什么：打开系统文件选择框
// 入参：无
// 返回：无；禁用或上传中不响应
function openPicker(): void {
  if (props.disabled || fileUploading.value) return
  fileInput.value?.click()
}

// 做什么：接收拖拽进来的第一个文件并走同一条上传链路
// 入参：原生 drop 事件
// 返回：无；多文件只取第一个
async function handleDrop(event: DragEvent): Promise<void> {
  dragging.value = false
  if (props.disabled || fileUploading.value) return
  const file = event.dataTransfer?.files?.item(0)
  if (file) await uploadFile(file)
}

// 做什么：鼠标悬停在某类文件上时，列出它包含的具体后缀
// 入参：一条类型记录
// 返回：提示文案
function typeHint(item: KnowledgeFileType): string {
  return item.enabled ? `支持：${item.extensions.join('、')}` : `${item.name}：${item.note}`
}

onMounted(loadFileTypes)
</script>

<template>
  <section v-if="visible" class="upload-panel">
    <div class="drop-zone" :class="{ 'is-dragging': dragging, 'is-busy': fileUploading || disabled }"
      role="button" tabindex="0" @click="openPicker" @keydown.enter.prevent="openPicker"
      @keydown.space.prevent="openPicker" @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false" @drop.prevent="handleDrop">
      <input ref="fileInput" type="file" :accept="KNOWLEDGE_FILE_ACCEPT" hidden @change="selectKnowledgeFile" />
      <template v-if="uploadProgress">
        <p v-if="uploadProgress.transferred" class="drop-title" role="status">文件已发送，正在后台解析</p>
        <template v-else>
          <p class="drop-title">正在发送<span v-if="uploadProgress.percent !== null"> {{ uploadProgress.percent }}%</span></p>
          <progress class="upload-progress" :value="uploadProgress.percent ?? undefined" max="100" aria-label="文件上传进度" />
          <p v-if="uploadProgress.estimatedSeconds !== null" class="drop-hint">上传预计还需 {{ uploadProgress.estimatedSeconds }} 秒</p>
        </template>
        <p v-if="uploadingVideo && uploadProgress.transferred" class="drop-hint">
          视频要排队等转写名额，最多 {{ VIDEO_QUEUE_MINUTES }} 分钟，解析最多 {{ VIDEO_PARSE_MINUTES }} 分钟
        </p>
      </template>
      <template v-else>
        <p class="drop-title">{{ fileUploading ? '正在发送…' : '把文件拖到这里，或点击选择' }}</p>
        <p class="drop-hint">单个视频不超过 200 MB，其他文件不超过 10 MB；发送后自动解析，完成后可直接检索</p>
      </template>
    </div>

    <p v-if="typesError" class="types-error">{{ typesError }}</p>
    <!-- 新手注意：类型只是一行提示，不再是七张卡片；具体后缀放到悬停提示里 -->
    <ul v-else class="type-chips" aria-label="支持的文件类型">
      <li v-for="item in enabledTypes" :key="item.kind" class="type-chip" :title="typeHint(item)">{{ item.name }}</li>
      <li v-for="item in disabledTypes" :key="item.kind" class="type-chip is-disabled"
        :title="typeHint(item)">{{ item.name }}</li>
    </ul>
  </section>
</template>

<style scoped>
.upload-panel {
  display: grid;
  gap: 10px;
  margin-bottom: 20px;
}

.drop-zone {
  display: grid;
  justify-items: center;
  gap: 4px;
  padding: 18px 16px;
  border: 1.5px dashed var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  cursor: pointer;
  /* 提示文字不允许选中，否则鼠标移到字上会变成 I 形光标 */
  user-select: none;
  transition: border-color var(--transition-base), background var(--transition-base);
}

.drop-zone:hover,
.drop-zone.is-dragging {
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
}

.drop-zone.is-busy {
  cursor: not-allowed;
}

.drop-title {
  margin: 0;
  color: var(--color-ink);
  font-size: 15px;
  font-weight: 600;
}

.drop-hint {
  margin: 0;
  color: var(--color-text-faint);
  font-size: 12px;
  text-align: center;
}

.upload-progress {
  width: min(100%, 280px);
  accent-color: var(--color-accent);
}

.types-error {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 13px;
}

.type-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.type-chip {
  padding: 3px 10px;
  border-radius: var(--radius-pill);
  background: var(--color-sidebar);
  color: var(--color-text-muted);
  font-size: 12px;
  line-height: 1.5;
  cursor: default;
  user-select: none;
}

.type-chip.is-disabled {
  color: var(--color-text-faint);
  text-decoration: line-through;
}
</style>
