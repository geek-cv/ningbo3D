# 三维场景编辑工具 · Web 版 3.0

基于 `三维场景编辑工具 Web 版 · Vibe Coding 提示词手册` 实现，并深度解析参考项目 `scene-editor-dist` 的数据契约（`static/scenes/*.json`、`static/models/*.json`、`static/project.json`）。参考项目的 **156 个 GLB 模型、模型元数据与封面已全量拷贝**为本项目模型库。

技术栈：Vue 3 + Vite + TypeScript + Three.js + Element Plus + Pinia，纯浏览器运行，不依赖 Electron / 后端服务。

---

## 快速开始

```bash
cd 编辑工具3.0
npm install          # 首次
npm run dev          # http://localhost:5173
npm run build        # vue-tsc 类型检查 + 生产构建，输出 dist/
npm run preview      # 预览生产包
```

> Node 18+；Three.js 固定 0.169，Draco 解码器位于 `public/draco/gltf/`。

---

## 项目管理页（独立页面）

启动后先进入管理页，选择某一项目后才进入三维编辑页；编辑页顶部提供「项目列表」返回入口（有未保存修改时会二次确认，返回后再次进入同一项目仍保留内存中的场景）。编辑页左侧仅保留模型库/场景库，不再重复展示项目基本信息。

- 模糊检索：按项目名称与描述实时过滤。
- 排序：最近修改优先 / 最早修改优先 / 最近创建优先 / 最早创建优先。
- 布局：卡片式、列表式一键切换（窄窗口下列表可横向滚动）。
- 单项目操作：进入编辑、重命名、复制（连同模型库、生成配置、场景库一起复制）、删除（需输入项目名确认，至少保留 1 个项目）。
- 新建项目：创建后停留在列表，由用户选择进入；新项目模型库自动从公共模型目录播种。

## 模型库管理 / 场景库管理（与项目管理同层级）

管理页顶部为三个同级模块 Tab，均按**当前项目**独立生效：

- **项目管理**：原有的项目检索、排序、卡片/列表、新建/改名/复制/删除。
- **模型库管理**（`components/project/ModelManagePage.vue`）：按名称 / ID / 描述 / 标签检索；标签组 + 标签两级筛选；全选当前结果与批量删除（二次确认）；单卡编辑（元数据与状态配置）、下载、删除；顶栏提供上传模型与分类标签管理（分类弹窗已补 `v-model`，可正常关闭）。
- **场景库管理**（`components/project/SceneManagePage.vue`）：左侧目录树 + 右侧按名称/标签检索；场景卡片支持打开、重命名、复制、移动、下载 JSON、删除；顶部支持新建 / 重命名 / 删除目录与导入本地 JSON。点「打开」或双击卡片会直接进入编辑页并载入该场景。

项目卡片和列表行还提供「模型库 / 场景库」快捷按钮：切换项目并直达对应模块（`projectStore.switchProject` + `App.ensureLibraries` 初始化，带全局 Loading）。

模型库与场景库管理均提供**卡片式 / 列表式**双布局切换（与项目管理一致）：卡片式适合看封面，列表式适合逐条处理名称、标签、时间与操作。

**预览图策略**：保存场景时按固定 16:9 截图生成封面（不再受窄视口影响生成超长竖图）；截图失败不阻断保存，仅记录告警。所有场景/模型封面统一经 `resolveAssetUrl` 解析，避免已编码路径被二次编码；封面缺失或加载失败时自动回退到缺省图 `public/images/cover-placeholder.png`。

## 统一布局与分页

三个管理模块共用同一套页面骨架与交互约定：

