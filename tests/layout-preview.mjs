/** 独立的布局视觉预览：仅使用演示账号和模拟 API，不连接真实后端。 */
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'

const PREVIEW_PORT = 5179
const CREATED_AT = '2026-11-23T10:00:00'
const session = { id: 1, title: '项目方案讨论', created_at: CREATED_AT, updated_at: CREATED_AT }
const currentUser = { id: 1, username: 'preview', display_name: '演示用户', status: 'active', is_admin: true, created_at: CREATED_AT }
const requestId = '00000000-0000-4000-8000-000000000001'
const commonMessage = { request_id: requestId, status: 'completed', model: 'deepseek-flash', finish_reason: null, error_code: null, created_at: CREATED_AT }
// 工作台速览的演示数据：四组各两条，用来检查首页排版的真实观感
const demoProject = {
  id: 1, kind: 1, title: '上线工作台 v1', description: null, goal_id: null, start_date: '2026-11-20',
  end_date: '2026-12-08', status: 2, progress: 64, task_total: 11, task_done: 7,
  knowledge_base_ids: [1, 2], knowledge_base_count: 2,
}
const demoTask = (id, title, status, priority) => ({
  id, project_id: 1, project_title: '上线工作台 v1', title, note: null, status, priority,
  planned_date: '2026-11-30', due_date: '2026-11-30', done_at: null, actual_minutes: null,
})
const demoArtifact = (id, title, projectTitle, createdAt) => ({
  id, title, project_id: 1, project_title: projectTitle, source_kind: 1,
  summary: '把这一轮的结论、接口清单和验收证据收成一份可以直接给同事看的材料，',
  created_at: createdAt,
})
const responses = {
  '/api/auth/me': currentUser,
  '/api/auth/me/permissions': { permissions: ['users:list', 'users:create'] },
  '/api/chat/sessions': { items: [session], total: 1, page: 1, page_size: 20 },
  '/api/chat/sessions/1/messages': { session, total: 2, page: 1, page_size: 20, items: [
    { ...commonMessage, id: 1, role: 'user', content: '帮我梳理一下项目的实现思路。' },
    // 一条文档引用加一条成果引用，用来核对混排时的小签和抽屉两种形态
    { ...commonMessage, id: 2, role: 'assistant', content: '可以从三个部分推进：\n\n1. 明确需求与数据边界。\n2. 实现后端服务和前端交互。\n3. 验证权限、失败处理及页面体验。',
      references: [
        { index: 1, chunk_id: 18, document_id: 3, heading_path: '工作台 v1 方案 > 第2段', char_start: 0, char_end: 12, score: 1.62, source_kind: 1, artifact_id: null },
        { index: 2, chunk_id: 41, document_id: null, heading_path: '工作台 v1 接口清单 · 第2段', char_start: 37, char_end: 47, score: 0.8379, source_kind: 2, artifact_id: 31 },
      ] },
  ] },
  '/api/users': { items: [{ ...currentUser, roles: [{ code: 'admin', name: '管理员' }] }], total: 1, page: 1, page_size: 20 },
  '/api/plan/overview': {
    date: '2026-11-30',
    today: { due_open: 3, done: 2, log_saved: true },
    tasks: [demoTask(11, '复核工作台接口', 2, 3), demoTask(12, '补成果列表空态', 1, 2), demoTask(13, '整理验收证据', 1, 1)],
    projects: [{ ...demoProject, progress: 64, task_total: 11, task_done: 7 }],
    documents: [
      { id: 21, title: '工作台 v1 方案', knowledge_base_name: '产品资料', status: 3, updated_at: '2026-11-30T09:12:00' },
      { id: 22, title: '接口契约说明', knowledge_base_name: '技术规范', status: 2, updated_at: '2026-11-30T08:40:00' },
    ],
    artifacts: [
      { id: 31, title: '工作台 v1 接口清单', project_title: '上线工作台 v1', created_at: '2026-11-30T10:20:00' },
      { id: 32, title: '本轮复核结论', project_title: null, created_at: '2026-11-29T21:40:00' },
    ],
  },
  '/api/plan/projects': { items: [demoProject] },
  '/api/plan/projects/1/bases': { knowledge_base_ids: [1, 2] },
  '/api/plan/tasks': { items: [demoTask(11, '复核工作台接口', 2, 3), demoTask(12, '补成果列表空态', 1, 2), demoTask(13, '整理验收证据', 3, 1)] },
  '/api/plan/goals': { items: [] },
  '/api/plan/artifacts': {
    items: [
      demoArtifact(31, '工作台 v1 接口清单', '上线工作台 v1', '2026-11-30T10:20:00'),
      demoArtifact(32, '本轮复核结论', null, '2026-11-29T21:40:00'),
    ],
    total: 2, page: 1, page_size: 20,
  },
  // 详情比列表多正文、格式与溯源；抽屉按这里渲染
  '/api/plan/artifacts/31': {
    ...demoArtifact(31, '工作台 v1 接口清单', '上线工作台 v1', '2026-11-30T10:20:00'),
    content: '## 结论\n\n工作台 v1 后端已具备三块能力：\n\n1. 计划可挂资料库\n2. 成果可增删改查\n3. 首页一次取回今日计数\n\n> 验收证据见附件的测试输出。',
    format: 1, source_session_id: 1, source_message_id: 2, updated_at: '2026-11-30T10:25:00',
  },
  '/api/plan/artifacts/32': {
    ...demoArtifact(32, '本轮复核结论', null, '2026-11-29T21:40:00'),
    content: '纯文本成果：复核通过，两处修补已复跑。',
    format: 2, source_session_id: null, source_message_id: null, updated_at: '2026-11-29T21:45:00',
  },
  '/api/plan/daily/today': { today: null, tasks: [], week: [], streak: 0 },
  '/api/plan/daily/recent': { items: [] },
  '/api/knowledge-bases': {
    items: [
      { id: 1, name: '产品资料', description: null, document_count: 12, created_at: CREATED_AT },
      { id: 2, name: '技术规范', description: null, document_count: 5, created_at: CREATED_AT },
    ],
    total: 2, page: 1, page_size: 50,
  },
  // 文档引用的抽屉详情：切片正文与引用区间对齐
  '/api/knowledge-chunks/18': {
    chunk_id: 18, knowledge_base_id: 1, document_id: 3, document_title: '工作台 v1 方案', chunk_index: 1,
    heading_path: '工作台 v1 方案 > 第2段', char_start: 0, char_end: 12, content: '成果与计划同一张表，按项目聚合。',
  },
}

