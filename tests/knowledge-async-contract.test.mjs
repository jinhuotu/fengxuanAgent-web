import assert from 'node:assert/strict'
import { File } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const [apiSource, typeSource, pollingSource] = await Promise.all([
  readFile(new URL('../src/api/knowledge.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/utils/knowledgeFileType.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/composables/useKnowledgeDocumentPolling.ts', import.meta.url), 'utf8'),
])

// 做什么：用真实 TypeScript 实现配合测试替身运行模块
// 入参：源码和允许加载的依赖
// 返回：编译后的模块导出
function loadModule(source, dependencies) {
  const exports = {}
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } })
  new Function('require', 'exports', compiled.outputText)((name) => dependencies[name], exports)
  return exports
}

const fileTypeModule = loadModule(typeSource, {})

// 做什么：记录知识库接口的调用方法、路径、请求体和返回数据
// 入参：每次请求要返回的数据
// 返回：接口模块和调用记录
function apiRecorder(data) {
  const calls = []
  const methods = {}
  for (const method of ['get', 'post', 'patch', 'delete']) {
    methods[method] = async (...args) => {
      calls.push([method, ...args])
      return { data: { code: 0, data } }
    }
  }
  return { api: loadModule(apiSource, { '@/api/http': { __esModule: true, default: methods }, '@/utils/knowledgeFileType': fileTypeModule }), calls }
}

// 做什么：确认库改名走 PATCH 且只提交给定字段
// 入参：改动后的库条目
// 返回：路径、方法或返回值拆包不符时断言失败
test('patches a knowledge base and unwraps the updated item', async () => {
  const base = { id: 3, name: '新名字', description: null, document_count: 8, created_at: '2026-11-30T10:00:00' }
  const { api, calls } = apiRecorder(base)
  assert.deepEqual(await api.updateKnowledgeBase(3, { name: '新名字', description: '' }), base)
  const [[method, path, body]] = calls
  assert.equal(method, 'patch')
  assert.equal(path, '/knowledge-bases/3')
  assert.deepEqual(body, { name: '新名字', description: '' })
})

// 做什么：确认文档改名与重试、状态查询三处路径符合后端契约
// 入参：固定返回的任务状态
// 返回：动词或路径不符时断言失败
test('uses the documented document edit, retry and status endpoints', async () => {
  const task = { document_id: 7, status: 1, failure_reason: null, updated_at: '2026-11-30T10:00:00' }
  const { api, calls } = apiRecorder(task)
  await api.getKnowledgeDocumentStatus(3, 7)
  await api.renameKnowledgeDocument(3, 7, '新标题')
  await api.retryKnowledgeDocument(3, 7)
  assert.deepEqual(calls.map(([method, path]) => [method, path]), [
    ['get', '/knowledge-bases/3/documents/7/status'],
    ['patch', '/knowledge-bases/3/documents/7'],
    ['post', '/knowledge-bases/3/documents/7/retry'],
  ])
  assert.deepEqual(calls[1][2], { title: '新标题' })
})

// 做什么：确认文档改名返回完整文档条目而不是任务状态
// 入参：改名后的文档
// 返回：返回结构不符时断言失败
test('returns the document item when renaming', async () => {
  const document = { id: 7, title: '新标题', status: 1, failure_reason: null }
  const { api } = apiRecorder(document)
  assert.deepEqual(await api.renameKnowledgeDocument(3, 7, '新标题'), document)
})

// 做什么：确认上传返回 202 的待处理文档仍带 document_id
// 入参：含 document_id 的接收结果
// 返回：字段被丢弃时断言失败
test('keeps the accepted upload payload with its document id', async () => {
  const accepted = { id: 21, document_id: 21, title: '说明', status: 1, failure_reason: null }
  const { api, calls } = apiRecorder(accepted)
  assert.deepEqual(await api.uploadKnowledgeDocumentFile(3, new File(['x'], '说明.txt')), accepted)
  assert.equal(calls[0][0], 'post')
  assert.equal(calls[0][1], '/knowledge-bases/3/documents/file')
})

// 做什么：造一个只提供 scope 相关接口的 vue 替身
// 入参：无
// 返回：可加载轮询模块的依赖表
function pollingDependencies() {
  return { vue: { getCurrentScope: () => ({}), onScopeDispose: () => {} } }
}

// 做什么：等待真实定时器推进若干轮
// 入参：毫秒数
// 返回：等待完成的 Promise
function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

// 做什么：确认还有处理中文档时按间隔反复刷新，到终态后自动停止
// 入参：只剩三轮待处理、间隔 5 毫秒
// 返回：刷新次数不足、超过或未停止时断言失败
test('polls repeatedly until no document is processing', async () => {
  let remaining = 3
  let calls = 0
  const { useKnowledgeDocumentPolling } = loadModule(pollingSource, pollingDependencies())
  const polling = useKnowledgeDocumentPolling({
    shouldContinue: () => remaining > 0,
    refresh: async () => { calls += 1; remaining -= 1 },
    intervalMs: 5,
  })
  polling.start()
  await wait(80)
  assert.equal(calls, 3)
})

// 做什么：确认没有待处理文档时启动不会发请求
// 入参：继续条件恒为 false
// 返回：出现刷新调用时断言失败
test('does not poll when nothing is processing', async () => {
  let calls = 0
  const { useKnowledgeDocumentPolling } = loadModule(pollingSource, pollingDependencies())
  const polling = useKnowledgeDocumentPolling({
    shouldContinue: () => false,
    refresh: async () => { calls += 1 },
    intervalMs: 5,
  })
  polling.start()
  await wait(30)
  assert.equal(calls, 0)
})

// 做什么：确认单次刷新失败不会中断后续轮询
// 入参：第一次刷新抛错、第二次成功
// 返回：后续轮询未恢复或抛出未捕获异常时断言失败
test('keeps polling after a failed refresh', async () => {
  let calls = 0
  let remaining = 2
  const { useKnowledgeDocumentPolling } = loadModule(pollingSource, pollingDependencies())
  const polling = useKnowledgeDocumentPolling({
    shouldContinue: () => remaining > 0,
    refresh: async () => {
      calls += 1
      remaining -= 1
      if (calls === 1) throw new Error('网络异常')
    },
    intervalMs: 5,
  })
  polling.start()
  await wait(80)
  assert.equal(calls, 2)
})

// 做什么：确认离开页面后停止会清掉定时器
// 入参：启动后立即停止
// 返回：停止后仍有刷新时断言失败
test('stops polling immediately when asked', async () => {
  let calls = 0
  const { useKnowledgeDocumentPolling } = loadModule(pollingSource, pollingDependencies())
  const polling = useKnowledgeDocumentPolling({
    shouldContinue: () => true,
    refresh: async () => { calls += 1 },
    intervalMs: 5,
  })
  polling.start()
  polling.stop()
  await wait(30)
  assert.equal(calls, 0)
})