- **顶部区**：品牌 + 当前模块副标题；右上统一为「使用说明 + 本模块主操作」（项目管理为新建项目、模型管理为上传模型、场景管理为新建目录，次要操作在其左侧）。「新建项目」仅在项目管理 Tab 出现。
- **模块头**：左侧为当前项目标签与数量统计，右侧为本模块的次级操作；场景目录的重命名/删除收敛到左侧目录树标题栏的图标按钮。
- **工具条**：检索框（自适应宽度）→ 筛选/排序 → 右侧对齐的卡片/列表切换 → 上下文操作（如模型批量删除）→ 结果计数。
- **卡片操作**：主操作为实心按钮，其余统一为文字按钮，删除固定在行尾。
- **分页**：三个模块共用 `components/project/ManagePager.vue`，支持 10 / 20 / 50 / 100 条每页、上一页/页码/下一页；筛选、排序、目录或布局变化时回到第 1 页，数据减少时自动收敛页码。卡片与列表两种布局共用同一分页。

## 编辑页画布操作区与手动保存

- 操作区归属于画布：工具栏改为叠加在三维画布内的浮动面板，不再占据页面顶部整条区域。
- 按功能类型分组，部署在画布左右两侧：
  - 左侧竖栏：变换组（平移/升降/旋转/任意旋转/取消变换）+ 视图组（重新摆放/网格/自适应视角）。
  - 右侧竖栏：高亮「保存」主按钮与手动保存标识 + 对象组（复制/阵列/打组/解组/删除）+ 文件组（批量生成/打开 JSON/下载 JSON/截图/清空）。
- 每个按钮都接入 Element Tooltip，悬停显示具体操作说明；禁用按钮同样可查看提示。
- 浮动层 `pointer-events: none`，只有按钮组接收点击，不阻挡画布旋转、缩放与选择。
- 窄窗口（≤900px）自动隐藏右侧属性栏，避免画布被挤出视口导致右侧操作组不可见。
- **手动保存**：已取消每 5 秒自动保存。只有点击画布右侧「保存」并在弹窗中确认后，才会把当前场景写入本地数据目录；有未保存改动时保存按钮显示脏标记。
- **保存完整性**：每次保存前按视口当前变换重算场景包围盒，随同实例树（父子层级）、位置/旋转/缩放、默认状态、文字标签、扩展 JSON、相机点位一并写入数据目录下的 `scenes/data/<场景id>.json`；重新打开场景后按原层级和属性还原。
- **保存面板默认值**：编辑已有场景时默认选中「覆盖保存」，并自动回填名称、目录、标签、描述，避免覆盖时丢失元数据或误存成重复场景。
- **画布浮层弹窗**：保存场景、重复阵列、批量生成三个弹窗挂载到 `body`，不再继承画布浮层的 `pointer-events:none`，输入框、单选、下拉与按钮均可正常点击；批量生成弹窗在窄窗口下自动限宽并可滚动到底部操作按钮。
- **取消弹窗无异常**：删除、清空、相机点位、场景库等确认/输入框统一走安全封装，点「取消」或关闭不再产生未捕获的 Promise 异常。
- **属性面板同步**：通过「重新摆放」等画布按钮修改对象后，属性面板的数值会同步刷新，避免旧值覆盖新变换。
- **空场景提示修复**：空提示同时参考编辑器实例数与画布实际对象数（SceneManager 结构变化回调），任一侧有对象即隐藏，避免模型已加载但提示仍残留。
- **打开场景即取景**：场景重建会连续排队多次，`awaitReady` 现在等到重建队列完全稳定后才返回，避免在模型尚未建完时取景；超长条状场景（如全景站台）不再把整条线路压成一条细线，而是优先聚焦体量最大的主体建筑，并按画布宽高比计算取景距离。
- **大场景可见性**：相机远裁剪面与雾参数按场景包围盒动态调整，修复大坐标场景（中心约 2.28 万单位）整片被雾化成背景色、看起来像“场景没打开”的问题。
- 模型库操作区补齐悬浮提示：上传/分类/批量选择，以及卡片上的「加入场景 / 编辑模型 / 勾选批量」；场景库顶部按钮改为与模型库一致的图标按钮样式，并接入悬浮提示。

