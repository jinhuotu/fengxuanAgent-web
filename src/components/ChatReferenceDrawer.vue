<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ReferenceDetail } from '@/utils/chatReferences'

const props = defineProps<{
  visible: boolean
  loading: boolean
  error: string
  detail: ReferenceDetail | null
}>()
const emit = defineEmits<{ 'update:visible': [visible: boolean] }>()

const mark = ref<HTMLElement | null>(null)

// 做什么：把纯文本正文按命中区间切成三段，Markdown 成果直接交渲染结果
// 入参：无，使用抽屉当前详情
// 返回：前文、命中段、后文；无高亮时命中段为空
const segments = computed(() => {
  const detail = props.detail
  if (!detail || detail.html) return null
  if (!detail.highlight) return { before: detail.content, hit: '', after: '' }
  const { start, end } = detail.highlight
  return { before: detail.content.slice(0, start), hit: detail.content.slice(start, end), after: detail.content.slice(end) }
})

// 做什么：纯文本成果打开后滚到命中那一段，长正文不必自己找
// 入参：最新详情与抽屉可见状态
// 返回：无；没有高亮或抽屉关闭时不动滚动
watch([() => props.detail, () => props.visible], async ([detail, visible]) => {
  if (!visible || !detail?.highlight) return
  await nextTick()
  mark.value?.scrollIntoView({ block: 'center' })
})
</script>

<template>
  <el-drawer :model-value="visible" :title="detail?.title ?? '参考资料原文'"
    size="min(720px, 100%)" direction="rtl" append-to-body @update:model-value="emit('update:visible', $event)">
    <p v-if="loading" class="reference-status" role="status">正在加载引用原文…</p>
    <div v-else-if="error" class="reference-error">
      <el-alert :title="error" type="error" :closable="false" show-icon />
      <el-button @click="emit('update:visible', false)">关闭</el-button>
    </div>
    <template v-else-if="detail">
      <div class="reference-meta">
        <span v-for="chip in detail.chips" :key="chip" class="meta-chip">{{ chip }}</span>
      </div>
      <div v-if="detail.quote" class="reference-quote">
        <span class="quote-label">引用片段</span>
        <p class="quote-text">{{ detail.quote }}</p>
      </div>
      <div v-if="detail.html" class="reference-body markdown-body" v-html="detail.html"></div>
      <p v-else-if="segments" class="reference-body reference-plain">{{ segments.before }}<mark v-if="segments.hit"
          ref="mark" class="reference-hit">{{ segments.hit }}</mark>{{ segments.after }}</p>
    </template>
  </el-drawer>
</template>

<style scoped>
.reference-status {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 13px;
}

/* 三个小标签：来源、字符范围、相关度，一行能扫完 */
.reference-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.meta-chip {
  padding: 3px 10px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-pill);
  background: var(--color-canvas);
  color: var(--color-text-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

/* 成果被引用的那一段：先给原文，再给整篇，核对时才不用通篇找 */
.reference-quote {
  margin-bottom: 12px;
  padding: 12px 14px;
  border: 1px solid var(--color-line);
  border-left: 3px solid var(--color-accent);
  border-radius: var(--radius-control);
  background: var(--color-accent-soft);
}

.quote-label {
  display: block;
  margin-bottom: 6px;
  color: var(--color-accent);
  font-size: 12px;
}

.quote-text {
  margin: 0;
  color: var(--color-text);
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.reference-body {
  margin: 0;
  max-height: 60vh;
  overflow-y: auto;
  padding: 16px 18px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
  background: var(--color-canvas);
  color: var(--color-text);
  font-size: 14px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}

.reference-plain {
  white-space: pre-wrap;
  tab-size: 4;
}

/* 命中段只用一层浅底，别抢正文的阅读节奏 */
.reference-hit {
  border-radius: 3px;
  background: var(--color-accent-soft);
  color: inherit;
}

.reference-error {
  display: grid;
  justify-items: start;
  gap: 12px;
}
</style>
