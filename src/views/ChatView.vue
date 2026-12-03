<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { isAxiosError } from 'axios'
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus'
import { listKnowledgeBases } from '@/api/knowledge'
import { createArtifactFromMessage, listProjects } from '@/api/plan'
import ChatKnowledgeSelect from '@/components/ChatKnowledgeSelect.vue'
import ChatPlanSelect from '@/components/ChatPlanSelect.vue'
import ChatSessionList from '@/components/ChatSessionList.vue'
import ChatEmptyState from '@/components/ChatEmptyState.vue'
import ChatHistorySkeleton from '@/components/ChatHistorySkeleton.vue'
import ChatMessageItem from '@/components/ChatMessageItem.vue'
import ChatReferenceDrawer from '@/components/ChatReferenceDrawer.vue'
import { useChat } from '@/composables/useChat'
import { useChatReferenceDrawer } from '@/composables/useChatReferenceDrawer'
import { latestRetryRequestId } from '@/composables/chatRecovery'
import { useAuthStore } from '@/stores/auth'
import type { ApiResponse } from '@/types/api'
import type { ChatMessage, ChatReference } from '@/types/chat'
import type { KnowledgeBase } from '@/types/knowledge'
import type { PlanProject } from '@/types/plan'
import { suggestArtifactTitle, ARTIFACT_TITLE_LENGTH } from '@/utils/artifactView'
import { resolveMessageReferences, isArtifactReference } from '@/utils/chatReferences'
import { isNearBottom, shouldRevealAnswerStart } from '@/utils/chatScroll'
import { loadKnowledgeBasePages } from '@/utils/knowledgePages'
import { buildComposerHint } from '@/utils/composerHint'
import { PLAN_KIND } from '@/utils/planStatus'
import { referenceScoreLabel } from '@/utils/knowledgeView'
const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const initialSessionId = Number(route.query.session) || 0
const chat = useChat(initialSessionId)
const { state } = chat
const { referencePreview, openReference, openArtifact } = useChatReferenceDrawer(() => state.selectedId, () => authStore.accountKey)
const generatingSessionIds = computed(listGeneratingSessionIds)
const retryCandidate = computed(() => latestRetryRequestId(state.current))
const conversationBusy = computed(() => state.current.sending || state.current.confirming || state.current.pendingRequestId !== null)
const form = ref<FormInstance>()
const messageContainer = ref<HTMLElement>()
// 是否继续跟随新内容：用户往上翻看旧消息时置 false，出现"回到最新"按钮
const followingLatest = ref(true)
// 下一帧滚动的句柄，0 表示当前没有排队中的滚动
let scrollFrame = 0
// 回答顶部与容器顶部之间留出的间距，别让摘要条贴着上边缘
const ANSWER_TOP_GAP_PX = 12
// 空引用共用同一个数组，保证没有引用的消息在流式期间不会因新数组而重复渲染
const EMPTY_REFERENCES: ChatReference[] = []
const knowledgeBases = ref<KnowledgeBase[]>([])
const knowledgeLoading = ref(true)
const knowledgeLoadFailed = ref(false)
const knowledgeChanges = reactive(new Set<number>())
// 正在删除的会话编号，防止连点重复提交
const deletingIds = reactive(new Set<number>())
const clearingSessions = ref(false)
const knowledgeErrors = reactive<Record<number, string>>({})
const selectedKnowledgeBaseId = computed(currentKnowledgeBaseId)
// 做什么：取所选知识库的名字，写进输入框的提示语
// 入参：无，使用所选库编号和已加载的库列表
// 返回：库名；没选或库已失效时返回空字符串
const selectedKnowledgeName = computed(shownKnowledgeName)

// 做什么：查找所选知识库的名称
// 入参：无
// 返回：库名或空字符串
function shownKnowledgeName(): string {
  return knowledgeBases.value.find((base) => base.id === selectedKnowledgeBaseId.value)?.name ?? ''
}

// 还没有会话时用户先选的库；undefined 表示没选过。发出第一问、会话建好后再替用户保存
const pendingKnowledgeBaseId = ref<number | null | undefined>(undefined)
const knowledgeTruncated = ref(false)
const KNOWLEDGE_PAGE_SIZE = 50
const KNOWLEDGE_MAX_PAGES = 4
const planProjects = ref<PlanProject[]>([])
const planLoading = ref(true)
const planLoadFailed = ref(false)
const planChanges = reactive(new Set<number>())
const planErrors = reactive<Record<number, string>>({})
const pendingPlanProjectId = ref<number | null | undefined>(undefined)
const selectedPlanProjectId = computed(currentPlanProjectId)
const selectedPlanName = computed(shownPlanName)
const composerPlaceholder = computed(() => buildComposerHint(selectedPlanName.value, selectedKnowledgeName.value).placeholder)
const composerNote = computed(() => buildComposerHint(selectedPlanName.value, selectedKnowledgeName.value).note)
const MAX_INPUT_LENGTH = 4000
// 引用列表只在流式内容变化时重算一次，模板按消息键取值
const messageReferences = computed(buildReferenceMap)
const NARROW_VIEWPORT_QUERY = '(max-width: 900px)'
// 窄屏媒体查询对象：窄屏放不下侧栏里的会话历史，列表要改回本页顶部
const narrowViewportQuery = typeof window === 'undefined' ? undefined : window.matchMedia(NARROW_VIEWPORT_QUERY)
const isNarrowViewport = ref(narrowViewportQuery?.matches ?? false)
const sessionSlotTarget = computed(() => (isNarrowViewport.value ? '#chat-session-slot' : '#workspace-sidebar-extension'))
// 用户手动收起引用面板后为 true；换会话或来了新回答时自动恢复
const referencePanelDismissed = ref(false)
// 字数提示只在接近上限时出现，平时不占视线
const showInputCounter = computed(() => state.current.draft.length > MAX_INPUT_LENGTH * 0.8)
// 校验规则只在提交时生效，不挂在 blur 上。
// 原因：生成中输入框会禁用，浏览器强制失焦会触发 blur 校验，
// 而那时草稿已被清空，会误报「请输入问题」浮在输入框上方。
const inputRules: FormRules = {
  draft: [
    { required: true, whitespace: true, message: '请输入问题', trigger: [] },
    { max: MAX_INPUT_LENGTH, message: '问题最多 4000 个字符', trigger: [] },
  ],
}