## WebMCP（可选渐进增强）

项目已接入 `@mcp-b/webmcp-polyfill`，并注册 28 个 MCP 工具，覆盖查询、视图、选择、模型库、批量生成、场景编辑、历史、保存与诊断。默认只在开发环境或显式开启时生效：

- 开启：`http://localhost:5180/?webmcp=1`
- 关闭：`?webmcp=0`
- 生产环境默认关闭，可在浏览器 localStorage 设置 `scene-editor-3.0:webmcp=1` 开启

工具按 6 类注册，页面 AI 面板也按同一套分类展示：

| 分类 | 工具 |
| --- | --- |
| 查询诊断 | `scene.get_summary`、`scene.find_objects`、`scene.get_object`、`workspace.get_status`、`scene.validate`、`scene.get_camera_state` |
| 视图与选中 | `view.focus_object`、`view.frame_all`、`view.apply_camera_preset`、`selection.set`、`selection.transform` |
| 模型库 | `model.search`、`model.get_states`、`model.add_to_scene` |
| 批量生成 | `scene.generate_equipment_room`、`scene.generate_station`、`scene.generate_track` |
| 场景编辑 | `object.set_transform`、`object.rename`、`object.set_label`、`object.set_visible`、`object.set_locked`、`object.set_state` |
| 历史与保存 | `history.undo`、`history.redo`、`scene.save`、`scene.list_backups`、`scene.restore_backup` |

写操作（视图选择中的批量变换、模型加入场景、批量生成、对象编辑、撤销重做、保存、恢复）都带 `consequentialHint`，执行前统一弹「确认 AI 操作」；批量生成有数量上限，`scene.save` 遇到 mtime 冲突返回 `SCENE_CONFLICT`，不会自动强制覆盖。

调试方式：

- Chrome 打开 `chrome://flags/#enable-webmcp-testing` 后重启；用 DevTools WebMCP 面板或 Model Context Tool Inspector 扩展查看工具与 schema。
- 页面内可直接在控制台检查：`await document.modelContext.getTools()`。
- `npm run test:e2e` 包含 `e2e/webmcp.spec.ts`（P0 查询链路）与 `e2e/mcp-tools.spec.ts`（28 个工具注册、分类面板、写操作确认）。

WebMCP 当前仍是草案能力，Polyfill 只负责注册工具，不会自带 AI 客户端；没有浏览器 Agent / 扩展消费时工具不会自动执行。外部 Agent 调用写工具时，页面会弹出确认框，用户拒绝后返回 `USER_CANCELLED`。

## 场景 AI 对话（MCP 工具）

编辑页顶部提供「AI 对话」入口，右侧停靠面板包含两种使用方式：

1. **模型对话**：配置兼容 OpenAI Chat Completions 的模型服务后，可直接用自然语言提问。助手通过 function calling 调用 MCP 工具，最多 30 轮工具循环；达到上限会自动去掉工具再收口总结，不会因轮次限制直接中断。执行中面板会持续展示当前阶段、轮次和耗时。
2. **MCP 工具直连**：不配置模型也能使用。选择工具后按 JSON Schema 生成表单，执行结果以工具卡片展示，并可展开原始 JSON。

配置项：

| 字段 | 说明 |
| --- | --- |
| Base URL | 填到版本根路径，如 `https://api.openai.com/v1`、`https://ark.cn-beijing.volces.com/api/v3`；会自动补 `/chat/completions` |
| 模型名 | 服务端实际的模型 ID |
| API Key | 仅写入 `sessionStorage`，关闭浏览器会话即清除；无鉴权的内网网关可留空 |

注意：

