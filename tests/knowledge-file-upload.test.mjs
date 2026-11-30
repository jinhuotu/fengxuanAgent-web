import assert from 'node:assert/strict'
import { File } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as axios from 'axios'
import ts from 'typescript'
import * as vue from 'vue'

const [uploadSource, managementSource, apiSource, typeSource] = await Promise.all([
  readFile(new URL('../src/composables/useKnowledgeFileUpload.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/composables/knowledgeManagement.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/api/knowledge.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/utils/knowledgeFileType.ts', import.meta.url), 'utf8'),
])

// 做什么：用真实 TypeScript 实现配合测试替身运行模块
// 入参：源码和允许加载的依赖
// 返回：编译后的模块导出
function loadModule(source, dependencies) {
  const exports = {}
  const compilerOptions = { module: ts.ModuleKind.CommonJS }
  const compiled = ts.transpileModule(source, { compilerOptions })
  new Function('require', 'exports', compiled.outputText)((name) => dependencies[name], exports)
  return exports
}

const fileTypeModule = loadModule(typeSource, {})

// 做什么：模拟同页的文件选择、请求与刷新，并记录可见提示
// 入参：本条测试及可替换的 API 上传函数
// 返回：选文件方法、上传状态和交互记录
function uploader(testCase, upload = async () => {}) {
  const notices = [], requests = [], refreshes = []
  const element = { ElMessage: { success: (message) => notices.push(['success', message]),
    error: (message) => notices.push(['error', message]) } }
  const management = loadModule(managementSource, { axios, vue, 'element-plus': element })
  const module = loadModule(uploadSource, {
    vue, 'element-plus': element, '@/composables/knowledgeManagement': management,
    '@/utils/knowledgeFileType': fileTypeModule,
    '@/api/knowledge': { uploadKnowledgeDocumentFile: (id, file, onUploadProgress) => {
      requests.push({ id, file })
      return upload(id, file, onUploadProgress)
    } },
  })
  const scope = vue.effectScope()
  testCase.after(() => scope.stop())
  const controls = scope.run(() => module.useKnowledgeFileUpload(() => 14, async () => refreshes.push(14)))
  return { ...controls, notices, requests, refreshes }
}

// 做什么：模拟一次原生文件选择
// 入参：文件信息
// 返回：拥有当前文件及可清空文件名的 change 事件
function fileSelection(file) {
  return { currentTarget: { files: { item: () => file }, value: file.name } }
}

// 做什么：确认发送期间显示加载，成功后刷新并允许重选同名文件
// 入参：大小刚好到上限的 Markdown 文件
// 返回：重复请求、缺少刷新或错误清空状态时断言失败
test('uploads the selected file and refreshes only after success', async (testCase) => {
  const pending = Promise.withResolvers()
  const { selectKnowledgeFile, fileUploading, requests, refreshes, notices } = uploader(testCase, () => pending.promise)
  const file = { name: '说明.MD', size: 10 * 1024 * 1024 }
  const event = fileSelection(file)
  const uploading = selectKnowledgeFile(event)
  assert.equal(event.currentTarget.value, '')
  assert.equal(fileUploading.value, true)
  await selectKnowledgeFile(fileSelection(file))
  assert.deepEqual(requests, [{ id: 14, file }])
  assert.deepEqual(refreshes, [])
  pending.resolve()
  await uploading
  assert.equal(fileUploading.value, false)
  assert.deepEqual(refreshes, [14])
  assert.deepEqual(notices, [['success', '文件已提交，正在后台解析']])
})

