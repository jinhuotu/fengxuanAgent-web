<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AgentRunTrace, AgentStepTrace } from '@/types/chat'
import { degradeReasonText, formatElapsed, roleLabel, traceHeadline } from '@/utils/agentTrace'

const props = withDefaults(defineProps<{
  trace?: AgentRunTrace | null
  agentRunId?: number | null
  loading?: boolean
  error?: string
}>(), { trace: null, agentRunId: null, loading: false, error: '' })

const emit = defineEmits<{
  expand: []
  'open-artifact': [artifactId: number]
}>()

// 新手注意：自动状态像默认开关，手动按过之后就以使用者的选择为准。
const expanded = ref(props.trace?.status === null)
const manual = ref(false)

// 做什么：读取当前工单状态，供展开态跟随
// 入参：无，读取传入的时间线
// 返回：终态编号、运行中的 null 或未加载时的 undefined
function traceStatus(): AgentRunTrace['status'] | undefined {
  return props.trace?.status
}

// 做什么：在用户尚未操作时随工单状态自动开合
// 入参：新的工单状态
// 返回：无；实时任务展开，终态默认收起
function followTrace(status: ReturnType<typeof traceStatus>): void {
  if (!manual.value) expanded.value = status === null
}

watch(traceStatus, followTrace)

// 做什么：根据降级原因取得当前工单的提示
// 入参：无，读取传入的时间线
// 返回：可见提示；无降级原因为空
const degradeText = computed(() => degradeReasonText(props.trace?.degrade_reason ?? null))

// 做什么：响应用户开合，展开未加载或待核对的时间线时请求回放
// 入参：无，读取当前展开态及工单编号
// 返回：无；手动选择优先于后续实时状态
function toggleTimeline(): void {
  manual.value = true
  expanded.value = !expanded.value
  const status = props.trace?.status
  if (expanded.value && props.agentRunId && (status == null || status === 5)) {
    emit('expand')
  }
}

// 做什么：重新读取失败的执行记录
// 入参：无
// 返回：无；仅通知父层回放，保持当前展开态
function retryReplay(): void {
  emit('expand')
}

// 做什么：为缺少摘要的运行中与跳过工序提供状态文案
// 入参：要展示的工序
// 返回：后端摘要或相应状态文案，其他情况为空
function stepSummary(step: AgentStepTrace): string {
  if (step.summary) return step.summary
  if (step.status === 'running') return '进行中…'
  if (step.status === 'skipped') return '已跳过'
  return ''
}
</script>

<template>
  <section v-if="trace || agentRunId" class="agent-timeline">
    <button type="button" class="agent-toggle" :aria-expanded="expanded" @click="toggleTimeline">
      <span class="agent-headline">{{ traceHeadline(trace) || '查看执行记录' }}</span>
      <span v-if="trace?.status === 3" class="agent-badge">降级</span>
      <svg class="agent-chevron" :class="{ rotated: expanded }" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </button>

    <ol v-show="expanded" class="agent-steps">
      <li v-for="step in trace?.steps" :key="step.step_id" class="agent-step" :class="step.status">
        <span class="agent-step-dot" aria-hidden="true"></span>
        <div class="agent-step-body">
          <div class="agent-step-line">
            <span class="agent-step-name">{{ roleLabel(step.role) }}</span>
            <span class="agent-step-summary">{{ stepSummary(step) }}</span>
            <span class="agent-step-time">{{ formatElapsed(step.elapsed_ms) }}</span>
          </div>
          <div v-if="step.tools.length" class="agent-tools">
            <div v-for="(tool, toolIndex) in step.tools" :key="toolIndex" class="agent-tool">
              <span class="agent-tool-name">{{ tool.name }}</span> · <span class="agent-tool-summary">{{ tool.summary }}</span>
            </div>
          </div>
          <button v-if="step.artifact_id" type="button" class="agent-archive" @click="emit('open-artifact', step.artifact_id)">
            已存档 <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        </div>
      </li>
    </ol>

    <p v-if="expanded && degradeText" class="agent-degrade">{{ degradeText }}</p>
    <p v-if="expanded && loading" class="agent-note" role="status">正在读取执行记录…</p>
    <p v-if="expanded && trace?.status === null && !trace?.steps?.length" class="agent-note" role="status">正在执行，结束后自动补齐</p>
    <p v-if="expanded && error" class="agent-note" role="status">
      {{ error }}
      <button type="button" class="agent-retry" @click="retryReplay">重试</button>
    </p>
  </section>
