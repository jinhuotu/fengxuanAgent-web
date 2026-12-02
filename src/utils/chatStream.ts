/** SSE 解码只处理传输帧；不读取 token，不操作页面。 */
import type { AgentStepStatus, ChatEvent, ChatReference } from '@/types/chat'

const MAX_FRAME_CHARACTERS = 100000

// 做什么：检查未知对象是否为可读取的字典
// 入参：从 JSON 解析得到的未知值
// 返回：普通非空对象返回 true，其他类型返回 false
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 做什么：校验不同 SSE 事件的必要字段
// 入参：事件名称和 JSON 对象
// 返回：合法时转换为事件类型，未知或不合法时抛明确异常
function validatedEvent(event: string, payload: unknown): ChatEvent {
  if (!isRecord(payload)) throw new Error('对话事件格式异常')
  if (event === 'context') return validatedContextNotice(payload)
  if (event === 'references') return validatedReferences(payload)
  if (event === 'agent_run') return validatedAgentRun(payload)
  if (event === 'agent_step') return validatedAgentStep(payload)
  if (event === 'agent_tool') return validatedAgentTool(payload)
  if (event === 'agent_done') return validatedAgentDone(payload)
  if (event === 'ping') return { event, payload: {} }
  if (event === 'delta' && typeof payload.content === 'string') return { event, payload: { content: payload.content } }
  if (event === 'started' && typeof payload.request_id === 'string' && typeof payload.assistant_id === 'number') {
    return { event, payload: { request_id: payload.request_id, assistant_id: payload.assistant_id } }
  }
  if (event === 'completed' && typeof payload.assistant_id === 'number' && typeof payload.finish_reason === 'string') {
    return { event, payload: { assistant_id: payload.assistant_id, finish_reason: payload.finish_reason } }
  }
  if (event === 'interrupted' && typeof payload.message === 'string') return { event, payload: { message: payload.message } }
  if (event === 'error' && typeof payload.code === 'number' && typeof payload.message === 'string') {
    return { event, payload: { code: payload.code, message: payload.message } }
  }
  throw new Error('对话事件格式异常')
}

// 做什么：检查编号、条数和耗时是否达到各自的整数下限
// 入参：未知字段值和允许的最小值
// 返回：符合要求的数字为真，小数或其他类型为假
function isIntegerAtLeast(value: unknown, minimum: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= minimum
}

// 做什么：校验可空的正整数编号
// 入参：未知的编号字段
// 返回：正整数或 null 为真，缺省和其他值为假
function isNullableId(value: unknown): value is number | null {
  return value === null || isIntegerAtLeast(value, 1)
}

// 做什么：识别实时工序的四种状态
// 入参：未知的状态字段
// 返回：协议允许的字符串为真
function isAgentStepStatus(value: unknown): value is AgentStepStatus {
  return value === 'running' || value === 'ok' || value === 'failed' || value === 'skipped'
}

// 做什么：校验工单开始事件
// 入参：已解析的载荷
// 返回：原字段组成的事件；字段不符时抛协议错误
function validatedAgentRun(payload: Record<string, unknown>): ChatEvent {
  const { run_id, kind, project_id, project_title, step_total } = payload
  if (!isIntegerAtLeast(run_id, 1) || !isIntegerAtLeast(kind, 1) || !isNullableId(project_id) ||
      typeof project_title !== 'string' || !isIntegerAtLeast(step_total, 1)) {
    throw new Error('对话事件格式异常')
  }
  return { event: 'agent_run', payload: { run_id, kind, project_id, project_title, step_total } }
}

// 做什么：校验工序编号、状态及终态才可能携带的字段
// 入参：已解析的载荷
// 返回：保留可选字段有无的事件；字段不符时抛协议错误
function validatedAgentStep(payload: Record<string, unknown>): ChatEvent {
  const { run_id, step_id, seq, role, status, attempt, artifact_id, summary, elapsed_ms } = payload
  if (!isIntegerAtLeast(run_id, 1) || !isIntegerAtLeast(step_id, 1) || !isIntegerAtLeast(seq, 1) ||
      !isIntegerAtLeast(attempt, 1) || !isIntegerAtLeast(role, 1) || role > 4 || !isAgentStepStatus(status) ||
      (artifact_id !== undefined && !isNullableId(artifact_id)) ||
      (summary !== undefined && typeof summary !== 'string') ||
      (elapsed_ms !== undefined && !isIntegerAtLeast(elapsed_ms, 0))) {
    throw new Error('对话事件格式异常')
  }
  return { event: 'agent_step', payload: {
    run_id, step_id, seq, role, status, attempt,
    ...(artifact_id === undefined ? {} : { artifact_id }),
    ...(summary === undefined ? {} : { summary }),
    ...(elapsed_ms === undefined ? {} : { elapsed_ms }),
  } }
}

// 做什么：校验工具名称、摘要及查询统计
// 入参：已解析的载荷
// 返回：原字段组成的事件；字段不符时抛协议错误
function validatedAgentTool(payload: Record<string, unknown>): ChatEvent {
  const { run_id, step_id, name, summary, count, elapsed_ms } = payload
  if (!isIntegerAtLeast(run_id, 1) || !isIntegerAtLeast(step_id, 1) || typeof name !== 'string' ||
      typeof summary !== 'string' || !isIntegerAtLeast(count, 0) || !isIntegerAtLeast(elapsed_ms, 0)) {
    throw new Error('对话事件格式异常')
  }
  return { event: 'agent_tool', payload: { run_id, step_id, name, summary, count, elapsed_ms } }
}