// 做什么：验证类型和大小两项限制都在发请求前拦截
// 入参：扩展名无效的文件与超过 10 MB 的文件
// 返回：错误提示缺失或调用后端时断言失败
test('rejects unsupported types and oversized files before sending', async (testCase) => {
  const { selectKnowledgeFile, requests, notices, refreshes } = uploader(testCase)
  await selectKnowledgeFile(fileSelection({ name: '表格.xls', size: 100 }))
  await selectKnowledgeFile(fileSelection({ name: '说明.pdf', size: 10 * 1024 * 1024 + 1 }))
  assert.deepEqual(requests, [])
  assert.deepEqual(refreshes, [])
  assert.deepEqual(notices, [
    ['error', '当前可解析 .txt、.md、.pdf、.docx、.pptx、.xlsx、.png、.jpg、.jpeg、.mp4、.webm'],
    ['error', '文件不能超过 10 MB，请拆分后上传'],
  ])
})

// 做什么：核对新增图片、视频后缀和两档大小限制
// 入参：上传替身和两个上限附近的文件
// 返回：有效文件未送出或超限文件送出时断言失败
test('allows the new image and video extensions with separate size limits', async (testCase) => {
  const documentBytes = 10 * 1024 * 1024
  const videoBytes = 200 * 1024 * 1024
  const { uploadFile, requests, notices } = uploader(testCase)
  for (const extension of ['PNG', 'jpg', 'jpeg', 'MP4', 'webm']) {
    const name = `资料.${extension}`
    const size = ['MP4', 'webm'].includes(extension) ? videoBytes : documentBytes
    assert.equal(await uploadFile({ name, size }), true)
  }
  assert.equal(await uploadFile({ name: '资料.png', size: documentBytes + 1 }), false)
  assert.equal(await uploadFile({ name: '资料.WEBM', size: videoBytes + 1 }), false)
  assert.equal(requests.length, 5)
  assert.deepEqual(notices.slice(5), [
    ['error', '文件不能超过 10 MB，请拆分后上传'],
    ['error', '视频文件不能超过 200 MB，请拆分后上传'],
  ])
})

// 做什么：确认后端解析失败文案原样显示，列表不刷新
// 入参：后端返回 422 和扫描件提示
// 返回：文案改变或请求仍显示加载时断言失败
test('shows the backend error unchanged when parsing fails', async (testCase) => {
  const message = '未识别到文字，暂不支持扫描件'
  const failure = new axios.AxiosError('Request failed', undefined, undefined, undefined, {
    status: 422, data: { code: 4007, message },
  })
  const controls = uploader(testCase, () => Promise.reject(failure))
  await controls.selectKnowledgeFile(fileSelection({ name: '扫描.pdf', size: 100 }))
  assert.deepEqual(controls.notices, [['error', message]])
  assert.deepEqual(controls.refreshes, [])
  assert.equal(controls.fileUploading.value, false)
})

// 做什么：媒体引擎故障时提示服务端准备工具
// 入参：包含服务端探测细节的 503/4010 响应
// 返回：文案包含本机路径或缺少准备引导时断言失败
test('guides operators to prepare an unavailable media engine', async (testCase) => {
  const failure = new axios.AxiosError('Request failed', undefined, undefined, undefined, {
    status: 503, data: { code: 4010, message: '探测路径 D:/tools/tesseract.exe' },
  })
  const controls = uploader(testCase, () => Promise.reject(failure))
  await controls.selectKnowledgeFile(fileSelection({ name: '截图.png', size: 100 }))
  assert.deepEqual(controls.notices, [['error', '服务器媒体引擎未就绪。请让服务维护人员运行媒体准备脚本后再上传']])
  assert.deepEqual(controls.refreshes, [])
})

// 做什么：发送进度对所有文件都显示，发完进入后台解析阶段
// 入参：视频文件、两次进度事件及可控的服务器响应
// 返回：上传百分比、预计剩余或阶段切换不准确时失败
test('tracks upload progress until the file is accepted', async (testCase) => {
  const pending = Promise.withResolvers()
  let reportProgress
  const controls = uploader(testCase, (_id, _file, onUploadProgress) => {
    reportProgress = onUploadProgress
    return pending.promise
  })
  const uploading = controls.uploadFile({ name: '长视频.mp4', size: 1000 })
  assert.equal(controls.uploadingName.value, '长视频.mp4')
  reportProgress({ loaded: 420, total: 1000, estimated: 14.2 })
  assert.deepEqual(controls.uploadProgress.value, { percent: 42, estimatedSeconds: 15, transferred: false })
  reportProgress({ loaded: 1000, total: 1000, estimated: 0 })
  assert.deepEqual(controls.uploadProgress.value, { percent: 100, estimatedSeconds: null, transferred: true })
  assert.equal(controls.fileUploading.value, true)
  pending.resolve()
  assert.equal(await uploading, true)
  reportProgress({ loaded: 1000, total: 1000 })
  assert.equal(controls.uploadProgress.value, null)
  assert.equal(controls.uploadingName.value, '')
})

