# WebMCP Polyfill 引入评估与能力场景方案

> 评估对象：`编辑工具3.0`（Vue3 + Vite + TS + Three.js + Pinia + Element Plus）
> 评估日期：2026-11-10

## 一、结论

**建议引入，但定位为“可选的渐进增强层”，不要作为核心功能依赖。**

理由：

1. WebMCP 仍是草案阶段。规范为 W3C Web Machine Learning Community Group 的 Draft Community Group Report（2026-10-27），Chrome 通过 Origin Trial（149–162，至 2027-03-30）验证，尚无稳定发布承诺。([规范](https://webmachinelearning.github.io/webmcp/)、[Chrome 文档](https://developer.chrome.google.cn/docs/ai/webmcp/))
2. 规范 API 已从 `navigator.modelContext` 迁移到 `document.modelContext`。当前应只检测/调用 `document.modelContext`，不要再绑定旧别名。
3. Polyfill 只负责“让页面能注册工具”，**不会自带 AI 客户端**。真正调用工具的是浏览器内置 Agent、浏览器扩展或页面内自建的 Agent。没有消费方时，工具注册了也不会被调用。
4. 对这个项目价值最高的不是“让 AI 点按钮”，而是把 1104 节点大场景里难找、难记、难批量操作的能力，暴露成有 JSON Schema 的语义工具：查场景、找对象、看主体、按名称加模型、批量生成、校验、保存。比让 Agent 截图找按钮可靠得多。

推荐引入节奏：

- 默认关闭，通过 `?webmcp=1`、开发环境开关或“允许 AI 操作”偏好开启；
- 先只读工具（P0），再开放相机/选择类低风险写操作，最后才开放保存、删除、批量生成等有后果操作；
- Polyfill 动态 `import()`，不进入首屏包；若原生 `document.modelContext` 已存在则不加载。

## 二、Polyfill 选型与接入方式

### 候选

| 包 | 说明 | 建议 |
| --- | --- | --- |
| `@mcp-b/webmcp-polyfill` | 上游 polyfill 的临时兼容分发，安装标准 `document.modelContext`；幂等，保留原生实现；不支持 `navigator.modelContext` 旧别名；带临时声明式表单层 | 当前最省事，可先用 |
| `@w3c/webmcp-polyfill` | W3C 侧 polyfill 包，2026-11 发布 | 若团队要求“官方/上游优先”，优先评估 |
| `webmcp-core` / 各类第三方包 | 实现质量与 API 对齐程度不一 | 不建议作为主选 |

接入代码示意（不改变现有业务代码结构）：

```ts
// src/webmcp/install.ts
export async function ensureWebMCP(): Promise<ModelContext | null> {
  if (typeof document === 'undefined') return null
  // 已有原生实现直接使用
  if (document.modelContext) return document.modelContext
  // 只在显式开启时加载 polyfill
  const { installWebMCP } = await import('@mcp-b/webmcp-polyfill')
  installWebMCP()
  return document.modelContext ?? null
}
```

注意：

- `document.modelContext` 是 `[SecureContext]`，只在 HTTPS 或 `localhost` 可用；本机 `http://localhost:5180` 满足条件。
- 跨域 iframe 默认不可用，需要 `allow="tools"` 与 Permissions-Policy `tools`；本项目单页顶层窗口，无此问题。
- 建议 pin 版本，Polyfill 上游仍在快速演进；升级时重跑工具注册与调用回归。

### 项目内建议目录

```text
src/webmcp/
├─ install.ts          # 能力检测、动态加载 polyfill、安装/卸载
├─ registry.ts         # 工具注册、AbortSignal 生命周期、统一错误包装
├─ tools/
│  ├─ scene.read.ts    # 场景概览、对象检索、对象详情
│  ├─ scene.view.ts    # 取景、聚焦、相机点位
│  ├─ scene.edit.ts    # 选择、变换、吸附、锁定/隐藏
│  ├─ scene.generate.ts# 设备室/车站/轨道批量生成
│  ├─ model.ts         # 模型检索、加入场景、状态查询
│  └─ workspace.ts     # 目录状态、保存、版本、校验
├─ schema.ts           # 输入/输出 JSON Schema 与结果类型
└─ audit.ts            # 工具调用审计日志（本地环形缓冲）
```

设计原则：

1. **工具只编排现有 store / service，不复制业务逻辑**。例如 `scene.save` 调 `sceneStore.saveCurrentScene`，`model.add` 调 `modelStore` + `editorStore.addInstance`，`scene.generate` 调 `services/generate.ts`。
2. **一个工具一个明确意图**，不要暴露 `setState`、`runJs`、`writeFile` 这类底层万能工具。
3. **工具名用 ASCII**：`scene.get_summary`、`model.search`，符合规范“字母/数字/下划线/连字符/点”的限制。
4. **所有工具返回可序列化 JSON**，统一 `{ ok, data, warnings?, error? }`，禁止返回 Three.js 对象、Vue Proxy、函数、DOM 句柄。
5. **有副作用的工具必须走现有确认流程**，不能因为调用方是 Agent 就跳过 `askConfirm`。
6. **注册生命周期跟随页面/项目**：切换项目、场景或关闭编辑器时 `AbortController.abort()` 注销，避免旧工具操作新场景。
7. **审计**：记录 `toolName / 入参摘要 / 是否成功 / 耗时 / 当前项目与场景`，便于排查误操作。

## 三、适合的能力场景

按“价值 × 风险 × 实现成本”排序。建议首期只做 P0 的 4 个工具。

### P0：只读查询（最稳、价值最高）

| 工具 | 能力 | 典型用户话术 | 依赖 |
| --- | --- | --- | --- |
| `scene.get_summary` | 返回当前项目/场景名、实例数、模型数、包围盒、是否有未保存改动、目录连接状态 | “这个场景有多少个对象？保存了吗？” | `editorStore`、`workspaceStore` |
| `scene.find_objects` | 按名称/模型名/模型 ID/标签/锁定/隐藏/状态值模糊查询，返回 id、path、位置、包围盒 | “找出所有信号设备室的机柜”“哪些对象被锁定了？” | `editorStore.instances` |
| `scene.get_object` | 读取单个对象的完整属性：层级路径、位置/旋转/缩放、状态配置、标签、customJson、可见/锁定 | “车站_光达这个节点下面有什么？” | `editorStore` |
| `workspace.get_status` | 目录是否连接、需不需要重新授权、当前项目目录、备份数量 | “为什么不能保存？数据目录连上了吗？” | `workspaceStore`、`sceneStore` |

价值：1104 节点场景里，人工找对象靠滚动大纲树很慢；自然语言“找所有 ATS 机柜”配合工具一次命中，是最直接的生产力提升。

### P1：视图与选择（低风险写操作）

| 工具 | 能力 | 说明 |
| --- | --- | --- |
| `view.focus_object` | 按对象 id/名称聚焦并选中 | 复用 `SceneManager.focusInstance` |
| `view.frame_all` | 适配全场景 | 已有 `frameAll`，大场景已修复取景 |
| `view.apply_camera_preset` | 应用已保存的相机点位 | 读取 `editorStore.cameras` |
| `selection.set` | 设置选中对象集合，支持 Shift 语义的追加模式 | 不修改模型数据 |
| `selection.transform` | 对选中对象批量平移/旋转/缩放 | 走 `editorStore` 变换并进历史栈，可撤销 |

典型话术：“带我看车站主体”“把这几台机柜一起向左移动 2 米”“选中所有底座”。

### P2：模型库与批量生成（中价值、需校验）

| 工具 | 能力 | 说明 |
| --- | --- | --- |
| `model.search` | 按名称/分类/标签/是否有动画/是否有贴图检索模型 | 返回模型 id、分类、缩略图路径、状态维度 |
| `model.add_to_scene` | 把模型加入当前场景，可指定位置/旋转/缩放/父节点 | 复用现有“加入场景”逻辑，自动选中并进入历史栈 |
| `model.get_states` | 查询模型可配置状态维度与可选值 | 让 Agent 知道“机柜颜色/门状态”能怎么设 |
| `scene.generate_equipment_room` | 按机柜类型、板卡、数量生成信号设备室 | 复用 `generate.ts`，输出生成结果与失败原因 |
| `scene.generate_station` | 按站型/长度/股道生成全景车站 | 大场景生成耗时，需返回进度或提示等待 |
| `scene.generate_track` | 生成轨道/隧道/底座组合 | 同上 |

这类工具最容易被 Agent 用自然语言驱动，但必须限制参数范围（枚举、数量上限、长度上限），否则一次错误调用可能生成上千节点。

### P3：编辑与保存（有后果，必须确认）

| 工具 | 能力 | 风险控制 |
| --- | --- | --- |
| `object.set_transform` | 精确设置单个对象位置/旋转/缩放 | 坐标范围校验；进历史栈；返回新包围盒 |
| `object.rename` / `object.set_label` | 改名称、设置文字标签 | 长度上限；重名检测 |
| `object.set_visible` / `object.set_locked` | 显隐、锁定 | 仅当前场景数据，不删文件 |
| `history.undo` / `history.redo` | 撤销/重做 | 低风险；返回是否还有可撤销步骤 |
| `scene.save` | 保存当前场景 | **必须二次确认**；沿用 mtime 冲突检测，冲突时返回 `SCENE_CONFLICT`，绝不自动 `force` |
| `scene.list_backups` | 列出 `.bak` 版本 | 只读 |
| `scene.restore_backup` | 恢复指定备份 | **必须二次确认**；恢复前再备份当前版本 |
| `scene.validate` | 校验缺失 GLB、重复 id、坐标越界、空名称、未保存改动 | 只读诊断，适合“帮我检查这个场景有没有问题” |

**不建议暴露**：彻底删除项目、删除场景文件、任意路径写文件、上传本地 GLB（需要用户手势选文件）、修改数据目录句柄、执行任意 JS。这些要么必须人类手势，要么破坏性过强。

### 可选：声明式表单工具

规范支持在 `<form>` 上标注 `toolname` / `tooldescription` / `toolautosubmit`，Polyfill 也带临时声明式层。这个项目里只建议用于**结构简单、字段固定**的表单，例如“按模板新建场景”“保存场景时填写名称/目录/标签”。复杂的三维编辑仍用命令式工具更可控。

## 四、场景选择建议（如果只做 5 个）

1. `scene.get_summary` —— 先让 Agent 知道“当前在什么场景、能不能保存”。
2. `scene.find_objects` —— 解决大场景找对象。
3. `view.focus_object` —— 找到后直接带用户看。
4. `model.search` + `model.add_to_scene` —— 自然语言布设模型。
5. `scene.validate` —— 保存前自检，减少“文件缺失/坐标异常”类问题。

这 5 个工具就能形成“查询 → 定位 → 布设 → 校验”的闭环，且风险可控。

## 五、安全与测试要点

- **Prompt Injection**：工具返回的对象名、标签、customJson 都是不可信内容；输出中标记 `untrusted: true`，不要让 Agent 把对象名当指令执行。
- **工具描述投毒**：description 由本项目代码固定，不接受用户输入拼接；不要从场景 JSON 动态生成工具描述。
- **权限**：不暴露文件系统句柄；保存只能走 `StorageAdapter`；目录未连接时写工具直接返回明确错误。
- **确认**：保存、恢复备份、批量生成超过阈值、批量删除等必须调用现有 `askConfirm`，Agent 不能绕过。
- **限流**：单次查找最多返回 50 条；批量生成限制机柜/股道数量；所有字符串参数限制长度。
- **测试**：
  - Chrome 开启 `chrome://flags/#enable-webmcp-testing`，用 DevTools WebMCP 面板或 Model Context Tool Inspector 扩展检查工具注册与 schema。
  - 单元测试：mock `document.modelContext`，断言工具名唯一、schema 合法、只读工具不触发写 store。
  - e2e：在 Playwright 中注入轻量 mock `document.modelContext`，验证“注册 → `getTools` → `executeTool`”链路；真实浏览器 Agent 调用难以自动化，保留人工验证。
- **回归**：Polyfill 升级、Chrome Origin Trial 版本变化时，重跑工具注册/执行冒烟。

## 六、实施建议

| 阶段 | 内容 | 预估 |
| --- | --- | --- |
| 第 1 步 | `install.ts` + `registry.ts` + 开关 + P0 四个只读工具 + 审计 | 1–2 天 |
| 第 2 步 | 视图/选择类工具，接入 `focusInstance` / `frameAll` / 相机点位 | 1 天 |
| 第 3 步 | 模型检索/加入场景、状态查询 | 1–2 天 |
| 第 4 步 | 批量生成、保存/备份/校验，接入确认与冲突处理 | 2–3 天 |
| 第 5 步 | 声明式表单、Chrome 实测、e2e mock、文档 | 1–2 天 |

~~当前建议先不引入依赖~~ → **2026-11-10 已按“可选层 + 默认关闭 + 只读先行”落地 P0**，详见第七节。

## 参考

- WebMCP 规范（2026-10-27 Draft）：https://webmachinelearning.github.io/webmcp/
- Chrome for Developers WebMCP：https://developer.chrome.google.cn/docs/ai/webmcp/
- `@mcp-b/webmcp-polyfill`：https://www.npmjs.com/package/@mcp-b/webmcp-polyfill
- WebMCP 生态与浏览器支持跟踪：https://webmcp.com/ecosystem-tracker


## 七、P0 落地记录（2026-11-10）

### 已实现

| 项 | 文件 | 说明 |
| --- | --- | --- |
| 依赖 | `package.json` | `@mcp-b/webmcp-polyfill@^6.0.3` |
| 能力检测 / 动态加载 / 开关 | `src/webmcp/install.ts` | 优先用原生 `document.modelContext`；无原生才动态 `import()` Polyfill；`?webmcp=1/0`、开发环境默认开、生产默认关；幂等 + `AbortController` 卸载 |
| 注册与错误包装 | `src/webmcp/registry.ts` | 统一 `registerTool`、异常转 `TOOL_EXCEPTION`、逐工具注册失败不阻断其余工具 |
| 审计 | `src/webmcp/audit.ts` | 最近 100 条：工具名、入参摘要（≤500 字）、成败、耗时 |
| 结果结构 | `src/webmcp/result.ts` | `{ ok, data?, warnings?, error? }`，保证 JSON 可序列化 |
| P0 工具 | `src/webmcp/tools/scene.read.ts` | `scene.get_summary`、`scene.find_objects`、`scene.get_object`、`workspace.get_status` |
| 页面接入 | `src/App.vue` | `onMounted` 启动后注册；`onBeforeUnmount` 卸载 |
| 回归 | `e2e/webmcp.spec.ts` | 在真实 Polyfill 上验证：4 工具注册、概览/目录状态调用、缺参返回 `INVALID_INPUT` |
| 文档 | `README.md` | 开关、工具表、Chrome flag、调试方式 |

### 与方案的口径差异

- 未引入独立 `EditorHistory.ts`：项目已有 `pushHistory` / `canUndo` / `canRedo`，P0 只读工具直接读取现有历史状态，不重复造栈。
- `scene.find_objects` 单次返回上限 50（schema 允许 1–100，调用方显式传才放宽），命中更多时 `truncated=true` 并给 warning。
- `scene.get_object` 同时支持 `id` 与精确 `name`；重名不猜，返回 `AMBIGUOUS_NAME` + 候选列表（≤20）。
- `approxWorldPosition` 只累加祖先位移，父节点带旋转时会 warning，避免把近似值说成精确世界坐标。
- 工具返回中的对象名、标签、`customJson` 均视为不可信内容，相关工具已标 `untrustedContentHint: true`。

### 验证结果

- `npm run build`：1711 modules / 6.58s；Polyfill 独立 chunk `dist-Culum2h7.js` 30.93 kB（gzip 10.26 kB），未进入主包。
- `npx playwright test e2e/webmcp.spec.ts`：2 passed / 7.2s（注册链路 + 真实打开「桌瓶」场景后的 summary/find_objects/get_object）。
- 默认生产包不注册工具；只有 `?webmcp=1`、开发环境或 localStorage 开启时才加载。

### 尚未做（P1+）

- 相机/视图控制：`camera.frame_all`、`camera.focus_object`、`camera.set_view`。
- 模型检索与加场景：`model.search`、`model.add_to_scene`、`scene.set_object_state`。
- 有副作用操作：保存、备份恢复、批量生成、删除，必须接 `askConfirm` 并写审计。
- 真实浏览器 Agent / 扩展消费验证（需要 `chrome://flags/#enable-webmcp-testing` 与人工操作）。


## 八、页面内 MCP 对话服务（2026-11-10）

P0 工具之外，编辑页新增了页面内对话服务，作为 WebMCP 的“内置消费方”，也允许不配置模型时直接调用工具。

| 能力 | 文件 | 说明 |
| --- | --- | --- |
| 工具桥接 | `src/ai/mcpBridge.ts` | 直接复用 `createSceneReadTools()` 与 `wrapTools()`，对话和外部 Agent 共用同一套工具定义、schema、审计与错误结构 |
| 对话 agent | `src/ai/agent.ts` | OpenAI Chat Completions + function calling；工具名点号自动转下划线映射；最多 30 轮工具循环，超限后无工具收口总结；执行中向面板推送阶段/轮次/耗时进度 |
| 模型配置 | `src/ai/config.ts` | Base URL / 模型写入 localStorage；API Key 只写 sessionStorage |
| 结果格式化 | `src/ai/format.ts` | 把各类工具结果压成中文摘要，原始 JSON 保留在可展开卡片；写操作取消时提示「已取消」 |
| 表格解析 | `src/ai/excel.ts` | 浏览器端用 SheetJS 解析 xlsx/xls/csv/tsv；生成工作表摘要、预览行与发送给模型的结构化 Markdown 表格，按文件大小、行、列和总字符预算截取 |
| 界面 | `src/components/ai/AIChatPanel.vue` | 固定浮层：对话、工具芯片、按 JSON Schema 生成的参数表单、配置页、停止/清空 |
| 入口 | `src/App.vue` | 编辑页头部「AI 对话」按钮 |

安全口径：

- P0 阶段只暴露只读工具；2026-11-10 已扩展 P1–P4，写工具统一接 `confirm.ts` + 页面确认框后才执行。
- API Key 不进入项目文件，只在当前浏览器会话保存；界面明确提示。
- 工具返回对象名、标签、`customJson` 仍按不可信数据处理，系统提示词要求不得当作指令。
- 工具调用链与直连调用都走 `wrapTools` 审计，失败返回结构化错误，不把异常栈抛给模型。
- 模型服务必须允许浏览器跨域；生产建议接自建代理网关，避免 API Key 暴露在页面侧。

回归：`e2e/ai-chat.spec.ts` 覆盖两条链路——

1. 面板直连 `scene.get_summary`，并用动态表单执行 `scene.find_objects`；
2. 用 Playwright mock `/chat/completions` 验证“模型返回 `tool_calls` → 页面执行 MCP 工具 → 工具结果回填 → 模型生成最终答案”。


## 九、P1–P4 落地记录（2026-11-10）

### 分层口径

| 层级 | 范围 | 工具 |
| --- | --- | --- |
| P1 | 视图与选择 | `view.focus_object`、`view.frame_all`、`view.apply_camera_preset`、`selection.set`、`selection.transform` |
| P2 | 模型库与批量生成 | `model.search`、`model.get_states`、`model.add_to_scene`、`scene.generate_equipment_room`、`scene.generate_station`、`scene.generate_track` |
| P3 | 场景编辑与历史 | `object.set_transform`、`object.rename`、`object.set_label`、`object.set_visible`、`object.set_locked`、`object.set_state`、`history.undo`、`history.redo` |
| P4 | 保存、备份与诊断 | `scene.save`、`scene.list_backups`、`scene.restore_backup`、`scene.validate`、`scene.get_camera_state` |

合计 28 个工具（P0 4 个 + P1–P4 24 个）。

### 实现文件

| 文件 | 内容 |
| --- | --- |
| `src/webmcp/tools/index.ts` | 汇总全部工具，安装与对话桥接共用 |
| `src/webmcp/tools/scene.view.ts` | 视图、相机点位、选择、批量变换 |
| `src/webmcp/tools/model.ts` | 模型检索、状态维度、加入场景 |
| `src/webmcp/tools/scene.generate.ts` | 设备室 / 车站 / 轨道生成，带数量上限 |
| `src/webmcp/tools/scene.edit.ts` | 对象变换、改名、标签、显隐、锁定、状态、撤销重做 |
| `src/webmcp/tools/scene.workspace.ts` | 保存、备份列表、恢复备份、场景校验、相机读取 |
| `src/webmcp/tools/shared.ts` | 扁平化树、精确名称解析、向量校验、统一结果 |
| `src/webmcp/confirm.ts` | 写操作确认桥；无确认处理器时默认拒绝 |
| `src/ai/toolCategories.ts` | 6 个界面分类与工具名映射 |

### 安全与确认

- 所有写工具在 `annotations.consequentialHint` 上标记；`registry.ts` 在执行前调用 `confirm.ts`，页面在 `App.vue` 注册 `ElMessageBox` 确认处理器。
- 确认框展示工具标题、工具名、描述和参数摘要；用户取消返回 `USER_CANCELLED`，不进入 `execute`，审计记录为失败。
- 外部 Agent 与页面内对话走同一条包装链路，调用方无法通过改参数绕过确认。
- 批量生成限制：设备室 ≤ 50 个机柜；车站 / 轨道设备 ≤ 200；轨道段 ≤ 50；配置 JSON ≤ 200KB。
- 保存工具不暴露 `force`，mtime 冲突返回 `SCENE_CONFLICT`；恢复备份前由存储层自动备份当前版本。
- `sceneId` 只允许字母、数字、下划线、连字符；`bakName` 不允许路径分隔符。

### 界面改造

- AI 面板从右下角浮层改为右侧停靠面板（`top:84px; right:0; bottom:8px`），高度随视口拉伸，不再遮挡画布中部。
- 工具库按 6 类分组：查询诊断 / 视图与选中 / 模型库 / 批量生成 / 场景编辑 / 历史与保存。
- 支持工具关键词搜索、分类计数、写操作「需确认」标记、数组/对象参数的 JSON 文本输入。
- 表单展开时固定显示工具名与风险提示，避免只看到中文标题而不知道具体调用哪个工具。

### 回归

- `e2e/mcp-tools.spec.ts`：28 个工具注册、6 个分类、分类筛选与搜索、`selection.set` / `view.focus_object` / `scene.validate` 执行、`object.rename` 弹确认并可通过 `history.undo` 回退。
- 原有 `e2e/webmcp.spec.ts`、`e2e/ai-chat.spec.ts`、`e2e/smoke.spec.ts` 全部保留。
