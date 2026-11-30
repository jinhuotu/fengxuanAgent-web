<script setup lang="ts">
import { isAxiosError } from 'axios'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { createKnowledgeBase, deleteKnowledgeBase, listKnowledgeBases, updateKnowledgeBase } from '@/api/knowledge'
import KnowledgeTableCard from '@/components/KnowledgeTableCard.vue'
import { BASE_NOT_FOUND_CODE, knowledgeNotFoundCode, knowledgeRequestMessage, useKnowledgeDeletion } from '@/composables/knowledgeManagement'
import type { ApiResponse } from '@/types/api'
import type { KnowledgeBase } from '@/types/knowledge'
import { countKnowledgeCharacters, formatKnowledgeDate } from '@/utils/knowledgeStatus'

const FIRST_PAGE = 1
const PAGE_SIZE = 20
const MAX_NAME_LENGTH = 50
const MAX_DESCRIPTION_LENGTH = 200
const route = useRoute()
const router = useRouter()
const { confirmDelete, deletingIds } = useKnowledgeDeletion()
const currentPage = ref(pageFromQuery())
const knowledgeBases = ref<KnowledgeBase[]>([])
const totalCount = ref(0)
const loading = ref(false)
const loadError = ref('')
const createVisible = ref(false)
const creating = ref(false)
const createError = ref('')
const createFormRef = ref<FormInstance>()
const createForm = reactive({ name: '', description: '' })
// 新建和编辑共用同一套规则，避免两个弹窗对同一字段给出不同限制
const baseFormRules: FormRules = {
  name: [{ type: 'string', required: true, whitespace: true, max: MAX_NAME_LENGTH,
    message: '请输入 1–50 字的名称', trigger: 'blur' }],
  description: [{ max: MAX_DESCRIPTION_LENGTH, message: '说明最多 200 字', trigger: 'blur' }],
}
const createRules = baseFormRules
const editVisible = ref(false)
const editing = ref(false)
const editError = ref('')
const editFormRef = ref<FormInstance>()
const editForm = reactive({ id: 0, name: '', description: '' })
let latestListRequest = 0

// 做什么：把文档页返回时带回的页码还原成可用的列表页
// 入参：无，读取当前路由查询串
// 返回：正整数页码；缺失、非数字或越界时回到第一页
function pageFromQuery(): number {
  const raw = Number(route.query.page)
  return Number.isInteger(raw) && raw >= FIRST_PAGE ? raw : FIRST_PAGE
}

// 做什么：加载知识库的指定页，给失败保留重试入口
// 入参：页码，默认重试当前页
// 返回：无；过期分页结果被忽略，失败在卡片内展示
async function loadBases(page = currentPage.value): Promise<void> {
  const requestNumber = ++latestListRequest
  currentPage.value = page
  loading.value = true
  loadError.value = ''
  try {
    const result = await listKnowledgeBases(page, PAGE_SIZE, true)
    if (requestNumber !== latestListRequest) return
    // 删除可能让末页消失，用服务端总数定位上一张还有数据的页。
    const lastPage = Math.max(FIRST_PAGE, Math.ceil(result.total / PAGE_SIZE))
    if (page > lastPage) return await loadBases(lastPage)
    knowledgeBases.value = result.items
    totalCount.value = result.total
    currentPage.value = result.page
  } catch {
    if (requestNumber === latestListRequest) loadError.value = '加载知识库列表失败，请重试'
  } finally {
    if (requestNumber === latestListRequest) loading.value = false
  }
}

