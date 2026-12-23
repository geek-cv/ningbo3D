# 宁8 格式场景 JSON 生成规范

- 版本：v1.0（2026-12-23）
- 依据：`宁8全景车站/` 原版文件实测（8 类样本逐字段统计）+ `编辑工具3.0/scripts/export_device_rooms_package.py` 现行投影校验器 + WORKLOG 历史踩坑结论
- 目标：新生成的场景 JSON 与宁8 原版**同构**，可被编辑器 3.0 与现场老引擎（scene-editor 20261113）直接加载，不改运行程序

## 1. 适用范围

| 类型 | 目录/文件名模式 | 宁8 原版规模参考 |
|---|---|---|
| 信号设备室（整室） | `信号设备室/信号设备室-<站>.json` | 20 顶层节点 / 1719 节点 / 嵌套 3 层（寒松路） |
| 单柜 | `信号设备室/机柜/机柜_<类型>.json` | 1 顶层节点 / 42–70 节点 / 2 层 |
| 车站全景 | `<站名>.json` | 333 顶层节点 / 478 节点 / 2 层，线路大坐标 |
| 常用模版 | `常用模版/48U机柜模板.json`、`车站模板.json` | 1 顶层节点 / 32 节点 |
| 车载 | `车载/车载场景.json` | 1 顶层节点 / 84 节点 / 3 层 |

## 2. 文件组织与命名

1. 场景文件名 = `<场景名>.json`；顶层 `name` = 文件名去掉 `.json`（模板类可例外，如 `车站模板.json` 内 name 为 `模板车站`）。
2. 可选同名封面 `<场景名>.jpg`（编辑器场景库卡片用）；可选 `<场景名>.meta.json`，内容固定 `{"tags": [], "description": ""}`。
3. 编码与序列化：UTF-8（无 BOM）、2 空格缩进、`ensure_ascii=False`（中文直出）、`allow_nan=False`（禁止 NaN/Infinity）。
4. 目录结构对照宁8 包：整站/设备室/单柜/模板/车载分目录存放；同批交付的模型放 `models/`（见第 6 节）。

## 3. 场景顶层结构（v1，固定 5 键）

```json
{
  "version": 1,
  "boundingBox": { "center": [x, y, z], "size": [w, h, d] },
  "cameras": [],
  "name": "信号设备室-鄞州公园南站",
  "models": [ /* 节点数组，见第 4 节 */ ]
}
```

- `version` 恒为 `1`；顶层只有这 5 个键。
- `boundingBox`：全场景包围盒（单位米），按「节点世界变换 × 模型 bbox」汇总计算。车站全景用线路大坐标（宁8 原版 center.x≈1488）。
- `cameras`：宁8 原生文件**恒为空数组**。编辑器内部格式的镜头（`{id,name,overview,position,target}`）仅存在于编辑源；如老引擎现场确需镜头，投影时把 `target` 改名为 `targetPosition`（老版兼容字段），宁8 原版风格则一律不带。
- 不写 `rotationUnit`——它是编辑器内部临时标记，原生文件没有。

## 4. 节点字段规范（`models[]` 与各级 `children[]` 内对象）

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `modelId` | 8 位 hex 字符串 | 是 | 必须能在模型库 `_index.json` 中解析，GLB/JPG/JSON 三件齐全 |
| `name` | string | 是 | 显示名；柜内设备同时是业务识别名（如 `BanKa_CI_IO`） |
| `code` | string | 是 | 业务编号，无编号填 `""`；**有值的必须在站内唯一**（老版按 code 建监测映射） |
| `position` | `[x,y,z]` number | 是 | 米；相对父节点局部坐标 |
| `rotation` | `[x,y,z,"XYZ"]` | 是 | **弧度** + 欧拉序字符串；宁8 原版常见 `[0,0,0,"XYZ"]`、反向朝向 `[0,3.142,0,"XYZ"]` |
| `scale` | `[x,y,z]` number | 是 | 常为 `[1,1,1]` |
| `defaultStateSettings` | `[{aspectName,stateValue}]` | 是 | 与模型 `stateAspects` **有序一一对应**（见第 5 节） |
| `visible` | boolean | 是 | 可见节点恒 `true`；隐藏件（如 A 类柜自带内件）直接从 children 剔除，不靠 `visible:false` 占位 |
| `specialAttribute` | object | 仅带编号子件 | 原生文件恒为 `{}`；编辑器的业务属性（slotName/slotId/displayName 等）不得带入 |
| `children` | array | 是 | 子节点递归同构；**嵌套深度 ≤ 3** |

