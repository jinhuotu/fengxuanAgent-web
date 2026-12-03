import type { ChatSession } from '@/types/chat'

// 做什么：把服务端返回的两个选择字段写回原会话
// 入参：会话列表、目标编号和服务端返回的选择字段，字段缺失时按 null 处理
// 返回：找到并写回时为 true；找不到时为 false，列表保持原样
export function applySessionSelection(
  sessions: ChatSession[], sessionId: number, saved: Pick<ChatSession, 'knowledge_base_id' | 'plan_project_id'>,
): boolean {
  const session = sessions.find((item) => item.id === sessionId)
  if (!session) return false
  session.knowledge_base_id = saved.knowledge_base_id ?? null
  session.plan_project_id = saved.plan_project_id ?? null
  return true
}
