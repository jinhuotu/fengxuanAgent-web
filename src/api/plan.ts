/** 本人工作进度平台的接口封装。 */
import http from '@/api/http'
import type { ApiResponse } from '@/types/api'
import type { ChatSession } from '@/types/chat'
import type {
  ArtifactCreatePayload, ArtifactFromMessagePayload, ArtifactItem, ArtifactPage, ArtifactUpdatePayload,
  DailyLog, DailyLogPayload, DailyToday, DeletedResult, GoalCreatePayload, KeyResult, KeyResultCreatePayload,
  PlanGoal, PlanOverview, PlanProject, PlanTask, ProjectBases, ProjectCreatePayload, StudyItemRow, StudyOverview,
  TaskCreatePayload, TaskUpdatePayload,
} from '@/types/plan'

const PLAN_PATH = '/plan'
const CHAT_SESSIONS_PATH = '/chat/sessions'
const GOALS_PATH = '/goals'
const PROJECTS_PATH = '/projects'
const TASKS_PATH = '/tasks'
const STUDY_PATH = '/study'
const DAILY_PATH = '/daily'
const BASES_PATH = '/bases'
const ARTIFACTS_PATH = '/artifacts'
const OVERVIEW_PATH = '/overview'
const FROM_MESSAGE_PATH = '/from-message'
const REQUEST = { suppressErrorMessage: true, redirectOnUnauthorized: true }

// 做什么：读取本人全部目标及关键结果进度
// 入参：无，凭证由请求封装提供
// 返回：目标列表；未登录时按统一规则跳转
export async function listGoals(): Promise<PlanGoal[]> {
  const response = await http.get<ApiResponse<{ items: PlanGoal[] }>>(`${PLAN_PATH}${GOALS_PATH}`, REQUEST)
  return response.data.data.items
}

// 做什么：新建一个目标
// 入参：周期、标题、说明与进度来源
// 返回：新目标；失败抛给页面提示
export async function createGoal(payload: GoalCreatePayload): Promise<PlanGoal> {
  const response = await http.post<ApiResponse<PlanGoal>>(`${PLAN_PATH}${GOALS_PATH}`, payload, REQUEST)
  return response.data.data
}

// 做什么：修改目标上明确提交的字段
// 入参：目标编号与要改的字段
// 返回：修改后的目标；失败抛给页面提示
export async function updateGoal(
  id: number, payload: Partial<GoalCreatePayload> & { status?: number },
): Promise<PlanGoal> {
  const response = await http.patch<ApiResponse<PlanGoal>>(`${PLAN_PATH}${GOALS_PATH}/${id}`, payload, REQUEST)
  return response.data.data
}

// 做什么：删除目标及其关键结果
// 入参：目标编号
// 返回：删除标记；失败抛给页面提示
export async function deleteGoal(id: number): Promise<DeletedResult> {
  const response = await http.delete<ApiResponse<DeletedResult>>(`${PLAN_PATH}${GOALS_PATH}/${id}`, REQUEST)
  return response.data.data
}

// 做什么：在目标下新增关键结果
// 入参：目标编号与关键结果内容
// 返回：新关键结果；失败抛给页面提示
export async function createKeyResult(goalId: number, payload: KeyResultCreatePayload): Promise<KeyResult> {
  const response = await http.post<ApiResponse<KeyResult>>(
    `${PLAN_PATH}${GOALS_PATH}/${goalId}/key-results`, payload, REQUEST,
  )
  return response.data.data
}

// 做什么：更新关键结果的当前值
// 入参：关键结果编号与要改的字段
// 返回：更新后的关键结果；失败抛给页面提示
export async function updateKeyResult(
  id: number, payload: Partial<KeyResultCreatePayload>,
): Promise<KeyResult> {
  const response = await http.patch<ApiResponse<KeyResult>>(`${PLAN_PATH}/key-results/${id}`, payload, REQUEST)
  return response.data.data
}

// 做什么：按类型读取工作计划或学习主题
// 入参：类型（一工作，二学习，空为全部）
// 返回：计划列表；失败抛给页面提示
export async function listProjects(kind?: number): Promise<PlanProject[]> {
  const response = await http.get<ApiResponse<{ items: PlanProject[] }>>(`${PLAN_PATH}${PROJECTS_PATH}`, {
    ...REQUEST, params: kind ? { kind } : {},
  })
  return response.data.data.items
}

// 做什么：新建工作计划或学习主题
// 入参：类型、标题、所属目标与日期
// 返回：新计划；失败抛给页面提示
export async function createProject(payload: ProjectCreatePayload): Promise<PlanProject> {
  const response = await http.post<ApiResponse<PlanProject>>(`${PLAN_PATH}${PROJECTS_PATH}`, payload, REQUEST)
  return response.data.data
}

