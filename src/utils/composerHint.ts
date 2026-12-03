// 做什么：根据当前选择生成输入框占位文案和说明
// 入参：计划标题、知识库名称；未选择时为空串
// 返回：优先展示计划，其次展示知识库，都为空时提示直接提问
export function buildComposerHint(planTitle: string, knowledgeTitle: string): { placeholder: string; note: string } {
  if (planTitle) {
    return {
      placeholder: `按「${planTitle}」的四道工序提问`,
      note: '回答按所选计划的四道工序生成：取材、查资料、起草、核对。',
    }
  }
  if (knowledgeTitle) {
    return {
      placeholder: `基于「${knowledgeTitle}」提问`,
      note: '回答依据所选知识库生成，请留意核实。切换会话可并行生成。',
    }
  }
  return {
    placeholder: '输入你的问题，直接向助手提问',
    note: '未选择知识库，回答来自模型自身知识，请留意核实。切换会话可并行生成。',
  }
}