// 做什么：取得本页面正在执行的会话编号供列表显示
// 入参：无，读取各会话任务状态
// 返回：生成中及停止通知尚未确认的会话编号
function listGeneratingSessionIds(): number[] {
  const localIds = Object.values(state.conversations).filter((conversation) => conversation.sending).map((conversation) => conversation.sessionId)
  const remoteIds = state.sessions.filter((session) => session.active_request_id).map((session) => session.id)
  return [...new Set([...localIds, ...remoteIds])]
}

// 做什么：空状态里点一条建议后直接发出去，不用先点"新建对话"
// 入参：建议的完整问题
// 返回：无；页面正在生成时不发送
async function sendSuggestion(question: string): Promise<void> {
  if (conversationBusy.value) return
  state.current.draft = question
  await nextTick()
  await submitQuestion()
}

// 做什么：响应浏览器窗口跨过窄屏分界线，切换会话列表的安放位置
// 入参：媒体查询的变化事件
// 返回：无，只更新是否窄屏
function syncViewportWidth(event: MediaQueryListEvent): void {
  isNarrowViewport.value = event.matches
}

// 做什么：取最近一条带引用的回答的引用，给右侧常驻面板用
// 入参：无，读取消息与引用表
// 返回：引用列表；没有任何引用时返回共用的空数组
function latestReferences(): ChatReference[] {
  for (let index = state.current.messages.length - 1; index >= 0; index -= 1) {
    const message = state.current.messages[index]
    if (!message) continue
    const references = messageReferences.value.get(messageKey(message))
    if (references?.length) return references
  }
  return EMPTY_REFERENCES
}

// 做什么：生成当前会话的显示标题
// 入参：无，读取会话列表与当前会话编号
// 返回：会话标题；没有会话或标题为空时返回"新对话"
function conversationHeading(): string {
  return state.sessions.find((session) => session.id === state.selectedId)?.title?.trim() || '新对话'
}

const panelReferences = computed(latestReferences)
const conversationTitle = computed(conversationHeading)
const isEmptyState = computed(() => !state.current.messages.length && !state.current.loadingHistory)
// 窄屏没有右侧面板的位置，引用仍走每条回答下方的那颗胶囊
const referencePanelVisible = computed(() =>
  panelReferences.value.length > 0 && !referencePanelDismissed.value && !isNarrowViewport.value)

// 做什么：换会话或开始新一轮回答时，把收起的引用面板重新打开
// 入参：无，由会话编号与引用所属请求的变化触发
// 返回：无
function restoreReferencePanel(): void {
  referencePanelDismissed.value = false
}

// 做什么：记录用户是否停在消息列表底部，用于决定要不要继续自动跟随
// 入参：无，读取滚动容器当前位置
// 返回：无；上翻查看旧消息时停止自动滚动，不再"抢"用户的滚动条
function handleListScroll(): void {
  const container = messageContainer.value
  if (!container) return
  followingLatest.value = isNearBottom(container)
}

// 做什么：在下一帧把列表贴到底部；同一帧内多次流式更新只执行一次
// 入参：无，读取消息容器
// 返回：无；用户已上翻时不打扰
function scheduleScrollToLatest(): void {
  if (!followingLatest.value || scrollFrame) return
  // requestAnimationFrame：把多次 delta 触发的滚动合并到浏览器绘制的下一帧，
  // 避免每来一个字就强制排版一次，这是流式输出卡顿的主要来源。
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0
    const container = messageContainer.value
    if (!container || !followingLatest.value) return
    container.scrollTop = container.scrollHeight
  })
}

// 做什么：点击"回到最新"后恢复跟随并平滑滚到底部
// 入参：无
// 返回：无
function jumpToLatest(): void {
  followingLatest.value = true
  const container = messageContainer.value
  if (!container) return
  container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })
}

// 做什么：把消息列表滚到指定回答的顶部
// 入参：助手消息的请求编号
// 返回：无；容器或目标消息不存在时什么也不做
function scrollToAnswerStart(requestId: string): void {
  // 双帧等待：先等引用胶囊与存档入口渲染完，再等浏览器完成一次排版，量到的位置才准
  void nextTick(() => {
    window.requestAnimationFrame(() => {
      const container = messageContainer.value
      if (!container) return
      const answers = container.querySelectorAll<HTMLElement>('.message.assistant')
      const target = Array.from(answers).reverse()
        .find((item) => item.dataset.requestId === requestId)
      if (!target) return
      // 用矩形差而不是 offsetTop：答案外层还有消息列容器，offsetParent 不一定是滚动容器
      const offset = target.getBoundingClientRect().top - container.getBoundingClientRect().top
      container.scrollTop += offset - ANSWER_TOP_GAP_PX
      // 滚完重新判定一次跟随状态：停在中段时按钮该出现，答案短到一屏放得下时不该出现
      followingLatest.value = isNearBottom(container)
    })
  })
}