// 做什么：校验工单终态与统计数字
// 入参：已解析的载荷
// 返回：原字段组成的事件；字段不符时抛协议错误
function validatedAgentDone(payload: Record<string, unknown>): ChatEvent {
  const { run_id, status, degrade_reason, elapsed_ms, step_count, evidence_count, artifact_id } = payload
  if (!isIntegerAtLeast(run_id, 1) || !isIntegerAtLeast(status, 2) || status > 5 ||
      (degrade_reason !== null && typeof degrade_reason !== 'string') ||
      !isIntegerAtLeast(elapsed_ms, 0) || !isIntegerAtLeast(step_count, 0) ||
      !isIntegerAtLeast(evidence_count, 0) || !isNullableId(artifact_id)) {
    throw new Error('对话事件格式异常')
  }
  return { event: 'agent_done', payload: { run_id, status, degrade_reason, elapsed_ms, step_count, evidence_count, artifact_id } }
}

// 做什么：校验历史裁剪提示，避免坏字段进入当前会话状态
// 入参：未知的上下文提示对象
// 返回：合法提示事件；字段缺失或矛盾时抛协议错误
function validatedContextNotice(payload: Record<string, unknown>): ChatEvent {
  if (typeof payload.message !== 'string' || typeof payload.retained_rounds !== 'number' ||
      !Number.isInteger(payload.retained_rounds) || payload.retained_rounds < 0 || typeof payload.latest_round_omitted !== 'boolean') {
    throw new Error('对话上下文提示格式异常')
  }
  if (payload.latest_round_omitted && payload.retained_rounds !== 0) throw new Error('对话上下文提示格式异常')
  return { event: 'context', payload: { message: payload.message, retained_rounds: payload.retained_rounds,
    latest_round_omitted: payload.latest_round_omitted } }
}

// 做什么：校验文档或成果引用，避免坏字段进入会话状态
// 入参：未知的引用条目
// 返回：合法时返回引用对象；字段缺失或类型不符时抛协议错误
function validatedReference(item: unknown): ChatReference {
  if (!isRecord(item) || typeof item.heading_path !== 'string') throw new Error('对话引用事件格式异常')
  const numbers = ['index', 'chunk_id', 'char_start', 'char_end', 'score'] as const
  const values = numbers.map((key) => item[key])
  if (!values.every((value) => typeof value === 'number' && Number.isFinite(value))) {
    throw new Error('对话引用事件格式异常')
  }
  const [index, chunkId, charStart, charEnd, score] = values as [number, number, number, number, number]
  if (!Number.isInteger(index) || !Number.isInteger(chunkId) ||
      !Number.isInteger(charStart) || !Number.isInteger(charEnd) || charEnd <= charStart) {
    throw new Error('对话引用事件格式异常')
  }
  const reference = { index, chunk_id: chunkId, heading_path: item.heading_path,
    char_start: charStart, char_end: charEnd, score }
  if (item.source_kind === 2) {
    if (item.document_id !== null || !isIntegerAtLeast(item.artifact_id, 1)) throw new Error('对话引用事件格式异常')
    return { ...reference, document_id: null, source_kind: 2, artifact_id: item.artifact_id }
  }
  if (typeof item.document_id !== 'number' || !Number.isInteger(item.document_id)) throw new Error('对话引用事件格式异常')
  return { ...reference, document_id: item.document_id }
}

// 做什么：校验本轮知识库引用事件，只保留展示所需字段
// 入参：引用事件的 JSON 对象
// 返回：合法事件；items 不是数组或任一条不合法时抛协议错误
function validatedReferences(payload: Record<string, unknown>): ChatEvent {
  if (!Array.isArray(payload.items)) throw new Error('对话引用事件格式异常')
  return { event: 'references', payload: { items: payload.items.map(validatedReference) } }
}

// 做什么：把一个完整 SSE 帧解析为已校验事件
// 入参：以空行分隔出来的一帧文本
// 返回：业务事件；纯注释返回 null，无效 JSON 或字段抛异常
function parseFrame(frame: string): ChatEvent | null {
  let eventName = ''
  const contentLines: string[] = []
  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) eventName = line.slice('event:'.length).trim()
    if (line.startsWith('data:')) contentLines.push(line.slice('data:'.length).trimStart())
  }
  if (!contentLines.length) return null
  return validatedEvent(eventName, JSON.parse(contentLines.join('\n')) as unknown)
}

// 做什么：创建能处理半帧、连续帧和 Windows 换行的流式解码器
// 入参：收到完整事件后的回调
// 返回：文本追加函数；半帧会保留到下一次追加，超限时抛异常
export function createEventDecoder(onEvent: (event: ChatEvent) => void): (text: string) => void {
  let buffered = ''
  return (text: string): void => {
    buffered += text
    buffered = buffered.replace(/\r\n/g, '\n')
    let separator = buffered.indexOf('\n\n')
    while (separator >= 0) {
      const frame = buffered.slice(0, separator)
      if (frame.length > MAX_FRAME_CHARACTERS) throw new Error('对话事件超过长度限制')
      const event = parseFrame(frame)
      if (event) onEvent(event)
      buffered = buffered.slice(separator + '\n\n'.length)
      separator = buffered.indexOf('\n\n')
    }
    if (buffered.length > MAX_FRAME_CHARACTERS) throw new Error('对话事件超过长度限制')
  }
}