</template>

<style scoped>
.agent-timeline {
  margin-bottom: 10px;
}

.agent-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 4px 10px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-pill);
  background: var(--color-canvas);
  color: var(--color-text-muted);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: border-color var(--transition-fast), color var(--transition-fast), background var(--transition-fast);
}

.agent-toggle:hover {
  border-color: var(--color-primary-light-7);
  background: var(--color-primary-light-9);
  color: var(--color-primary);
}

.agent-toggle:focus-visible,
.agent-archive:focus-visible,
.agent-retry:focus-visible {
  outline: 2px solid var(--color-primary-light-3);
  outline-offset: 2px;
}

.agent-headline,
.agent-tool-summary {
  overflow-wrap: anywhere;
}

.agent-badge {
  flex: none;
  color: var(--color-warning);
}

.agent-chevron,
.agent-archive svg {
  flex: none;
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform var(--transition-fast);
}

.agent-chevron.rotated {
  transform: rotate(180deg);
}

.agent-steps {
  margin: 4px 0 0;
  padding: 0;
  list-style: none;
}

.agent-step,
.agent-step-line {
  display: flex;
  gap: 8px;
}

.agent-step {
  padding: 6px 0;
}

.agent-step-dot {
  box-sizing: border-box;
  flex: none;
  width: 8px;
  height: 8px;
  margin-top: 5px;
  border-radius: 50%;
}

.agent-step.ok .agent-step-dot {
  background: var(--color-success);
}

.agent-step.running .agent-step-dot {
  background: var(--color-primary);
  animation: agent-step-pulse 1.4s ease-in-out infinite alternate;
}

.agent-step.failed .agent-step-dot {
  background: var(--color-danger);
}

.agent-step.skipped .agent-step-dot {
  border: 1px solid var(--color-text-faint);
}

@keyframes agent-step-pulse {
  from { opacity: 0.4; }
  to { opacity: 1; }
}

.agent-step-body {
  flex: 1;
  min-width: 0;
}

.agent-step-line {
  align-items: baseline;
}

.agent-step-name {
  flex: none;
  min-width: 52px;
  font-size: 13px;
  color: var(--color-text);
}

.agent-step-summary {
  flex: 1;
  font-size: 12px;
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}

.agent-step-time {
  flex: none;
  font-size: 12px;
  color: var(--color-text-faint);
  font-variant-numeric: tabular-nums;
}

.agent-tools {
  margin: 2px 0 4px 16px;
  padding-left: 10px;
  border-left: 1px solid var(--color-line);
}

.agent-tool {
  color: var(--color-text-faint);
  font-size: 12px;
  line-height: 1.6;
}

.agent-tool-name,
.agent-degrade,
.agent-note {
  color: var(--color-text-muted);
}

.agent-degrade,
.agent-note {
  margin: 6px 0 0;
  font-size: 12px;
}

.agent-degrade::before {
  display: inline-block;
  width: 5px;
  height: 5px;
  margin: 0 6px 2px 0;
  border-radius: 50%;
  background: var(--color-warning);
  content: '';
}

.agent-retry {
  border: 0;
  padding: 0 0 0 4px;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.agent-archive {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: 0;
  padding: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.agent-archive svg {
  width: 10px;
  height: 10px;
}

.agent-archive:hover {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.agent-archive:hover svg {
  transform: translateX(2px);
}

@media (prefers-reduced-motion: reduce) {
  .agent-step.running .agent-step-dot {
    animation: none;
  }

  .agent-chevron,
  .agent-archive svg {
    transition: none;
  }
}
</style>
