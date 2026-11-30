import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/utils/knowledgeStatus.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { documentStatusLabel, formatDocumentCount, formatChunkSpan, formatChunkCount, countKnowledgeCharacters,
  isDocumentSettled, hasProcessingDocuments, documentFailureText, documentRenameNotice } =
  await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

// 做什么：验证四个处理中状态各有文案且保持弱化样式
// 入参：状态编号一到四
// 返回：任何编号的文字或颜色不符时断言失败
test('maps all processing statuses to the pending tone', () => {
  assert.deepEqual([1, 2, 3, 4].map(documentStatusLabel), [
    { text: '待切分', tone: 'pending' },
    { text: '解析中', tone: 'pending' },
    { text: '切分中', tone: 'pending' },
    { text: '建索引中', tone: 'pending' },
  ])
})

// 做什么：区分可检索和处理失败
// 入参：状态编号五和六
// 返回：文案或颜色不符时断言失败
test('maps ready and failed to distinct labels and tones', () => {
  assert.deepEqual(documentStatusLabel(5), { text: '可检索', tone: 'ready' })
  assert.deepEqual(documentStatusLabel(6), { text: '处理失败', tone: 'failed' })
})

// 做什么：检查未知状态能够继续渲染
// 入参：零、大于已知范围的值和负数
// 返回：抛异常或返回错误的默认文案时断言失败
test('keeps unknown status values readable', () => {
  for (const status of [0, 7, -1]) {
    assert.deepEqual(documentStatusLabel(status), { text: '未知状态', tone: 'pending' })
  }
})

// 做什么：确认只有可检索和处理失败是终态，轮询据此停止
// 入参：状态一到六及未知值
// 返回：处理中状态被误判为终态（或反之）时断言失败
test('only ready and failed statuses are settled', () => {
  assert.deepEqual([1, 2, 3, 4].map(isDocumentSettled), [false, false, false, false])
  assert.equal(isDocumentSettled(5), true)
  assert.equal(isDocumentSettled(6), true)
})

// 做什么：判断列表是否还需要继续轮询
// 入参：空列表、全部终态和含一个处理中的列表
// 返回：存在处理中文档却返回 false（或反之）时断言失败
test('detects documents that still need polling', () => {
  assert.equal(hasProcessingDocuments([]), false)
  assert.equal(hasProcessingDocuments([{ status: 5 }, { status: 6 }]), false)
  assert.equal(hasProcessingDocuments([{ status: 5 }, { status: 3 }]), true)
})

// 做什么：失败行优先显示后端原因，缺少原因时给可操作兜底
// 入参：失败状态配原因、空原因和空白原因，以及非失败状态
// 返回：文案不符或非失败状态仍有提示时断言失败
test('shows the failure reason only for failed documents', () => {
  assert.equal(documentFailureText(6, '未识别到文字'), '未识别到文字')
  assert.equal(documentFailureText(6, null), '解析失败，可点击重试')
  assert.equal(documentFailureText(6, '   '), '解析失败，可点击重试')
  assert.equal(documentFailureText(5, '未识别到文字'), '')
  assert.equal(documentFailureText(1, null), '')
})

// 做什么：区分"只是改名"和"改名后又排队重切"两种结果
// 入参：改名接口返回的文档状态
// 返回：把重切当成普通改名（或反之）时断言失败
test('tells a requeued rename apart from an in-place one', () => {
  assert.equal(documentRenameNotice(1), '已改名，正在重新切分')
  assert.equal(documentRenameNotice(5), '已改名')
  assert.equal(documentRenameNotice(6), '已改名')
})

// 做什么：检查空库和有文档的库均展示篇数单位
// 入参：零篇和三篇
// 返回：数量文案不符时断言失败
test('formats counts with the document unit', () => {
  assert.equal(formatDocumentCount(0), '0 篇')
  assert.equal(formatDocumentCount(3), '3 篇')
})

// 做什么：验证原文偏移以区间形式展示
// 入参：起点非零且结束位置较大的切片
// 返回：区间文案不符时断言失败
test('formats a regular chunk span', () => {
  assert.equal(formatChunkSpan({ char_start: 450, char_end: 950 }), '字符 450–950')
})

// 做什么：确认首段可以从字符零开始
// 入参：起点为零的有效区间
// 返回：把零当作异常时断言失败
test('keeps a zero-based chunk span', () => {
  assert.equal(formatChunkSpan({ char_start: 0, char_end: 568 }), '字符 0–568')
})

// 做什么：确认无效偏移有可读文案
// 入参：相同位置、逆序和负数区间
// 返回：抛出异常或文案不符时断言失败
test('labels invalid chunk spans', () => {
  assert.equal(formatChunkSpan({ char_start: 1, char_end: 1 }), '字符区间异常')
  assert.equal(formatChunkSpan({ char_start: 2, char_end: 1 }), '字符区间异常')
  assert.equal(formatChunkSpan({ char_start: -1, char_end: 1 }), '字符区间异常')
  assert.equal(formatChunkSpan({ char_start: 0, char_end: -1 }), '字符区间异常')
})

// 做什么：验证抽屉标题对空文档和多段文档的段数文案
// 入参：零段和十二段
// 返回：段数或单位不符时断言失败
test('formats the total chunk count', () => {
  assert.equal(formatChunkCount(0), '共 0 段')
  assert.equal(formatChunkCount(12), '共 12 段')
})

// 做什么：确认字数按完整字符计数，占两个位置的字符不会被算成两个字
// 入参：空文本、纯中文、带表情和带扩展区汉字的文本
// 返回：计数与肉眼看到的字符数不一致时断言失败
test('counts characters instead of UTF-16 code units', () => {
  assert.equal(countKnowledgeCharacters(''), 0)
  assert.equal(countKnowledgeCharacters('知识库'), 3)
  assert.equal(countKnowledgeCharacters('简历😀'), 3)
  assert.equal(countKnowledgeCharacters('古文𠀀'), 3)
})
