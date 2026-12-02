import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/utils/chatStream.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { createEventDecoder } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

// 做什么：确认历史裁剪通知是普通提示事件，不是失败或终结事件
// 入参：无
// 返回：拒绝合法通知或修改其字段时失败
test('decodes context truncation notice before normal answer events', () => {
  const events = []
  const append = createEventDecoder(events.push.bind(events))
  append('event: context\ndata: {"message":"本次仅携带最近 2 轮","retained_rounds":2,"latest_round_omitted":false}\n\n')
  append('event: delta\ndata: {"content":"正常回答"}\n\n')
  assert.equal(events[0].event, 'context')
  assert.equal(events[0].payload.retained_rounds, 2)
  assert.equal(events[1].event, 'delta')
})

// 做什么：拒绝历史裁剪提示中不合法的轮数和互相矛盾的标记
// 入参：无
// 返回：坏字段通过验证时失败
test('rejects invalid context notice fields', () => {
  const payloads = [
    { message: '提示', retained_rounds: -1, latest_round_omitted: false },
    { message: '提示', retained_rounds: 1.5, latest_round_omitted: false },
    { message: '提示', retained_rounds: 2, latest_round_omitted: true },
  ]
  for (const payload of payloads) {
    const append = createEventDecoder(() => undefined)
    assert.throws(() => append(`event: context\ndata: ${JSON.stringify(payload)}\n\n`))
  }
})

// 做什么：验证中文、跨网络包和多个连续帧不会丢字
// 入参：Node 内置测试上下文
// 返回：断言失败时测试报错
test('decodes fragmented Chinese frames and multiple events', () => {
  const events = []
  const append = createEventDecoder(events.push.bind(events))
  append('event: delta\r')
  append('\ndata: {"content":"你')
  append('好"}\r\n\r\nevent: completed\ndata: {"assistant_id":2,"finish_reason":"stop"}\n\n')
  assert.equal(events.length, 2)
  assert.equal(events[0].payload.content, '你好')
  assert.equal(events[1].event, 'completed')
})

// 做什么：确认注释心跳不会变成消息
// 入参：无
// 返回：断言失败时测试报错
test('ignores comment frames and accepts protocol heartbeat', () => {
  const events = []
  const append = createEventDecoder(events.push.bind(events))
  append(': transport heartbeat\n\nevent: ping\ndata: {}\n\n')
  assert.deepEqual(events, [{ event: 'ping', payload: {} }])
})

// 做什么：拒绝供应商或代理返回的畸形业务事件
// 入参：无
// 返回：未抛异常则测试失败
test('rejects invalid event fields and unknown events', () => {
  const append = createEventDecoder(() => undefined)
  assert.throws(() => append('event: delta\ndata: {"content":7}\n\n'), /格式异常/)
  const another = createEventDecoder(() => undefined)
  assert.throws(() => another('event: tool\ndata: {}\n\n'), /格式异常/)
})

// 做什么：限制没有分隔符或过长的恶意帧
// 入参：无
// 返回：未限制时测试失败
test('bounds unterminated frame size', () => {
  const append = createEventDecoder(() => undefined)
  assert.throws(() => append('z'.repeat(100001)), /长度限制/)
})

// 做什么：确认后端新增的知识库引用事件能被解码而不是当成未知事件抛错
// 入参：无
// 返回：事件顺序或引用字段缺失时失败
test('decodes knowledge references before answer deltas', () => {
  const events = []
  const append = createEventDecoder(events.push.bind(events))
  const item = { index: 1, chunk_id: 11, document_id: 4, heading_path: '并发控制 > 第1段',
    char_start: 0, char_end: 90, score: 2.17 }
  append(`event: references\ndata: ${JSON.stringify({ items: [item] })}\n\n`)
  append('event: delta\ndata: {"content":"正常回答"}\n\n')
  assert.equal(events[0].event, 'references')
  assert.deepEqual(events[0].payload.items, [item])
  assert.equal(events[1].event, 'delta')
})