// 做什么：接收、排队和解析超时各提供对应的恢复提示
// 入参：三个阶段的错误码和后端文案
// 返回：文案错误、重复提示或列表被刷新时断言失败
test('shows separate hints for video receive, queue and parse timeouts', async (testCase) => {
  const examples = [
    [408, 4012, '视频接收超时，请检查网络或压缩视频后重试'],
    [503, 4011, '视频转写排队超时，请稍后重新上传'],
    [408, 4009, '视频解析超时，请缩短或拆分视频后重试'],
  ]
  for (const [status, code, message] of examples) {
    const failure = new axios.AxiosError('Request failed', undefined, undefined, undefined, {
      status, data: { code, message: code === 4009 ? message : '服务器内部超时细节' },
    })
    const controls = uploader(testCase, () => Promise.reject(failure))
    await controls.selectKnowledgeFile(fileSelection({ name: '截图.mp4', size: 100 }))
    assert.deepEqual(controls.notices, [['error', message]])
    assert.deepEqual(controls.refreshes, [])
  }
})

// 做什么：核对上传 API 的路径、文件字段与超时
// 入参：命名文件与记录 Axios 调用的替身
// 返回：字段不是 file、丢失文件名或错误拆包时断言失败
test('posts the selected file as the multipart file field', async () => {
  const requests = []
  const document = { id: 19, title: '说明', status: 5 }
  const post = async (...request) => {
    requests.push(request)
    return { data: { code: 0, data: document } }
  }
  const http = { __esModule: true, default: { post } }
  const { uploadKnowledgeDocumentFile } = loadModule(apiSource, {
    '@/api/http': http, '@/utils/knowledgeFileType': fileTypeModule,
  })
  const file = new File(['test'], '说明.txt')
  assert.deepEqual(await uploadKnowledgeDocumentFile(14, file), document)
  const [[path, form, config]] = requests
  assert.equal(path, '/knowledge-bases/14/documents/file')
  assert.equal(form.get('file').name, file.name)
  assert.equal(await form.get('file').text(), 'test')
  assert.ok(config.timeout > 30000)
  assert.equal(config.timeout, 120000)
})

// 做什么：验证视频只等接收，图片和其他文件使用同一档接收时限
// 入参：上传函数、Axios 替身和大小写混合的媒体文件名
// 返回：仍按"接收 + 排队 + 解析"计算总预算时断言失败
test('uses receive-only request timeouts for videos and images', async () => {
  const timeouts = []
  const http = { __esModule: true, default: { post: async (_path, _form, config) => {
    timeouts.push(config.timeout)
    return { data: { code: 0, data: {} } }
  } } }
  const { uploadKnowledgeDocumentFile } = loadModule(apiSource, {
    '@/api/http': http, '@/utils/knowledgeFileType': fileTypeModule,
  })
  await uploadKnowledgeDocumentFile(14, new File(['test'], '说明.MP4'))
  await uploadKnowledgeDocumentFile(14, new File(['test'], '说明.webm'))
  await uploadKnowledgeDocumentFile(14, new File(['test'], '说明.PNG'))
  await uploadKnowledgeDocumentFile(14, new File(['test'], '说明.pdf'))
  // 视频 5 分钟接收 + 1 分钟余量；其他文件 2 分钟
  assert.deepEqual(timeouts, [360_000, 360_000, 120_000, 120_000])
})