// 做什么：确认并删除一行知识库，按服务器总数刷新列表
// 入参：被点击的知识库及当前显示的文档数
// 返回：无；库不可见时提示并刷新，其他错误保留列表
async function removeKnowledgeBase(knowledgeBase: KnowledgeBase): Promise<void> {
  const { id, name, document_count: documentCount } = knowledgeBase
  const message = `确定删除知识库「${name}」？其下 ${documentCount} 篇文档与全部切片会一并删除，且不可恢复。`
  if (!await confirmDelete(id, message, '删除知识库')) return
  try {
    const result = await deleteKnowledgeBase(id)
    ElMessage.success(`已删除知识库，同时移除了 ${result.deleted_documents} 篇文档`)
    await loadBases()
  } catch (error) {
    if (knowledgeNotFoundCode(error) === BASE_NOT_FOUND_CODE) {
      ElMessage.error('知识库不存在或无权访问')
      await loadBases()
      return
    }
    ElMessage.error(knowledgeRequestMessage(error, '删除知识库失败，请重试'))
  } finally {
    deletingIds.delete(id)
  }
}

// 做什么：进入所选知识库的文档页
// 入参：库列表中的一行
// 返回：无；导航交给已有路由，非第一页时把页码带过去供返回使用
function openDocuments(knowledgeBase: KnowledgeBase): void {
  void router.push({
    name: 'knowledge-documents',
    params: { knowledgeBaseId: knowledgeBase.id },
    query: currentPage.value > FIRST_PAGE ? { from: String(currentPage.value) } : {},
  })
}

// 做什么：关闭弹窗后清除建库草稿和上次错误
// 入参：无，读取当前表单
// 返回：空表单和空错误提示
function resetCreateForm(): void {
  createFormRef.value?.resetFields()
  createError.value = ''
}

// 做什么：通过表单校验后建库，成功后刷新第一页
// 入参：无，使用当前名称和说明
// 返回：无；失败时保留输入并展示错误
async function submitCreate(): Promise<void> {
  if (creating.value || !createFormRef.value) return
  creating.value = true
  createError.value = ''
  try {
    const valid = await createFormRef.value.validate().catch(() => false)
    if (!valid) return
    await createKnowledgeBase({ name: createForm.name.trim(), description: createForm.description || null })
    createVisible.value = false
    ElMessage.success('知识库已创建')
    await loadBases(FIRST_PAGE)
  } catch (error) {
    const message = isAxiosError<ApiResponse<unknown>>(error) ? error.response?.data?.message : undefined
    createError.value = message || '创建知识库失败，请重试'
  } finally {
    creating.value = false
  }
}

// 做什么：打开编辑弹窗并带入当前名称与说明
// 入参：被点击的知识库
// 返回：无；不跳页（卡片整体可点进库）
function openEdit(knowledgeBase: KnowledgeBase): void {
  editForm.id = knowledgeBase.id
  editForm.name = knowledgeBase.name
  editForm.description = knowledgeBase.description ?? ''
  editError.value = ''
  editVisible.value = true
}

// 做什么：关闭弹窗后清空上次输入和错误
// 入参：无
// 返回：空表单
function resetEditForm(): void {
  editFormRef.value?.resetFields()
  editError.value = ''
}

// 做什么：提交改名或改说明，成功后只刷新当前页
// 入参：无，使用弹窗里的表单
// 返回：无；失败保留输入并展示后端消息
async function submitEdit(): Promise<void> {
  if (editing.value || !editFormRef.value) return
  editing.value = true
  editError.value = ''
  try {
    const valid = await editFormRef.value.validate().catch(() => false)
    if (!valid) return
    // 新手注意：说明传空串等于清空，后端会把空串存成 null，所以不用自己判断 null。
    await updateKnowledgeBase(editForm.id, {
      name: editForm.name.trim(), description: editForm.description.trim(),
    })
    editVisible.value = false
    ElMessage.success('已保存')
    await loadBases(currentPage.value)
  } catch (error) {
    const message = isAxiosError<ApiResponse<unknown>>(error) ? error.response?.data?.message : undefined
    editError.value = message || '保存失败，请重试'
  } finally {
    editing.value = false
  }
}

onMounted(() => loadBases(currentPage.value))
</script>