// 做什么：把同一条消息的引用数组缓存起来，避免流式输出时每条消息都重算
// 入参：无，读取消息与实时引用
// 返回：以"请求编号-角色"为键的引用列表；空引用共用同一个常量数组
function buildReferenceMap(): Map<string, ChatReference[]> {
  const map = new Map<string, ChatReference[]>()
  for (const message of state.current.messages) {
    const resolved = resolveMessageReferences(message, state.current.references, state.current.referencesRequestId)
    map.set(messageKey(message), resolved.length ? resolved : EMPTY_REFERENCES)
  }
  return map
}

// 做什么：生成消息在列表中的稳定键
// 入参：一条消息
// 返回：同一轮同一角色固定不变
function messageKey(message: ChatMessage): string {
  return `${message.request_id}-${message.role}`
}

// 做什么：首次展开历史消息的时间线时读取回放
// 入参：一条助手消息
// 返回：无；无有效工单编号时不发请求
function requestTrace(message: ChatMessage): void {
  if (message.role !== 'assistant' || !message.agent_run_id) return
  void chat.loadTrace(message.request_id, message.agent_run_id)
}

// 做什么：打开时间线里已存档指向的成果
// 入参：成果编号
// 返回：无；失败由引用抽屉统一提示
function openAgentArtifact(artifactId: number): void {
  void openArtifact(artifactId)
}

// 做什么：用户重新输入时清掉上一次提交留下的校验提示
// 入参：无，读取页面表单
// 返回：无
function clearDraftError(): void {
  form.value?.clearValidate('draft')
}

// 做什么：通过 Element Plus 表单校验后发送问题；还没有会话时先建一个再发
// 入参：无，读取页面表单
// 返回：无；校验失败留在输入框，发送错误由页面状态展示
async function submitQuestion(): Promise<void> {
  if (conversationBusy.value || !form.value) return
  const valid = await form.value.validate().catch(() => false)
  if (!valid) return
  // 新手注意：新建会话会切换到一个全新的会话对象，输入框里的草稿会跟着清空，
  // 所以先存一份，建完再放回去，用户打的字才不会丢。
  const draft = state.current.draft
  if (!state.selectedId) {
    await chat.newSession()
    // 新建的会话排在列表最前；如果当前选中的不是它，说明用户中途切去了别的会话，这一问不能发过去
    const createdSessionId = state.sessions[0]?.id
    if (!state.selectedId || state.selectedId !== createdSessionId) {
      state.current.draft = draft
      ElMessage.info('会话已切换，问题没有发出，可以直接再发一次')
      return
    }
    state.current.draft = draft
    await applyPendingKnowledgeBase()
    await applyPendingPlanProject()
  }
  await chat.sendMessage()
}

// 做什么：把选中会话写入地址栏，使刷新可以恢复
// 入参：新会话编号，0 表示空态
// 返回：无；回到空态时清掉旧的 session 参数
function rememberSession(sessionId: number): void {
  if (sessionId) void router.replace({ query: { session: String(sessionId) } })
  else if (route.query.session) void router.replace({ query: {} })
}

// 做什么：确认后永久删除一条会话，生成中直接拒绝
// 入参：会话编号
// 返回：无；取消确认或接口失败时列表保持不变
async function confirmDeleteSession(sessionId: number): Promise<void> {
  if (deletingIds.has(sessionId)) return
  if (generatingSessionIds.value.includes(sessionId)) {
    ElMessage.warning('这条会话正在生成回答，结束后才能删除')
    return
  }
  const title = state.sessions.find((session) => session.id === sessionId)?.title ?? '这条会话'
  try {
    await ElMessageBox.confirm(`“${title}”的全部消息将被永久删除，无法恢复。`, '删除会话', {
      type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消',
      confirmButtonClass: 'el-button--danger',
    })
  } catch {
    return
  }
  deletingIds.add(sessionId)
  try {
    // 新手注意：接口失败会把原因写进当前会话的 error，页面顶部已经有红色提示
    if (await chat.deleteSession(sessionId)) ElMessage.success('会话已删除')
  } finally {
    deletingIds.delete(sessionId)
  }
}

// 做什么：确认后清空本人全部会话，任一条在生成时整批拒绝
// 入参：无
// 返回：无；取消确认或接口失败时列表保持不变
async function confirmClearSessions(): Promise<void> {
  if (clearingSessions.value || !state.sessionTotal) return
  if (generatingSessionIds.value.length) {
    ElMessage.warning('有会话正在生成回答，结束后才能清空')
    return
  }
  try {
    await ElMessageBox.confirm(`全部 ${state.sessionTotal} 条对话和消息将被永久删除，无法恢复。`, '清空全部会话', {
      type: 'warning', confirmButtonText: '清空', cancelButtonText: '取消',
      confirmButtonClass: 'el-button--danger',
    })
  } catch {
    return
  }
  clearingSessions.value = true
  try {
    if (await chat.clearSessions()) ElMessage.success('已清空全部会话')
  } finally {
    clearingSessions.value = false
  }
}

// 做什么：登录失效时中断生成并清除身份
// 入参：是否收到未授权错误
// 返回：无；只有 401 才退出登录
function handleUnauthorized(unauthorized: boolean): void {
  if (!unauthorized) return
  chat.dispose()
  authStore.logout()
  void router.replace('/login')
}

