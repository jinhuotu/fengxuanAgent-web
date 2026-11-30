import type { ChatMessage, ChatReference } from '@/types/chat'
import type { KnowledgeChunkDetail } from '@/types/knowledge'
import type { ArtifactItem } from '@/types/plan'
import { formatChunkSpan } from '@/utils/knowledgeStatus'
import { referenceScoreLabel } from '@/utils/knowledgeView'
import { renderMarkdown } from '@/utils/markdown'

/** 引用抽屉的统一展示数据：文档切片和成果切片都收成这一份。 */
export interface ReferenceDetail {
  title: string
  chips: string[]
  // 纯文本正文；Markdown 成果为空，改由 html 渲染
  content: string
  // Markdown 成果整篇渲染后的 HTML
  html: string | null
  // 成果被引用的那一段原文，始终按原样给出
  quote: string | null
  // 纯文本成果只能整篇取回，用命中区间在正文里标出引用那一段
  highlight: { start: number; end: number } | null
}

// 做什么：为助手消息选择它这一轮的参考资料
// 入参：当前消息、实时引用和实时请求编号
// 返回：优先返回历史快照，其次返回同轮的实时引用，否则返回空列表
export function resolveMessageReferences(
  message: ChatMessage, liveReferences: ChatReference[], liveRequestId: string,
): ChatReference[] {
  if (message.role !== 'assistant') return []
  if (message.references?.length) return message.references
  return message.request_id === liveRequestId ? liveReferences : []
}

// 做什么：判断引用来自成果还是知识库文档
// 入参：一条引用，历史快照可能没有来源字段
// 返回：成果切片为真，文档切片与旧快照为假
export function isArtifactReference(reference: ChatReference): boolean {
  return reference.source_kind === 2
}

// 做什么：夹住越界的命中区间，废区间退回整段
// 入参：成果正文长度和一条引用
// 返回：可用的起止位置；无法使用时为 null
function clampSpan(length: number, reference: ChatReference): { start: number; end: number } | null {
  const start = Math.min(Math.max(reference.char_start, 0), length)
  const end = Math.min(Math.max(reference.char_end, start), length)
  return Number.isInteger(start) && Number.isInteger(end) && end > start ? { start, end } : null
}

// 做什么：把文档切片整理成抽屉数据
// 入参：切片详情与引用相关度
// 返回：文档标题、三个标签和切片正文，不需要高亮
export function documentReferenceDetail(chunk: KnowledgeChunkDetail, score: number): ReferenceDetail {
  return {
    title: chunk.document_title,
    chips: [`片段 #${chunk.chunk_index + 1}`, formatChunkSpan(chunk), `相关度 ${referenceScoreLabel(score)}`],
    content: chunk.content,
    html: null,
    quote: null,
    highlight: null,
  }
}

// 做什么：把成果整理成抽屉数据，Markdown 走渲染、纯文本走区间高亮
// 入参：成果详情与一条成果引用
// 返回：成果标题、来源标签、引用片段和整篇正文
export function artifactReferenceDetail(artifact: ArtifactItem, reference: ChatReference): ReferenceDetail {
  const span = clampSpan(artifact.content.length, reference)
  const quote = span ? artifact.content.slice(span.start, span.end) : null
  const markdown = artifact.format === 1
  return {
    title: artifact.title,
    chips: ['成果', formatChunkSpan(reference), `相关度 ${referenceScoreLabel(reference.score)}`],
    content: markdown ? '' : artifact.content,
    html: markdown ? renderMarkdown(artifact.content) : null,
    quote,
    highlight: markdown ? null : span,
  }
}
