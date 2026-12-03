import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

// 做什么：把真实 TypeScript 模块转换成 Node 可导入的 URL
// 入参：源码路径和可选的真实状态模块 URL
// 返回：编译后的模块 URL，读取或转换失败时抛出
async function moduleUrl(path, statusUrl) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8')
  const resolved = statusUrl ? source.replace('@/utils/planStatus', statusUrl) : source
  const compiled = ts.transpileModule(resolved, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
  return `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
}

const statusUrl = await moduleUrl('../src/utils/planStatus.ts')
const { buildPlanOptions, planOptionLabel } = await import(await moduleUrl('../src/utils/planSelectView.ts', statusUrl))
const { buildComposerHint } = await import(await moduleUrl('../src/utils/composerHint.ts'))
const { applySessionSelection } = await import(await moduleUrl('../src/composables/chatSelection.ts'))

const projects = [
  { id: 11, title: '面试演示', status: 1 },
  { id: 3, title: '工艺检索', status: 2 },
  { id: 17, title: '评测复盘', status: 3 },
]

// 做什么：验证计划标签含状态，选项顺序与入参一致
// 入参：三条不同状态的计划
// 返回：标签、顺序或已选标记不符时断言失败
test('builds plan options in the supplied order', () => {
  assert.deepEqual(buildPlanOptions(projects, 3), {
    options: [
      { value: 11, label: '面试演示 · 未开始' },
      { value: 3, label: '工艺检索 · 进行中' },
      { value: 17, label: '评测复盘 · 已完成' },
    ],
    orphan: false,
  })
})

// 做什么：验证过长的计划标题按上限截断
// 入参：长度为 30 个字符的标题
// 返回：保留字符数或省略号不符时断言失败
test('truncates plan titles after 24 characters', () => {
  assert.equal(planOptionLabel({ title: '学'.repeat(30), status: 1 }), `${'学'.repeat(24)}… · 未开始`)
})

// 做什么：区分失效的计划选择和还没有计划的空状态
// 入参：不存在的计划编号、空列表和 null 选中项
// 返回：失效标记或选项不符时断言失败
test('marks orphaned plan selections without changing options', () => {
  const selection = buildPlanOptions(projects, 99)
  assert.equal(selection.orphan, true)
  assert.deepEqual(selection.options, buildPlanOptions(projects, null).options)
  assert.deepEqual(buildPlanOptions([], null), { options: [], orphan: false })
})

// 做什么：计划和库名称同时存在时优先显示计划
// 入参：面试演示计划和工艺标准库
// 返回：占位文字或工序说明不符时断言失败
test('prefers the plan composer hint', () => {
  assert.deepEqual(buildComposerHint('面试演示', '工艺标准'), {
    placeholder: '按「面试演示」的四道工序提问',
    note: '回答按所选计划的四道工序生成：取材、查资料、起草、核对。',
  })
})

// 做什么：验证只选知识库时保持原有提示
// 入参：空计划标题和工艺标准库
// 返回：占位文字或知识库说明不符时断言失败
test('keeps the knowledge composer hint when no plan is selected', () => {
  assert.deepEqual(buildComposerHint('', '工艺标准'), {
    placeholder: '基于「工艺标准」提问',
    note: '回答依据所选知识库生成，请留意核实。切换会话可并行生成。',
  })
})

// 做什么：验证没有选择时显示直接提问提示
// 入参：两个空字符串
// 返回：占位文字或默认说明不符时断言失败
test('uses the default composer hint when neither option is selected', () => {
  assert.deepEqual(buildComposerHint('', ''), {
    placeholder: '输入你的问题，直接向助手提问',
    note: '未选择知识库，回答来自模型自身知识，请留意核实。切换会话可并行生成。',
  })
})

// 做什么：验证选计划时同步清除原知识库，保留会话和请求状态
// 入参：已有知识库的会话和服务端返回的计划选择
// 返回：写回标记、对象身份或任一字段不符时断言失败
test('applies a plan selection and clears the session library', () => {
  const session = { id: 1, title: '实时标题', active_request_id: 'request-1', knowledge_base_id: 5 }
  const sessions = [session]
  assert.equal(applySessionSelection(sessions, 1, { plan_project_id: 7, knowledge_base_id: null }), true)
  assert.equal(sessions[0], session)
  assert.deepEqual(session, {
    id: 1, title: '实时标题', active_request_id: 'request-1', plan_project_id: 7, knowledge_base_id: null,
  })
})

// 做什么：验证选知识库会清除原计划，缺失选择字段也会清空
// 入参：已有计划的会话及显式和缺失的响应字段
// 返回：写回标记或选择字段不符时断言失败
test('applies a library selection and clears the session plan', () => {
  const session = { id: 1, plan_project_id: 7 }
  assert.equal(applySessionSelection([session], 1, { knowledge_base_id: 5, plan_project_id: null }), true)
  assert.deepEqual(session, { id: 1, knowledge_base_id: 5, plan_project_id: null })
  assert.equal(applySessionSelection([session], 1, {}), true)
  assert.deepEqual(session, { id: 1, knowledge_base_id: null, plan_project_id: null })
})

// 做什么：验证原会话移出列表后响应不会写到别的会话
// 入参：列表里不存在的编号及计划选择
// 返回：误报写回或会话字段变化时断言失败
test('does not update a different session if the requested session is missing', () => {
  const sessions = [{ id: 2, title: '其他会话', knowledge_base_id: 5, plan_project_id: null }]
  const original = structuredClone(sessions)
  assert.equal(applySessionSelection(sessions, 1, { plan_project_id: 7 }), false)
  assert.deepEqual(sessions, original)
})
