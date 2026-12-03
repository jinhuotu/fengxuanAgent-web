import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const [viewSource, apiSource, statusSource] = await Promise.all([
  readFile(new URL('../src/utils/artifactView.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/api/plan.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/utils/planStatus.ts', import.meta.url), 'utf8'),
])

// 做什么：把 TypeScript 源码编译成可运行的模块
// 入参：源码与需要注入的依赖
// 返回：模块导出
function loadModule(source, dependencies = {}) {
  const exports = {}
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } })
  new Function('require', 'exports', compiled.outputText)((name) => dependencies[name], exports)
  return exports
}

const view = loadModule(viewSource)
const status = loadModule(statusSource)

// 做什么：确认成果标题优先取提问，且不同提问不撞名
// 入参：同一个回答配两个提问
// 返回：仍取正文首行、或两个提问得到同一标题时失败
test('suggests artifact titles from the question', () => {
  const content = '## 一、结论\n下面还有正文'
  assert.equal(view.suggestArtifactTitle(content, '这个项目分成哪几层？'), '这个项目分成哪几层')
  assert.equal(view.suggestArtifactTitle(content, '我最近有哪些成果？'), '我最近有哪些成果')
  // 没有提问时保持原行为
  assert.equal(view.suggestArtifactTitle(content), '一、结论')
})

// 做什么：确认超长提问被截断加省略号
// 入参：六十个字的提问
// 返回：长度不是 25、或没有省略号时失败
test('truncates long questions for artifact titles', () => {
  const title = view.questionTitle('请'.repeat(60))
  assert.equal(title.length, 25)
  assert.ok(title.endsWith('…'))
})

// 做什么：确认没有任务的计划显示"暂无任务"而不是 0%
// 入参：有任务与无任务两组数值
// 返回：无任务仍显示百分比时失败
test('labels empty plans as having no tasks', () => {
  assert.equal(status.progressLabel(0, 0), '暂无任务')
  assert.equal(status.progressLabel(33, 3), '33%')
})

// 做什么：记录计划接口的调用方法、路径、请求体与参数
// 入参：每次请求要返回的数据
// 返回：接口模块和调用记录
function apiRecorder(data) {
  const calls = []
  const methods = {}
  for (const method of ['get', 'post', 'patch', 'put', 'delete']) {
    methods[method] = async (...args) => {
      calls.push([method, ...args])
      return { data: { code: 0, data } }
    }
  }
  return { api: loadModule(apiSource, { '@/api/http': { __esModule: true, default: methods } }), calls }
}

// 做什么：确认字符数按万为单位收口
// 入参：几个边界值
// 返回：文案不符时断言失败
test('formats character counts into readable units', () => {
  assert.equal(view.formatChars(0), '0 字')
  assert.equal(view.formatChars(998), '998 字')
  assert.equal(view.formatChars(9999), '9999 字')
  assert.equal(view.formatChars(10000), '1.0 万字')
  assert.equal(view.formatChars(50000), '5.0 万字')
})

// 做什么：确认从回答里取的标题去掉了 Markdown 记号且不超长
// 入参：四种正文
// 返回：标题不符时断言失败
test('suggests a clean artifact title from an answer', () => {
  assert.equal(view.suggestArtifactTitle('## 一、结论\n下面还有正文'), '一、结论')
  assert.equal(view.suggestArtifactTitle('**加粗开头**的句子'), '加粗开头的句子')
  assert.equal(view.suggestArtifactTitle('\n\n- 列表开头'), '列表开头')
  // 首行以冒号收尾时去掉标点，标题才像标题
  assert.equal(view.suggestArtifactTitle('可以从三个部分推进：\n\n1. 第一'), '可以从三个部分推进')
  assert.equal(view.suggestArtifactTitle('   '), '')
  const long = view.suggestArtifactTitle('一'.repeat(50))
  assert.equal(long.length, 31)
  assert.ok(long.endsWith('…'))
})

