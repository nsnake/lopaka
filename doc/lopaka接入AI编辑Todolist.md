# Lopaka 接入 AI 编辑（应用内 AI 面板）Todolist

> 依据：与用户确认的路线——应用内 AI 面板 + Tool Calling（路线 B），复用现有 WebMCP 工具定义与 `EditorActions`，不模拟鼠标、不让模型直接输出 C++ 或图层内部状态。
> 现有基础：`src/core/editor-actions.ts`（框架无关操作层）、`src/core/webmcp/*`（约 22 个 `lopaka_*` 工具，Zod 校验 + `contextId/structureToken` 防过期 + 变更锁）、`src/app.ts` + `webmcp-loader.ts`（仅浏览器支持 WebMCP 时注册）。
> 约束（Lopaka `AGENTS.md`）：新用户功能先写 Gherkin spec 再实现；spec 放在 `specs/` 并按行为命名；只测逻辑、不测视觉渲染；不提交、不推送。

## 默认决策（如无异议按此执行）

- 协议：OpenAI-compatible `tool_calls` 优先（覆盖 OpenAI / DeepSeek / 通义千问 / Ollama / LM Studio / 各类网关）；Anthropic 原生格式放第二期。
- 密钥：MVP 为 BYOK，配置存本浏览器 `localStorage`，界面明示「仅存本机」；托管版后端代理放第二期，Key 绝不进仓库/前端包。
- 执行模式：一期为自动执行 + 停止按钮 + 整轮一步撤销；「执行前确认」模式放第二期。
- 面板位置：底部抽屉，沿用 `FuiCodeDrawer` 的展开/收起与高度持久化模式，入口放在编辑器顶部工具区。

## Todolist

### 第一期：MVP（打通一句话做图）

- [x] 1. 写 spec：新建 `specs/ai/in-app-ai-assistant.feature`
  - [x] 打开面板、填写模型配置（baseURL/模型/Key）、发送描述的场景
  - [x] Agent 预加载屏幕摘要与图层清单后再调用工具；模型不可用/未配置 Key 时明确报错且不改画布
  - [x] 工具调用记录在面板可见；停止按钮中止当前请求且不留半成品图层
  - [x] 一次描述产生的多步修改可被一步撤销（Ctrl+Z），重做可恢复
  - [x] 只读模式下面板禁用、Agent 不可修改
  - [x] 配置只存本机；未配置时不发起任何请求
- [x] 2. 工具适配器（纯逻辑，无浏览器依赖）`src/core/ai/tool-adapter.ts`
  - [x] 把 `buildWebMcpEditorTools()` + `buildWebMcpContextTools()` 产出的 `TWebMcpTool[]` 转成 LLM tools 定义（name/description/inputSchema），不改 WebMCP 注册路径
  - [x] 适配层自动注入/刷新 `contextId`（及结构工具的 `structureToken`），模型不负责管理，过期时刷新后重试一次
  - [x] 工具结果原样回传模型（含 `not_found/invalid_input/busy` 等结构化错误），失败不改画布
  - [x] 单测 `src/core/ai/tool-adapter.test.ts`：沿用 `webmcp-test-stub`/既有 fixture 模式，只测转换与错误透传
- [x] 3. 模型客户端（纯逻辑）`src/core/ai/llm-client.ts`
  - [x] OpenAI-compatible `POST /chat/completions`，支持 `AbortSignal`、超时、非 2xx 与无 `tool_calls` 的明确错误分类
  - [x] 配置类型与解析：`{baseUrl, model, apiKey, maxSteps, useVision}`；存取键 `lopaka_ai_config`，解析失败回落默认且不崩溃
  - [x] 可选运行时默认：`public/config.js` 的 `window.LOPAKA_CONFIG.ai`（仅 baseUrl/model，绝不放 Key）
  - [x] 单测：假 fetch 注入，覆盖成功、HTTP 错误、超时/中止、畸形响应
- [x] 4. Agent 循环（纯逻辑）`src/core/ai/agent-loop.ts`
  - [x] 系统提示词：当前平台/显示尺寸/背景、字体清单、平台能力（如是否支持 RGB/单色）、图层清单摘要、坐标约定（原点左上、整数像素、文本 x/y 为左上角）、明确排除项（复制、清屏、导入新文件、导出）
  - [x] 循环：预加载 `get_screen_summary + list_layers + get_capabilities` → 模型多轮调用工具 → 结果回喂；步数上限默认 20，触顶强制收尾并说明未完成项
  - [x] 变更类工具串行执行（复用既有变更锁语义），整轮用 `history.batchStart/batchEnd` 包成一步撤销；中途停止时已完成步保留且仍为一步撤销
  - [x] 事件回调接口（文本增量、工具调用开始/结束、错误、完成）供面板渲染，循环本身不依赖 Vue
  - [x] 单测 `agent-loop.test.ts`：脚本化假模型（预置 tool_calls 序列），覆盖正常做图、工具报错回喂后自我修正、超步收尾、中止
- [x] 5. 面板 UI `src/components/fui/FuiAiPanel.vue` 并接入 `FuiEditor.vue`
  - [x] 底部抽屉：消息列表、输入框、发送/停止、工具调用记录（可折叠）、模型设置区（baseURL/模型/Key/视觉开关/最大步数）
  - [x] 只读模式禁用；Key 输入框密码态显示，不写入日志/剪贴板辅助路径
  - [x] i18n：`src/core/locales/en.ts` 与 `zh.ts` 同步新增 `ai.*` 文案键
  - [x] 逻辑测试只覆盖配置解析/模式开关等纯函数，不测渲染
