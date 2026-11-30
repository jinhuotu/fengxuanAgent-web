<script setup lang="ts">
/**
 * 成果沉淀：把对话回答或手写总结存成可检索的条目，挂在计划下面。
 * 只做"列表 + 读 + 改"，不在这里跑检索；检索仍发生在对话里。
 */
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'
import {
  createArtifact, deleteArtifact, getArtifact, listArtifacts, listProjects, updateArtifact,
} from '@/api/plan'
import type { ArtifactItem, ArtifactSummary, PlanProject } from '@/types/plan'
import {
  ARTIFACT_CONTENT_LENGTH, ARTIFACT_FORMAT, ARTIFACT_FORMAT_NAMES, ARTIFACT_SOURCE_NAMES,
  ARTIFACT_TITLE_LENGTH, formatChars, relativeTimeLabel,
} from '@/utils/artifactView'
import { PLAN_KIND } from '@/utils/planStatus'
import { renderMarkdown } from '@/utils/markdown'

const PAGE_SIZE = 20
const FORMAT_CHOICES = [ARTIFACT_FORMAT.MARKDOWN, ARTIFACT_FORMAT.TEXT]
const EMPTY_PROJECT = 0

const items = ref<ArtifactSummary[]>([])
const total = ref(0)
const page = ref(1)
const projects = ref<PlanProject[]>([])
const filterProjectId = ref(EMPTY_PROJECT)
const loading = ref(false)
const loadError = ref('')

const detailVisible = ref(false)
const detail = ref<ArtifactItem | null>(null)
const detailLoading = ref(false)

const editorVisible = ref(false)
const editorMode = ref<'create' | 'edit'>('create')
const editorId = ref(0)
const editorSaving = ref(false)
const editorFormRef = ref<FormInstance>()
const editorForm = reactive({
  title: '', content: '', project_id: null as number | null, format: ARTIFACT_FORMAT.MARKDOWN as number,
})
const editorRules: FormRules = {
  title: [{ required: true, whitespace: true, max: ARTIFACT_TITLE_LENGTH, message: `请输入 1–${ARTIFACT_TITLE_LENGTH} 字的标题`, trigger: 'blur' }],
  content: [{ required: true, whitespace: true, max: ARTIFACT_CONTENT_LENGTH, message: `请输入 1–${ARTIFACT_CONTENT_LENGTH} 字的正文`, trigger: 'blur' }],
}

const now = ref(new Date())
const detailHtml = computed(() => (
  detail.value && detail.value.format === ARTIFACT_FORMAT.MARKDOWN
    ? renderMarkdown(detail.value.content)
    : ''
))

// 做什么：按当前筛选与页码读取成果摘要和计划列表
// 入参：无，读取筛选状态
// 返回：无；失败时页面内提供重试
async function load(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    const [result, projectList] = await Promise.all([
      listArtifacts(filterProjectId.value || undefined, page.value, PAGE_SIZE),
      projects.value.length ? Promise.resolve(projects.value) : listProjects(PLAN_KIND.WORK),
    ])
    items.value = result.items
    total.value = result.total
    projects.value = projectList
    now.value = new Date()
  } catch {
    loadError.value = '加载成果失败，请重试'
  } finally {
    loading.value = false
  }
}

// 做什么：切换计划筛选并回到第一页
// 入参：无，读取下拉框
// 返回：无，重新取数
async function onFilterChange(): Promise<void> {
  page.value = 1
  await load()
}

// 做什么：翻页
// 入参：目标页码
// 返回：无，重新取数
async function onPageChange(next: number): Promise<void> {
  page.value = next
  await load()
}

// 做什么：打开成果详情并取正文
// 入参：成果编号
// 返回：无；失败时提示并保持抽屉关闭
async function openDetail(id: number): Promise<void> {
  detailLoading.value = true
  detailVisible.value = true
  try {
    detail.value = await getArtifact(id)
    now.value = new Date()
  } catch {
    detailVisible.value = false
    ElMessage.error('读取成果失败，请重试')
  } finally {
    detailLoading.value = false
  }
}

// 做什么：打开新建弹窗
// 入参：可预设计划编号
// 返回：无；表单回到空状态
function openCreate(projectId: number | null = null): void {
  editorMode.value = 'create'
  editorId.value = 0
  editorForm.title = ''
  editorForm.content = ''
  editorForm.project_id = projectId
  editorForm.format = ARTIFACT_FORMAT.MARKDOWN
  editorVisible.value = true
}

// 做什么：打开编辑弹窗并填入现有内容
// 入参：当前详情
// 返回：无
function openEdit(): void {
  if (!detail.value) return
  editorMode.value = 'edit'
  editorId.value = detail.value.id
  editorForm.title = detail.value.title
  editorForm.content = detail.value.content
  editorForm.project_id = detail.value.project_id
  editorForm.format = detail.value.format
  editorVisible.value = true
}

