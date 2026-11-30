import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as vue from 'vue'
import * as serverRenderer from 'vue/server-renderer'
import { compileScript, parse } from '@vue/compiler-sfc'
import { ElButton } from 'element-plus'
import ts from 'typescript'

const [source, knowledgeSource, referenceResolverSource, statusSource, markdownSource] = await Promise.all([
  readFile(new URL('../src/components/ChatMessageItem.vue', import.meta.url), 'utf8'),
  readFile(new URL('../src/utils/knowledgeView.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/utils/chatReferences.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/utils/knowledgeStatus.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/utils/markdown.ts', import.meta.url), 'utf8'),
])
const compiled = compileScript(parse(source).descriptor, {
  id: 'chat-references-test', inlineTemplate: true, templateOptions: { ssr: true },
})
const compilerOptions = { module: ts.ModuleKind.CommonJS }
const knowledgeModule = {}
new Function('exports', ts.transpileModule(knowledgeSource, { compilerOptions }).outputText)(knowledgeModule)
const statusModule = {}
new Function('exports', ts.transpileModule(statusSource, { compilerOptions }).outputText)(statusModule)
const markdownModule = {}
new Function('exports', ts.transpileModule(markdownSource, { compilerOptions }).outputText)(markdownModule)
const referenceResolverModule = {}
const referenceModules = {
  '@/utils/knowledgeView': knowledgeModule, '@/utils/knowledgeStatus': statusModule, '@/utils/markdown': markdownModule,
}
new Function('require', 'exports', ts.transpileModule(referenceResolverSource, { compilerOptions }).outputText)(
  (name) => referenceModules[name], referenceResolverModule,
)
const { resolveMessageReferences, artifactReferenceDetail, documentReferenceDetail } = referenceResolverModule
const componentModule = {}
const modules = {
  vue, 'vue/server-renderer': serverRenderer, '@/utils/knowledgeView': knowledgeModule, '@/utils/knowledgeStatus': statusModule,
  '@/utils/chatReferences': referenceResolverModule, '@/utils/markdown': markdownModule,
}
new Function('require', 'exports', ts.transpileModule(compiled.content, { compilerOptions }).outputText)(
  (name) => modules[name], componentModule,
)
const references = [
  { index: 1, chunk_id: 18, document_id: 3, heading_path: '工艺手册 > 第1段', char_start: 0, char_end: 12, score: 2.17 },
  { index: 2, chunk_id: 19, document_id: 4, heading_path: '操作规范 > 第3段', char_start: 12, char_end: 30, score: 1.25 },
]

// 做什么：用真实 Vue SSR 渲染指定角色的消息
// 入参：消息角色和可省略的引用条目
// 返回：和实际组件相同的 HTML
async function renderMessage(role, referenceItems) {
  const message = { id: 1, request_id: 'reference-test', role, content: '按段记录温度。',
    status: 'completed', model: null, finish_reason: 'stop', error_code: null, created_at: '2026-11-24T10:00:00' }
  const props = referenceItems ? { message, references: referenceItems } : { message }
  return serverRenderer.renderToString(vue.createSSRApp({
    // 做什么：把本用例的属性交给原消息组件
    // 入参：无
    // 返回：消息组件的虚拟节点
    render: () => vue.h(componentModule.default, props),
  }).component('ElButton', ElButton))
}

// 做什么：确认助手引用标题、章节和默认折叠状态
// 入参：两条可展示的引用
// 返回：缺字段、显示分数或初始展开时断言失败
test('renders the citation count and both heading paths for an assistant', async () => {
  const html = await renderMessage('assistant', references)
  assert.match(html, /参考资料（2）/)
  assert.match(html, /\[1\] <!---->工艺手册 &gt; 第1段/)
  assert.match(html, /\[2\] <!---->操作规范 &gt; 第3段/)
  assert.match(html, /aria-expanded="false"/)
  assert.match(html, /class="reference-list"[^>]*style="display:none;?"/)
  assert.doesNotMatch(html, /2\.17|1\.25/)
})

// 做什么：确认没有引用的助手消息不占用引用区域
// 入参：未传引用的助手消息
// 返回：出现引用按钮时断言失败
test('omits the citation area when references are not provided', async () => {
  assert.doesNotMatch(await renderMessage('assistant'), /参考资料|reference-list/)
})

// 做什么：确认引用区域只属于助手消息
// 入参：故意传入两条引用的用户消息
// 返回：错误展示引用时断言失败
test('omits references from user messages even if provided', async () => {
  assert.doesNotMatch(await renderMessage('user', references), /参考资料|工艺手册|操作规范/)
})

// 做什么：验证有历史快照时直接回读助手消息自己的引用
// 入参：自带两条快照的助手消息和空的实时引用
// 返回：快照没有优先展示或用户消息返回引用时断言失败
test('prefers an assistant message reference snapshot', () => {
  const message = { role: 'assistant', request_id: 'saved-turn', references }
  assert.deepEqual(resolveMessageReferences(message, [], ''), references)
  assert.deepEqual(resolveMessageReferences(message, [references[0]], 'saved-turn'), references)
  assert.deepEqual(resolveMessageReferences({ ...message, role: 'user' }, references, 'saved-turn'), [])
})