**禁止出现的字段**（编辑器/中间格式专属）：`id`、`closedDoorYaw`、`rotationUnit`、槽位 `GROUP` 节点、`target`（应为 `targetPosition` 或干脆无镜头）。

层级参照：设备室 = 房间/吊顶 → 机柜 → 柜内子件 →（板卡/端口）；平铺 children，不用槽位 GROUP 中间层。

## 5. defaultStateSettings 与模型 stateAspects 的对齐

1. `defaultStateSettings` 数组长度 = 该 modelId 的 `stateAspects` 长度，且 `aspectName` **顺序完全一致**。
2. 每项 `stateValue` 必须是该 aspect `stateValues[].name` 之一；aspect 无 `stateValues` 时填 `""`（如 `默认`）。
3. 名字以 `机柜` 开头的节点：其模型必须已烘焙「开关」aspect 且同时含 `开`、`关` 两个 state；现场交付场景柜门默认 `关`（编辑器单柜模板可默认 `开` 作展示）。
4. 柜门动作不在场景 JSON 里定义——全部由模型 sidecar 的 `stateValues[].partSettings` 承载（对门部件 `targetPartName` 设 `rotation`），场景只选状态值。

## 6. modelId 与模型库三件套

- 每个模型三件：`<file>.glb` + `<file>.jpg` 封面 + `<file>.json` sidecar，登记进 `models/_index.json`（完整元数据）与 `models/_list.json`（仅 `{"id","name"}` 精简清单）。
- `_index.json` 条目字段：`id / name / categories{} / boundingBox{position,size} / description / stateAspects[] / modelUrl / cover`。
- `stateAspects` 示例（开关门，`47865baf` GuiTi_48U）：

```json
{
  "aspectName": "开关",
  "affectingProperties": ["ROTATION"],
  "stateValues": [
    { "name": "关", "partSettings": [{ "targetPartName": "网格", "rotation": [0,0,0], "visible": true }] },
    { "name": "开", "partSettings": [{ "targetPartName": "网格", "rotation": [0,0,-130], "visible": true }] }
  ]
}
```

- **单位陷阱**：场景节点 `rotation` 用弧度，`partSettings.rotation` 用**角度**（-130/-150/90 等）；`partSettings.position` 是 GLB 局部值（个别透明门模型带 -38.10 之类原始坐标，属模型烘焙结果，不要"修正"它）。
- `_index.boundingBox.position` 恒为 `[0,0,0]`，`size` 可能因 GLB 门板敞开而虚高——布局计算一律以运行时 `THREE.Box3` 实测为准（见第 10 节），不要信索引里的 size。
- 同名不同 ID 的模型合库不能直接覆盖（宁慈/宁8 历史上有 12 个同名异 ID 文件，按 ID 合并索引）。

## 7. 分类型生成要求

| 类型 | 要求 |
|---|---|
| 设备室 | 顶层 = `House`（房间）+ `diaoding`（吊顶）+ 机柜数组；机柜名 `机柜_<类型>N`；柜内子件平铺在柜节点 children；柜门默认关 |
| 单柜 | 顶层 1 个 `机柜_<类型>` 节点，`position=[0,0,0]`；包围盒即柜体自身 |
| 车站全景 | 线路大坐标；信号机等反向件用 `rotation=[0,3.142,0,"XYZ"]`；业务对象（信号机等）`name=类型_编号`、`code=编号` |
| 模板 | 统一用完整 schema；**不要**模仿 48U 模板的极简变体（无 boundingBox/cameras/visible/defaultStateSettings 是历史遗留） |
| 车载 | 车体 1 顶层 + 柜 + 板卡 3 层嵌套，code 沿用 I 端/II 端前缀族 |

## 8. 业务编号（code）规则

1. 站内唯一是硬约束；重复 code 在老版引擎会互踩监测映射。
2. 既有命名族（新编号必须归入对应族，不得自创格式）：
   - 联锁：`IO_CI2_DC_I_4_1_1`（对象_站_类型_端_机架_槽_卡）
   - 电源：`DYP{柜号}_{类型}_{编号}`，潮塘站前缀 `CTZP{柜号}_…`（按配置表组合生成，不是照抄表格单元格）
   - 网络端口：`DCS_*` 族；占位体：`Box-<n>`
3. **无权威资料不猜填**：查不到对应关系的槽位留 `code=""`，或按项目惯例生成灰板/留空，禁止编造编号（WORKLOG「无法补绑」清单即此口径）。