// 做什么：提交新建或编辑
// 入参：无，读取弹窗表单
// 返回：无；成功后关闭弹窗并刷新列表
async function submitEditor(): Promise<void> {
  if (!editorFormRef.value) return
  const valid = await editorFormRef.value.validate().catch(() => false)
  if (!valid) return
  editorSaving.value = true
  const payload = {
    title: editorForm.title.trim(),
    content: editorForm.content,
    project_id: editorForm.project_id ?? null,
    format: editorForm.format,
  }
  try {
    if (editorMode.value === 'create') {
      const created = await createArtifact(payload)
      ElMessage.success('成果已保存')
      page.value = 1
      editorVisible.value = false
      await load()
      await openDetail(created.id)
    } else {
      const updated = await updateArtifact(editorId.value, payload)
      detail.value = updated
      ElMessage.success('成果已更新')
      editorVisible.value = false
      await load()
    }
  } catch {
    ElMessage.error(editorMode.value === 'create' ? '保存失败，请检查内容长度' : '更新失败，请重试')
  } finally {
    editorSaving.value = false
  }
}

// 做什么：确认后删除成果
// 入参：成果摘要或详情
// 返回：无；取消或失败都保留成果
async function removeArtifact(artifact: ArtifactSummary): Promise<void> {
  try {
    await ElMessageBox.confirm(`删除成果「${artifact.title}」？`, '删除成果', {
      confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning',
    })
  } catch {
    // 用户取消，不做任何改动。
    return
  }
  try {
    await deleteArtifact(artifact.id)
    ElMessage.success('成果已删除')
    if (detail.value?.id === artifact.id) detailVisible.value = false
    // 删掉当前页最后一条时退回上一页，避免停在空页
    if (items.value.length === 1 && page.value > 1) page.value -= 1
    await load()
  } catch {
    ElMessage.error('删除失败，请重试')
  }
}

// 做什么：把时间显示成"刚刚 / 今天 14:20"
// 入参：ISO 时间
// 返回：相对时间文本
function timeLabel(iso: string): string {
  return relativeTimeLabel(iso, now.value)
}

onMounted(load)
</script>

<template>
  <div class="panel-shell">
    <header class="panel-toolbar">
      <h2>成果沉淀 <small>{{ total }} 条</small></h2>
      <div class="toolbar-actions">
        <el-select v-model="filterProjectId" class="project-filter" placeholder="全部计划" clearable
          @change="onFilterChange">
          <el-option label="全部计划" :value="EMPTY_PROJECT" />
          <el-option v-for="project in projects" :key="project.id" :label="project.title" :value="project.id" />
        </el-select>
        <el-button class="ink-button" @click="openCreate()">新建成果</el-button>
      </div>
    </header>

    <section v-if="loadError" class="panel-state">
      <p>{{ loadError }}</p>
      <el-button @click="load">重新加载</el-button>
    </section>
    <section v-else-if="loading" class="panel-state">正在加载成果…</section>

    <template v-else>
      <div class="artifact-grid">
        <article v-for="artifact in items" :key="artifact.id" class="artifact-card">
          <header class="artifact-head">
            <button type="button" class="artifact-title" @click="openDetail(artifact.id)">{{ artifact.title }}</button>
            <span class="artifact-source">{{ ARTIFACT_SOURCE_NAMES[artifact.source_kind] }}</span>
          </header>
          <p class="artifact-summary">{{ artifact.summary }}</p>
          <footer class="artifact-meta">
            <span>{{ artifact.project_title || '未挂计划' }}</span>
            <span>{{ timeLabel(artifact.created_at) }}</span>
            <span class="artifact-actions">
              <button type="button" class="plan-text-button" @click="openDetail(artifact.id)">查看</button>
              <button type="button" class="plan-text-button" @click="removeArtifact(artifact)">删除</button>
            </span>
          </footer>
        </article>
        <p v-if="!items.length" class="empty-hint">
          还没有成果。在对话里把满意的回答存下来，或在这里手写一份总结。
        </p>
      </div>

      <el-pagination v-if="total > PAGE_SIZE" class="artifact-pagination" layout="total, prev, pager, next"
        :total="total" :page-size="PAGE_SIZE" :current-page="page" :pager-count="5"
        @current-change="onPageChange" />
    </template>

    <el-drawer v-model="detailVisible" :title="detail?.title || '成果详情'" size="620px">
      <section v-if="detailLoading || !detail" class="panel-state">正在读取…</section>
      <template v-else>
        <div class="detail-meta">
          <span>{{ detail.project_title || '未挂计划' }}</span>
          <span>{{ ARTIFACT_SOURCE_NAMES[detail.source_kind] }}</span>
          <span>{{ ARTIFACT_FORMAT_NAMES[detail.format] }}</span>
          <span>{{ formatChars(detail.content.length) }}</span>
          <span>更新于 {{ timeLabel(detail.updated_at) }}</span>
        </div>
        <div v-if="detailHtml" class="detail-body markdown-body" v-html="detailHtml"></div>
        <pre v-else class="detail-plain">{{ detail.content }}</pre>
        <div class="detail-actions">
          <el-button @click="openEdit">编辑</el-button>
          <el-button @click="removeArtifact(detail)">删除</el-button>
        </div>
      </template>
    </el-drawer>

    <el-dialog v-model="editorVisible" :title="editorMode === 'create' ? '新建成果' : '编辑成果'" width="640px"
      :close-on-click-modal="false">
      <el-form ref="editorFormRef" :model="editorForm" :rules="editorRules" label-position="top">
        <el-form-item label="标题" prop="title">
          <el-input v-model="editorForm.title" :maxlength="ARTIFACT_TITLE_LENGTH" show-word-limit
            placeholder="一句话说清这份成果是什么" />
        </el-form-item>
        <div class="editor-row">
          <el-form-item label="归属计划" class="editor-project">
            <el-select v-model="editorForm.project_id" clearable placeholder="不挂计划也可以" style="width: 100%">
              <el-option v-for="project in projects" :key="project.id" :label="project.title" :value="project.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="格式" class="editor-format">
            <el-select v-model="editorForm.format" style="width: 100%">
              <el-option v-for="value in FORMAT_CHOICES" :key="value"
                :label="ARTIFACT_FORMAT_NAMES[value]" :value="value" />
            </el-select>
          </el-form-item>
        </div>
        <el-form-item label="正文" prop="content">
          <el-input v-model="editorForm.content" type="textarea" :rows="12" resize="vertical"
            :maxlength="ARTIFACT_CONTENT_LENGTH" show-word-limit
            placeholder="可以直接粘贴对话里的回答，也可以手写总结" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editorVisible = false">取消</el-button>
        <el-button class="ink-button" :loading="editorSaving" @click="submitEditor">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.panel-shell {
  display: grid;
  gap: 18px;
}

