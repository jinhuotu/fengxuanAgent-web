import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as vue from 'vue'
import * as serverRenderer from 'vue/server-renderer'
import { compileScript, parse } from '@vue/compiler-sfc'
import { ElButton } from 'element-plus'
import ts from 'typescript'

import { baseApi, loadChat, message } from './chat-support.mjs'

const compilerOptions = { module: ts.ModuleKind.CommonJS }
const timelinePath = 'components/AgentTimeline.vue'
const modules = { vue, 'vue/server-renderer': serverRenderer }

// 做什么：读取将要测试的真实项目文件
// 入参：相对于 src 的路径
// 返回：文件原文；读取失败时由用例报错
function readSource(path) {
  return readFile(new URL(`../src/${path}`, import.meta.url), 'utf8')
}

// 做什么：执行真实工具模块或单文件组件脚本
// 入参：真实源码和已加载模块映射
// 返回：脚本导出；缺少模块时由执行器报错
function loadModule(source) {
  const exported = {}
  const code = ts.transpileModule(source, { compilerOptions }).outputText
  new Function('require', 'exports', code)((name) => modules[name], exported)
  return exported
}

// 做什么：用 Vue 编译器生成实际组件的服务端模板
// 入参：组件路径和原始源码
// 返回：可供 Vue 渲染的组件
function compileComponent(path, source) {
  const descriptor = parse(source).descriptor
  const script = compileScript(descriptor, { id: path, inlineTemplate: true, templateOptions: { ssr: true } })
  return loadModule(script.content).default
}

for (const name of ['agentTrace', 'knowledgeStatus', 'knowledgeView', 'markdown', 'chatReferences']) {
  const path = `utils/${name}`
  modules[`@/${path}`] = loadModule(await readSource(`${path}.ts`))
}
const timelineSource = await readSource(timelinePath)
modules[`@/${timelinePath}`] = compileComponent(timelinePath, timelineSource)
const messagePath = 'components/ChatMessageItem.vue'
const messageComponent = compileComponent(messagePath, await readSource(messagePath))
const { applyAgentEvent, traceFromReplay, traceHeadline, formatElapsed, degradeReasonText, roleLabel } = modules['@/utils/agentTrace']

const run = { event: 'agent_run', payload: { run_id: 5, kind: 1, project_id: 7, project_title: '设备发布', step_total: 3 } }
const tool = { event: 'agent_tool', payload: { run_id: 5, step_id: 12, name: '知识库检索',
  summary: '库[49] · 命中 1 条', count: 1, elapsed_ms: 120 } }
const done = { event: 'agent_done', payload: { run_id: 5, status: 2, degrade_reason: null,
  elapsed_ms: 2938, step_count: 3, evidence_count: 1, artifact_id: 8 } }
const firstDelta = { event: 'delta', payload: { content: '正常正文。' } }

// 做什么：组成指定工序的事件，工序编号与角色顺序一一对应
// 入参：工序顺序、状态和可选补充字段
// 返回：符合契约的一条测试事件
function step(seq, status, fields = {}) {
  return { event: 'agent_step', payload: { run_id: 5, step_id: 10 + seq, seq, role: seq, status, attempt: 1, ...fields } }
}

// 做什么：用真实 reducer 顺序处理一组事件
// 入参：实时事件列表
// 返回：当前时间线
function fold(events) {
  return events.reduce(applyAgentEvent, null)
}

// 做什么：通过真实消息组件渲染普通、历史或实时记录
// 入参：可空时间线、历史编号和消息角色
// 返回：SSR 生成的 HTML
function renderMessage(trace = null, agentRunId = null, role = 'assistant') {
  const message = { id: 2, request_id: 'trace-test', role, content: '正常正文。', agent_run_id: agentRunId,
    status: 'completed', model: null, finish_reason: 'stop', error_code: null, created_at: '2026-12-01T10:00:00' }
  const app = vue.createSSRApp({
    // 做什么：使用指定消息属性渲染真实组件
    // 入参：无，使用本用例的消息和时间线
    // 返回：消息组件的虚拟节点
    render: () => vue.h(messageComponent, { message, trace }),
  })
  return serverRenderer.renderToString(app.component('ElButton', ElButton))
}

