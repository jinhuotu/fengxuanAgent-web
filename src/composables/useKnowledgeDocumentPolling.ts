/** 文档列表的静默轮询：只在本页还有处理中的文档时定时刷新。 */
import { getCurrentScope, onScopeDispose } from 'vue'

// 新手注意：后台解析一次可能几十秒到十几分钟，两秒一次既够及时，也不会把接口打满。
export const DOCUMENT_POLL_INTERVAL_MS = 2000

interface PollingOptions {
  // 返回 true 表示仍需继续轮询（页面已离开时应返回 false）
  shouldContinue: () => boolean
  // 静默刷新一轮，内部失败不应抛出，否则轮询会中断
  refresh: () => Promise<void>
  intervalMs?: number
}

// 做什么：按固定间隔刷新文档状态，直到没有处理中的文档或页面离开
// 入参：继续条件、刷新函数和可覆盖的间隔
// 返回：启动与停止函数；组件销毁时自动停止
export function useKnowledgeDocumentPolling(options: PollingOptions) {
  const intervalMs = options.intervalMs ?? DOCUMENT_POLL_INTERVAL_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false

  function stop(): void {
    running = false
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  // 做什么：排下一轮刷新，并跳过已经不存在处理中文档的情况
  // 入参：无
  // 返回：无
  function schedule(): void {
    if (!running || timer !== undefined) return
    if (!options.shouldContinue()) {
      stop()
      return
    }
    timer = setTimeout(async () => {
      timer = undefined
      try {
        await options.refresh()
      } catch {
        // 新手注意：轮询是后台行为，单次失败不能弹错，等下一轮自然会重试。
      }
      schedule()
    }, intervalMs)
  }

  // 做什么：确保轮询处于运行状态
  // 入参：无
  // 返回：无；没有待处理文档时立即停止
  function start(): void {
    if (!options.shouldContinue()) {
      stop()
      return
    }
    running = true
    schedule()
  }

  if (getCurrentScope()) onScopeDispose(stop)

  return { start, stop }
}
