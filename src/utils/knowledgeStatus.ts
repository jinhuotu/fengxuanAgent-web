/** 知识库表格使用的状态与文案。 */
type DocumentStatusTone = 'ready' | 'pending' | 'failed'
type DocumentStatusLabel = { text: string; tone: DocumentStatusTone }

const documentStatuses: Partial<Record<number, DocumentStatusLabel>> = {
  1: { text: '待切分', tone: 'pending' },
  2: { text: '解析中', tone: 'pending' },
  3: { text: '切分中', tone: 'pending' },
  4: { text: '建索引中', tone: 'pending' },
  5: { text: '可检索', tone: 'ready' },
  6: { text: '处理失败', tone: 'failed' },
}

// 做什么：把后端数字状态转成可读文字和展示颜色
// 入参：文档的数字状态
// 返回：状态文字和颜色；未知值使用弱化样式
export function documentStatusLabel(status: number): DocumentStatusLabel {
  return documentStatuses[status] ?? { text: '未知状态', tone: 'pending' }
}

const READY_STATUS = 5
const FAILED_STATUS = 6

// 做什么：判断一篇文档是否已经有终态，不再需要轮询
// 入参：文档的数字状态
// 返回：可检索或处理失败时为 true，其余处理中的状态为 false
export function isDocumentSettled(status: number): boolean {
  return status === READY_STATUS || status === FAILED_STATUS
}

// 做什么：判断当前列表里是否还有需要等待的文档
// 入参：当前页的文档列表（只用到状态字段）
// 返回：存在处理中的文档时为 true
export function hasProcessingDocuments(documents: ReadonlyArray<{ status: number }>): boolean {
  return documents.some((document) => !isDocumentSettled(document.status))
}

// 做什么：决定失败行的提示文案
// 入参：文档状态和失败原因
// 返回：失败行显示原因，原因缺失时给兜底文案；其他状态返回空字符串
export function documentFailureText(status: number, failureReason: string | null): string {
  if (status !== FAILED_STATUS) return ''
  return failureReason?.trim() || '解析失败，可点击重试'
}

// 做什么：为库的文档数加上单位
// 入参：文档数量
// 返回：带篇数单位的文案
export function formatDocumentCount(count: number): string {
  return `${count} 篇`
}

// 做什么：为原文切片显示字符起止位置
// 入参：切片的起点和终点
// 返回：字符区间文案；负数、非整数或终点未超出起点时显示异常
export function formatChunkSpan(chunk: { char_start: number; char_end: number }): string {
  const { char_start: start, char_end: end } = chunk
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) {
    return '字符区间异常'
  }
  return `字符 ${start}–${end}`
}

// 做什么：格式化原文抽屉的切片总数
// 入参：接口返回的总段数
// 返回：带段数单位的文案
export function formatChunkCount(count: number): string {
  return `共 ${count} 段`
}

// 做什么：判断改名是否会让后端重切（返回状态 1 表示标题无法就地替换 heading）
// 入参：改名接口返回的文档状态
// 返回：需要重新切分时的提示文案，直接改成功时为普通提示
export function documentRenameNotice(status: number): string {
  return status === 1 ? '已改名，正在重新切分' : '已改名'
}

// 做什么：显示服务器返回的日期和小时分钟
// 入参：服务器的 ISO 时间字符串
// 返回：日期加空格和时分
export function formatKnowledgeTime(isoTime: string): string {
  return isoTime.replace('T', ' ').slice(0, 16)
}

// 做什么：只取月和日，给卡片这类窄空间用
// 入参：服务器的 ISO 时间字符串
// 返回：月-日；格式不对时返回空字符串
export function formatKnowledgeDate(isoTime: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(isoTime) ? isoTime.slice(5, 10) : ''
}

// 做什么：按 Unicode 字符计算已经输入的长度
// 入参：需要计数的原文，包含空白
// 返回：字符数，不修改原文
export function countKnowledgeCharacters(content: string): number {
  // 新手注意：按完整字符计数，表情不会因占两个 UTF-16 位置而算成两个字。
  return Array.from(content).length
}

const fileTypeLabels: Partial<Record<number, string>> = {
  1: '文本', 2: 'PDF', 3: 'Word', 4: 'PPT', 5: 'Excel', 6: '图片', 7: '视频',
}
const fileSourceLabels: Partial<Record<number, string>> = { 1: '上传文件', 2: '粘贴文本', 3: '链接抓取' }
const BYTES_PER_KB = 1024
const BYTES_PER_MB = 1024 * 1024

// 做什么：把后端的文件类型编号转成可读名称
// 入参：文件类型编号
// 返回：文本、PDF 等名称；未知编号显示"未知"
export function fileTypeLabel(fileType: number): string {
  return fileTypeLabels[fileType] ?? '未知'
}

// 做什么：把文档来源编号转成可读名称
// 入参：来源编号
// 返回：上传文件、粘贴文本或链接抓取
export function documentSourceLabel(sourceType: number): string {
  return fileSourceLabels[sourceType] ?? '未知来源'
}

// 做什么：把字节数换成便于阅读的大小
// 入参：原始字节数，粘贴文本时为空
// 返回：B/KB/MB 文案；空值显示破折号
export function formatFileSize(size: number | null): string {
  if (size === null) return '—'
  if (size < BYTES_PER_KB) return `${size} B`
  if (size < BYTES_PER_MB) return `${(size / BYTES_PER_KB).toFixed(1)} KB`
  return `${(size / BYTES_PER_MB).toFixed(1)} MB`
}