- [x] 6. 会话工具装配 `src/core/ai/session-tools.ts`
  - [x] 从当前 `useSession()` 装配工具（含 `getContextSource`，抽取与 `webmcp-runtime.ts` 共用的逻辑，避免两处漂移），供适配器与循环共用
  - [x] 回归：现有 WebMCP 测试全过，行为不变
- [x] 7. 验证与文档
  - [x] `pnpm test -- src/core/ai` 相关测试通过；再跑全量 `pnpm test` 与 `pnpm build`
  - [x] README 增补「AI assistant (BYOK)」：配置方式、支持的端点、隐私说明、费用由用户自担
  - [x] 回填本 Todolist 勾选与执行记录；不提交、不推送（按约束等用户指示）

### 第二期：质量与安全

- [ ] 8. 执行前确认模式：变更类工具先展示待执行调用，用户批准/拒绝后再落盘
- [ ] 9. 截图复查闭环：结束前自动取 `lopaka_get_canvas_png` 给视觉模型复查一轮并修正；视觉开关可关
- [ ] 10. 流式输出与更细的错误提示（网络/鉴权/限流分开提示）
- [ ] 11. 托管代理配置：`LOPAKA_CONFIG.aiProxyUrl` 指向后端（如 Supabase Edge Function），前端不再直连模型商
- [ ] 12. Anthropic 原生 tools 格式适配（与 OpenAI 格式共用同一内部工具层）

### 第三期：做图能力补强与外部 Agent

- [ ] 13. 批量创建工具（一次校验多层）与对齐/分布工具（确定性坐标计算由代码完成）
- [ ] 14. `paint` 自由绘制：笔画点列或行压缩位图工具，替代「只能建空层」
- [ ] 15. 图层复制工具（现排除清单中的 duplicate）
- [ ] 16. 外部 MCP 桥接：`tools/mcp-bridge/` Node 服务 + 页面 WebSocket 客户端，仅本机回环 + 配对令牌，工具定义复用本期适配层导出

## 明确不做（一期）

- 模拟鼠标/ DOM 点击式操作；
- 让模型直接生成 C++ 代码（继续走各平台 Pug 模板生成）；
- 让模型直接写图层内部序列化状态（短键 `t/p/s/f`）；
- 账号体系、云端同步对话、服务端保存 Key；
- 修改 WebMCP 工具语义（被复用方优先，适配层做兼容）。

## 验收示例（第一期完成标准）

> 在 128×64 的 OLED 平台打开空画布，输入：「标题栏写传感器数据，中间大字显示温度 25.6°C，右下角画一个电池图标」→ Agent 自动建文本与图形层，面板能看到工具调用过程与最终生成代码，一次 Ctrl+Z 可整轮撤销。

## 执行记录

- 第 1 项完成：`specs/ai/in-app-ai-assistant.feature` 覆盖配置保存、预加载做图、错误自修正、停止/步数上限、整轮一步撤销、只读禁用、缺配置与服务错误不改画布、上下文过期拒绝等场景。
- 第 2 项完成：`src/core/ai/tool-adapter.ts` —— 把 `TWebMcpTool[]` 转 LLM tools 定义并从 schema 中隐藏 `contextId/structureToken`；执行时自动注入新鲜令牌（默认回读 `lopaka_get_context`/`lopaka_list_layers`），`stale_context/stale_layer_state` 时刷新重试一次。单测 7 例。
- 第 3 项完成：`src/core/ai/llm-client.ts` —— OpenAI-compatible 客户端（超时 120s、AbortSignal 合并、HTTP/网络/invalid_response/missing_model/aborted 错误分类）、配置解析与 `lopaka_ai_config` 本机存取、`window.LOPAKA_CONFIG.ai` 运行时默认（类型见 `src/typings.d.ts`，Key 永不走运行时配置）。单测 8 例。
- 第 4 项完成：`src/core/ai/agent-loop.ts` —— 预加载读工具后多轮工具循环，变更工具串行且整轮 `history.batchStart/batchEnd` 包成一步撤销，步数上限默认 20 并以无工具轮次收尾，PNG 数据在开启视觉时以图片内容块回喂、文本结果中省略。单测 8 例（假模型脚本）。
- 第 5 项完成：`src/components/fui/FuiAiPanel.vue` 底部抽屉接入 `FuiEditor.vue` 顶部工具区（与代码抽屉互斥打开），含消息、工具调用记录、设置区与停止；`Icon.vue` 新增 `ai/sparkles` 图标；中英 `ai.*` 文案齐备。只读禁用发送。
- 第 6 项完成：`webmcp-runtime.ts` 抽出共用组装逻辑（`buildWebMcpContextSource`/`buildWebMcpCapabilitySource`/`buildCurrentWebMcpTools`），WebMCP 注册行为不变；`session-tools.ts` 按轮次从当前 session 装配工具与快照。
- 第 7 项完成：AI 单测 23 例；全量测试 76 文件 / 709 例通过；应用构建用 `NODE_OPTIONS=--max-old-space-size=4096 pnpm exec vite build` 成功（默认 2GB 堆 OOM，与既有记录一致）；`tsc --noEmit` 无 `src/core/ai` 新增错误（其余为既存）。README 新增「AI assistant (BYOK)」一节。
- 未提交、未推送。第二期从第 8 项（执行前确认模式）开始。