// 做什么：旧账号已清理后重新建立身份，新登录保留并通过整页加载重新校验
// 入参：是否检测到登录存储变化
// 返回：无；退出时转登录页，换号时重新加载权限和本人资料
function handleAccountChanged(changed: boolean): void {
  if (!changed) return
  authStore.syncStoredToken()
  if (authStore.token) window.location.reload()
  else void router.replace('/login')
}

// 做什么：只用服务器确认过的用户编号启用账号通知
// 入参：已加载的本人编号，尚未加载时为 undefined
// 返回：无；暂未确认身份时仍监听登录变化和可见校准。比较的是账号标识，续期换了凭证不算换号
function startTabIdentity(userId: number | undefined): void {
  if (authStore.accountKey !== state.accountToken) return
  chat.startTabSync(userId ?? null)
}

// 做什么：取得界面应当显示的所选知识库
// 入参：无，使用当前会话编号
// 返回：已保存的库编号；还没有会话时返回用户先选的库；都没有时返回 null
function currentKnowledgeBaseId(): number | null {
  return state.sessions.find((session) => session.id === state.selectedId)?.knowledge_base_id
    ?? pendingKnowledgeBaseId.value ?? null
}

// 做什么：会话刚建好时，把用户在空状态下先选的知识库保存进去
// 入参：无，读取并清空先选的库
// 返回：无；没选过或保存失败都不影响问题发出，失败提示留在下拉上
async function applyPendingKnowledgeBase(): Promise<void> {
  if (pendingKnowledgeBaseId.value === undefined) return
  const knowledgeBaseId = pendingKnowledgeBaseId.value
  pendingKnowledgeBaseId.value = undefined
  await changeKnowledgeBase(knowledgeBaseId)
}

// 做什么：挂载后按页加载知识库，最多取满上限页数
// 入参：无，使用固定起始页码、每页条数与页数上限
// 返回：无；失败只在下拉显示提示，超出上限时标记为未完整展示
async function loadKnowledgeBases(): Promise<void> {
  try {
    const result = await loadKnowledgeBasePages(
      (page, pageSize) => listKnowledgeBases(page, pageSize), KNOWLEDGE_PAGE_SIZE, KNOWLEDGE_MAX_PAGES,
    )
    knowledgeBases.value = result.items
    knowledgeTruncated.value = result.truncated
  } catch {
    knowledgeLoadFailed.value = true
  } finally {
    knowledgeLoading.value = false
  }
}

// 做什么：保存下拉选择，并把失败提示留在发起请求的会话
// 入参：知识库编号或表示清除选择的 null
// 返回：无；还没有会话时只记下选择，等第一问发出时再保存；失败时保留后端已有的选择
async function changeKnowledgeBase(knowledgeBaseId: number | null): Promise<void> {
  const sessionId = state.selectedId
  if (!sessionId) {
    pendingKnowledgeBaseId.value = knowledgeBaseId
    pendingPlanProjectId.value = undefined
    return
  }
  if (knowledgeChanges.has(sessionId)) return
  knowledgeChanges.add(sessionId)
  delete knowledgeErrors[sessionId]
  try {
    await chat.updateKnowledgeBase(knowledgeBaseId)
  } catch (error) {
    const message = isAxiosError<ApiResponse<unknown>>(error) ? error.response?.data?.message : undefined
    knowledgeErrors[sessionId] = message || '知识库选择保存失败，请稍后重试'
  } finally {
    knowledgeChanges.delete(sessionId)
  }
}

// 做什么：取得输入框当前应显示的计划编号
// 入参：无，使用当前会话和空状态下的预选项
// 返回：已保存或预选的计划编号，未选择时为 null
function currentPlanProjectId(): number | null {
  return state.sessions.find((session) => session.id === state.selectedId)?.plan_project_id
    ?? pendingPlanProjectId.value ?? null
}

// 做什么：查询所选计划的标题，供输入框提示使用
// 入参：无，使用计划列表和当前选中编号
// 返回：计划标题，未选择或计划已失效时返回空串
function shownPlanName(): string {
  return planProjects.value.find((project) => project.id === selectedPlanProjectId.value)?.title ?? ''
}

// 做什么：加载本人所有可用计划作为对话选择
// 入参：无，由服务端返回计划和顺序
// 返回：无；失败只在计划胶囊上显示
async function loadPlanProjects(): Promise<void> {
  try {
    planProjects.value = await listProjects()
  } catch {
    planLoadFailed.value = true
  } finally {
    planLoading.value = false
  }
}

// 做什么：保存会话的计划选择，并在原会话上展示失败提示
// 入参：计划编号或表示清除的 null
// 返回：无；空会话只预选，保存失败时保留后端已有选择
async function changePlanProject(projectId: number | null): Promise<void> {
  const sessionId = state.selectedId
  if (!sessionId) {
    pendingPlanProjectId.value = projectId
    pendingKnowledgeBaseId.value = undefined
    return
  }
  if (planChanges.has(sessionId)) return
  planChanges.add(sessionId)
  delete planErrors[sessionId]
  try {
    await chat.updatePlanProject(projectId)
  } catch (error) {
    const message = isAxiosError<ApiResponse<unknown>>(error)
      ? error.response?.data?.message
      : error instanceof Error && error.message
    planErrors[sessionId] = message || '计划选择保存失败，请稍后重试'
  } finally {
    planChanges.delete(sessionId)
  }
}

// 做什么：首条消息发送前，保存空会话里先选好的计划
// 入参：无，读取并清空预选值
// 返回：无；保存失败时提示保留在计划胶囊上
async function applyPendingPlanProject(): Promise<void> {
  if (pendingPlanProjectId.value === undefined) return
  const projectId = pendingPlanProjectId.value
  pendingPlanProjectId.value = undefined
  await changePlanProject(projectId)
}

