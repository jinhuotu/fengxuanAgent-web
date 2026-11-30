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