- 模型服务需支持 OpenAI 风格的 `tools` / `function calling`，并且允许浏览器跨域调用；否则请通过自己的后端代理。
- 对话与直连工具调用的是同一套 28 个 MCP 工具定义，复用统一审计、错误结构和 JSON Schema，不另写一套业务逻辑。
- 有副作用的调用统一弹确认框；批量生成和批量变换有数量上限，避免一次生成上千节点。
- 工具返回的对象名、标签、`customJson` 是不可信内容，系统提示词已要求模型只当数据使用，不得当指令执行。
- 工具区按「查询诊断 / 视图与选中 / 模型库 / 批量生成 / 场景编辑 / 历史与保存」分组，支持关键词搜索，写操作标注「需确认」。
- 支持在对话中上传 **Excel / CSV 表格**：`.xlsx`、`.xls`、`.csv`、`.tsv`，单文件不超过 20 MB、每条消息最多 3 个；文件在浏览器本地解析，不上传服务器。解析后可预览工作表与前 8 行数据，表格内容会随消息进入模型上下文，后续追问仍可引用。超大表默认取前 8 个工作表、前 300 行、前 20 列，并在界面标注截取范围。
- 回归：`e2e/ai-chat.spec.ts` 覆盖「面板直连 `scene.get_summary`」「mock 模型 → tool_calls → 执行工具 → 返回答案」「执行中状态提示」「超过四轮工具调用继续执行」与「上传 Excel、切换工作表预览、表格数据进入模型请求」等链路；`e2e/mcp-tools.spec.ts` 覆盖分类展示、P1/P3/P4 工具与确认框。

## Loading 统一反馈

所有耗时操作通过 `src/stores/uiStore.ts` 的 `withLoading(text, task)` 进入全局遮罩（计数管理，可叠加）。遮罩统一显示当前阶段、百分比进度条、阶段说明和实时耗时，避免长时间只有一个转圈造成「假死」感。

| 操作 | 提示文案 |
| --- | --- |
| 启动读取项目列表 | 正在读取项目列表… |
| 进入项目 | 正在打开项目… → 切换项目 → 加载模型库/场景库（并行）→ 初始化三维视口 → 编辑器已就绪（0-100%） |
| 打开场景（含模型加载与三维重建） | 正在打开场景「xxx」… → 读取场景数据 → 构建三维场景（实例 built/total 与百分比）→ 调整视图 |
| 保存场景（截图 + 写入 JSON 文件） | 正在保存场景… |
| 导入本地场景 JSON | 正在导入本地场景… |
| 批量生成设备室 / 全景车站 / 轨道车站 | 正在生成…（并等待场景重建完成） |
| 上传模型（写文件与元数据） | 正在写入模型文件与元数据… |
| 复制 / 删除项目 | 正在复制项目… / 正在删除项目… |

进入编辑的优化：管理页已初始化的模型库/场景库直接复用，不重复 `init`；模型清单与磁盘模型库并行读取；上传 GLB、缩略图与场景封面并行 hydrate；编辑页异步面板提前预热；同项目目录已绑定时不再重复写 `project.json` / `projects.json`。

视口内另有局部 Loading（`正在构建场景 built/total` + 百分比），用于模型逐个加载与三维实例重建的细粒度反馈；每构建 40 个实例主动让出一次主线程，保证大场景（1000+ 实例）构建期间界面仍可刷新。

## 界面六区

| 区域 | 组件 | 能力 |
| --- | --- | --- |
| ① 项目管理 | `components/project/ProjectManagePage.vue` | 项目检索/排序/卡片列表、新建 / 改名 / 复制 / 删除（删除需输入项目名，至少保留 1 个项目）；同级含模型库管理、场景库管理 |
| ② 模型库 / 场景库 | `components/model/*`、`components/scene/*` | 模型：分类标签组、搜索、拖拽入场景、单击加入、上传 GLB、编辑元数据、状态配置、批量删除；场景：目录树、保存、打开、下载 JSON、重命名、复制、移动、删除、导入本地 JSON |
| ③ Three 视口 | `components/viewport/*` | 渲染 / 拾取 / 变换 Gizmo / 拖放入场景 / 截图 / 自适应视角 / 网格开关 |
| ④ 世界大纲 | `components/right/WorldOutline.vue` | 实例树、显隐、锁定、双击定位、拖拽调整父子层级 |
| ⑤ 相机点位 | `components/right/CameraPoints.vue` | 记录当前视角、跳转、同步更新、重命名、删除；随场景 JSON 导出 |
| ⑥ 属性设置 | `components/right/PropertyPanel.vue` | 名称 / 编号、位置 / 旋转(角度) / 缩放、默认状态、文字标签、扩展 JSON、模型信息、删除；多选时可打组/删除 |