// 做什么：确认时间被描述成刚刚、分钟、今天、昨天或日期
// 入参：相对当前时间的五个时间点
// 返回：文案不符时断言失败
test('describes artifact time relative to now', () => {
  const now = new Date(2026, 10, 30, 15, 0, 0)
  const minutesAgo = (minutes) => new Date(now.getTime() - minutes * 60 * 1000).toISOString()
  assert.equal(view.relativeTimeLabel(minutesAgo(0), now), '刚刚')
  assert.equal(view.relativeTimeLabel(minutesAgo(5), now), '5 分钟前')
  assert.equal(view.relativeTimeLabel(new Date(2026, 10, 30, 9, 5).toISOString(), now), '今天 09:05')
  assert.equal(view.relativeTimeLabel(new Date(2026, 10, 29, 21, 40).toISOString(), now), '昨天 21:40')
  assert.equal(view.relativeTimeLabel(new Date(2026, 10, 20, 8, 0).toISOString(), now), '11/20')
})

// 做什么：确认空态只在四组数据都为空时成立
// 入参：全空概览与只有一条任务的概览
// 返回：判断反了时断言失败
test('detects an empty overview', () => {
  const empty = { date: '2026-11-30', today: { due_open: 0, done: 0, log_saved: false }, tasks: [], projects: [], documents: [], artifacts: [] }
  assert.equal(view.isOverviewEmpty(empty), true)
  assert.equal(view.isOverviewEmpty({ ...empty, tasks: [{ id: 1 }] }), false)
})

// 做什么：确认计划挂库走 /plan/projects/{id}/bases 并拆包编号
// 入参：后端返回的编号数组
// 返回：方法、路径或返回值不符时断言失败
test('reads and replaces project knowledge bases', async () => {
  const { api, calls } = apiRecorder({ knowledge_base_ids: [4, 9] })
  assert.deepEqual(await api.getProjectBases(5), [4, 9])
  assert.deepEqual(await api.setProjectBases(5, [9, 4]), [4, 9])
  assert.equal(calls[0][0], 'get')
  assert.equal(calls[0][1], '/plan/projects/5/bases')
  assert.equal(calls[1][0], 'put')
  assert.deepEqual(calls[1][2], { knowledge_base_ids: [9, 4] })
})

// 做什么：确认成果四个动作与从消息保存的路径符合后端契约
// 入参：固定的成果详情
// 返回：路径、动词或入参不符时断言失败
test('uses the documented artifact endpoints', async () => {
  const artifact = { id: 12, title: '成稿', content: '正文', format: 1, project_id: null }
  const { api, calls } = apiRecorder(artifact)
  await api.createArtifact({ title: '成稿', content: '正文' })
  await api.createArtifactFromMessage({ session_id: 3, message_id: 88, title: '成稿' })
  await api.getArtifact(12)
  await api.updateArtifact(12, { title: '改名' })
  await api.deleteArtifact(12)
  assert.deepEqual(calls.map((call) => [call[0], call[1]]), [
    ['post', '/plan/artifacts'],
    ['post', '/plan/artifacts/from-message'],
    ['get', '/plan/artifacts/12'],
    ['patch', '/plan/artifacts/12'],
    ['delete', '/plan/artifacts/12'],
  ])
  assert.deepEqual(calls[1][2], { session_id: 3, message_id: 88, title: '成稿' })
})

// 做什么：确认成果列表带分页参数、概览走单独路径
// 入参：分页结果
// 返回：参数或路径不符时断言失败
test('passes paging filters and reads the overview', async () => {
  const pageData = { items: [], total: 0, page: 2, page_size: 20 }
  const { api, calls } = apiRecorder(pageData)
  await api.listArtifacts(7, 2, 20)
  await api.getPlanOverview()
  const [, listPath, listConfig] = calls[0]
  assert.equal(listPath, '/plan/artifacts')
  assert.deepEqual(listConfig.params, { page: 2, page_size: 20, project_id: 7 })
  assert.equal(calls[1][1], '/plan/overview')
})