// 存为成果：只存正文快照，不建会话依赖；标题默认取回答首行
const artifactDialogVisible = ref(false)
const artifactSaving = ref(false)
const artifactSource = ref<ChatMessage | null>(null)
const artifactProjects = ref<PlanProject[]>([])
const artifactForm = reactive({ title: '', project_id: null as number | null })

// 做什么：找出这条助手回答对应的用户提问
// 入参：要保存的助手消息
// 返回：它前面最近一条用户消息的正文；消息不在列表里或前面没有问题的时候返回空串
function artifactQuestion(message: ChatMessage): string {
  const index = state.current.messages.findIndex((item) => item.id === message.id)
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const candidate = state.current.messages[cursor]
    if (candidate.role === 'user') return candidate.content
  }
  return ''
}

// 做什么：打开"存为成果"弹窗并预填标题
// 入参：要保存的助手消息
// 返回：无；计划列表按需取一次
async function openArtifactDialog(message: ChatMessage): Promise<void> {
  artifactSource.value = message
  artifactForm.title = suggestArtifactTitle(message.content, artifactQuestion(message))
  artifactForm.project_id = null
  artifactDialogVisible.value = true
  if (artifactProjects.value.length) return
  try {
    artifactProjects.value = await listProjects(PLAN_KIND.WORK)
  } catch {
    // 计划列表取不到只影响"挂到哪个计划"，不影响保存本身
    artifactProjects.value = []
  }
}

// 做什么：提交"存为成果"
// 入参：无，读取弹窗状态
// 返回：无；成功后关闭弹窗并提示
async function submitArtifact(): Promise<void> {
  const message = artifactSource.value
  const sessionId = state.selectedId
  if (!message || !sessionId || artifactSaving.value) return
  artifactSaving.value = true
  try {
    await createArtifactFromMessage({
      session_id: sessionId,
      message_id: message.id,
      title: artifactForm.title.trim() || null,
      project_id: artifactForm.project_id,
    })
    ElMessage.success('已存入成果沉淀')
    artifactDialogVisible.value = false
  } catch {
    ElMessage.error('保存失败，请确认这条回答已完成')
  } finally {
    artifactSaving.value = false
  }
}

// 做什么：页面首次加载时恢复会话，并监听浏览器离开通知
// 入参：无
// 返回：无
function mountChat(): void {  // 从其他业务页进入时，内存身份可能仍属于其他标签页切换前的账号。
  if (authStore.accountKey !== state.accountToken) {
    handleAccountChanged(true)
    return
  }
  startTabIdentity(authStore.currentUser?.id)
  window.addEventListener('pagehide', chat.stopAllGenerations)
  narrowViewportQuery?.addEventListener('change', syncViewportWidth)
  void chat.initialize()
  void loadKnowledgeBases()
  void loadPlanProjects()
}

// 做什么：卸载时移除事件并中断仍在进行的请求
// 入参：无
// 返回：无；销毁操作可以重复执行
function unmountChat(): void {
  window.removeEventListener('pagehide', chat.stopAllGenerations)
  narrowViewportQuery?.removeEventListener('change', syncViewportWidth)
  // 取消排队中的滚动帧，避免页面卸载后回调仍去碰已销毁的容器
  if (scrollFrame) {
    cancelAnimationFrame(scrollFrame)
    scrollFrame = 0
  }
  chat.dispose()
}

watch(() => state.selectedId, (sessionId) => {
  // 换会话时回到跟随状态：新会话打开就该看到最新消息
  followingLatest.value = true
  rememberSession(sessionId)
})
watch(() => state.current.messages.at(-1)?.content, scheduleScrollToLatest)
watch(() => state.current.messages.length, () => {
  // 自己刚发出问题时强制恢复跟随，否则上一次"上翻"会让新提问滚出视野
  if (state.current.messages.at(-1)?.role === 'user') followingLatest.value = true
  scheduleScrollToLatest()
})
// 做什么：等回答收尾后的入口渲染，再把视口送回本轮开头
// 入参：末尾消息的当前状态和上次状态
// 返回：无；用户已上翻或状态不是"生成中→已完成"时不动
watch(() => state.current.messages.at(-1)?.status, (status, previous) => {
  // 用户在本轮生成期间主动离开底部，就别把视口抢回去：让他继续读，按钮自己出现
  if (!shouldRevealAnswerStart(status, previous, followingLatest.value)) return
  const requestId = state.current.messages.at(-1)?.request_id
  if (requestId) scrollToAnswerStart(requestId)
})
watch(() => state.unauthorized, handleUnauthorized)
watch(() => state.accountChanged, handleAccountChanged)
watch([() => state.selectedId, () => state.current.referencesRequestId], restoreReferencePanel)
watch(() => authStore.currentUser?.id, startTabIdentity, { immediate: true })
onMounted(mountChat)
onBeforeRouteLeave(chat.dispose)
onBeforeUnmount(unmountChat)
</script>

