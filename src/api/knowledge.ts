/** 本人知识库、文档与会话选库接口。 */
import http from '@/api/http'
import type { AxiosProgressEvent } from 'axios'
import type { ApiResponse } from '@/types/api'
import type { ChatSession } from '@/types/chat'
import { isVideoFilename, VIDEO_RECEIVE_MINUTES } from '@/utils/knowledgeFileType'
import type {
  KnowledgeBase, KnowledgeBaseCreate, KnowledgeBaseDeleteResult, KnowledgeBaseUpdate, KnowledgeChunkDetail,
  KnowledgeChunkPage, KnowledgeDocument, KnowledgeDocumentCreate, KnowledgeDocumentDeleteResult,
  KnowledgeDocumentTaskStatus, KnowledgeFileType, KnowledgeFileUploadAccepted, KnowledgePage,
} from '@/types/knowledge'

const KNOWLEDGE_BASES_PATH = '/knowledge-bases'
const KNOWLEDGE_CHUNKS_PATH = '/knowledge-chunks'
const CHAT_SESSIONS_PATH = '/chat/sessions'
const DOCUMENTS_PATH = '/documents'
const FILE_PATH = '/file'
const FILE_TYPES_PATH = '/file-types'
const CHUNKS_PATH = '/chunks'
const STATUS_PATH = '/status'
const RETRY_PATH = '/retry'
const MANAGEMENT_REQUEST = { suppressErrorMessage: true, redirectOnUnauthorized: true }
// 新手注意：文件上传现在只等"接收完成"，解析在后台队列里跑，所以超时按接收预算算，不再把排队和解析时间加进来。
const DOCUMENT_UPLOAD_TIMEOUT_MS = 120000
const RECEIVE_MARGIN_MS = 60000
const MILLISECONDS_PER_MINUTE = 60000
const VIDEO_UPLOAD_TIMEOUT_MS = VIDEO_RECEIVE_MINUTES * MILLISECONDS_PER_MINUTE + RECEIVE_MARGIN_MS

// 做什么：为不同类型的上传保留接收文件的等待时间
// 入参：浏览器所选文件名
// 返回：Axios 的端到端等待毫秒数
function fileUploadTimeout(filename: string): number {
  // 视频体积上限 200 MB，接收预算和后端一样按 5 分钟加一分钟余量；其他文件 10 MB 只要 2 分钟
  return isVideoFilename(filename) ? VIDEO_UPLOAD_TIMEOUT_MS : DOCUMENT_UPLOAD_TIMEOUT_MS
}

// 做什么：分页读取本人可用的知识库
// 入参：从一开始的页码、每页条数及是否在登录失效时统一跳转
// 返回：知识库分页；失败交给页面展示
export async function listKnowledgeBases(
  page: number, pageSize: number, redirectOnUnauthorized = false,
): Promise<KnowledgePage<KnowledgeBase>> {
  const response = await http.get<ApiResponse<KnowledgePage<KnowledgeBase>>>(KNOWLEDGE_BASES_PATH, {
    params: { page, page_size: pageSize }, suppressErrorMessage: true, redirectOnUnauthorized,
  })
  return response.data.data
}

// 做什么：读取后端真实支持的文件类型，供上传区渲染类型卡片
// 入参：无
// 返回：类型编号、名称、后缀、是否启用与未启用说明
export async function listKnowledgeFileTypes(): Promise<KnowledgeFileType[]> {
  const response = await http.get<ApiResponse<KnowledgeFileType[]>>(
    `${KNOWLEDGE_BASES_PATH}${FILE_TYPES_PATH}`, MANAGEMENT_REQUEST,
  )
  return response.data.data
}

// 做什么：建立一个本人的知识库
// 入参：已校验的名称和可空说明
// 返回：新库的公开字段；失败抛给页面
export async function createKnowledgeBase(payload: KnowledgeBaseCreate): Promise<KnowledgeBase> {
  const response = await http.post<ApiResponse<KnowledgeBase>>(KNOWLEDGE_BASES_PATH, payload, MANAGEMENT_REQUEST)
  return response.data.data
}

// 做什么：分页读取指定知识库的文档
// 入参：知识库编号、页码及每页条数
// 返回：文档分页；库不存在或请求失败时抛出错误
export async function listKnowledgeDocuments(
  id: number, page: number, pageSize: number,
): Promise<KnowledgePage<KnowledgeDocument>> {
  const response = await http.get<ApiResponse<KnowledgePage<KnowledgeDocument>>>(
    `${KNOWLEDGE_BASES_PATH}/${id}${DOCUMENTS_PATH}`,
    { ...MANAGEMENT_REQUEST, params: { page, page_size: pageSize } },
  )
  return response.data.data
}

// 做什么：把用户输入的纯文本交给后端保存与切分
// 入参：知识库编号、文档标题和原始正文
// 返回：已保存文档的公开字段；失败抛给页面
export async function uploadKnowledgeDocument(id: number, payload: KnowledgeDocumentCreate): Promise<KnowledgeDocument> {
  const response = await http.post<ApiResponse<KnowledgeDocument>>(
    `${KNOWLEDGE_BASES_PATH}/${id}${DOCUMENTS_PATH}`, payload, MANAGEMENT_REQUEST,
  )
  return response.data.data
}