// 做什么：检查完整三步顺序、工具归属和工单补齐的成果
// 入参：典型成功事件序列
// 返回：事件归错工序或终态错误时失败
test('reduces the full live sequence and attaches the archived artifact', () => {
  const trace = fold([run, step(1, 'running'), step(1, 'ok'), step(2, 'running'), tool, step(2, 'ok'),
    step(3, 'running'), firstDelta, step(3, 'ok', { artifact_id: null }), done])
  assert.deepEqual(trace.steps.map((item) => item.seq), [1, 2, 3])
  assert.equal(trace.steps[1].tools.length, 1)
  assert.equal(trace.steps[1].tools[0].summary, tool.payload.summary)
  assert.equal(trace.steps[2].artifact_id, 8)
  assert.equal(trace.status, 2)
  assert.equal(trace.elapsed_ms, 2938)
})

// 做什么：检查早退终态不会被后续普通正文事件冲掉
// 入参：两道工序、提前到达的终态和正文
// 返回：终态或工序数量被正文改变时失败
test('keeps an early degraded completion when answer deltas follow', () => {
  const degraded = { ...done, payload: { ...done.payload, status: 3, degrade_reason: 'empty_evidence', step_count: 2,
    evidence_count: 0, artifact_id: null } }
  const trace = fold([run, step(1, 'ok'), step(2, 'ok'), degraded, firstDelta])
  assert.equal(trace.status, 3)
  assert.equal(trace.degrade_reason, 'empty_evidence')
  assert.equal(trace.steps.length, 2)
  assert.equal(applyAgentEvent(trace, firstDelta), trace)
})

// 做什么：验证重复工序和同工单开始事件保持幂等
// 入参：重复的工单头和乱序的工序事件
// 返回：追加重复工序或改动旧快照时失败
test('merges repeated step events without mutating the old trace', () => {
  const earlier = fold([run, step(2, 'running'), step(1, 'ok')])
  const changed = applyAgentEvent(earlier, step(2, 'ok'))
  const replayed = applyAgentEvent(changed, run)
  assert.deepEqual(replayed.steps.map((item) => item.seq), [1, 2])
  assert.equal(replayed.steps[1].status, 'ok')
  assert.equal(earlier.steps[1].status, 'running')
})

// 做什么：验证工具事件重放时忽略重复和缺少工序的记录
// 入参：重复工具行及孤立工具行
// 返回：重复项增加或孤立项出现在其他工序时失败
test('deduplicates tool events and ignores tools without a parent step', () => {
  const trace = fold([run, tool, step(2, 'running'), tool, tool])
  assert.equal(trace.steps[0].tools.length, 1)
  assert.equal(trace.steps[0].tools[0].elapsed_ms, 120)
})

// 做什么：确保乱序的运行中事件保留终态已带来的摘要和耗时
// 入参：先终态后运行中的同一工序
// 返回：缺省字段清空摘要或耗时时失败
test('preserves terminal details when a running replay omits them', () => {
  const trace = fold([run, step(3, 'ok', { summary: '已存档', elapsed_ms: 12, artifact_id: 8 }), step(3, 'running')])
  const draft = trace.steps[0]
  assert.equal(draft.status, 'running')
  assert.equal(draft.summary, '已存档')
  assert.equal(draft.elapsed_ms, 12)
  assert.equal(draft.artifact_id, 8)
})