<template>
  <div class="chat-page">
    <!-- 窄屏（≤900px）时侧栏放不下会话历史，列表回到本页顶部；宽屏时这个槽是空的，不占位 -->
    <div id="chat-session-slot" class="chat-session-slot"></div>

    <!-- 新手注意：Teleport 像"把一块内容搬到别处显示"。
      宽屏时会话历史被搬进左侧栏的插槽，侧栏和会话列表就合成了一栏；
      状态仍然归本页管，不用把会话逻辑拆出去。 -->
    <Teleport :to="sessionSlotTarget" defer>
      <ChatSessionList :sessions="state.sessions" :selected-id="state.selectedId" :total="state.sessionTotal"
        :loading="state.loading" :creating="state.creating" :clearing="clearingSessions"
        :generating-session-ids="generatingSessionIds" :deleting-session-ids="[...deletingIds]"
        @create="chat.newSession" @select="chat.selectSession" @more="chat.loadSessions(true)"
        @delete="confirmDeleteSession" @clearing="confirmClearSessions" />
    </Teleport>

    <!-- 对话区：直接铺在页面底色上，不再套白色卡片 -->
    <section class="conversation-panel" :class="{ 'is-empty': isEmptyState }" aria-label="对话内容">
      <header class="chat-header">
        <h1 class="chat-title" :title="conversationTitle">{{ conversationTitle }}</h1>
        <button v-if="panelReferences.length && referencePanelDismissed" type="button" class="reference-reopen"
          aria-label="展开参考资料" @click="restoreReferencePanel">参考资料 {{ panelReferences.length }}</button>
      </header>
      <el-alert v-if="state.current.error" class="chat-alert" :title="state.current.error" type="error" :closable="false" show-icon />
      <el-alert v-if="state.current.contextNotice" class="chat-alert" :title="state.current.contextNotice" type="info" :closable="false" show-icon />
      <div v-if="state.current.syncingHistory || state.current.historySyncError" class="result-confirmation" role="status">
        <span>{{ state.current.syncingHistory ? '历史正在同步，可继续输入或发送下一问。' : state.current.historySyncError }}</span>
        <el-button v-if="state.current.historySyncError" text :disabled="conversationBusy || state.current.loadingHistory"
          @click="chat.syncHistory">重试同步历史</el-button>
      </div>
      <div v-if="state.current.remoteRequestId || state.current.remoteSyncError" class="result-confirmation" role="status">
        <span>{{ state.current.remoteSyncError || '另一页面正在生成，本页仅观察已保存进度。' }}</span>
        <el-button text @click="chat.refreshTabs">同步状态</el-button>
      </div>
      <div v-if="!state.current.remoteRequestId && (state.current.pendingRequestId || state.current.confirming)" class="result-confirmation" role="status">
        <span>{{ state.current.confirming ? '正在确认原请求结果，请稍候…' : '原请求结果尚未确认，暂不重新生成。' }}</span>
        <el-button text :loading="state.current.confirming" @click="chat.checkResult">再次查询结果</el-button>
      </div>

      <div ref="messageContainer" class="message-list" role="log" aria-label="消息记录" @scroll.passive="handleListScroll">
        <div class="message-column">
          <ChatHistorySkeleton v-if="state.current.loadingHistory && !state.current.messages.length" />

          <ChatEmptyState v-if="!state.selectedId || isEmptyState"
            :has-session="state.selectedId > 0" :busy="state.creating || conversationBusy"
            :knowledge-picked="selectedKnowledgeBaseId !== null"
            @pick="sendSuggestion" />

          <div v-if="state.current.loadingHistory && state.current.messages.length" class="load-older" aria-hidden="true">
            <span class="history-dots"><i></i><i></i><i></i></span>
          </div>

          <div v-if="state.current.messages.length < state.current.historyTotal" class="load-older">
            <el-button text :disabled="state.current.sending" @click="chat.loadHistory(true)">加载更早消息</el-button>
          </div>

          <ChatMessageItem v-for="message in state.current.messages" :key="messageKey(message)" :message="message"
            :references="messageReferences.get(messageKey(message)) ?? EMPTY_REFERENCES"
            :trace="state.current.traces[message.request_id] ?? null"
            :trace-loading="state.current.traceLoading[message.request_id] ?? false"
            :trace-error="state.current.traceErrors[message.request_id] ?? ''"
            :can-retry="message.role === 'assistant' && message.request_id === retryCandidate"
            :retry-disabled="conversationBusy || state.current.loadingHistory" @retry="chat.retryRequest"
            @open-reference="openReference" @save-artifact="openArtifactDialog"
            @expand-trace="requestTrace(message)" @open-agent-artifact="openAgentArtifact" />
        </div>
      </div>
      <!-- 上翻查看旧内容时停止自动滚动，这里给一个回到最新位置的入口 -->
      <transition name="fade-up">
        <button v-if="!followingLatest && state.current.messages.length" type="button" class="jump-latest"
          aria-label="回到最新消息" @click="jumpToLatest">
          回到最新
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
        </button>
      </transition>
      <ChatReferenceDrawer v-bind="referencePreview" v-model:visible="referencePreview.visible" />
      <!-- 存为成果：标题可改，计划可挂也可以不挂；保存的是这一刻的正文快照 -->
      <el-dialog v-model="artifactDialogVisible" title="存为成果" width="480px">
        <el-form label-position="top" @submit.prevent>
          <el-form-item label="标题">
            <el-input v-model="artifactForm.title" :maxlength="ARTIFACT_TITLE_LENGTH" show-word-limit
              placeholder="默认取回答的第一行" />
          </el-form-item>
          <el-form-item label="归属计划">
            <el-select v-model="artifactForm.project_id" clearable placeholder="不挂计划也可以" style="width: 100%">
              <el-option v-for="project in artifactProjects" :key="project.id" :label="project.title" :value="project.id" />
            </el-select>
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="artifactDialogVisible = false">取消</el-button>
          <el-button class="ink-button" :loading="artifactSaving" @click="submitArtifact">保存</el-button>
        </template>
      </el-dialog>
      <!-- 输入区：一整张圆角卡片，知识库选择和发送按钮在底部工具条两端 -->
      <div class="composer-wrap">
        <el-form ref="form" :model="state.current" :rules="inputRules" class="composer" @submit.prevent="submitQuestion">
          <el-form-item prop="draft">
            <el-input v-model="state.current.draft" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }"
              :maxlength="MAX_INPUT_LENGTH" resize="none" aria-label="输入你的问题"
              :placeholder="composerPlaceholder"
              :disabled="conversationBusy || state.current.loadingHistory"
              @input="clearDraftError"
              @keydown.ctrl.enter.prevent="submitQuestion" />
          </el-form-item>
          <div class="composer-toolbar">
            <!-- 知识库和计划二选一，都决定这一问去哪里找资料、走不走四道工序。 -->
            <ChatKnowledgeSelect :bases="knowledgeBases" :selected-id="selectedKnowledgeBaseId" :truncated="knowledgeTruncated"
              :loading="knowledgeLoading" :failed="knowledgeLoadFailed" :error="knowledgeErrors[state.selectedId] ?? ''"
              :disabled="conversationBusy || generatingSessionIds.includes(state.selectedId) || knowledgeChanges.has(state.selectedId)"
              @change="changeKnowledgeBase" />
            <ChatPlanSelect :projects="planProjects" :selected-id="selectedPlanProjectId"
              :loading="planLoading" :failed="planLoadFailed" :error="planErrors[state.selectedId] ?? ''"
              :disabled="conversationBusy || generatingSessionIds.includes(state.selectedId) || planChanges.has(state.selectedId)"
              @change="changePlanProject" />
            <span class="composer-hint">
              Ctrl + Enter 发送
              <span v-if="showInputCounter" class="composer-count">{{ state.current.draft.length }} / {{ MAX_INPUT_LENGTH }}</span>
            </span>
            <el-button v-if="state.current.sending" round :disabled="state.current.confirming" @click="chat.stopGeneration">停止生成</el-button>
            <el-button v-else type="primary" round native-type="submit" class="send-button ink-button"
              :disabled="conversationBusy || state.current.loadingHistory || !state.current.draft.trim()">发送</el-button>
          </div>
        </el-form>
        <p class="composer-note">{{ composerNote }}</p>
      </div>
    </section>

    <!-- 右侧常驻的参考资料：边读边核对原文，不用每次点开抽屉 -->
    <aside v-if="referencePanelVisible" class="reference-panel" aria-label="参考资料">
      <div class="reference-panel-head">
        <span>参考资料 {{ panelReferences.length }}</span>
        <button type="button" class="reference-panel-close" aria-label="收起参考资料" title="收起" @click="referencePanelDismissed = true">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <ol class="reference-cards">
        <li v-for="reference in panelReferences" :key="reference.index">
          <button type="button" class="reference-card"
            :aria-label="`查看第 ${reference.index} 条${isArtifactReference(reference) ? '成果' : '参考资料'}原文`"
            @click="openReference(reference)">
            <span class="reference-card-index">{{ reference.index }}</span>
            <span class="reference-card-body">
              <strong><span v-if="isArtifactReference(reference)" class="reference-card-tag">成果</span>{{
                reference.heading_path }}</strong>
              <small>相关度 {{ referenceScoreLabel(reference.score) }} · 查看原文</small>
            </span>
          </button>
        </li>
      </ol>
    </aside>
  </div>