---

## 编辑工具集（对应提示词手册）

- 变换模式五档：平移（XYZ）、升降（仅 Y）、旋转（仅 Y 环）、任意旋转（XYZ 环）、取消变换；基于 `TransformControls`，拖拽时自动禁用 `OrbitControls`。
- 编辑动作：重新摆放（归零）、复制、重复阵列（X/Y/Z + 步长 + 数量）、打组、解组、多选删除。
- 场景动作：保存场景（自动截封面）、打开 JSON、下载 JSON、截图、清空。
- 快捷键：`Delete` 删除、`Ctrl+D` 复制、`Ctrl+G` 打组、`Ctrl+Shift+G` 解组、`Esc` 取消选择。

---

## 批量生成

工具栏「批量生成」提供三类数据驱动生成，均落到 `editor.addInstances()` 批量实例化，并可用「自适应视角」框住结果：

1. **信号设备室**：导入 Excel/CSV（列：机柜名称、机柜类型、板卡配置），也支持页内编辑。机柜按 `每行容量 / X 间距 / Z 间距` 排布，板卡按模型包围盒高度自机柜顶部向下堆叠。板卡类型→模型映射默认取 `project.json` 的 `generate.cabinet.boardTypes`（ACPS/MIC/SDI/SDOV/SMG/KB/KBB/IO/XH/LS/DC），可在弹窗中修改并回写项目配置。
2. **全景车站**：JSON 配置 `{ station: {modelName|modelId, position, rotation, scale}, devices: [...] }`，devices 作为车站子对象。
3. **轨道车站**：JSON 配置 `{ axis, start, segments:[{modelName20M, modelName5M, count20M, count5M, offsetY}], stretchables:[{modelName,length,axis}], station, devices }`，按轴依次拼接 20M/5M 轨道段，可拉伸构件按长度缩放。

样板文件位于 `public/templates/`（`cabinet-template.csv`、`station-template.json`、`track-template.json`），弹窗内可直接下载 / 载入。

> 生成算法集中在 `src/services/generate.ts`，后续接后端时只需替换数据来源，排布逻辑可复用。

---

## 数据契约（与参考项目一致）

**模型元数据** `public/models/<name>.json`（前端统一清单 `public/models/_index.json`）：

```jsonc
{
  "id": "24764f40",                 // 8 位十六进制
  "name": "ATS_Zi06",
  "categories": { "机柜类型": "ATS" },
  "boundingBox": { "position": [0,0,0], "size": [x,y,z] },
  "description": "",
  "stateAspects": [{
    "aspectName": "开关",
    "affectingProperties": ["COLOR","POSITION","ROTATION","VISIBLE","TEXT"],
    "stateValues": [{ "name": "开", "partSettings": [{ "targetPartName": "...", "color": [r,g,b], "position": [...], "rotation": [...], "visible": true }] }],
    "textStateSetting": { ... }
  }],
  "modelUrl": "models/ATS_Zi06.glb",
  "cover": "models/ATS_Zi06.jpg"
}
```

**场景 JSON**（导出结构）：