<template>
  <KnowledgeTableCard :loading="loading" :error="loadError" :current-page="currentPage"
    :page-size="PAGE_SIZE" :total="totalCount" :skeleton="loading && !knowledgeBases.length" plain
    @retry="loadBases()" @page-change="loadBases">
    <template #heading>
      <div>
        <h1>知识库</h1>
        <p>上传 PDF / Word / PPT / Excel / 文本，或直接粘贴正文；每种文件走各自的分块通道</p>
      </div>
    </template>
    <template #actions>
      <el-button type="primary" class="ink-button" :disabled="loading || creating" @click="createVisible = true">
        新建知识库
      </el-button>
    </template>
    <template #empty>
      <div class="bases-empty">
        <h2>还没有知识库</h2>
        <p>建一个库，把文件或正文放进去，AI 回答问题时会引用这些内容</p>
        <el-button type="primary" class="ink-button" @click="createVisible = true">新建知识库</el-button>
      </div>
    </template>
    <div class="base-grid">
      <article v-for="base in knowledgeBases" :key="base.id" class="base-card" role="button" tabindex="0"
        @click="openDocuments(base)" @keydown.enter.prevent="openDocuments(base)">
        <div class="base-top">
          <span class="base-icon" aria-hidden="true">{{ base.name.slice(0, 1) }}</span>
          <h2>{{ base.name }}</h2>
        </div>
        <div class="base-body">
          <p class="base-desc" :class="{ 'is-placeholder': !base.description?.trim() }">
            {{ base.description?.trim() || '暂无说明' }}
          </p>
          <footer class="base-foot">
            <span class="base-meta"><strong>{{ base.document_count }}</strong> 篇文档 · {{ formatKnowledgeDate(base.created_at) }}</span>
            <span class="base-actions">
              <el-button link size="small" class="base-open" @click.stop="openDocuments(base)">打开 →</el-button>
              <!-- 新手注意：卡片整体可点进库，所有按钮都要阻止冒泡，否则一点编辑就同时跳页 -->
              <el-button link size="small" class="base-edit" @click.stop="openEdit(base)">编辑</el-button>
              <el-button link size="small" type="danger" class="base-delete" :loading="deletingIds.has(base.id)"
                @click.stop="removeKnowledgeBase(base)">删除</el-button>
            </span>
          </footer>
        </div>
      </article>
    </div>
  </KnowledgeTableCard>

  <el-dialog v-model="createVisible" title="新建知识库" width="min(440px, calc(100% - 32px))"
    :show-close="!creating" :close-on-click-modal="!creating" :close-on-press-escape="!creating"
    @closed="resetCreateForm">
    <el-form ref="createFormRef" :model="createForm" :rules="createRules" :disabled="creating"
      label-position="top" @submit.prevent="submitCreate">
      <el-form-item label="名称" prop="name">
        <el-input v-model="createForm.name" :maxlength="MAX_NAME_LENGTH" :count-graphemes="countKnowledgeCharacters" />
      </el-form-item>
      <el-form-item label="说明（可选）" prop="description">
        <el-input v-model="createForm.description" type="textarea" :rows="2" :maxlength="MAX_DESCRIPTION_LENGTH"
          :count-graphemes="countKnowledgeCharacters" />
      </el-form-item>
      <p v-if="createError" class="form-error" role="alert">{{ createError }}</p>
      <el-button native-type="submit" type="primary" class="ink-button" :loading="creating">确认创建</el-button>
      <el-button :disabled="creating" @click="createVisible = false">取消</el-button>
    </el-form>
  </el-dialog>

  <el-dialog v-model="editVisible" title="编辑知识库" width="min(440px, calc(100% - 32px))"
    :show-close="!editing" :close-on-click-modal="!editing" :close-on-press-escape="!editing"
    @closed="resetEditForm">
    <el-form ref="editFormRef" :model="editForm" :rules="baseFormRules" :disabled="editing"
      label-position="top" @submit.prevent="submitEdit">
      <el-form-item label="名称" prop="name">
        <el-input v-model="editForm.name" :maxlength="MAX_NAME_LENGTH" :count-graphemes="countKnowledgeCharacters" />
      </el-form-item>
      <el-form-item label="说明（可选）" prop="description">
        <el-input v-model="editForm.description" type="textarea" :rows="2" :maxlength="MAX_DESCRIPTION_LENGTH"
          :count-graphemes="countKnowledgeCharacters" />
      </el-form-item>
      <p v-if="editError" class="form-error" role="alert">{{ editError }}</p>
      <el-button native-type="submit" type="primary" class="ink-button" :loading="editing">保存</el-button>
      <el-button :disabled="editing" @click="editVisible = false">取消</el-button>
    </el-form>
  </el-dialog>