// 做什么：确保缺少开始事件时也能接住工序
// 入参：只有一条工序事件或普通事件
// 返回：工序被丢弃或普通事件创建工单时失败
test('creates a minimal trace for an early step event', () => {
  const trace = applyAgentEvent(null, step(1, 'running'))
  assert.equal(trace.run_id, 5)
  assert.equal(trace.project_title, '')
  assert.equal(trace.step_total, 0)
  assert.equal(trace.steps[0].step_id, 11)
  assert.equal(applyAgentEvent(null, firstDelta), null)
})

// 做什么：构造回放记录，包含全部数值状态和未匹配的工具
// 入参：无
// 返回：用于转换测试的接口载荷
function replayFixture() {
  return {
    run: { id: 5, project_title: '设备发布', status: 2, step_count: 0,
      degrade_reason: null, elapsed_ms: 2938, evidence_count: 1 },
    steps: [1, 2, 3, 4, 17].map((status, index) => ({
      id: 11 + index, seq: 1 + index, role: 1 + index, status, attempt: 1, artifact_id: index === 2 ? 8 : null,
    })),
    tool_calls: [{ step_id: 12, name: '检索', params: '库[49]', result_count: 1, elapsed_ms: 20, status: 2 },
      { step_id: 12, name: '检索', params: '库[50]', result_count: 0, elapsed_ms: 12, status: 3 },
      { step_id: 99, name: '孤立调用', params: '库[99]', result_count: 1, elapsed_ms: 1, status: 2 }],
  }
}

// 做什么：核对回放状态映射、工具归组和存档编号
// 入参：整数状态及混合工具调用
// 返回：对应关系或字段补全错误时失败
test('normalizes replay numbers, summaries and artifact links', () => {
  const trace = traceFromReplay(replayFixture())
  assert.deepEqual(trace.steps.map((item) => item.status), ['running', 'ok', 'failed', 'skipped', 'skipped'])
  assert.deepEqual(trace.steps[1].tools.map((item) => item.summary), ['库[49] · 命中 1 条', '库[50] · 查询失败'])
  assert.equal(trace.steps.flatMap((item) => item.tools).length, 2)
  assert.equal(trace.step_total, 5)
  assert.equal(trace.artifact_id, 8)
})

// 做什么：核对短耗时、缺省标题和未知状态文案
// 入参：多种边界值
// 返回：格式或中文文案不符时失败
test('formats timeline labels and handles absent fields', () => {
  assert.deepEqual([null, -1, 0, 999, 1500, 12000].map(formatElapsed), ['', '', '0ms', '999ms', '1.5s', '12s'])
  assert.deepEqual([1, 2, 3, 4, 9].map(roleLabel), ['取材', '查资料', '起草', '核对', '工序'])
  assert.equal(degradeReasonText('unknown'), '本次编排已降级')
  assert.equal(degradeReasonText(null), '')
  assert.equal(traceHeadline(null), '')
  assert.equal(traceHeadline(fold([run, step(2, 'running')])), '正在按《设备发布》汇报 · 第 2 步 查资料')
  const trace = fold([run, step(1, 'ok'), step(2, 'ok'), step(3, 'ok'), done])
  assert.equal(traceHeadline({ ...trace, project_title: '' }), '编排 · 3 步 · 2.9s')
  assert.equal(traceHeadline({ ...trace, elapsed_ms: null }), '按《设备发布》汇报 · 3 步')
  assert.equal(traceHeadline({ ...trace, status: 4 }), '按《设备发布》汇报 · 未完成')
  assert.equal(traceHeadline({ ...trace, status: 5 }), '按《设备发布》汇报 · 已中断')
})

// 做什么：验证普通消息和用户消息不占时间线位置
// 入参：普通助手消息和带工单的用户消息
// 返回：渲染出多余时间线时失败
test('omits the timeline on ordinary and user messages', async () => {
  assert.doesNotMatch(await renderMessage(), /agent-timeline/)
  assert.doesNotMatch(await renderMessage(fold([run]), 5, 'user'), /agent-timeline/)
})

