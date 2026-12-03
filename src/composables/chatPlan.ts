/** 只把保存成功的计划选择写回所属会话。 */
import { updateSessionPlanProject } from '@/api/plan'
import { applySessionSelection } from '@/composables/chatSelection'
import type { ChatState } from '@/composables/useChat'

// 做什么：保存计划选择并就地更新原请求对应的会话
// 入参：页面状态、计划编号或 null、页面身份检查函数
// 返回：保存完成；失败直接抛出，过期账号和页面响应不写回
export async function updatePlanProject(
  state: ChatState, projectId: number | null, pageIsCurrent: () => boolean,
): Promise<void> {
  const sessionId = state.selectedId
  if (!pageIsCurrent() || !state.sessions.some((session) => session.id === sessionId)) return
  const savedSession = await updateSessionPlanProject(sessionId, projectId)
  if (!pageIsCurrent()) return
  applySessionSelection(state.sessions, sessionId, savedSession)
}
