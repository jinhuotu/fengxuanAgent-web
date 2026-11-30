<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { getPlanOverview } from '@/api/plan'
import { useAuthStore } from '@/stores/auth'
import type { PlanOverview } from '@/types/plan'
import { isOverviewEmpty, relativeTimeLabel } from '@/utils/artifactView'

const router = useRouter()
const authStore = useAuthStore()
const currentUser = computed(() => authStore.currentUser)
const USER_STATUS_ACTIVE = 'active'
const PERMISSION_USERS_LIST = 'users:list'

// 工作台速览：一次请求取回今日计数与四组近期条目
const overview = ref<PlanOverview | null>(null)
const overviewLoading = ref(false)
const overviewFailed = ref(false)
const overviewEmpty = computed(() => (overview.value ? isOverviewEmpty(overview.value) : false))
// 任务状态：2 进行中；首页只对进行中的任务加一个小标签
const TASK_DOING = 2
// 文档状态：3 已就绪；其余（排队、解析中、失败）在首页只给一个中性提示
const DOCUMENT_READY = 3
const DOCUMENT_STATUS_NAMES: Record<number, string> = {
  1: '排队中', 2: '处理中', 3: '已就绪', 4: '处理失败',
}

// 做什么：读取工作台概览
// 入参：无，凭证由请求封装提供
// 返回：无；失败时首页不显示速览，不影响入口网格
async function loadOverview(): Promise<void> {
  overviewLoading.value = true
  overviewFailed.value = false
  try {
    overview.value = await getPlanOverview()
  } catch {
    overviewFailed.value = true
  } finally {
    overviewLoading.value = false
  }
}

// 做什么：把时间显示成相对时间
// 入参：ISO 时间
// 返回：刚刚 / 今天 14:20 / 11/26
function timeLabel(iso: string): string {
  return relativeTimeLabel(iso, new Date())
}

// 做什么：把文档状态翻译成短标签
// 入参：状态编号
// 返回：中文状态
function documentStatus(status: number): string {
  return DOCUMENT_STATUS_NAMES[status] ?? '处理中'
}

onMounted(loadOverview)

// 快捷入口：permission 为空表示所有登录用户都可见，否则按权限码显示
const QUICK_ENTRIES = [
  {
    title: 'AI 对话',
    description: '新建会话，向助手提问，回答逐段呈现。',
    path: '/chat',
    permission: '',
    icon: 'M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z',
    accent: 'blue',
  },
  {
    title: '工作进度',
    description: '每天记一笔，目标、任务与复习都在这。',
    path: '/plan',
    permission: '',
    icon: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
    accent: 'blue',
  },
  {
    title: '用户管理',
    description: '查看成员、创建账号、追加角色。',
    path: '/users',
    permission: PERMISSION_USERS_LIST,
    icon: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
    accent: 'green',
  },
  {
    title: '修改密码',
    description: '定期更换密码，保护账号安全。',
    path: '/change-password',
    permission: '',
    icon: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4 M12 15v2',
    accent: 'amber',
  },
]