```jsonc
{
  "version": 1,
  "boundingBox": { "center": [x,y,z], "size": [x,y,z] },
  "cameras": [{ "id": "...", "name": "点位1", "position": [x,y,z], "target": [x,y,z] }],
  "models": [{
    "id": "实例ID", "modelId": "24764f40", "name": "...", "code": "...",
    "position": [x,y,z],
    "rotation": [x,y,z,"XYZ"],       // 角度，非弧度
    "scale": [x,y,z],
    "defaultStateSettings": [{ "aspectName": "开关", "stateValue": "关" }],
    "visible": true, "locked": false,
    "labelText": "", "customJson": "",
    "children": [ /* 同结构嵌套 */ ]
  }]
}
```

载入参考项目场景时，若节点缺少 `id`，会自动补齐唯一实例 ID，并补全 `visible/locked/children/defaultStateSettings` 等缺省字段。

---

## 持久化

**首次使用请点项目管理页右上角「连接数据目录」**（Chrome / Edge 支持 File System Access API）。连接后模型 GLB、场景 JSON 与项目索引直接写入所选文件夹；未连接时只能浏览示例场景与参考模型库，保存场景/上传模型会被拒绝，避免继续产生“清浏览器数据就丢”的浏览器内数据。

| 通道 | 键 / 库 | 内容 |
| --- | --- | --- |
| localStorage | `scene-editor-3.0:projects`、`:current-project`、`project-config:<pid>`、`ui-state:<pid>` | 项目列表、当前项目、项目配置、界面状态；旧版 `model-library` / `scenes` 只在首次迁移时读取 |
| 数据目录（File System Access） | `<根>/projects.json`、`<项目目录>/project.json`、`models/library.json`、`models/files/<模型id>.glb`、`models/thumbs/<模型id>.webp`、`scenes/index.json`、`scenes/data/<场景id>.json`、`scenes/data/<场景id>_<YYYYMMDD_HHMMSS>.bak`、`scenes/covers/<场景id>.webp`、`archive/<项目目录>/` | 项目索引、项目配置、GLB、模型缩略图、场景 JSON、时间戳备份、场景封面、归档项目；清理浏览器数据不会丢失 |
| IndexedDB `scene-editor-3.0` | 仅 `workspace-handles` 保存数据目录句柄 | 不保存 GLB 与场景记录；仅在首次连接时只读迁移旧版数据 |

- 每个项目首次打开时，从 `public/models/_index.json` 播种模型库（156 个模型）并从 `public/samples/manifest.json` 播种 8 个示例场景（示例数据按需 fetch）。
- 上传模型会缓存 objectURL，刷新后由 `modelStore.rehydrateUploaded()` 从 `models/files` 重建；场景内容按 `<id>.json` 单独落盘，列表索引只保存元数据与 `coverPath`，避免单个索引文件随场景数量快速膨胀。
- 写入策略：JSON 先序列化，再走「临时文件 + 改名」；浏览器不支持 `FileSystemFileHandle.move()` 时退回 `createWritable()` 事务写入（close 时才提交，不会出现写一半的正式文件）。覆盖场景前在同级目录生成 `_<时间戳>.bak`，最多保留 10 份，可在场景库「版本」弹窗恢复或删除。
- 目录状态常驻：编辑页顶部显示「已连接 / 需重新授权 / 未连接」；未连接时上传、保存、新建按钮置灰，并可从状态条直接选择目录。
- 多标签冲突：打开场景记录磁盘 `lastModified`，保存前重新读取；若其他标签页已更新会提示「加载最新磁盘版本 / 强制覆盖」。
- 项目删除分「归档（移入 archive/，保留数据）/ 彻底删除（同时删磁盘目录）」；删除当前项目后自动切回首个未归档项目。
- 模型上传：SHA-256 去重、分阶段进度、WebP 缩略图落盘 `models/thumbs/`、动画/贴图校验；磁盘 GLB 缺失时显示「GLB 文件缺失」并提供重新关联。支持批量导入多 GLB 并输出成功/失败校验表。

---

## 目录结构