</template>

<style scoped>
/* ---------- 骨架：对话区占满，右侧引用面板按需出现 ---------- */
.chat-page {
  display: flex;
  height: 100%;
  min-height: 0;
  color: var(--color-text);
}

.chat-session-slot:empty {
  display: none;
}

.conversation-panel {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* ---------- 顶部：会话标题 + 知识库选择 ---------- */
.chat-header {
  display: flex;
  align-items: center;
  flex: 0 0 56px;
  gap: 16px;
  padding: 0 28px;
}

.chat-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reference-reopen {
  flex-shrink: 0;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-pill);
  background: var(--color-surface);
  color: var(--color-text-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: color var(--transition-fast), border-color var(--transition-fast);
}

.reference-reopen:hover {
  border-color: var(--color-accent);
  color: var(--color-accent);
}

/* ---------- 消息列：居中，最宽 768px，一行约 40 个汉字 ---------- */
.chat-alert {
  width: 100%;
  max-width: calc(var(--reading-width) + 56px);
  margin: 10px auto 0;
}

.result-confirmation {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
  max-width: calc(var(--reading-width) + 56px);
  margin: 0 auto;
  padding: 10px 28px 0;
  color: var(--color-text-muted);
  font-size: 13px;
}

.message-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  /* 滚到边界时不让整页跟着弹动，对话区自己收住滚动 */
  overscroll-behavior: contain;
  padding: 20px 0 8px;
}

.message-column {
  width: 100%;
  max-width: var(--reading-width);
  margin: 0 auto;
  padding: 0 28px;
}

.load-older {
  display: flex;
  justify-content: center;
  margin-bottom: 20px;
  text-align: center;
}

/* 历史加载中的三点提示：比整块 v-loading 遮罩轻，不会把已读内容盖住 */
.history-dots {
  display: inline-flex;
  gap: 5px;
  padding: 6px 14px;
  border-radius: var(--radius-pill);
  background: var(--color-hover);
}

.history-dots i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--color-text-faint);
  animation: dot-pulse 1.2s infinite;
}