// 做什么：拒绝引用条目缺失字段、非整数编号或偏移倒置
// 入参：无
// 返回：坏数据被接受时失败
test('rejects invalid reference item fields', () => {
  const good = { index: 1, chunk_id: 11, document_id: 4, heading_path: '并发控制 > 第1段',
    char_start: 0, char_end: 90, score: 2.17 }
  const payloads = [
    { items: 'not-an-array' },
    { items: [{ ...good, chunk_id: '11' }] },
    { items: [{ ...good, index: 1.5 }] },
    { items: [{ ...good, char_start: 90, char_end: 90 }] },
    { items: [{ ...good, heading_path: 7 }] },
  ]
  for (const payload of payloads) {
    const append = createEventDecoder(() => undefined)
    assert.throws(() => append(`event: references\ndata: ${JSON.stringify(payload)}\n\n`), /格式异常/)
  }
})

const agentRun = { run_id: 5, kind: 1, project_id: null, project_title: '', step_total: 3 }
const agentStep = { run_id: 5, step_id: 11, seq: 1, role: 1, status: 'running', attempt: 1, artifact_id: null }
const agentTool = { run_id: 5, step_id: 11, name: '知识库检索', summary: '命中 1 条', count: 1, elapsed_ms: 0 }
const agentDone = { run_id: 5, status: 2, degrade_reason: null, elapsed_ms: 14, step_count: 3, evidence_count: 1, artifact_id: 8 }

// 做什么：为测试构造完整 SSE 帧
// 入参：事件名与载荷
// 返回：带空行结束符的文本
function agentFrame(event, payload) {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`
}

// 做什么：核对四类智能体帧的解码顺序及字段
// 入参：连续到达的四类编排事件
// 返回：事件丢失或字段改变时断言失败
test('decodes all four agent events in order', () => {
  const frames = [['agent_run', agentRun], ['agent_step', agentStep], ['agent_tool', agentTool], ['agent_done', agentDone]]
  const received = []
  const append = createEventDecoder(received.push.bind(received))
  append(frames.map(([event, payload]) => agentFrame(event, payload)).join(''))
  assert.equal(received.length, 4)
  assert.deepEqual(received, frames.map(([event, payload]) => ({ event, payload })))
})

// 做什么：运行中的工序允许缺省摘要、耗时和成果编号
// 入参：最少字段的运行中工序
// 返回：拒绝或填入缺省字段时断言失败
test('decodes a running step without terminal fields', () => {
  const { artifact_id, ...running } = agentStep
  const received = []
  createEventDecoder(received.push.bind(received))(agentFrame('agent_step', running))
  assert.deepEqual(received, [{ event: 'agent_step', payload: running }])
})

// 做什么：确认智能体事件依然严格拒绝不合法的字段
// 入参：四类非法载荷
// 返回：任一非法事件被接受时断言失败
test('rejects invalid agent event payloads', () => {
  const invalid = [
    ['agent_step', { ...agentStep, status: 'done' }],
    ['agent_done', { ...agentDone, status: 1 }],
    ['agent_run', { ...agentRun, step_total: 0 }],
    ['agent_tool', { ...agentTool, count: -1 }],
  ]
  for (const [event, payload] of invalid) {
    assert.throws(() => createEventDecoder(() => undefined)(agentFrame(event, payload)), /格式异常/)
  }
})

// 做什么：保持对未知事件的拒绝
// 入参：未登记的智能体事件
// 返回：协议漂移未报错时断言失败
test('rejects unknown agent event names', () => {
  assert.throws(() => createEventDecoder(() => undefined)(agentFrame('agent_unknown', agentRun)), /格式异常/)
})

// 做什么：校验成果引用与智能体事件出现在同一条流时仍能读到正文
// 入参：没有文档编号的成果引用和后续正文
// 返回：引用丢失成果编号或正文被截断时断言失败
test('keeps artifact references and later answer deltas', () => {
  const item = { index: 1, chunk_id: 9, document_id: null, heading_path: '设备汇总',
    char_start: 0, char_end: 12, score: 0.8, source_kind: 2, artifact_id: 10 }
  const received = []
  const append = createEventDecoder(received.push.bind(received))
  append(agentFrame('agent_run', agentRun) + agentFrame('references', { items: [item] }) +
    agentFrame('delta', { content: '继续输出。' }))
  assert.deepEqual(received[1].payload.items, [item])
  assert.equal(received[2].payload.content, '继续输出。')
})