```
编辑工具3.0/
├─ public/
│  ├─ models/            # 156 个 GLB + 元数据 + 封面 + _index.json
│  ├─ samples/           # 8 个示例场景 JSON + 封面 + manifest.json
│  ├─ templates/         # 批量生成样板
│  └─ draco/gltf/        # Draco 解码器
├─ e2e/                  # Playwright 冒烟回归
├─ scripts/
│  └─ sync-reference-assets.mjs   # 从参考项目同步模型/场景/配置（可重跑）
├─ src/
│  ├─ components/        # 六区组件
│  ├─ storage/           # StorageAdapter（FsAccessAdapter，预留 HttpApiAdapter）
│  ├─ stores/            # project / model / editor / scene
│  ├─ three/             # SceneManager、PreviewRenderer、sceneManagerRef
│  ├─ services/          # 模型清单、批量生成
│  ├─ utils/             # 通用、localStorage、数据目录读写、快捷键
│  ├─ data/              # project-config.seed.json（参考项目 project.json 副本）
│  └─ types/             # 数据契约类型
```

---

## 与参考项目的差异 / 后端扩展点

- 当前为**纯前端**版本：参考项目 Express 的 `/api/project|model|scene|generate|upload` 接口未实现；项目/配置元数据存 localStorage，模型 GLB 与场景 JSON 直接写入用户选择的本地数据目录。
- 预留扩展位置：
  - `src/stores/projectStore.ts`、`modelStore.ts`、`sceneStore.ts`：把 `storage` / `idb` 调用替换为 `fetch` 即可对接后端。
  - `src/services/generate.ts`：批量生成数据来源可替换为 `/api/generate/*`。
  - `ProjectConfig.generate`：与参考项目 `project.json` 的 `generate.cabinet` / `generate.station` 字段对齐。

---

## 已验证

- `npm run build`（含 `vue-tsc --noEmit`）通过。
- `npm run test:e2e`：Playwright 使用本机 Chrome 运行 `e2e/smoke.spec.ts`；覆盖项目管理页加载、进入编辑页、分阶段进度遮罩（百分比 / 文案 / 已用耗时）、模型/场景 Tab 与保存按钮渲染。需真实用户手势选择目录的链路不在自动测试内。
- 浏览器实测：模型库 156 条渲染与分类筛选正常；单击加入模型正常；打开示例场景「桌瓶」（3 实例）与「信号设备室-光达站」（660 实例）、「全景-光达站」（1104 实例）正常，包围盒与取景正确；保存场景写入数据目录 JSON 成功；批量生成信号设备室（3 机柜 + 9 板卡）与轨道车站（轨道/隧道/底座/车站/设备）正常。
- 项目管理页实测：模糊检索、四种排序、卡片/列表切换、新建、复制（3 个项目）、按名称校验删除（回到 1 个项目）均正常；进入/返回编辑页与场景保留正常；大场景打开时全局 Loading 遮罩可见；使用说明的键帽图示与 8 步搭建流程正常展示；全程控制台无报错。
- 统一布局与分页实测：三个模块均显示分页器（项目 1 条、模型 156 条、场景 10 条）；模型翻页第 2 页从 `BanKa_...` 开始、每页 10 条时共 6 页、全选本页计数正确；卡片/列表两种布局下分页均可见；顶部「新建项目」仅在项目管理 Tab 显示。
- 封面与布局实测：示例场景封面全部恢复加载（此前管理页对已编码路径二次编码导致 404）；模拟错误路径时自动显示缺省图；模型库、场景库卡片/列表切换正常。
- 三模块与编辑页改造实测：模型库管理 156 张卡片渲染、关键词检索、标签组筛选（机柜类型 43 个）、分类管理弹窗正常；场景库管理目录树与 10 个场景卡片正常，点「打开」经 Loading 遮罩进入编辑页并载入 660 实例场景；编辑页左栏只剩模型库/场景库，项目信息区已移除；`vue-tsc --noEmit` 与 `npm run build` 均通过。