.history-dots i:nth-child(2) {
  animation-delay: 0.2s;
}

.history-dots i:nth-child(3) {
  animation-delay: 0.4s;
}

@keyframes dot-pulse {
  0%,
  100% {
    opacity: 0.3;
  }
  50% {
    opacity: 1;
  }
}

/* ---------- 回到最新：浮在输入区上方，不遮挡消息 ---------- */
.jump-latest {
  position: absolute;
  bottom: 132px;
  left: 50%;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 14px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-pill);
  background: var(--color-surface);
  box-shadow: var(--shadow-float);
  color: var(--color-text-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transform: translateX(-50%);
  transition: color var(--transition-fast), box-shadow var(--transition-fast);
}

.jump-latest:hover {
  color: var(--color-text);
}

.jump-latest svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.fade-up-enter-active,
.fade-up-leave-active {
  transition: opacity var(--transition-base), transform var(--transition-base);
}

.fade-up-enter-from,
.fade-up-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}

/* ---------- 输入区：一整张圆角卡片，聚焦时描边加深 ---------- */
.composer-wrap {
  flex-shrink: 0;
  width: 100%;
  max-width: var(--reading-width);
  margin: 0 auto;
  padding: 6px 28px 12px;
}

.composer {
  width: 100%;
  padding: 6px 10px 8px 18px;
  border: 1px solid var(--color-line);
  border-radius: 20px;
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
  transition: border-color 0.15s, box-shadow 0.15s;
}

.composer:focus-within {
  border-color: #cfc9bd;
  box-shadow: 0 0 0 3px rgba(31, 41, 55, 0.05), var(--shadow-card);
}

.composer :deep(.el-form-item) {
  margin-bottom: 0;
}

/* 去掉 Element Plus 文本域自带的边框，让输入框和卡片融为一体 */
.composer :deep(.el-textarea__inner) {
  padding: 9px 0;
  border: 0;
  background: transparent;
  box-shadow: none !important;
  font-size: 15px;
  line-height: 1.6;
  resize: none;
}

/* 工具条：左边知识库胶囊，中间快捷键提示占满剩余宽度，右边发送按钮 */
.composer-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  row-gap: 8px;
  padding: 0 2px 2px 0;
}

.composer-hint {
  flex: 1;
  min-width: 0;
  padding-left: 6px;
  font-size: 12px;
  color: var(--color-text-faint);
  text-align: right;
}

/* 接近上限才显示字数，颜色提醒"快到头了" */
.composer-count {
  margin-left: 6px;
  color: var(--color-warning);
  font-variant-numeric: tabular-nums;
}

.send-button {
  min-width: 76px;
}

.composer-note {
  margin: 8px 0 0;
  font-size: 11px;
  color: var(--color-text-faint);
  text-align: center;
}

/*
 * 空状态：问候、建议和输入框作为一组放在对话区的垂直中间。
 * 做法是让标题栏的下方留白、输入区的下方留白都自动伸展（margin-bottom: auto），
 * 两组自动留白平分剩余空间，中间的内容就被推到正中。
 */
.conversation-panel.is-empty .chat-header {
  margin-bottom: auto;
}

.conversation-panel.is-empty .message-list {
  flex: 0 0 auto;
  overflow: visible;
  padding-top: 0;
}

.conversation-panel.is-empty .composer-wrap {
  margin-bottom: auto;
}

/* ---------- 右侧参考资料面板 ---------- */
.reference-panel {
  display: flex;
  flex: 0 0 312px;
  flex-direction: column;
  min-height: 0;
  margin: 56px 0 12px;
  overflow: hidden;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
}

.reference-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 0 0 auto;
  padding: 14px 12px 10px 18px;
  font-size: 13px;
  font-weight: 600;
}

.reference-panel-close {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--color-text-faint);
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.reference-panel-close:hover {
  background: var(--color-hover);
  color: var(--color-text);
}

.reference-panel-close svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.reference-cards {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 0 10px 12px;
  overflow-y: auto;
  list-style: none;
}

/* 引用卡：左边是正文里对应的编号，右边是出处和相关度 */
.reference-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 10px 10px 10px 8px;
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--transition-fast);
}

.reference-card:hover {
  background: var(--color-hover);
}

.reference-card-index {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  margin-top: 1px;
  border-radius: 6px;
  background: var(--color-accent-soft);
  color: var(--color-accent);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.reference-card-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.reference-card-body strong {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

/* 成果和资料同列时，小签先说明这是自己的产出 */
.reference-card-tag {
  display: inline-block;
  margin-right: 6px;
  padding: 0 6px;
  border-radius: var(--radius-pill);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  vertical-align: 1px;
}

.reference-card-body small {
  font-size: 12px;
  color: var(--color-text-faint);
}

/*
 * 中等宽度：侧栏 264 + 阅读列 768 + 面板 312 放不下，常驻面板会把对话列挤到 400 以下。
 * 1280 以下不显示常驻面板，引用仍可通过每条回答下方的"参考资料"展开。
 */
@media (max-width: 1279px) {
  .reference-panel,
  .reference-reopen {
    display: none;
  }
}

/* ---------- 窄屏：会话列表横排在上方，引用走每条回答下方的胶囊 ---------- */
@media (max-width: 900px) {
  .chat-page {
    flex-direction: column;
  }

  .chat-header {
    padding: 0 16px;
  }

  .message-column {
    padding: 0 16px;
  }

  .composer-wrap {
    padding: 6px 14px 10px;
  }

  .jump-latest {
    bottom: 140px;
  }
}
</style>