// 做什么：按当前时间给出问候语，让首页第一眼更像"有人在打招呼"
// 入参：无，读取浏览器本地时间
// 返回：早上好 / 下午好 / 晚上好 之一
function greetingByHour(): string {
  const hour = new Date().getHours()
  if (hour < 12) return '早上好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

// 做什么：过滤出当前用户有权限看到的快捷入口
// 入参：无，读取权限仓库
// 返回：可见的入口列表；权限未加载时只显示不需要权限的入口
const visibleEntries = computed(() => {
  return QUICK_ENTRIES.filter((entry) => !entry.permission || authStore.hasPermission(entry.permission))
})
</script>

<template>
  <div class="home-page">
    <template v-if="currentUser">
      <section class="welcome-panel" aria-labelledby="welcome-title">
        <p class="section-label">{{ greetingByHour() }}</p>
        <h1 id="welcome-title">{{ currentUser.display_name || currentUser.username }}，今天想从哪里开始？</h1>
        <p class="welcome-description">从下面的入口进入对应功能，或使用左侧菜单切换页面。</p>
      </section>

      <!-- 工作台速览：先看今天要做什么、在做什么、最近沉淀了什么 -->
      <section v-if="overviewLoading" class="board-state">正在读取今天的工作台…</section>
      <template v-else-if="overview">
        <section v-if="overviewEmpty" class="board-empty">
          <p>工作台还是空的。先去建一个计划，再让它挂上资料库，之后每轮对话都能读到你的进度。</p>
          <div class="board-empty-actions">
            <el-button class="ink-button" @click="router.push('/plan')">去建计划</el-button>
            <el-button @click="router.push('/knowledge')">去看看知识库</el-button>
          </div>
        </section>
        <template v-else>
          <section class="today-strip" aria-label="今日概况">
            <button type="button" class="today-cell" @click="router.push('/plan')">
              <span class="today-number">{{ overview.today.due_open }}</span>
              <span class="today-label">今天待办</span>
            </button>
            <button type="button" class="today-cell" @click="router.push('/plan')">
              <span class="today-number">{{ overview.today.done }}</span>
              <span class="today-label">今天完成</span>
            </button>
            <button type="button" class="today-cell" @click="router.push('/plan')">
              <span class="today-number" :class="{ 'is-muted': !overview.today.log_saved }">
                {{ overview.today.log_saved ? '已写' : '未写' }}
              </span>
              <span class="today-label">今日记录</span>
            </button>
            <div class="today-date">{{ overview.date }}</div>
          </section>

          <div class="board-grid">
            <section class="board-block" aria-label="今天要做">
              <header class="board-head">
                <h2>今天要做</h2>
                <button type="button" class="board-link" @click="router.push('/plan')">全部</button>
              </header>
              <ul class="plain-list">
                <li v-for="task in overview.tasks" :key="task.id" class="plain-row">
                  <span class="row-main">{{ task.title }}</span>
                  <span v-if="task.status === TASK_DOING" class="row-tag">进行中</span>
                  <span class="row-meta">{{ task.project_title || '独立待办' }}</span>
                </li>
                <li v-if="!overview.tasks.length" class="board-blank">今天没有到期任务</li>
              </ul>
            </section>

            <section class="board-block" aria-label="进行中的计划">
              <header class="board-head">
                <h2>进行中的计划</h2>
                <button type="button" class="board-link" @click="router.push('/plan')">全部</button>
              </header>
              <ul class="plain-list">
                <li v-for="project in overview.projects" :key="project.id" class="plain-row project-row">
                  <span class="row-main">{{ project.title }}</span>
                  <span class="row-meta">{{ project.task_done }}/{{ project.task_total }}</span>
                  <div class="row-progress"><span :style="{ width: `${project.progress}%` }"></span></div>
                </li>
                <li v-if="!overview.projects.length" class="board-blank">没有进行中的计划</li>
              </ul>
            </section>

            <section class="board-block" aria-label="最近成果">
              <header class="board-head">
                <h2>最近成果</h2>
                <button type="button" class="board-link" @click="router.push('/plan')">全部</button>
              </header>
              <ul class="plain-list">
                <li v-for="artifact in overview.artifacts" :key="artifact.id" class="plain-row">
                  <span class="row-main">{{ artifact.title }}</span>
                  <span class="row-meta">{{ artifact.project_title || '未挂计划' }} · {{ timeLabel(artifact.created_at) }}</span>
                </li>
                <li v-if="!overview.artifacts.length" class="board-blank">还没有成果，去对话里存一条</li>
              </ul>
            </section>

            <section class="board-block" aria-label="最近资料">
              <header class="board-head">
                <h2>最近资料</h2>
                <button type="button" class="board-link" @click="router.push('/knowledge')">全部</button>
              </header>
              <ul class="plain-list">
                <li v-for="document in overview.documents" :key="document.id" class="plain-row">
                  <span class="row-main">{{ document.title }}</span>
                  <span class="row-meta">
                    {{ document.knowledge_base_name }}
                    <template v-if="document.status !== DOCUMENT_READY"> · {{ documentStatus(document.status) }}</template>
                  </span>
                </li>
                <li v-if="!overview.documents.length" class="board-blank">知识库里还没有资料</li>
              </ul>
            </section>
          </div>
        </template>
      </template>
      <section v-else-if="overviewFailed" class="board-state">
        <span>工作台速览没加载出来。</span>
        <el-button text @click="loadOverview">重试</el-button>
      </section>

      <section class="entry-grid" aria-label="快捷入口">
        <button v-for="entry in visibleEntries" :key="entry.path" type="button"
          class="entry-card" :class="`accent-${entry.accent}`" @click="router.push(entry.path)">
          <span class="entry-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path :d="entry.icon" /></svg>
          </span>
          <strong>{{ entry.title }}</strong>
          <small>{{ entry.description }}</small>
          <span class="entry-arrow" aria-hidden="true">→</span>
        </button>
      </section>

      <el-card class="account-card" shadow="never">
        <p class="section-label">ACCOUNT</p>
        <h2>我的账号</h2>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="用户名">{{ currentUser.username }}</el-descriptions-item>
          <el-descriptions-item label="显示名称">{{ currentUser.display_name || '未设置' }}</el-descriptions-item>
          <el-descriptions-item label="账号状态">
            <el-tag :type="currentUser.status === USER_STATUS_ACTIVE ? 'success' : 'info'" effect="light">
              {{ currentUser.status === USER_STATUS_ACTIVE ? '正常' : '已停用' }}
            </el-tag>
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <footer class="home-footer">锋煊 Agent 平台 · 从简单开始，让协作更有序</footer>
    </template>
  </div>
</template>

<style scoped>
.home-page {
  max-width: 1120px;
  margin: 0 auto;
  color: var(--color-text);
  line-height: 1.65;
}

.section-label {
  margin: 0 0 10px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 2px;
  text-transform: uppercase;
}

/* ---------- 顶部问候 ---------- */
.welcome-panel {
  padding: 32px 36px;
  border-radius: var(--radius-card);
  color: #ffffff;
  background:
    radial-gradient(circle at 92% -10%, rgba(214, 124, 86, 0.34) 0, transparent 48%),
    var(--color-ink);
}

.welcome-panel .section-label {
  color: rgba(255, 255, 255, 0.6);
}

.welcome-panel h1 {
  margin: 0 0 10px;
  font-size: clamp(22px, 2.4vw, 30px);
  font-weight: 700;
  overflow-wrap: anywhere;
}

.welcome-description {
  margin: 0;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.7);
}