// 做什么：删除计划及其任务与学习单元
// 入参：计划编号
// 返回：删除标记；失败抛给页面提示
export async function deleteProject(id: number): Promise<DeletedResult> {
  const response = await http.delete<ApiResponse<DeletedResult>>(`${PLAN_PATH}${PROJECTS_PATH}/${id}`, REQUEST)
  return response.data.data
}

// 做什么：读取任务，可按计划或状态筛选
// 入参：计划编号与状态（都可不传）
// 返回：任务列表；失败抛给页面提示
export async function listTasks(projectId?: number, status?: number): Promise<PlanTask[]> {
  const params: Record<string, number> = {}
  if (projectId) params.project_id = projectId
  if (status) params.status = status
  const response = await http.get<ApiResponse<{ items: PlanTask[] }>>(`${PLAN_PATH}${TASKS_PATH}`, {
    ...REQUEST, params,
  })
  return response.data.data.items
}

// 做什么：新建任务
// 入参：所属计划、标题、优先级与日期
// 返回：新任务；失败抛给页面提示
export async function createTask(payload: TaskCreatePayload): Promise<PlanTask> {
  const response = await http.post<ApiResponse<PlanTask>>(`${PLAN_PATH}${TASKS_PATH}`, payload, REQUEST)
  return response.data.data
}

// 做什么：更新任务状态或字段
// 入参：任务编号与要改的字段
// 返回：更新后的任务；失败抛给页面提示
export async function updateTask(id: number, payload: TaskUpdatePayload): Promise<PlanTask> {
  const response = await http.patch<ApiResponse<PlanTask>>(`${PLAN_PATH}${TASKS_PATH}/${id}`, payload, REQUEST)
  return response.data.data
}

// 做什么：删除任务
// 入参：任务编号
// 返回：删除标记；失败抛给页面提示
export async function deleteTask(id: number): Promise<DeletedResult> {
  const response = await http.delete<ApiResponse<DeletedResult>>(`${PLAN_PATH}${TASKS_PATH}/${id}`, REQUEST)
  return response.data.data
}

// 做什么：读取今日复习清单与各学习主题进度
// 入参：无，凭证由请求封装提供
// 返回：学习概览；失败抛给页面提示
export async function getStudyOverview(): Promise<StudyOverview> {
  const response = await http.get<ApiResponse<StudyOverview>>(`${PLAN_PATH}${STUDY_PATH}`, REQUEST)
  return response.data.data
}

// 做什么：在学习主题下新增知识点
// 入参：学习主题编号与知识点名称
// 返回：新知识点；失败抛给页面提示
export async function createStudyItem(projectId: number, title: string): Promise<StudyItemRow> {
  const response = await http.post<ApiResponse<StudyItemRow>>(
    `${PLAN_PATH}${STUDY_PATH}/items`, { project_id: projectId, title }, REQUEST,
  )
  return response.data.data
}

// 做什么：提交一次复习结果，答对升档、答错退档
// 入参：知识点编号与是否掌握
// 返回：更新后的知识点；失败抛给页面提示
export async function reviewStudyItem(id: number, remembered: boolean): Promise<StudyItemRow> {
  const response = await http.post<ApiResponse<StudyItemRow>>(
    `${PLAN_PATH}${STUDY_PATH}/items/${id}/review`, { remembered }, REQUEST,
  )
  return response.data.data
}

// 做什么：删除一个知识点
// 入参：知识点编号
// 返回：删除标记；失败抛给页面提示
export async function deleteStudyItem(id: number): Promise<DeletedResult> {
  const response = await http.delete<ApiResponse<DeletedResult>>(`${PLAN_PATH}${STUDY_PATH}/items/${id}`, REQUEST)
  return response.data.data
}

// 做什么：读取今天的填写状态、今日任务、本周打卡和连续天数
// 入参：无，凭证由请求封装提供
// 返回：今日概览；失败抛给页面提示
export async function getDailyToday(): Promise<DailyToday> {
  const response = await http.get<ApiResponse<DailyToday>>(`${PLAN_PATH}${DAILY_PATH}/today`, REQUEST)
  return response.data.data
}

// 做什么：读取最近的每日记录，用于时间线
// 入参：返回条数
// 返回：按日期倒序的记录；失败抛给页面提示
export async function listRecentDailyLogs(limit = 8): Promise<DailyLog[]> {
  const response = await http.get<ApiResponse<{ items: DailyLog[] }>>(`${PLAN_PATH}${DAILY_PATH}/recent`, {
    ...REQUEST, params: { limit },
  })
  return response.data.data.items
}

// 做什么：按日期保存或覆盖每日记录
// 入参：记录日期与填写内容
// 返回：保存后的记录；失败抛给页面提示
export async function saveDailyLog(date: string, payload: DailyLogPayload): Promise<DailyLog> {
  const response = await http.put<ApiResponse<DailyLog>>(`${PLAN_PATH}${DAILY_PATH}/${date}`, payload, REQUEST)
  return response.data.data
}