// 做什么：为独立预览提供只读模拟接口，任何写入请求都会拒绝
// 入参：Node 请求、响应和下一个中间件
// 返回：模拟 JSON 或交给 Vite，不转发真实后端
function handlePreviewApi(request, response, next) {
  const path = request.url.split('?')[0]
  if (!path.startsWith('/api/')) return next()
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  const payload = request.method === 'GET' ? responses[path] : undefined
  response.statusCode = payload === undefined ? 403 : 200
  response.end(JSON.stringify({ code: payload === undefined ? 1 : 0,
    message: payload === undefined ? '布局预览不提交真实请求' : '成功', data: payload ?? null }))
}

// 做什么：在独立预览端口装配只读模拟接口与虚拟登录凭证
// 入参：无
// 返回：Vite 插件，不修改应用源文件或真实账号
function layoutPreviewPlugin() {
  return {
    name: 'isolated-layout-preview',
    // 做什么：安装只读模拟接口
    // 入参：当前 Vite 预览服务器
    // 返回：无，不连接真实后端
    configureServer(server) { server.middlewares.use(handlePreviewApi) },
    // 做什么：只在独立预览来源保存虚拟 token
    // 入参：无
    // 返回：预览入口脚本，不影响正式端口的登录状态
    transformIndexHtml() {
      return [{ tag: 'script', children: "localStorage.setItem('fengxuan_token', 'layout-preview-only')", injectTo: 'head-prepend' }]
    },
  }
}

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  envDir: fileURLToPath(new URL('./no-environment-files', import.meta.url)),
  plugins: [vue(), layoutPreviewPlugin()],
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  server: { host: '127.0.0.1', port: PREVIEW_PORT, strictPort: true },
})
await server.listen()
process.stdout.write(`LAYOUT_PREVIEW_PID=${process.pid} http://127.0.0.1:${PREVIEW_PORT}/home\n`)

