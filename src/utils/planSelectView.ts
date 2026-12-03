import type { PlanProject } from '@/types/plan'
import { PROJECT_STATUS_NAMES } from '@/utils/planStatus'

const PLAN_TITLE_DISPLAY_LIMIT = 24

export interface PlanOption {
  value: number
  label: string
}

// 做什么：把计划标题和状态拼成下拉标签
// 入参：一条计划，使用标题及状态
// 返回：超过显示上限的标题带省略号，未知状态有兜底文案
export function planOptionLabel(project: PlanProject): string {
  const characters = Array.from(project.title)
  const title = characters.length > PLAN_TITLE_DISPLAY_LIMIT
    ? characters.slice(0, PLAN_TITLE_DISPLAY_LIMIT).join('') + '…'
    : project.title
  return `${title} · ${PROJECT_STATUS_NAMES[project.status] ?? '未知状态'}`
}

// 做什么：保留服务端顺序整理选项，并标记失效的选中项
// 入参：计划列表和当前选中编号
// 返回：选项列表与失效标记；未选择时不会标为失效
export function buildPlanOptions(
  projects: PlanProject[], selectedId: number | null,
): { options: PlanOption[]; orphan: boolean } {
  const options = projects.map((project) => ({ value: project.id, label: planOptionLabel(project) }))
  const orphan = selectedId !== null && !projects.some((project) => project.id === selectedId)
  return { options, orphan }
}