## 9. 编辑器内部格式 → 宁8原生投影清单（生成出口必做）

按 `export_device_rooms_package.py` 的 `field_scene()` + `finalize_ning8_room()` 执行：

1. 旋转统一弧度（内部 degrees × π/180），欧拉序保留；
2. 顶层裁剪为 5 键，`cameras=[]`（如需镜头 `target`→`targetPosition`）；
3. 节点只保留白名单键：`modelId/name/code/position/rotation/scale/defaultStateSettings/visible/children`（无编号子件无 `specialAttribute`）；
4. `specialAttribute` 里的业务属性（slotName/slotId/displayName 等）剥离，置为 `{}`；
5. 槽位 `GROUP` 恒等变换展开为平铺 children；
6. 出口断言（任一失败即拒绝出包）：
   - `version==1` 且弧度；
   - states 与 `stateAspects` 有序对齐、取值合法；
   - `机柜` 节点模型含 `开`+`关` 门状态；
   - 有编号子件的父节点名以 `机柜` 开头，子件名含 `BanKa`/`Device`/`WangKou`；
7. 序列化参数见 2.3。

## 10. 校验清单（生成后逐项执行）

**静态（脚本可全自动）：**
- [ ] JSON 可解析、顶层 5 键、节点键白名单、无禁用字段；
- [ ] 所有 modelId 命中 `_index.json` 且三件套文件存在；
- [ ] states 有序对齐与取值合法（复用 `finalize_ning8_room` 或等价校验）；
- [ ] code 站内唯一；嵌套深度 ≤3；
- [ ] boundingBox 与节点世界包围盒一致（容差毫米级）。

**运行时（权威结论）：**
- [ ] `node scripts/check_layout_overlaps.mjs <站名> <端口>`：柜体重叠 0、越界 0、出房间 0、最小净距达标（历史基线 ≥0.303m）；
- [ ] 老引擎回归 `check_field_runtime.mjs` / `shot_cabinet.mjs`：节点数一致、柜门开合角与复位误差 0、draw calls 正常（参考 60FPS / 946 draw calls / 加载 7.9s）；
- [ ] 开柜实拍抽查正常板/灰板/空位三类槽位。

## 11. 历史踩坑（生成时必须规避）

1. **GLB 导出前关门**：门板敞开会撑大包围盒 → `_index.size` 虚高 → 编辑器按统一高度算 scale 把柜压扁（`scripts/close_glb_door.py`）。
2. **GLB 根节点 translation 残留世界坐标** → 板卡悬浮穿顶（`scripts/fix_board_origins.py` 批量修复）。
3. **部分柜 GLB 原点偏离几何中心**（ATS_GuiTi、48U、防雷/联锁 +0.226m、LEU +0.039m），按 bbox 实测偏移摆放。
4. **旋转单位三处不同**：场景节点弧度 / `partSettings` 角度 / 编辑器内部 degrees——投影时逐处换算，勿一刀切。
5. **zip 内中文文件名缺 UTF-8 标志**：提取按 `cp437 → gbk` 重解码后再落盘。
6. **柜体间距/朝向只能运行时实测**：索引 bbox 不可信；柜体朝向以 DXF ZHENGMIAN 标记 + GLB 门板解剖为权威（JCG 系 -x、GuiTi/ATS 系 +z）。
7. **旧引擎匹配用 `code`**：加载时以子件 `code` 建 `boardCardMap`，`itemId.split("-")[1]` 取业务码匹配——所以 code 唯一性和命名族正确性直接决定监测功能。
8. Playwright `page.evaluate` 传参不能带 `Set`；IDE 读大 PNG 偶发失败转 JPG。

## 12. 参考文件与工具索引

- 原版样本：`宁8全景车站/`（车站全景 21、信号设备室 12、机柜单柜 33、模板 2、车载 1）
- 投影/校验器：`编辑工具3.0/scripts/export_device_rooms_package.py`（`field_scene`、`finalize_ning8_room`）
- 运行时校验：`编辑工具3.0/scripts/check_layout_overlaps.mjs`、`check_field_runtime.mjs`、`shot_cabinet.mjs`
- 模型修复：`close_glb_door.py`、`fix_board_origins.py`、`patch_window_glass.py`
- 关联文档：`设备室柜体JSON对照与项目清理.md`、`agent/WORKLOG.md`（关键决策记录节）
- 流水线（出现场包）：`bind_room_boards.py → patch_window_glass.py → make_field_package.py`
