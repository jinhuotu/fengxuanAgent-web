/** AI 对话的公开类型；与后端 schemas/chat.py 对齐。 */
export type ChatRole = 'user' | 'assistant'
export type ChatStatus = 'generating' | 'completed' | 'failed' | 'interrupted'

export interface ChatSession {
  id: number
  title: string
  created_at: string
  updated_at: string
  history_version: number
  active_request_id: string | null
  generation_expires_at: string | null
  knowledge_base_id?: number | null
  plan_project_id?: number | null
}

/** 引用来源：一为知识库文档切片，二为用户成果切片。 */
export type ReferenceSourceKind = 1 | 2

/** 本轮回答引用的切片；字段与后端 references 事件对齐。 */
export interface ChatReference {
  index: number
  chunk_id: number
  // 升级前保存的历史快照没有来源字段，按文档切片展示
  document_id: number | null
  heading_path: string
  char_start: number
  char_end: number
  score: number
  source_kind?: ReferenceSourceKind
  artifact_id?: number | null
}

export interface ChatMessage {
  id: number
  request_id: string
  role: ChatRole
  content: string
  status: ChatStatus
  model: string | null
  finish_reason: string | null
  error_code: string | null
  created_at: string
  references?: ChatReference[]
  agent_run_id?: number | null
}

export interface ChatPage<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

export interface ChatHistory extends ChatPage<ChatMessage> {
  session: ChatSession
}

export interface ChatRequestResult {
  request_id: string
  question: ChatMessage
  answer: ChatMessage
  session_busy: boolean
  can_retry: boolean
  history_version: number
  active_request_id: string | null
}

export interface ChatDeleteResult {
  session_id: number
  deleted_messages: number
}

export interface ChatClearResult {
  deleted_sessions: number
  deleted_messages: number
}

export type ChatEvent =
  | { event: 'context'; payload: { message: string; retained_rounds: number; latest_round_omitted: boolean } }
  | { event: 'references'; payload: { items: ChatReference[] } }
  | { event: 'started'; payload: { request_id: string; assistant_id: number } }
  | { event: 'delta'; payload: { content: string } }
  | { event: 'completed'; payload: { assistant_id: number; finish_reason: string } }
  | { event: 'error'; payload: { code: number; message: string } }
  | { event: 'interrupted'; payload: { message: string } }
  | { event: 'ping'; payload: Record<string, never> }
  | AgentEvent

export type AgentStepStatus = 'running' | 'ok' | 'failed' | 'skipped'
export type AgentRunStatus = 2 | 3 | 4 | 5

export interface AgentRunEventPayload {
  run_id: number
  kind: number
  project_id: number | null
  project_title: string
  step_total: number
}

export interface AgentStepEventPayload {
  run_id: number
  step_id: number
  seq: number
  role: number
  status: AgentStepStatus
  attempt: number
  artifact_id?: number | null
  summary?: string
  elapsed_ms?: number
}

export interface AgentToolEventPayload {
  run_id: number
  step_id: number
  name: string
  summary: string
  count: number
  elapsed_ms: number
}

export interface AgentDoneEventPayload {
  run_id: number
  status: number
  degrade_reason: string | null
  elapsed_ms: number
  step_count: number
  evidence_count: number
  artifact_id: number | null
}

export type AgentEvent =
  | { event: 'agent_run'; payload: AgentRunEventPayload }
  | { event: 'agent_step'; payload: AgentStepEventPayload }
  | { event: 'agent_tool'; payload: AgentToolEventPayload }
  | { event: 'agent_done'; payload: AgentDoneEventPayload }

export interface AgentToolTrace {
  step_id: number
  name: string
  summary: string
  count: number
  elapsed_ms: number
}

export interface AgentStepTrace {
  step_id: number
  seq: number
  role: number
  status: AgentStepStatus
  attempt: number
  summary: string | null
  elapsed_ms: number | null
  artifact_id: number | null
  tools: AgentToolTrace[]
}

export interface AgentRunTrace {
  run_id: number
  project_title: string
  step_total: number
  steps: AgentStepTrace[]
  status: AgentRunStatus | null
  degrade_reason: string | null
  elapsed_ms: number | null
  evidence_count: number | null
  artifact_id: number | null
}

export interface ChatRunDetail {
  run: {
    id: number
    status: number
    project_title: string
    step_count: number
    degrade_reason: string | null
    elapsed_ms: number | null
    evidence_count: number | null
    artifact_id?: number | null
    [key: string]: unknown
  }
  steps: {
    id: number
    seq: number
    role: number
    status: number
    attempt: number
    summary?: string | null
    elapsed_ms?: number | null
    artifact_id?: number | null
    [key: string]: unknown
  }[]
  tool_calls: {
    step_id: number
    name: string
    params: string
    result_count: number
    elapsed_ms: number
    status: number
    [key: string]: unknown
  }[]
}