/* ---------- 工作台速览 ---------- */
.board-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin: 20px 0 0;
  padding: 28px;
  border: 1px dashed var(--color-line);
  border-radius: var(--radius-card);
  font-size: 13px;
  color: var(--color-text-muted);
}

.board-empty {
  margin: 20px 0 0;
  padding: 26px 28px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
}

.board-empty p {
  margin: 0 0 14px;
  font-size: 14px;
  line-height: 1.7;
  color: var(--color-text-muted);
}

.board-empty-actions {
  display: flex;
  gap: 10px;
}

/* 三个数字加日期：一眼回答"今天还剩多少、写了没" */
.today-strip {
  display: flex;
  align-items: stretch;
  margin: 20px 0 0;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.today-cell {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  padding: 18px 22px;
  border: 0;
  border-right: 1px solid var(--color-line);
  background: transparent;
  color: var(--color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--transition-fast);
}

.today-cell:hover {
  background: var(--color-hover);
}

.today-number {
  font-size: 26px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}

.today-number.is-muted {
  color: var(--color-text-faint);
  font-size: 20px;
  padding-top: 4px;
}

.today-label {
  font-size: 12px;
  color: var(--color-text-muted);
}

.today-date {
  display: flex;
  align-items: center;
  padding: 0 22px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-faint);
}

.board-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
  gap: 14px;
  margin: 14px 0 0;
}

.board-block {
  padding: 16px 18px 10px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
}

.board-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.board-head h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.board-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-text-faint);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: color var(--transition-fast);
}

.board-link:hover {
  color: var(--color-accent);
}

.plain-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.plain-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 8px 0;
  border-top: 1px solid var(--color-line);
  font-size: 13px;
}

.plain-row:first-child {
  border-top: 0;
}

.row-main {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-tag {
  flex: none;
  padding: 0 6px;
  border-radius: 5px;
  background: var(--color-accent-soft);
  color: var(--color-accent);
  font-size: 10px;
}

.row-meta {
  flex: none;
  font-size: 11px;
  color: var(--color-text-faint);
}

.project-row {
  flex-wrap: wrap;
}

.row-progress {
  width: 100%;
  height: 4px;
  border-radius: 2px;
  background: var(--color-canvas);
  overflow: hidden;
}

.row-progress span {
  display: block;
  height: 100%;
  background: var(--color-accent);
}

.board-blank {
  padding: 12px 0;
  font-size: 12px;
  color: var(--color-text-faint);
  border-top: 1px solid var(--color-line);
}

/* ---------- 快捷入口卡：白底，左侧图标色块区分功能 ---------- */
.entry-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  gap: 16px;
  margin: 20px 0;
}

.entry-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 22px 22px 20px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  box-shadow: var(--shadow-card);
  transition: transform 0.15s, box-shadow 0.15s, border-color 0.15s;
}

.entry-card:hover {
  transform: translateY(-2px);
  border-color: var(--color-text-faint);
  box-shadow: var(--shadow-float);
}

.entry-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  margin-bottom: 8px;
  border-radius: 12px;
}

.entry-icon svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.accent-blue .entry-icon {
  background: var(--color-accent-soft);
  color: var(--color-accent);
}

.accent-green .entry-icon {
  background: #e6f6ec;
  color: var(--color-success);
}

.accent-amber .entry-icon {
  background: #fbf1dc;
  color: var(--color-warning);
}

.entry-card strong {
  font-size: 16px;
}

.entry-card small {
  font-size: 13px;
  line-height: 1.6;
  color: var(--color-text-muted);
}

.entry-arrow {
  position: absolute;
  top: 22px;
  right: 22px;
  font-size: 16px;
  color: var(--color-text-faint);
  transition: transform 0.15s, color 0.15s;
}

.entry-card:hover .entry-arrow {
  transform: translateX(3px);
  color: var(--color-accent);
}

/* ---------- 账号信息 ---------- */
.account-card {
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  --el-card-padding: 26px 28px;
}

.account-card h2 {
  margin: 0 0 16px;
  font-size: 20px;
  font-weight: 600;
}

.home-footer {
  margin-top: 28px;
  font-size: 12px;
  color: var(--color-text-faint);
  text-align: center;
}
</style>
