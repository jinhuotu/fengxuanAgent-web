/** 工作进度平台的目标、计划、任务、学习与每日记录类型。 */

export interface KeyResult {
  id: number
  title: string
  metric_unit: string
  start_value: number
  target_value: number
  current_value: number
  progress: number
}

export interface PlanGoal {
  id: number
  period_type: number
  period_label: string
  title: string
  description: string | null
  status: number
  progress_mode: number
  manual_progress: number
  progress: number
  project_count: number
  key_results: KeyResult[]
}

export interface PlanProject {
  id: number
  kind: number
  title: string
  description: string | null
  goal_id: number | null
  start_date: string | null
  end_date: string | null
  status: number
  progress: number
  task_total: number
  task_done: number
  // 关联资料库的编号与数量；老接口没返回时按空处理
  knowledge_base_ids?: number[]
  knowledge_base_count?: number
}

export interface PlanTask {
  id: number
  project_id: number | null
  project_title: string | null
  title: string
  note: string | null
  status: number
  priority: number
  planned_date: string | null
  due_date: string | null
  done_at: string | null
  actual_minutes: number | null
}

export interface StudyItemRow {
  id: number
  project_id: number
  project_title: string
  title: string
  mastery: number
  review_stage: number
  next_review_date: string | null
  last_reviewed_at: string | null
}

export interface StudyProjectSummary {
  id: number
  title: string
  learned: number
  total: number
  next_review_date: string | null
}

export interface StudyOverview {
  review_today: StudyItemRow[]
  projects: StudyProjectSummary[]
  items: StudyItemRow[]
}

export interface DailyLog {
  log_date: string
  note: string
  study_minutes: number
  study_gain: string | null
  study_project_ids: number[]
  study_project_titles: string[]
}

export interface WeekMark {
  log_date: string
  has_log: boolean
}

export interface DailyToday {
  today: DailyLog | null
  tasks: PlanTask[]
  week: WeekMark[]
  streak: number
}

export interface GoalCreatePayload {
  period_type: number
  period_label: string
  title: string
  description?: string | null
  progress_mode?: number
  manual_progress?: number
}

export interface KeyResultCreatePayload {
  title: string
  metric_unit: string
  start_value: number
  target_value: number
  current_value: number
}

export interface ProjectCreatePayload {
  kind: number
  title: string
  description?: string | null
  goal_id?: number | null
  start_date?: string | null
  end_date?: string | null
  status?: number
}

export interface TaskCreatePayload {
  project_id?: number | null
  title: string
  note?: string | null
  priority?: number
  planned_date?: string | null
  due_date?: string | null
}

export interface TaskUpdatePayload {
  status?: number
  title?: string
  note?: string | null
  priority?: number
  project_id?: number | null
  planned_date?: string | null
  due_date?: string | null
}

export interface DailyLogPayload {
  note: string
  study_minutes: number
  study_gain: string | null
  study_project_ids: number[]
}

export interface DeletedResult {
  deleted: boolean
}

/** 计划关联的资料库；顺序即展示顺序，整体替换。 */
export interface ProjectBases {
  knowledge_base_ids: number[]
}

/** 成果列表行：只有摘要，不带正文。 */
export interface ArtifactSummary {
  id: number
  title: string
  project_id: number | null
  project_title: string | null
  // 1 来自对话，2 手工创建
  source_kind: number
  summary: string
  created_at: string
}

/** 成果详情：多出正文、格式与溯源。 */
export interface ArtifactItem extends ArtifactSummary {
  content: string
  // 1 Markdown，2 纯文本
  format: number
  source_session_id: number | null
  source_message_id: number | null
  updated_at: string
}

export interface ArtifactPage {
  items: ArtifactSummary[]
  total: number
  page: number
  page_size: number
}

export interface ArtifactCreatePayload {
  title: string
  content: string
  project_id?: number | null
  format?: number
}

export interface ArtifactFromMessagePayload {
  session_id: number
  message_id: number
  title?: string | null
  project_id?: number | null
}

export interface ArtifactUpdatePayload {
  title?: string
  content?: string
  project_id?: number | null
  format?: number
}

/** 首页今日计数：到期未完成、今日完成、是否已写记录。 */
export interface OverviewToday {
  due_open: number
  done: number
  log_saved: boolean
}

export interface OverviewTask {
  id: number
  title: string
  priority: number
  status: number
  due_date: string | null
  project_title: string | null
}

export interface OverviewProject {
  id: number
  title: string
  progress: number
  task_total: number
  task_done: number
  end_date: string | null
}

export interface OverviewDocument {
  id: number
  title: string
  knowledge_base_name: string
  status: number
  updated_at: string
}

export interface OverviewArtifact {
  id: number
  title: string
  project_title: string | null
  created_at: string
}

/** 工作台首页一次取回的数据。 */
export interface PlanOverview {
  date: string
  today: OverviewToday
  tasks: OverviewTask[]
  projects: OverviewProject[]
  documents: OverviewDocument[]
  artifacts: OverviewArtifact[]
}
