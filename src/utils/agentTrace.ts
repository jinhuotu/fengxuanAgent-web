import type {
  AgentDoneEventPayload, AgentEvent, AgentRunEventPayload, AgentRunStatus, AgentRunTrace, AgentStepEventPayload,
  AgentStepStatus, AgentStepTrace, AgentToolTrace, ChatEvent, ChatRunDetail,
} from '@/types/chat'

const DRAFT_ROLE = 3
const REPLAY_STEP_STATUS: Partial<Record<number, AgentStepStatus>> = { 1: 'running', 2: 'ok', 3: 'failed', 4: 'skipped' }
const ROLE_LABELS: Partial<Record<number, string>> = { 1: '取材', 2: '查资料', 3: '起草', 4: '核对' }
const DEGRADE_TEXT = new Map([
  ['no_library', '计划未关联资料库，已跳过查资料'],
  ['brief_invalid', '取材结果不合格式，改用固定三段式'],
  ['brief_unavailable', '取材模型不可用，改用固定三段式'],
  ['retrieval_failed', '查资料失败，已退回原检索'],
  ['empty_evidence', '计划资料库中没有检索到相关内容'],
  ['timeout', '编排超时，已回退到常规回答'],
])
const MILLISECONDS_PER_SECOND = 1000
const PRECISE_SECONDS_LIMIT = 10

// 做什么：识别能写入执行时间线的事件
// 入参：已解码的对话事件
// 返回：事件属于工单、工序、工具或编排终态时为真
export function isAgentEvent(event: ChatEvent): event is AgentEvent {
  return event.event === 'agent_run' || event.event === 'agent_step' ||
    event.event === 'agent_tool' || event.event === 'agent_done'
}

// 做什么：创建只含工单头部的时间线
// 入参：开始事件或顺序异常时可取得的头部字段
// 返回：尚未结束的新时间线
export function createTrace(payload: Pick<AgentRunEventPayload, 'run_id' | 'project_title' | 'step_total'>): AgentRunTrace {
  return {
    run_id: payload.run_id, project_title: payload.project_title, step_total: payload.step_total,
    steps: [], status: null, degrade_reason: null, elapsed_ms: null, evidence_count: null, artifact_id: null,
  }
}

// 做什么：合并同一工序的新增字段，并按顺序展示已收到的工序
// 入参：当前时间线和工序事件
// 返回：新时间线；事件缺省的字段沿用已有值
function applyStep(trace: AgentRunTrace, payload: AgentStepEventPayload): AgentRunTrace {
  const previous = trace.steps.find((step) => step.step_id === payload.step_id)
  const step: AgentStepTrace = {
    step_id: payload.step_id, seq: payload.seq, role: payload.role, status: payload.status, attempt: payload.attempt,
    summary: payload.summary ?? previous?.summary ?? null,
    elapsed_ms: payload.elapsed_ms ?? previous?.elapsed_ms ?? null,
    artifact_id: payload.artifact_id === undefined ? previous?.artifact_id ?? null : payload.artifact_id,
    tools: previous?.tools ?? [],
  }
  const steps = trace.steps.filter((item) => item.step_id !== step.step_id)
  steps.push(step)
  steps.sort((first, second) => first.seq - second.seq)
  return { ...trace, steps }
}

// 做什么：为已知工序追加一条未重复的工具调用
// 入参：当前时间线和工具的展示字段
// 返回：更新后的时间线；工序缺失或工具重复时原样返回
function applyTool(trace: AgentRunTrace, tool: AgentToolTrace): AgentRunTrace {
  const step = trace.steps.find((item) => item.step_id === tool.step_id)
  if (!step || step.tools.some((item) =>
    item.name === tool.name && item.summary === tool.summary && item.elapsed_ms === tool.elapsed_ms)) return trace
  const replacement = { ...step, tools: [...step.tools, tool] }
  return { ...trace, steps: trace.steps.map((item) => item === step ? replacement : item) }
}

// 做什么：将工单数值状态转换为终态字段
// 入参：实时或回放的工单状态编号
// 返回：四种终态之一；运行中或未知状态返回 null
function asRunStatus(status: number): AgentRunStatus | null {
  return status === 2 || status === 3 || status === 4 || status === 5 ? status : null
}

// 做什么：保存工单终态，并补齐起草工序缺失的成果入口
// 入参：当前时间线和工单终态事件
// 返回：包含终态统计的新时间线
function applyDone(trace: AgentRunTrace, payload: AgentDoneEventPayload): AgentRunTrace {
  const artifactId = payload.artifact_id
  const steps = trace.steps.map((step) => step.role === DRAFT_ROLE && step.artifact_id === null && artifactId !== null
    ? { ...step, artifact_id: artifactId } : step)
  return {
    ...trace, steps, status: asRunStatus(payload.status), degrade_reason: payload.degrade_reason,
    elapsed_ms: payload.elapsed_ms, evidence_count: payload.evidence_count, artifact_id: artifactId,
  }
}