// 做什么：将单个文件发给后端，只完成接收与入队
// 入参：知识库编号、浏览器所选文件和可选的发送进度回调
// 返回：202 的待处理文档（含 document_id）；解析结果要靠轮询列表或状态接口获取
export async function uploadKnowledgeDocumentFile(
  id: number, file: File, onUploadProgress?: (event: AxiosProgressEvent) => void,
): Promise<KnowledgeFileUploadAccepted> {
  const body = new FormData()
  // 新手注意：FormData 像带标签的信封，浏览器根据字段自动设置 multipart 边界。
  body.append('file', file)
  const timeout = fileUploadTimeout(file.name)
  const response = await http.post<ApiResponse<KnowledgeFileUploadAccepted>>(
    `${KNOWLEDGE_BASES_PATH}/${id}${DOCUMENTS_PATH}${FILE_PATH}`, body,
    { ...MANAGEMENT_REQUEST, timeout, onUploadProgress },
  )
  return response.data.data
}

// 做什么：删除本人的知识库并读取级联影响数量
// 入参：知识库编号
// 返回：删除文档和切片数及清空的会话数；失败抛给页面
export async function deleteKnowledgeBase(id: number): Promise<KnowledgeBaseDeleteResult> {
  const response = await http.delete<ApiResponse<KnowledgeBaseDeleteResult>>(
    `${KNOWLEDGE_BASES_PATH}/${id}`, MANAGEMENT_REQUEST,
  )
  return response.data.data
}

// 做什么：删除指定知识库的一篇文档及其切片
// 入参：知识库编号和文档编号
// 返回：文档编号和删除的切片数；失败抛给页面
export async function deleteKnowledgeDocument(id: number, documentId: number): Promise<KnowledgeDocumentDeleteResult> {
  const response = await http.delete<ApiResponse<KnowledgeDocumentDeleteResult>>(
    `${KNOWLEDGE_BASES_PATH}/${id}${DOCUMENTS_PATH}/${documentId}`, MANAGEMENT_REQUEST,
  )
  return response.data.data
}

// 做什么：修改本人知识库的名称或说明
// 入参：知识库编号与要改的字段（说明传空串等于清空）
// 返回：修改后的完整库条目；空白名 422、库不可见 404/4001
export async function updateKnowledgeBase(id: number, payload: KnowledgeBaseUpdate): Promise<KnowledgeBase> {
  const response = await http.patch<ApiResponse<KnowledgeBase>>(
    `${KNOWLEDGE_BASES_PATH}/${id}`, payload, MANAGEMENT_REQUEST,
  )
  return response.data.data
}

// 做什么：查询单篇文档当前的处理状态
// 入参：知识库编号和文档编号
// 返回：状态、失败原因与更新时间；响应禁用了缓存，可放心轮询
export async function getKnowledgeDocumentStatus(
  id: number, documentId: number,
): Promise<KnowledgeDocumentTaskStatus> {
  const response = await http.get<ApiResponse<KnowledgeDocumentTaskStatus>>(
    `${KNOWLEDGE_BASES_PATH}/${id}${DOCUMENTS_PATH}/${documentId}${STATUS_PATH}`, MANAGEMENT_REQUEST,
  )
  return response.data.data
}

// 做什么：修改文档标题
// 入参：知识库编号、文档编号和新标题
// 返回：文档公开条目；处理中 409/4013，需要重切时返回状态 1
export async function renameKnowledgeDocument(
  id: number, documentId: number, title: string,
): Promise<KnowledgeDocument> {
  const response = await http.patch<ApiResponse<KnowledgeDocument>>(
    `${KNOWLEDGE_BASES_PATH}/${id}${DOCUMENTS_PATH}/${documentId}`, { title }, MANAGEMENT_REQUEST,
  )
  return response.data.data
}

// 做什么：把处理失败的文档重新排队
// 入参：知识库编号和文档编号
// 返回：202 新入队或 200 已在队列中的任务状态；原件已清理时为 409/4014
export async function retryKnowledgeDocument(
  id: number, documentId: number,
): Promise<KnowledgeDocumentTaskStatus> {
  const response = await http.post<ApiResponse<KnowledgeDocumentTaskStatus>>(
    `${KNOWLEDGE_BASES_PATH}/${id}${DOCUMENTS_PATH}/${documentId}${RETRY_PATH}`, null, MANAGEMENT_REQUEST,
  )
  return response.data.data
}

// 做什么：分页读取文档的原文切片
// 入参：知识库编号、文档编号、页码和每页条数
// 返回：包含正文和偏移的切片页；失败抛给页面
export async function listKnowledgeDocumentChunks(
  id: number, documentId: number, page: number, pageSize: number,
): Promise<KnowledgeChunkPage> {
  const response = await http.get<ApiResponse<KnowledgeChunkPage>>(
    `${KNOWLEDGE_BASES_PATH}/${id}${DOCUMENTS_PATH}/${documentId}${CHUNKS_PATH}`,
    { ...MANAGEMENT_REQUEST, params: { page, page_size: pageSize } },
  )
  return response.data.data
}

// 做什么：按全局编号读取一条对话引用的原文
// 入参：引用的切片编号
// 返回：切片正文、文档标题及原文偏移；失败抛给页面处理
export async function getKnowledgeChunk(chunkId: number): Promise<KnowledgeChunkDetail> {
  const response = await http.get<ApiResponse<KnowledgeChunkDetail>>(
    `${KNOWLEDGE_CHUNKS_PATH}/${chunkId}`, MANAGEMENT_REQUEST,
  )
  return response.data.data
}

// 做什么：保存指定会话的知识库选择
// 入参：会话编号和知识库编号，null 表示清除
// 返回：后端确认的会话；失败抛给页面处理
export async function updateSessionKnowledgeBase(sessionId: number, knowledgeBaseId: number | null): Promise<ChatSession> {
  const response = await http.put<ApiResponse<ChatSession>>(
    `${CHAT_SESSIONS_PATH}/${sessionId}/knowledge-base`,
    { knowledge_base_id: knowledgeBaseId },
    { suppressErrorMessage: true },
  )
  return response.data.data
}