// 做什么：读取计划已关联的资料库编号
// 入参：计划编号
// 返回：按展示顺序排好的知识库编号；计划不可见时抛给页面
export async function getProjectBases(projectId: number): Promise<number[]> {
  const response = await http.get<ApiResponse<ProjectBases>>(
    `${PLAN_PATH}${PROJECTS_PATH}/${projectId}${BASES_PATH}`, REQUEST,
  )
  return response.data.data.knowledge_base_ids
}

// 做什么：整体替换计划的关联资料库
// 入参：计划编号与按展示顺序排列的知识库编号
// 返回：后端确认的新编号；失败抛给页面提示
export async function setProjectBases(projectId: number, knowledgeBaseIds: number[]): Promise<number[]> {
  const response = await http.put<ApiResponse<ProjectBases>>(
    `${PLAN_PATH}${PROJECTS_PATH}/${projectId}${BASES_PATH}`,
    { knowledge_base_ids: knowledgeBaseIds }, REQUEST,
  )
  return response.data.data.knowledge_base_ids
}

// 做什么：读取工作台首页的今日计数与近期列表
// 入参：无，凭证由请求封装提供
// 返回：今日计数、任务、进行中计划、近期文档与成果
export async function getPlanOverview(): Promise<PlanOverview> {
  const response = await http.get<ApiResponse<PlanOverview>>(`${PLAN_PATH}${OVERVIEW_PATH}`, REQUEST)
  return response.data.data
}

// 做什么：保存这一问按哪个计划走
// 入参：会话编号、计划编号或表示清除的 null
// 返回：更新后的会话；保存失败交给页面显示在胶囊上
export async function updateSessionPlanProject(sessionId: number, projectId: number | null): Promise<ChatSession> {
  const response = await http.put<ApiResponse<ChatSession>>(
    `${CHAT_SESSIONS_PATH}/${sessionId}/plan-project`, { project_id: projectId }, { suppressErrorMessage: true },
  )
  return response.data.data
}

// 做什么：手工新建一条成果
// 入参：标题、正文、可空计划与格式
// 返回：成果详情；标题或正文超限、计划不可见时抛给页面
export async function createArtifact(payload: ArtifactCreatePayload): Promise<ArtifactItem> {
  const response = await http.post<ApiResponse<ArtifactItem>>(`${PLAN_PATH}${ARTIFACTS_PATH}`, payload, REQUEST)
  return response.data.data
}

// 做什么：把一条已完成的助手回答存成成果
// 入参：会话编号、消息编号与可空标题
// 返回：成果详情；回答不可用时抛给页面提示
export async function createArtifactFromMessage(payload: ArtifactFromMessagePayload): Promise<ArtifactItem> {
  const response = await http.post<ApiResponse<ArtifactItem>>(
    `${PLAN_PATH}${ARTIFACTS_PATH}${FROM_MESSAGE_PATH}`, payload, REQUEST,
  )
  return response.data.data
}

// 做什么：分页读取本人的成果摘要
// 入参：可空计划筛选、页码与每页条数
// 返回：摘要分页；失败抛给页面提示
export async function listArtifacts(projectId?: number, page = 1, pageSize = 20): Promise<ArtifactPage> {
  const params: Record<string, number> = { page, page_size: pageSize }
  if (projectId) params.project_id = projectId
  const response = await http.get<ApiResponse<ArtifactPage>>(`${PLAN_PATH}${ARTIFACTS_PATH}`, {
    ...REQUEST, params,
  })
  return response.data.data
}

// 做什么：读取成果正文
// 入参：成果编号
// 返回：成果详情；不存在或不属于本人时抛给页面
export async function getArtifact(id: number): Promise<ArtifactItem> {
  const response = await http.get<ApiResponse<ArtifactItem>>(`${PLAN_PATH}${ARTIFACTS_PATH}/${id}`, REQUEST)
  return response.data.data
}

// 做什么：修改成果的提交字段
// 入参：成果编号与要改的字段（计划传 null 表示清空关联）
// 返回：修改后的成果；失败抛给页面提示
export async function updateArtifact(id: number, payload: ArtifactUpdatePayload): Promise<ArtifactItem> {
  const response = await http.patch<ApiResponse<ArtifactItem>>(
    `${PLAN_PATH}${ARTIFACTS_PATH}/${id}`, payload, REQUEST,
  )
  return response.data.data
}

// 做什么：删除成果
// 入参：成果编号
// 返回：删除标记；失败抛给页面提示
export async function deleteArtifact(id: number): Promise<DeletedResult> {
  const response = await http.delete<ApiResponse<DeletedResult>>(`${PLAN_PATH}${ARTIFACTS_PATH}/${id}`, REQUEST)
  return response.data.data
}