// 做什么：验证旧结构与流式占位消息只读取与自己同轮的实时引用
// 入参：没有快照字段的助手消息和实时请求编号
// 返回：同轮引用丢失或引用串到另一轮时断言失败
test('uses live references only for the matching request', () => {
  const message = { role: 'assistant', request_id: 'live-turn' }
  assert.deepEqual(resolveMessageReferences(message, references, 'live-turn'), references)
  assert.deepEqual(resolveMessageReferences(message, references, 'another-turn'), [])
})

// 做什么：确认成果引用在列表里带「成果」小签，文档引用不带
// 入参：一条成果引用加一条旧结构文档引用
// 返回：标签缺失或文档被误标时断言失败
test('marks artifact citations in the reference list', async () => {
  const artifactReference = {
    index: 1, chunk_id: 21, document_id: null, heading_path: '青铜调温记录 · 第1段',
    char_start: 0, char_end: 12, score: 0.95, source_kind: 2, artifact_id: 7,
  }
  const html = await renderMessage('assistant', [artifactReference, { ...references[0], index: 2 }])
  assert.ok(html.includes('class="reference-tag"'))
  assert.match(html, /\[1\] <span class="reference-tag"[^>]*>成果<\/span>青铜调温记录/)
  assert.match(html, /\[2\] <!---->工艺手册 &gt; 第1段/)
  assert.equal((html.match(/class="reference-tag"/g) ?? []).length, 1)
})

// 做什么：验证纯文本成果按命中区间切段并夹住越界偏移
// 入参：带正文的成果详情和三条引用
// 返回：标题、标签、高亮区间或兜底时不符断言失败
test('shapes a plain-text artifact citation into a highlighted detail', () => {
  const artifact = { id: 7, title: '青铜调温记录', content: '先预热。再逐段升温。最后保温。', summary: '摘要',
    project_id: null, project_title: null, source_kind: 2, format: 2, source_session_id: null,
    source_message_id: null, created_at: '2026-11-30T10:00:00', updated_at: '2026-11-30T10:00:00' }
  const inside = artifactReferenceDetail(artifact, { ...references[0], char_start: 4, char_end: 10, score: 1.25 })
  assert.equal(inside.title, '青铜调温记录')
  assert.deepEqual(inside.chips, ['成果', '字符 4–10', '相关度 1.25'])
  assert.deepEqual(inside.highlight, { start: 4, end: 10 })
  assert.equal(inside.content.slice(inside.highlight.start, inside.highlight.end), '再逐段升温。')
  assert.equal(inside.html, null)
  assert.equal(inside.quote, '再逐段升温。')
  const beyond = artifactReferenceDetail(artifact, { ...references[0], char_start: 5, char_end: 999, score: 0.5 })
  assert.deepEqual(beyond.highlight, { start: 5, end: artifact.content.length })
  const empty = artifactReferenceDetail(artifact, { ...references[0], char_start: 9, char_end: 9, score: 0.5 })
  assert.equal(empty.highlight, null)
  assert.equal(empty.quote, null)
})

// 做什么：验证 Markdown 成果整篇交给渲染器，引用片段仍保留原文
// 入参：format 为 1 的成果详情和一条区间命中
// 返回：未渲染、丢片段或仍尝试高亮时断言失败
test('renders a markdown artifact and keeps the quoted slice', () => {
  const artifact = { id: 8, title: '接口清单', content: '## 结论\n\n1. 计划可挂资料库\n2. 成果可增删改查\n',
    summary: '摘要', project_id: null, project_title: null, source_kind: 2, format: 1,
    source_session_id: null, source_message_id: null, created_at: '2026-11-30T10:00:00', updated_at: '2026-11-30T10:00:00' }
  const detail = artifactReferenceDetail(artifact, { ...references[0], char_start: 18, char_end: 27, score: 1.25 })
  assert.match(detail.html, /<h2[^>]*>结论<\/h2>/)
  assert.equal(detail.content, '')
  assert.equal(detail.quote, artifact.content.slice(18, 27))
  assert.equal(detail.highlight, null)
})

// 做什么：验证文档切片仍按原字段整理，不带高亮
// 入参：切片详情与相关度
// 返回：标签或高亮字段不符断言失败
test('keeps document citations unchanged', () => {
  const detail = documentReferenceDetail({
    chunk_id: 18, knowledge_base_id: 1, document_id: 3, document_title: '工艺手册', chunk_index: 0,
    heading_path: '工艺手册 > 第1段', char_start: 0, char_end: 12, content: '按段记录温度。',
  }, 2.17)
  assert.deepEqual(detail.chips, ['片段 #1', '字符 0–12', '相关度 2.17'])
  assert.equal(detail.highlight, null)
})