// 新手注意：每次折叠事件都交回一份新记录，像翻到新页继续记，同一页旧记录依然能读。
// 做什么：把一条实时事件折叠进所属工单
// 入参：上一份时间线和 SSE 事件
// 返回：最新时间线；普通事件或其他工单的后续事件不改变原值
export function applyAgentEvent(trace: AgentRunTrace | null, event: AgentEvent): AgentRunTrace
export function applyAgentEvent(trace: AgentRunTrace | null, event: ChatEvent): AgentRunTrace | null
export function applyAgentEvent(trace: AgentRunTrace | null, event: ChatEvent): AgentRunTrace | null {
  if (!isAgentEvent(event)) return trace
  const { run_id } = event.payload
  if (event.event === 'agent_run') {
    if (trace?.run_id !== run_id) return createTrace(event.payload)
    return { ...trace, project_title: event.payload.project_title, step_total: event.payload.step_total }
  }
  if (trace && trace.run_id !== run_id) return trace
  const current = trace ?? createTrace({ run_id, project_title: '', step_total: 0 })
  if (event.event === 'agent_step') return applyStep(current, event.payload)
  if (event.event === 'agent_tool') {
    const { step_id, name, summary, count, elapsed_ms } = event.payload
    return applyTool(current, { step_id, name, summary, count, elapsed_ms })
  }
  return applyDone(current, event.payload)
}

// 做什么：按工序编号整理回放工具，并用结果数还原工具摘要
// 入参：回放接口的工具调用列表
// 返回：按工序编号归组的工具行
function replayTools(calls: ChatRunDetail['tool_calls']): Map<number, AgentToolTrace[]> {
  const grouped = new Map<number, AgentToolTrace[]>()
  for (const call of calls) {
    const rows = grouped.get(call.step_id) ?? []
    const result = call.status === 3 ? '查询失败' : `命中 ${call.result_count} 条`
    rows.push({
      step_id: call.step_id, name: call.name, summary: `${call.params} · ${result}`,
      count: call.result_count, elapsed_ms: call.elapsed_ms,
    })
    grouped.set(call.step_id, rows)
  }
  return grouped
}

// 做什么：把回放记录转换成和实时事件相同的展示结构
// 入参：工单、工序和工具调用
// 返回：时间线；孤立工具忽略，未知工序状态显示为跳过
export function traceFromReplay(detail: ChatRunDetail): AgentRunTrace {
  const { run, steps, tool_calls } = detail
  const tools = replayTools(tool_calls)
  const stepTraces = steps.map((step): AgentStepTrace => ({
    step_id: step.id, seq: step.seq, role: step.role, attempt: step.attempt,
    status: REPLAY_STEP_STATUS[step.status] ?? 'skipped', summary: step.summary ?? null,
    elapsed_ms: step.elapsed_ms ?? null, artifact_id: step.artifact_id ?? null, tools: tools.get(step.id) ?? [],
  })).sort((first, second) => first.seq - second.seq)
  // 工单可能只在起草工序上记录成果，回放仍需保留入口；换一份新工序对象，不回头改已经建好的列表。
  const draft = stepTraces.find((step) => step.role === DRAFT_ROLE)
  const artifactId = run.artifact_id ?? draft?.artifact_id ?? null
  const withArchive = draft && draft.artifact_id === null && artifactId !== null
    ? stepTraces.map((step) => step === draft ? { ...step, artifact_id: artifactId } : step)
    : stepTraces
  return {
    run_id: run.id, project_title: run.project_title ?? '', step_total: run.step_count || withArchive.length,
    steps: withArchive, status: asRunStatus(run.status), degrade_reason: run.degrade_reason ?? null,
    elapsed_ms: run.elapsed_ms ?? null, evidence_count: run.evidence_count ?? null, artifact_id: artifactId,
  }
}

// 做什么：给工序显示中文角色名
// 入参：角色编号
// 返回：约定的角色名；未知编号显示工序
export function roleLabel(role: number): string {
  return ROLE_LABELS[role] ?? '工序'
}

// 做什么：将耗时转换为简短的毫秒或秒文案
// 入参：可为空的毫秒数
// 返回：格式化后的耗时，无有效值时为空
export function formatElapsed(milliseconds: number | null): string {
  if (milliseconds === null || !Number.isFinite(milliseconds) || milliseconds < 0) return ''
  if (milliseconds < MILLISECONDS_PER_SECOND) return `${milliseconds}ms`
  const seconds = milliseconds / MILLISECONDS_PER_SECOND
  return seconds < PRECISE_SECONDS_LIMIT ? `${seconds.toFixed(1)}s` : `${Math.round(seconds)}s`
}

// 做什么：将后端降级原因转换成能直接展示的提示
// 入参：可为空的原因标识
// 返回：中文提示；没有降级原因时为空
export function degradeReasonText(reason: string | null): string {
  if (!reason) return ''
  return DEGRADE_TEXT.get(reason) ?? '本次编排已降级'
}

// 做什么：生成时间线折叠条的主文案
// 入参：可为空的时间线
// 返回：运行进度或结束摘要，未加载时留空
export function traceHeadline(trace: AgentRunTrace | null): string {
  if (trace === null) return ''
  const title = trace.project_title ? `按《${trace.project_title}》汇报` : '编排'
  if (trace.status === null) {
    const running = trace.steps.find((step) => step.status === 'running')
    return running ? `正在${title} · 第 ${running.seq} 步 ${roleLabel(running.role)}` : `正在${title}`
  }
  if (trace.status === 4) return `${title} · 未完成`
  if (trace.status === 5) return `${title} · 已中断`
  const description = trace.status === 3 ? '已降级' : `${trace.steps.length} 步`
  const elapsed = formatElapsed(trace.elapsed_ms)
  return elapsed ? `${title} · ${description} · ${elapsed}` : `${title} · ${description}`
}