// 做什么：验证已完成工单折叠且位于正文上方
// 入参：完成的实时工单和只有编号的历史消息
// 返回：渲染顺序或默认折叠状态不符时失败
test('renders a collapsed completed or unloaded historical timeline above the answer', async () => {
  const html = await renderMessage(fold([run, step(1, 'ok'), done]))
  assert.match(html, /class="agent-toggle" aria-expanded="false"/)
  assert.match(html, /class="agent-steps"[^>]*style="display:none/)
  assert.match(html, /class="agent-timeline"[\s\S]*class="message-content[^"]*"[^>]*>[\s\S]*正常正文/)
  const history = await renderMessage(null, 7)
  assert.match(history, /class="agent-toggle" aria-expanded="false"/)
  assert.match(history, /查看执行记录/)
  assert.match(history, /class="agent-steps"[^>]*style="display:none/)
})

// 做什么：验证已加载的三步工单保留原有汇报摘要
// 入参：已完成的时间线
// 返回：显示未加载入口或完成文案变化时失败
test('keeps the loaded three-step headline', async () => {
  const trace = fold([run, step(1, 'ok'), step(2, 'ok'), step(3, 'ok'), done])
  const html = await renderMessage(trace, 7)
  assert.match(html, /按《设备发布》汇报 · 3 步 · 2\.9s/)
  assert.doesNotMatch(html, /查看执行记录/)
})

// 做什么：确认历史时间线没有一次性回放请求标记
// 入参：组件源码
// 返回：仍由组件阻断再次请求时失败
test('does not keep a one-shot replay flag', () => {
  assert.doesNotMatch(timelineSource, /\breplayRequested\b/)
})

// 做什么：直接调用真实组件的展开动作，覆盖失败重试和成功后的展开态
// 入参：未加载的历史工单及模拟的失败、成功响应
// 返回：首次展开、再次请求或成功后开合行为不符时失败
test('requests replay again after failure and stays expanded after success', async () => {
  const script = compileScript(parse(timelineSource).descriptor, { id: 'agent-timeline-toggle-test' })
  const component = loadModule(script.content).default
  const props = vue.reactive({ trace: null, agentRunId: 7, error: '' })
  const scope = vue.effectScope()
  const emitted = []
  try {
    const timeline = scope.run(() => component.setup(props, { expose: () => undefined, emit: emitted.push.bind(emitted) }))
    timeline.toggleTimeline()
    assert.deepEqual(emitted, ['expand'])
    props.error = '执行记录暂不可用'
    timeline.toggleTimeline()
    assert.deepEqual(emitted, ['expand'])
    timeline.toggleTimeline()
    assert.deepEqual(emitted, ['expand', 'expand'])
    props.trace = fold([run, step(1, 'ok'), step(2, 'ok'), step(3, 'ok'), done])
    await vue.nextTick()
    assert.equal(timeline.expanded.value, true)
    timeline.toggleTimeline()
    timeline.toggleTimeline()
    assert.deepEqual(emitted, ['expand', 'expand'])
  } finally {
    scope.stop()
  }
})

// 做什么：验证运行中展开并显示工序状态
// 入参：带运行中工序的时间线
// 返回：实时工序未展示或没有默认展开时失败
test('starts expanded for a running trace', async () => {
  const html = await renderMessage(fold([run, step(1, 'running')]))
  assert.match(html, /aria-expanded="true"/)
  assert.match(html, /class="agent-step-name"[^>]*>取材/)
  assert.match(html, /class="agent-step-summary"[^>]*>进行中…/)
  const emptyTrace = await renderMessage(fold([run]), 5)
  assert.match(emptyTrace, /class="agent-note" role="status"[^>]*>正在执行，结束后自动补齐/)
  assert.doesNotMatch(html, /正在执行，结束后自动补齐/)
  assert.doesNotMatch(await renderMessage(null, 5), /正在执行，结束后自动补齐/)
})

// 做什么：核对展开的时间线显示对应降级文案
// 入参：已经取得降级原因并展开的时间线
// 返回：缺失文案或错误显示时失败
test('includes the degradation explanation while expanded', async () => {
  const trace = { ...fold([run, step(2, 'skipped')]), degrade_reason: 'empty_evidence' }
  const html = await renderMessage(trace)
  assert.match(html, /aria-expanded="true"/)
  assert.match(html, /class="agent-degrade"[^>]*>计划资料库中没有检索到相关内容/)
  assert.match(await renderMessage({ ...trace, status: 3 }), /class="agent-badge"[^>]*>降级/)
})

// 做什么：核对存档按钮存在且隐藏内部编号
// 入参：存有成果编号的起草工序
// 返回：没有按钮或编号显示为界面文本时失败
test('shows an archive button without exposing the artifact id as text', async () => {
  const artifactId = 987654
  const html = await renderMessage(fold([run, step(3, 'ok', { artifact_id: artifactId }), done]))
  assert.match(html, /class="agent-archive"[^>]*>\s*已存档/)
  assert.doesNotMatch(html.replace(/<[^>]*>/g, ''), new RegExp(String(artifactId)))
})

// 做什么：确保组件没有引入新的颜色字面量
// 入参：时间线组件源码
// 返回：存在十六进制颜色时失败
test('uses existing design tokens for timeline colors', () => {
  assert.doesNotMatch(timelineSource, /#[0-9a-fA-F]{3,6}/)
})

const liveEvents = [{ event: 'agent_run', payload: run.payload }, step(1, 'running'),
  step(1, 'ok', { summary: '取材完成：3 个子问题', elapsed_ms: 593 }), step(2, 'running'), tool,
  step(2, 'ok', { summary: '取证完成：命中 1 条', elapsed_ms: 405 }), step(3, 'running'), firstDelta,
  step(3, 'ok', { summary: '起草完成：188 字，已存档为成果', elapsed_ms: 1453, artifact_id: 8 }), done,
  { event: 'completed', payload: { assistant_id: 2, finish_reason: 'stop' } }]

// 做什么：按顺序把事件交给真实页面交互，模拟一条立即结束的流
// 入参：要送达的事件列表
// 返回：符合请求模块边界的流函数
function streamOf(events) {
  return async (sessionId, requestId, content, signal, onEvent) => {
    events.forEach((event) => onEvent(event))
  }
}

// 做什么：在只有一条会话的页面上发送一句问题，等流和历史校准跑完
// 入参：模拟 API
// 返回：真实页面交互
async function sendOnSingleSession(api) {
  const chat = loadChat(api)
  await chat.initialize()
  chat.state.current.draft = '本周进展'
  await chat.sendMessage()
  // 历史校准和会话语义校准都在流结束后的异步尾段完成
  await new Promise((resolve) => setTimeout(resolve, 0))
  return chat
}

// 做什么：验证流内编排事件写入会话时间线，且后台历史替换消息后仍然保留
// 入参：三步成功工单，模拟历史返回空列表
// 返回：时间线丢失、工具或成果字段缺失时失败
test('writes live agent events into the conversation and survives history replacement', async () => {
  const chat = await sendOnSingleSession(baseApi({
    createChatSession: async () => ({ id: 1, title: '测试会话' }), streamChat: streamOf(liveEvents),
  }))
  const requestIds = Object.keys(chat.state.current.traces)
  assert.equal(requestIds.length, 1)
  // 模拟历史为空：后台校准确实把本地两条消息整体替换掉了，时间线仍按请求号独立保存
  assert.equal(chat.state.current.messages.length, 0)
  const trace = chat.state.current.traces[requestIds[0]]
  assert.deepEqual(trace.steps.map((item) => [item.seq, item.status, item.elapsed_ms, item.artifact_id]),
    [[1, 'ok', 593, null], [2, 'ok', 405, null], [3, 'ok', 1453, 8]])
  assert.equal(trace.steps[1].tools[0].summary, tool.payload.summary)
  assert.equal(trace.status, 2)
  assert.equal(trace.artifact_id, 8)
  assert.equal(trace.elapsed_ms, 2938)
})

// 做什么：验证回放只请求一次、失败不污染全局错误且可以重试
// 入参：带工单编号的历史消息，首次失败的模拟回放接口
// 返回：重复请求、错误写错位置或重试无效时失败
test('replays a historical run once and retries after an isolated failure', async () => {
  const detail = {
    run: { id: 5, project_title: '设备发布', status: 2, step_count: 3, degrade_reason: null,
      elapsed_ms: 2938, evidence_count: 1, artifact_id: 8 },
    steps: [{ id: 11, seq: 1, role: 1, status: 2, attempt: 1, summary: '取材完成：3 个子问题', elapsed_ms: 593, artifact_id: null },
      { id: 12, seq: 2, role: 2, status: 2, attempt: 1, summary: '取证完成：命中 1 条', elapsed_ms: 405, artifact_id: null },
      { id: 13, seq: 3, role: 3, status: 2, attempt: 1, summary: '起草完成：188 字，已存档为成果', elapsed_ms: 1453, artifact_id: 8 }],
    tool_calls: [{ step_id: 12, name: '知识库检索', params: '库[49] · 检索词 本周 进展', result_count: 1, elapsed_ms: 120, status: 2 }],
  }
  let calls = 0
  let failing = true
  const api = baseApi({
    getChatHistory: async () => ({ items: [message('user', '本周进展'),
      { ...message('assistant', '正常正文。'), agent_run_id: 5 }], total: 2 }),
    getChatRun: async () => {
      calls += 1
      if (failing) throw new Error('工单不存在')
      return detail
    },
  })
  const chat = loadChat(api)
  await chat.initialize()
  await chat.loadTrace('stored-request', 5)
  assert.equal(calls, 1)
  assert.equal(chat.state.current.traceErrors['stored-request'], '执行记录暂不可用')
  assert.equal(chat.state.current.error, '')
  assert.equal(chat.state.current.traces['stored-request'], undefined)
  failing = false
  await chat.loadTrace('stored-request', 5)
  assert.equal(calls, 2)
  assert.equal(chat.state.current.traceErrors['stored-request'], '')
  const trace = chat.state.current.traces['stored-request']
  assert.deepEqual(trace.steps.map((item) => item.status), ['ok', 'ok', 'ok'])
  assert.equal(trace.steps[1].tools[0].summary, '库[49] · 检索词 本周 进展 · 命中 1 条')
  assert.equal(trace.artifact_id, 8)
  await chat.loadTrace('stored-request', 5)
  assert.equal(calls, 2)
})

// 做什么：开启一轮收到部分编排数据后等待用户停止的对话
// 入参：可选的回放接口替身
// 返回：真实对话状态、本轮请求号和发送 Promise
async function startStoppableTrace(getChatRun) {
  const chat = loadChat(baseApi({
    getChatRun,
    streamChat: (sessionId, requestId, content, signal, onEvent) => new Promise((resolve) => {
      signal.addEventListener('abort', resolve, { once: true })
      onEvent(run)
      onEvent(step(1, 'running'))
      onEvent(firstDelta)
    }),
  }))
  await chat.initialize()
  chat.state.current.draft = '本周进展'
  const sending = chat.sendMessage()
  return { chat, requestId: chat.state.current.active.requestId, sending }
}

// 做什么：准备包含完整三步及成果编号的回放
// 入参：工单数值状态，默认成功
// 返回：回放接口的工单、工序和工具数据
function completedReplay(status = 2) {
  const detail = replayFixture()
  return {
    ...detail,
    run: { ...detail.run, status, step_count: 3, artifact_id: 8 },
    steps: detail.steps.slice(0, 3).map((item) => ({ ...item, status: 2 })),
  }
}

// 做什么：核对停止后仅补中断标记，保留已接收的进度
// 入参：含正在运行工序及正文的挂起流
// 返回：还在运行、工序丢失或文案未变化时失败
test('settles the unfinished live trace when generation is stopped', async () => {
  const { chat, requestId, sending } = await startStoppableTrace()
  const original = chat.state.current.traces[requestId]
  await chat.stopGeneration()
  await sending
  const settled = chat.state.current.traces[requestId]
  assert.equal(settled.status, 5)
  assert.equal(settled.steps.length, 1)
  assert.deepEqual(settled, { ...original, status: 5 })
  assert.match(traceHeadline(settled), /已中断/)
})

// 做什么：核对本地中断可由真实回放纠正，已有成功终态时跳过读取
// 入参：被停止的会话、正常结束的对照会话和成功回放
// 返回：成果编号丢失、回放重复或正常会话额外请求时失败
test('replays a stopped trace once and skips replay after a normal agent_done', async () => {
  const requestedRuns = []
  const getChatRun = async (runId) => {
    requestedRuns.push(runId)
    return completedReplay()
  }
  const { chat, requestId, sending } = await startStoppableTrace(getChatRun)
  await chat.stopGeneration()
  await sending
  await chat.loadTrace(requestId, 5)
  const corrected = chat.state.current.traces[requestId]
  assert.equal(corrected.status, 2)
  assert.equal(corrected.artifact_id, 8)
  assert.deepEqual(requestedRuns, [5])
  await chat.loadTrace(requestId, 5)
  assert.deepEqual(requestedRuns, [5])
  requestedRuns.length = 0
  const normal = await sendOnSingleSession(baseApi({ getChatRun, streamChat: streamOf(liveEvents) }))
  const [normalRequestId] = Object.keys(normal.state.current.traces)
  await normal.loadTrace(normalRequestId, 5)
  assert.equal(requestedRuns.length, 0)
})

// 做什么：在回放暂未收尾时允许再次核对，直到服务器确认中断
// 入参：先返回运行中、再返回中断的回放接口
// 返回：运行中被缓存为终态或确认中断后继续请求时失败
test('allows another replay while the server is running and caches a confirmed interruption', async () => {
  let calls = 0
  const { chat, requestId, sending } = await startStoppableTrace(async () => completedReplay(++calls === 1 ? 1 : 5))
  await chat.stopGeneration()
  await sending
  await chat.loadTrace(requestId, 5)
  assert.equal(chat.state.current.traces[requestId].status, 5)
  await chat.loadTrace(requestId, 5)
  assert.equal(chat.state.current.traces[requestId].status, 5)
  await chat.loadTrace(requestId, 5)
  assert.equal(calls, 2)
})

// 做什么：核对运行中的回放保留本地中断状态 / 入参：已停止的对话和运行中的回放 / 返回：中断状态或回放错误被改动时失败
test('keeps a locally interrupted trace when replay is still running', async () => {
  const { chat, requestId, sending } = await startStoppableTrace(async () => completedReplay(1))
  await chat.stopGeneration()
  await sending
  const conversation = chat.state.current
  const localTrace = conversation.traces[requestId]
  await chat.loadTrace(requestId, 5)
  assert.equal(conversation.traces[requestId].status, 5)
  assert.equal(conversation.traces[requestId], localTrace)
  assert.deepEqual(conversation.traceErrors, {})
  assert.equal(conversation.confirmedTraceInterruptions.has(requestId), false)
})

// 做什么：核对活跃时挂起回放且停止后仅补拉一次 / 入参：挂起的流、模拟回放及另一会话 / 返回：提前请求、丢失挂起标记或写错会话时失败
test('defers an active trace replay and fetches it once after stopping', async () => {
  const requestedRuns = []
  const { chat, requestId, sending } = await startStoppableTrace(async (runId) => {
    requestedRuns.push(runId)
    const detail = completedReplay()
    return { ...detail, run: { ...detail.run, id: runId } }
  })
  const conversation = chat.state.current
  await chat.loadTrace('stored-request', 6)
  await chat.loadTrace(requestId, 5)
  await chat.loadTrace(requestId, 5)
  assert.deepEqual(requestedRuns, [6])
  assert.equal(conversation.tracePending?.[requestId], true)
  const assistant = conversation.messages.find((item) => item.request_id === requestId && item.role === 'assistant')
  assistant.agent_run_id = null
  const stopping = chat.stopGeneration()
  await chat.selectSession(2)
  await stopping
  await sending
  assert.deepEqual(requestedRuns, [6, 5])
  assert.equal(conversation.tracePending[requestId], undefined)
  assert.equal(conversation.traces[requestId].status, 2)
  assert.equal(chat.state.current.traces[requestId], undefined)
})

// 做什么：核对没有工单终态的错误事件也会在流结束时收尾
// 入参：带部分工序、正文和错误事件的流
// 返回：错误提示被改写或时间线仍在运行时失败
test('settles an unfinished trace after the stream emits an error', async () => {
  const errorEvent = { event: 'error', payload: { code: 5001, message: '模型暂不可用' } }
  const chat = await sendOnSingleSession(baseApi({
    streamChat: streamOf([run, step(1, 'running'), firstDelta, errorEvent]),
  }))
  const [trace] = Object.values(chat.state.current.traces)
  assert.equal(trace.status, 5)
  assert.equal(chat.state.current.error, errorEvent.payload.message)
})

// 做什么：检查从实时记录取得工单编号并可展开本地中断记录
// 入参：未完成的实时记录及其本地中断版本
// 返回：工单编号丢失或展开时未触发回放则失败
test('preserves a live run id and requests replay when an interrupted trace is opened', async () => {
  const { chat, requestId, sending } = await startStoppableTrace()
  const assistant = chat.state.current.messages.find((item) => item.request_id === requestId && item.role === 'assistant')
  const agentRunId = assistant.agent_run_id
  await chat.stopGeneration()
  await sending
  assert.equal(agentRunId, 5)
  const script = compileScript(parse(timelineSource).descriptor, { id: 'agent-timeline-interrupted-test' })
  const component = loadModule(script.content).default
  const scope = vue.effectScope()
  const emitted = []
  try {
    const props = { trace: chat.state.current.traces[requestId], agentRunId }
    const timeline = scope.run(() => component.setup(props, { expose: () => undefined, emit: emitted.push.bind(emitted) }))
    timeline.toggleTimeline()
    assert.equal(timeline.expanded.value, true)
    assert.deepEqual(emitted, ['expand'])
  } finally {
    scope.stop()
  }
})

// 做什么：核对显式重试仅触发回放，并在展开的错误提示旁显示入口
// 入参：带失败提示的未加载记录和运行中记录
// 返回：展开态变化、事件丢失或错误旁缺少按钮时失败
test('retries replay explicitly and renders the retry button next to the error', async () => {
  const script = compileScript(parse(timelineSource).descriptor, { id: 'agent-timeline-retry-test' })
  const component = loadModule(script.content).default
  const props = { trace: null, agentRunId: 7, error: '执行记录暂不可用' }
  const emitted = []
  const scope = vue.effectScope()
  try {
    const timeline = scope.run(() => component.setup(props, { expose: () => undefined, emit: emitted.push.bind(emitted) }))
    timeline.retryReplay()
    assert.deepEqual(emitted, ['expand'])
    assert.equal(timeline.expanded.value, false)
    assert.equal(timeline.manual.value, false)
  } finally {
    scope.stop()
  }
  const rendered = vue.h(modules[`@/${timelinePath}`], { ...props, trace: fold([run, step(1, 'running')]) })
  const html = await serverRenderer.renderToString(rendered)
  assert.match(html, /aria-expanded="true"/)
  assert.match(html, /执行记录暂不可用\s*<button[^>]*class="agent-retry"[^>]*>重试<\/button>/)
})

