import { getCurrentScope, ref, type Ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { AxiosProgressEvent } from 'axios'
import { uploadKnowledgeDocumentFile } from '@/api/knowledge'
import { knowledgeUploadRequestMessage } from '@/composables/knowledgeManagement'
import { IMAGE_FILE_EXTENSIONS, isVideoFilename, VIDEO_FILE_EXTENSIONS } from '@/utils/knowledgeFileType'

// 新手注意：这里的后缀必须与后端已启用的通道保持一致，多写会被 415 拒绝。
const FILE_EXTENSIONS = ['.txt', '.md', '.pdf', '.docx', '.pptx', '.xlsx', ...IMAGE_FILE_EXTENSIONS, ...VIDEO_FILE_EXTENSIONS]
const MAX_VIDEO_BYTES = 200 * 1024 * 1024
const MAX_FILE_BYTES = 10 * 1024 * 1024
const FILE_TYPE_MESSAGE = `当前可解析 ${FILE_EXTENSIONS.join('、')}`
const FILE_SIZE_MESSAGE = '文件不能超过 10 MB，请拆分后上传'
const VIDEO_SIZE_MESSAGE = '视频文件不能超过 200 MB，请拆分后上传'
export const KNOWLEDGE_FILE_ACCEPT = FILE_EXTENSIONS.join(',')
const FULL_UPLOAD_PERCENT = 100

interface UploadProgress {
  percent: number | null
  estimatedSeconds: number | null
  transferred: boolean
}

const INITIAL_UPLOAD_PROGRESS: UploadProgress = { percent: null, estimatedSeconds: null, transferred: false }

interface FileUploadContext {
  uploading: Ref<boolean>
  uploadProgress: Ref<UploadProgress | null>
  fileName: Ref<string>
  isCurrent: (baseId: number) => boolean
  refresh: () => Promise<void>
}

// 做什么：将浏览器的发送进度转换成百分比和网络传输预计耗时
// 入参：Axios 发送进度事件，可能缺少总长度或估算
// 返回：进度状态，发完即进入后台排队的阶段
function readUploadProgress(event: AxiosProgressEvent): UploadProgress {
  if (!event.total) return INITIAL_UPLOAD_PROGRESS
  const transferred = event.loaded >= event.total
  const ratio = event.loaded / event.total
  const percent = transferred ? FULL_UPLOAD_PERCENT : Math.floor(ratio * FULL_UPLOAD_PERCENT)
  const estimatedSeconds = !transferred && event.estimated && Number.isFinite(event.estimated)
    ? Math.ceil(event.estimated)
    : null
  return { percent, estimatedSeconds, transferred }
}

// 做什么：在提交前检查文件类型和大小
// 入参：用户从本机选择的文件
// 返回：可显示的拒绝原因，合法时返回空字符串
function fileValidationError(file: File): string {
  const filename = file.name.toLowerCase()
  if (!FILE_EXTENSIONS.some((extension) => filename.endsWith(extension))) return FILE_TYPE_MESSAGE
  const isVideo = isVideoFilename(filename)
  const maximumBytes = isVideo ? MAX_VIDEO_BYTES : MAX_FILE_BYTES
  if (file.size > maximumBytes) return isVideo ? VIDEO_SIZE_MESSAGE : FILE_SIZE_MESSAGE
  return ''
}

// 做什么：提交校验通过的文件，只让仍在该库的页面呈现结果
// 入参：库编号、所选文件和上传状态
// 返回：无；成功后刷新列表，失败显示对应的处理引导
async function submitKnowledgeFile(baseId: number, file: File, context: FileUploadContext): Promise<void> {
  context.uploading.value = true
  context.fileName.value = file.name
  context.uploadProgress.value = INITIAL_UPLOAD_PROGRESS
  let acceptingProgress = true
  // 新手注意：后端现在收完文件就返回 202，进度条只代表"送到服务器"，之后是排队和后台解析。
  // 做什么：只为仍在当前库的上传更新进度
  // 入参：本请求的 Axios 进度事件
  // 返回：无；已结束的请求不会改写后来的进度
  const reportProgress = (event: AxiosProgressEvent) => {
    if (acceptingProgress && context.isCurrent(baseId)) context.uploadProgress.value = readUploadProgress(event)
  }
  try {
    await uploadKnowledgeDocumentFile(baseId, file, reportProgress)
    if (!context.isCurrent(baseId)) return
    ElMessage.success('文件已提交，正在后台解析')
    await context.refresh()
  } catch (error) {
    if (context.isCurrent(baseId)) ElMessage.error(knowledgeUploadRequestMessage(error))
  } finally {
    acceptingProgress = false
    context.uploadProgress.value = null
    context.fileName.value = ''
    context.uploading.value = false
  }
}

// 做什么：取出选中的文件并清空选择框，允许重选同名文件
// 入参：选择框的 change 事件及提交函数
// 返回：无；未选择文件时结束
async function submitSelectedFile(event: Event, uploadFile: (file: File) => Promise<boolean>): Promise<void> {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.item(0)
  input.value = ''
  if (file) await uploadFile(file)
}

// 做什么：管理单文件上传、提示和成功后的列表刷新
// 入参：读取当前库编号和刷新列表的函数
// 返回：是否正在上传、选择事件与直接提交函数（供拖拽复用）
export function useKnowledgeFileUpload(readBaseId: () => number, refresh: () => Promise<void>) {
  const fileUploading = ref(false)
  const uploadProgress = ref<UploadProgress | null>(null)
  const uploadingName = ref('')
  const scope = getCurrentScope()
  const context: FileUploadContext = {
    uploading: fileUploading, uploadProgress, fileName: uploadingName, refresh,
    isCurrent: (baseId) => scope?.active !== false && readBaseId() === baseId,
  }

  // 做什么：校验并提交一个文件，供点击选择和拖拽共用
  // 入参：浏览器拿到的文件
  // 返回：是否通过了前端校验
  async function uploadFile(file: File): Promise<boolean> {
    const baseId = readBaseId()
    if (!baseId || fileUploading.value) return false
    const validationError = fileValidationError(file)
    if (validationError) {
      ElMessage.error(validationError)
      return false
    }
    await submitKnowledgeFile(baseId, file, context)
    return true
  }

  return {
    fileUploading, uploadProgress, uploadingName,
    selectKnowledgeFile: (event: Event) => submitSelectedFile(event, uploadFile), uploadFile,
  }
}
