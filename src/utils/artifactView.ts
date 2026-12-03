/** 成果展示用的枚举文案与纯函数；页面只调用这里，不再各自手写格式化。 */
import type { PlanOverview } from '@/types/plan'

export const ARTIFACT_FORMAT_NAMES: Record<number, string> = { 1: 'Markdown', 2: '纯文本' }
export const ARTIFACT_SOURCE_NAMES: Record<number, string> = { 1: '来自对话', 2: '手工创建' }
export const ARTIFACT_FORMAT = { MARKDOWN: 1, TEXT: 2 } as const
export const ARTIFACT_TITLE_LENGTH = 100
export const ARTIFACT_CONTENT_LENGTH = 50000
// 与后端 ARTIFACT_CHAT_TITLE_LENGTH 一致：从回答取标题时最多 30 字
export const ARTIFACT_CHAT_TITLE_LENGTH = 30
// 与后端 ARTIFACT_QUESTION_TITLE_LENGTH 一致：用提问生成标题时最多 24 字
export const ARTIFACT_QUESTION_TITLE_LENGTH = 24
const TEN_THOUSAND = 10000
const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS

// 做什么：把字符数缩成一眼能读的量级
// 入参：正文字符数
// 返回：一万以下带"字"，一万以上带"万字"并保留一位小数
export function formatChars(chars: number): string {
  if (!Number.isFinite(chars) || chars <= 0) return '0 字'
  if (chars < TEN_THOUSAND) return `${Math.round(chars)} 字`
  return `${(chars / TEN_THOUSAND).toFixed(1)} 万字`
}

// 做什么：把用户提问压成一行成果标题
// 入参：提问原文与标题上限
// 返回：去掉首尾空白与尾部标点的单行文本；超过上限截断加省略号；提问为空时返回空串
export function questionTitle(question: string, limit = ARTIFACT_QUESTION_TITLE_LENGTH): string {
  const single = question.split(/\s+/).filter(Boolean).join(' ')
  const trimmed = single.replace(/[？?。.！!：:；;，,、]+$/, '')
  if (trimmed.length <= limit) return trimmed
  return `${trimmed.slice(0, limit)}…`
}

// 做什么：从用户提问或回答正文猜一个成果标题
// 入参：回答正文、本轮用户提问（可为空）与标题上限
// 返回：提问优先；没有提问时取正文首行；两者均为空时返回空串
export function suggestArtifactTitle(
  content: string, question = '', limit = ARTIFACT_CHAT_TITLE_LENGTH,
): string {
  const fromQuestion = questionTitle(question)
  if (fromQuestion) return fromQuestion
  const firstLine = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  if (!firstLine) return ''
  // 去掉标题井号、引用尖角、列表符号、加粗与行内代码，避免标题里出现"**""##"
  const plain = firstLine
    .replace(/^#{1,6}\s*/, '')
    .replace(/^[>\-*+]\s+/, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    // 回答首行常以冒号收尾（"可以从三个部分推进："），当标题时留着很难看
    .replace(/[：:，,。.、；;]+$/, '')
    .trim()
  if (plain.length <= limit) return plain
  return `${plain.slice(0, limit)}…`
}

// 做什么：把时间点说成"刚刚 / 12 分钟前 / 今天 14:20 / 11/26"
// 入参：ISO 时间字符串与当前时间（由调用方传入，便于测试）
// 返回：相对时间文本；时间无法解析时原样返回
export function relativeTimeLabel(iso: string, now: Date): string {
  const time = new Date(iso)
  if (Number.isNaN(time.getTime())) return iso
  const diff = now.getTime() - time.getTime()
  if (diff < MINUTE_MS) return '刚刚'
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)} 分钟前`
  const timeLabel = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`
  if (isSameDay(time, now)) return `今天 ${timeLabel}`
  const yesterday = new Date(now.getTime() - 24 * HOUR_MS)
  if (isSameDay(time, yesterday)) return `昨天 ${timeLabel}`
  return `${time.getMonth() + 1}/${time.getDate()}`
}

// 做什么：判断两个时间是否同一天
// 入参：两个时间对象
// 返回：年月日都相同时为 true
function isSameDay(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate()
}

// 做什么：判断首页是否一条数据都没有
// 入参：概览数据
// 返回：任务、计划、文档、成果都为空时为 true，用于显示新手引导
export function isOverviewEmpty(overview: PlanOverview): boolean {
  return !overview.tasks.length && !overview.projects.length
    && !overview.documents.length && !overview.artifacts.length
}
