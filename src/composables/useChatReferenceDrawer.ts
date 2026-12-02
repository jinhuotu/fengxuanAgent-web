/** 管理当前对话页的引用抽屉与请求顺序。 */
import { ElMessage } from 'element-plus'
import { onBeforeUnmount, reactive, watch } from 'vue'
import { getKnowledgeChunk } from '@/api/knowledge'
import { getArtifact } from '@/api/plan'
import { knowledgeNotFoundCode, knowledgeRequestMessage } from '@/composables/knowledgeManagement'
import type { ChatReference } from '@/types/chat'
import { artifactReferenceDetail, documentReferenceDetail, isArtifactReference, type ReferenceDetail } from '@/utils/chatReferences'
import { renderMarkdown } from '@/utils/markdown'

const CHUNK_NOT_FOUND_CODE = 4003
const ARTIFACT_NOT_FOUND_CODE = 6007
type ReferencePreview = {
  visible: boolean
  loading: boolean
  error: string
  detail: ReferenceDetail | null
}

// 做什么：按引用来源取原文，文档读切片、成果读整篇
// 入参：一条完整引用
// 返回：抽屉要展示的标题、标签与正文
async function loadDetail(reference: ChatReference): Promise<ReferenceDetail> {
  if (!isArtifactReference(reference)) {
    return documentReferenceDetail(await getKnowledgeChunk(reference.chunk_id), reference.score)
  }
  if (reference.artifact_id == null) throw new Error('这条引用已失效或无权访问')
  return artifactReferenceDetail(await getArtifact(reference.artifact_id), reference)
}

// 做什么：清除旧内容并读取本次点击的原文
// 入参：抽屉状态、完整引用及请求是否还有效的判断函数
// 返回：无；失效引用提示后关闭，其他错误在抽屉中显示
async function loadReference(preview: ReferencePreview, reference: ChatReference, isCurrent: () => boolean): Promise<void> {
  preview.detail = null
  preview.error = ''
  preview.loading = true
  preview.visible = true
  try {
    const detail = await loadDetail(reference)
    if (isCurrent()) preview.detail = detail
  } catch (error) {
    if (!isCurrent()) return
    if (isMissingReference(error)) {
      preview.loading = false
      preview.visible = false
      ElMessage.error('引用已失效或无权访问')
      return
    }
    preview.error = knowledgeRequestMessage(error, '加载引用原文失败，请稍后再试')
  } finally {
    if (isCurrent()) preview.loading = false
  }
}

// 做什么：识别文档切片和成果被删除后的 404
// 入参：捕获的异常
// 返回：两种来源的未找到错误为真
function isMissingReference(error: unknown): boolean {
  const code = knowledgeNotFoundCode(error)
  return code === CHUNK_NOT_FOUND_CODE || code === ARTIFACT_NOT_FOUND_CODE
}

// 做什么：读取自动存档成果的整篇内容
// 入参：抽屉状态、成果编号和请求是否仍有效的判断
// 返回：无；已失效成果提示后关闭，其他错误留在抽屉
async function loadArchivedArtifact(preview: ReferencePreview, artifactId: number, isCurrent: () => boolean): Promise<void> {
  Object.assign(preview, { visible: true, loading: true, error: '', detail: null })
  try {
    const artifact = await getArtifact(artifactId)
    if (!isCurrent()) return
    const markdown = artifact.format === 1
    preview.detail = {
      title: artifact.title, chips: ['成果', '自动存档'],
      content: markdown ? '' : artifact.content, html: markdown ? renderMarkdown(artifact.content) : null,
      quote: null, highlight: null,
    }
  } catch (error) {
    if (!isCurrent()) return
    if (knowledgeNotFoundCode(error) === ARTIFACT_NOT_FOUND_CODE) {
      preview.loading = false
      preview.visible = false
      ElMessage.error('成果已失效或无权访问')
      return
    }
    preview.error = knowledgeRequestMessage(error, '加载成果失败，请稍后再试')
  } finally {
    if (isCurrent()) preview.loading = false
  }
}

// 做什么：给当前对话页创建引用抽屉，并在换会话或换账号时使旧请求失效
// 入参：读取当前会话编号与登录凭证的函数
// 返回：抽屉状态和打开动作；关闭或页面卸载后不接收旧结果
export function useChatReferenceDrawer(readSessionId: () => number, readToken: () => string | null) {
  const referencePreview = reactive<ReferencePreview>({ visible: false, loading: false, error: '', detail: null })
  let latestRequest = 0

  // 做什么：关闭抽屉、清空正文并使已发出的请求失效
  // 入参：无，使用当前页面的抽屉状态
  // 返回：无；关闭动作可以重复执行
  function closeReference(): void {
    latestRequest += 1
    Object.assign(referencePreview, { visible: false, loading: false, error: '', detail: null })
  }

  // 做什么：打开一条引用，只允许最新点击的响应写入抽屉
  // 入参：用户点击的完整引用
  // 返回：本次读取结束；过期结果会忽略
  function openReference(reference: ChatReference): Promise<void> {
    // 新手注意：请求序号像取件号，迟到的旧响应不能交给新的抽屉。
    const requestNumber = ++latestRequest
    return loadReference(referencePreview, reference, () => referencePreview.visible && requestNumber === latestRequest)
  }

  // 做什么：按成果编号打开自动存档的整篇成果
  // 入参：成果编号
  // 返回：读取结束；旧响应不会覆盖后点开的引用或成果
  function openArtifact(artifactId: number): Promise<void> {
    const requestNumber = ++latestRequest
    return loadArchivedArtifact(referencePreview, artifactId, () => referencePreview.visible && requestNumber === latestRequest)
  }

  watch([readSessionId, readToken], closeReference, { flush: 'sync' })
  onBeforeUnmount(closeReference)
  return { referencePreview, openReference, openArtifact }
}
