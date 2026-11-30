/** 知识库与文档的公开响应和写入请求。 */
export interface KnowledgeBase {
  id: number
  name: string
  description: string | null
  document_count: number
  created_at: string
}

export interface KnowledgeDocument {
  id: number
  title: string
  char_count: number
  status: number
  // 来源：1 上传文件，2 粘贴文本，3 URL 抓取
  source_type: number
  // 文件类型：1 文本，2 PDF，3 Word，4 PPT，5 Excel，6 图片，7 视频
  file_type: number
  file_name: string | null
  file_size: number | null
  created_at: string
  // 解析失败的原因，仅状态为 6 时有值；列表接口已直接返回，不必逐行再查
  failure_reason: string | null
}

// 上传文件只完成接收，后端返回 202 的待处理文档（比列表项多一个 document_id）
export interface KnowledgeFileUploadAccepted extends KnowledgeDocument {
  document_id: number
}

export interface KnowledgeDocumentTaskStatus {
  document_id: number
  status: number
  failure_reason: string | null
  updated_at: string
}

export interface KnowledgeFileType {
  kind: number
  name: string
  extensions: string[]
  enabled: boolean
  note: string | null
}

export interface KnowledgePage<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

export interface KnowledgeChunk {
  id: number
  chunk_index: number
  heading_path: string
  char_start: number
  char_end: number
  content: string
}

export type KnowledgeChunkPage = KnowledgePage<KnowledgeChunk>

export interface KnowledgeChunkDetail {
  chunk_id: number
  knowledge_base_id: number
  document_id: number
  document_title: string
  chunk_index: number
  heading_path: string
  char_start: number
  char_end: number
  content: string
}

export interface KnowledgeBaseDeleteResult {
  id: number
  deleted_documents: number
  deleted_chunks: number
  cleared_sessions: number
}

export interface KnowledgeDocumentDeleteResult {
  id: number
  deleted_chunks: number
}

export interface KnowledgeBaseCreate {
  name: string
  description: string | null
}

export interface KnowledgeDocumentCreate {
  title: string
  content: string
}

// 只提交要改的字段：名称不能为空，说明传空串表示清空
export interface KnowledgeBaseUpdate {
  name?: string
  description?: string
}