.panel-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.panel-toolbar h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}

.panel-toolbar small {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 400;
  color: var(--color-text-faint);
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.project-filter {
  width: 180px;
}

.panel-state {
  padding: 40px 0;
  text-align: center;
  color: var(--color-text-muted);
}

.artifact-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 14px;
}

.artifact-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px 18px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
}

.artifact-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.artifact-title {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-text);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  overflow-wrap: anywhere;
}

.artifact-title:hover {
  color: var(--color-accent);
}

.artifact-source {
  flex: none;
  font-size: 11px;
  color: var(--color-text-faint);
}

/* 摘要固定三行，卡片高度整齐，扫读时不被长短不一的正文打断 */
.artifact-summary {
  display: -webkit-box;
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--color-text-muted);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}

.artifact-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--color-line);
  font-size: 11px;
  color: var(--color-text-faint);
}

.artifact-actions {
  display: flex;
  gap: 12px;
  margin-left: auto;
}

.empty-hint {
  margin: 0;
  padding: 18px;
  font-size: 12px;
  color: var(--color-text-faint);
  border: 1px dashed var(--color-line);
  border-radius: var(--radius-card);
}

.artifact-pagination {
  justify-content: flex-end;
}

.detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--color-line);
  font-size: 12px;
  color: var(--color-text-faint);
}

.detail-body {
  margin-top: 16px;
  font-size: 15px;
  line-height: 1.75;
}

/* v-html 出来的节点拿不到 scoped 属性，正文样式必须用 :deep() */
.detail-body :deep(p) {
  margin: 0 0 10px;
}

.detail-body :deep(h1),
.detail-body :deep(h2),
.detail-body :deep(h3) {
  margin: 20px 0 8px;
  font-size: 16.5px;
  font-weight: 600;
}

.detail-body :deep(ul),
.detail-body :deep(ol) {
  margin: 0 0 10px;
  padding-left: 22px;
}

.detail-body :deep(code) {
  padding: 1px 6px;
  border: 1px solid var(--color-line);
  border-radius: 5px;
  background: var(--color-canvas);
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-size: 0.9em;
}

.detail-body :deep(pre) {
  margin: 0 0 12px;
  padding: 12px 14px;
  border-radius: var(--radius-control);
  background: var(--color-canvas);
  overflow-x: auto;
}

.detail-body :deep(pre code) {
  padding: 0;
  border: 0;
  background: transparent;
}

.detail-body :deep(blockquote) {
  margin: 0 0 12px;
  padding: 8px 12px;
  border-left: 3px solid var(--color-primary-light-7);
  border-radius: 0 8px 8px 0;
  background: var(--color-canvas);
  color: var(--color-text-muted);
}

.detail-plain {
  margin: 16px 0 0;
  font: inherit;
  font-size: 15px;
  line-height: 1.75;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.detail-actions {
  display: flex;
  gap: 8px;
  margin-top: 24px;
}

.editor-row {
  display: flex;
  gap: 12px;
}

.editor-project {
  flex: 1;
}

.editor-format {
  width: 160px;
}
</style>