</template>

<style scoped>
/* 卡片网格：按可用宽度自动分列，两三个库时也是等宽整行 */
.base-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 14px;
}

/*
 * 卡片：上半是墨色头区（图标 + 名称），下半白底放说明和底部一行（篇数 · 日期 | 打开 删除）。
 * 头区和侧栏、主按钮同一个墨色，整页的"重色"只出现在这几处，所以不显乱。
 */
.base-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  text-align: left;
  cursor: pointer;
  /* 整张卡是一个"按钮"，文字不允许选中，鼠标在卡上始终是箭头 */
  user-select: none;
  transition: border-color var(--transition-base), box-shadow var(--transition-base);
}

.base-card:hover,
.base-card:focus-visible {
  border-color: var(--color-ink);
  box-shadow: var(--shadow-card);
}

.base-top {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 20px;
  background: var(--color-ink);
  transition: background var(--transition-base);
}

/* 悬停时头区再深一档，和墨色按钮的悬停色一致 */
.base-card:hover .base-top {
  background: var(--color-ink-hover);
}

.base-icon {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  font-size: 16px;
  font-weight: 700;
}

.base-top h2 {
  margin: 0;
  min-width: 0;
  color: #ffffff;
  font-size: 16px;
  font-weight: 650;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.base-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  padding: 14px 20px;
}

.base-desc {
  margin: 0;
  min-height: 42px;
  flex: 1;
  color: var(--color-text-muted);
  font-size: 13px;
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.base-desc.is-placeholder {
  color: var(--color-text-faint);
}

.base-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.base-meta {
  color: var(--color-text-muted);
  font-size: 12px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.base-meta strong {
  margin-right: 3px;
  color: var(--color-ink);
  font-size: 16px;
  font-weight: 650;
}

/* 操作是文字按钮：卡片本身已经能点进去，"打开"只是提示；"编辑""删除"悬停卡片才出现 */
.base-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.base-actions :deep(.el-button) {
  height: 26px;
  padding: 0 4px;
  margin: 0;
  font-size: 13px;
  font-weight: 500;
}

.base-actions :deep(.base-open) {
  --el-button-text-color: var(--color-text-muted);
  --el-button-hover-link-text-color: var(--color-ink);
}

.base-actions :deep(.base-edit) {
  --el-button-text-color: var(--color-text-muted);
  --el-button-hover-link-text-color: var(--color-ink);
  opacity: 0;
  transition: opacity var(--transition-base);
}

.base-actions :deep(.base-delete) {
  --el-button-text-color: var(--color-text-faint);
  --el-button-hover-link-text-color: var(--color-danger);
  opacity: 0;
  transition: opacity var(--transition-base);
}

.base-card:hover .base-delete,
.base-card:hover .base-edit,
.base-delete:focus-visible,
.base-edit:focus-visible,
.base-delete.is-loading {
  opacity: 1;
}

/* 触屏没有悬停，编辑和删除按钮要常显 */
@media (hover: none) {
  .base-actions :deep(.base-delete),
  .base-actions :deep(.base-edit) {
    opacity: 1;
  }
}

.bases-empty {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 56px 20px;
  text-align: center;
  user-select: none;
  border: 1px dashed var(--color-line);
  border-radius: var(--radius-card);
}

.bases-empty h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 650;
}

.bases-empty p {
  margin: 0 0 6px;
  color: var(--color-text-muted);
  font-size: 14px;
}

.form-error {
  color: var(--color-danger);
  font-size: 13px;
}
</style>
