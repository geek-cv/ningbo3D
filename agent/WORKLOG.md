# WORKLOG — 多 Agent 工作日志

> 新 Agent 开工前先读「当前状态」；收工前按 [AGENTS.md](../AGENTS.md) 规范更新本文件并提交代码。

## 当前状态

- 更新时间：2026-12-17
- **已完成**：柜门统一朝南（13 站 123 柜）；点击开关门交互（含 Group 门玻璃修复）；柜排水平对齐；柜内布置推广 13 站（约 7000 件，编号可选中查看）；B 类空壳柜通用内衬；性能验收通过（60FPS / 946 draw calls / 加载 7.9s）；修复悬浮板卡（`0a10429`）；**修复潮塘站柜体重叠**（计轴柜 GLB 关门纠正 bbox/scale，平移 DCS 有线网柜与监测组合柜，运行时实测 16 柜重叠=0，`79563c5`）；**交付包导出**（13 站场景+33 个被引用模型 → `宁慈线-信号设备室与模型-20261216.zip`，65.7MB，见工作日志）
- **待办（按优先级）**：
  1. 等客户确认 Excel 机柜映射缺口（jz 多余机柜×4 站、mss 缺口九龙湖 1/骆兴 2、联锁柜无编号列、4 小站无表）→ 确认后改 `scripts/build_scene_interiors.py` 的 CABINET_MAP 重跑
  2. 二期（未开工）：状态数据接入与板卡状态染色（接口编号已预留在板卡 code）；控制中心/试车线/OCC 柜内布置
- **其余 12 站最新状态**：169 柜、4688 个已有子件全部通过逐站运行时校验；柜体无重叠、无出房间、子件无越界。最小净距 0.303m。12 台计轴柜恢复比例，28 台双门柜共 56 扇验证向外开启及关闭复位。四个无客户表小站未虚构板卡。
- **潮塘最新布局（`2226023`、`f572094`）**：17 柜无重叠，保留柜间距和正面总览。联锁开关柜、防雷分线柜各自的两扇门按导出铰链校准闭合，实例转 90°；541 个子件已按实际 GLB 边界入柜。
- **阻塞/等待外部**：客户映射确认（其余无阻塞）
- **客户侧「宁8全景车站」包（已分析，2026-12-17）**：宁波 8 号线 12 站设备室场景 + 39 个单柜场景，编辑器格式与本项目同源可直接打开；但线路/板卡体系/房间/柜壳全部不同（宁8 每站 1271–2493 件、嵌套 2 层；本项目 541–655 件、1 层）。模型库是硬卡点：宁8 引用 217 个 modelId，本库仅 44 个匹配，173 个缺失（7 个同名不同号可按名重映射：BanKa_CI_DC/IO/LS/XH、CI_KB、LEU_KB、LEU2；其余 183 个模型名本库没有，需客户给 GLB）。`其他车站备份/` 11 站 JSON 为同一文件（md5 一致），非真实场景。用户尚未说明该包用途（参考/导入/替换），未动任何代码
- **环境**：dev server `npm run dev`（端口 5173 被占时自动顺延，当前实例 5175）；Python 工具环境 `/tmp/dwgenv`（易失，重建见 scripts/README.md）；**线上部署：http://1.14.101.252:8090/**（腾讯云 ubuntu@1.14.101.252，SSH 免密，nginx 1.24，站点根 `/var/www/scene-editor`，配置 `/etc/nginx/sites-available/scene-editor`）；**本地分支已改名 `master`（与远端一致，跟踪 origin/master），直接 `git push` 即可**；**工作区根目录另有一个独立 git 仓库**（`github.com/geek-cv/ningbo3D.git`，分支 `main`，跟踪图纸/模型资料/`agent/WORKLOG.md`/宁8 包/编辑工具快照），`编辑工具3.0/` 是嵌套其中的独立仓库（gitee）——WORKLOG 改动要提交到**根仓库**；根仓库 `.gitignore` 已忽略 `.DS_Store`/`.vite/`/`__pycache__/`
- **关键决策记录**：
  - 柜体朝向以 DXF ZHENGMIAN 标记块为权威（粗线边交叉验证）；模型固有正面经 GLB 门板解剖标定（JCG 系=-x、GuiTi/ATS 系=+z、F/KGG 为同一面两扇门，合门后正面=-x）——改 rotY 必须依据这两者
  - 柜门最终统一朝南（用户指定），覆盖了按图的逐柜朝向
  - 柜内布置走"场景 JSON children 静态生成"路线（板卡是真实编辑器实例，可选中/保存/跟随柜移动）
  - A 类柜（有布置）加载时隐藏模型自带装饰内件，保留壳体+门板
  - 板卡 GLB 约定：几何 x/z 居中、底面 y=0（BanKa/CI 系即如此）；新导入模型若渲染悬浮，先查根节点 translation 是否残留世界坐标（`scripts/fix_board_origins.py` 可批量修复）
  - **柜体间距/重叠只能用运行时 Box3 实测**（`scripts/check_layout_overlaps.mjs`）：`_index.json` 的 bbox position 全是 [0,0,0]、size 可能因 GLB 门板敞开而虚高；部分 GLB 原点在柜角/偏离中心（ATS_GuiTi、GuiTi_48U_ChangSha 原点在 x-min 边缘，防雷分线柜/联锁开关柜 +0.226m，LEU +0.039）
  - GLB 导出前必须关门（门板敞开会撑大包围盒，导致 scale 被压扁）：`scripts/close_glb_door.py` 按门节点名关门重导出，改完同步 `_index.json` 的 size 与场景 JSON 的 scale
  - 室内截图验证只用正俯视（y≥5）机位；近距（<1.5m）会被柜门填满或落在家具内部（纯灰），过道斜视易被遮挡

## 工作日志（新的在上）

### 2026-12-17 根仓库提交推送：纳入宁8全景车站资料包（211 项）
- 任务：用户反馈 git 有两百多个未提交，要求 push
- 做法：定位到未提交项在**工作区根仓库**（非 编辑工具3.0/）：110 JSON + 81 JPG（宁8全景车站/ 解压目录）+ 17.4MB RAR + 9.4MB `.vite/deps` 构建缓存（编辑工具快照目录下）+ 1 个 .DS_Store；按扩展名/大小/敏感名（env/key/pem/token）排查无敏感文件。新建根 `.gitignore` 排除 `.DS_Store`、`.vite/`、`__pycache__/`，其余（含 RAR 原包）全部 `git add` 后提交并 `git push origin main`
- 改动：根仓库新增 `宁8全景车站.rar`、`宁8全景车站/`（39MB）、`.gitignore`，更新 `agent/WORKLOG.md`；提交号见 git log
- 验证：推送前 `git status` 待提交 211 项；推送后远端 main 与本地一致
- 遗留：根仓库已跟踪的根目录 `.DS_Store` 未动（仍为 M 状态未提交，可用 `git rm --cached .DS_Store` 彻底停止跟踪）；快照目录 `编辑工具3.0（20261209+正常运行）/` 已跟踪 node_modules（14454 文件）与 dist（1668 文件），仓库体积偏大，属历史决策未改

### 2026-12-17 本地分支改名 main → master 对齐远端
- 任务：用户要求本地分支名与远程对应
- 做法：`git branch -m main master && git branch -u origin/master`
- 改动：仅本地分支 ref 改名（提交历史、工作区文件均未变，无 git 提交）
- 验证：`git branch -vv` → `* master 0558d6c [origin/master]`；`git push --dry-run` → Everything up-to-date，裸 `git push` 可用
- 遗留：无

### 2026-12-17 执行提交/推送（无变更，空操作）
- 任务：用户要求提交并 push
- 做法：`git status` 工作区干净；`git fetch` 后本地 `main` 与 `origin/master` 0 ahead / 0 behind；`git push origin main:master` → Everything up-to-date
- 改动：无
- 验证：远端 `origin/master` 已是 `0558d6c`（导出脚本补充 _list.json），无待提交内容
- 遗留：当时本地分支名 `main` ≠ 远端 `master`，裸 `git push` 会被 push.default=simple 拒绝——已在下一条记录中改名解决

### 2026-12-17 比对「宁8全景车站」设备室场景与本项目 samples
- 任务：回答宁8 包里的设备室场景与本项目 13 站场景区别大不大
- 做法：Python 标准库脚本（/tmp，易失）统计两侧 26 个场景的 schema 键、柜/子件数、嵌套深度、bbox、modelId 集合，与 `public/models/_index.json` 做交叉；`其他车站备份/` 做 md5
- 改动：无代码改动，仅更新本 WORKLOG
- 验证：格式同源（顶层键/模型字段一致；宁8 子件多 `specialAttribute:{}`、无 `id`，柜体无 `closedDoorYaw`，cameras 全空）。内容零重叠：宁8 为宁波 8 号线 12 站，每站 16–26 柜、1271–2493 件、深度 2，房间 House_Big 12.479×3.875×10.978，柜壳多为 `c6d3c87f ATS_GuiTi`；本项目宁慈线每站 541–655 件、深度 1，House 12.32×3.21×7.79。模型库：宁8 引用 217 个 id，本库匹配 44、缺失 173（7 个同名不同号：BanKa_CI_DC/IO/LS/XH、CI_KB、LEU_KB、LEU2；183 个模型名本库无）。`其他车站备份/` 11 站 md5 全同（5c2b97c3…），是同一份文件；`机柜/` 39 个单柜场景 24–263 节点，`机柜_计轴柜.json` 内部 name 误写为「信号设备室-寒松路站」，`机柜_道岔检测柜.meta.json` 无对应 JSON。宁8 子件 code 非空 371 个（寒松路站），带 开关/颜色 状态
- 遗留：宁8 包用途待用户说明；若要导入本项目需客户补 183 个 GLB + 做同名 id 重映射；宁8 子件嵌套 2 层，本项目 children 生成链路（`build_scene_interiors.py`）只按 1 层设计，导入前需确认编辑器递归处理 depth≥2 的选中/归属逻辑

### 2026-12-17 解压客户「宁8全景车站」RAR 包
- 任务：解压工作区根目录 `宁8全景车站.rar`（18.2MB）
- 做法：本机无 unar/unrar/7z，用系统自带 bsdtar（libarchive 支持 RAR5）直接解压
- 改动：新增目录 `宁8全景车站/`（39MB）——22 个车站全景 JSON+JPG、`信号设备室/` 13 站 JSON+JPG、`常用模版/`（48U机柜/车站/车载模板）、`车载/`
- 验证：bsdtar -t 列表与解压后 ls 一致，46 个条目完整落盘
- 遗留：内容未分析；与现有 13 站场景 JSON 的关系（是否客户侧回传/新线数据）待用户说明

### 2026-12-16 导出设备室场景与对应模型交付包
- 任务：把 13 站设备室场景和其用到的模型整理打成一个压缩包
- 做法：新增 `scripts/export_device_rooms_package.py`（仅标准库）：按 manifest `folder=宁慈线-信号设备室` 取 13 站 → 递归收集场景 JSON 全部 modelId（含柜内 children）→ `_index.json` 映射 GLB/封面 → 组包 `场景/`（13 JSON+精简 manifest）、`模型库/`（33 GLB+16 JPG+精简 `_index.json` 与 `_list.json`，路径改包内相对）、`说明.md`（清单+使用方式）→ zip 到工作区根。光达站是旧参考样例（manifest folder 为空），未纳入。`_list.json`（仅 id+name，与 public/models 同格式）系用户解压后补需求，脚本已内置并重打包
- 改动：`编辑工具3.0/scripts/export_device_rooms_package.py`（新增）、`scripts/README.md`（登记）；包：`宁慈线-信号设备室与模型-20261216.zip`（65.7MB）
- 验证：脚本侧 modelId 缺登记即报错退出；独立复核 zip 65 条目=13 场景+manifest+33 GLB+16 封面+索引+说明，场景引用 33 个 modelId 与包索引/GLB 完全一致，索引路径无悬空；数据：212 柜、5229 柜内子件
- 遗留：`模型库/_index.json` 为精简版（仅 33 个被引用模型），若客户要放回完整编辑器需保留原 `_index.json`、只拷 GLB/JPG（说明.md 已写明）。**模型库 id 空间差异（2026-12-16 对比客户侧 427 条 `_list.json`，用户确认保持现 id 不动）**：16 个 id 一致；6 个重号（BanKa_CI_DC/IO/LS/XH、CI_KB、LEU_KB，本项目重新导入注册过）——场景若要在对方库上加载需先重映射；11 个对方库没有（计轴柜、防雷分线柜、联锁开关柜、dcs柜、电源屏柜、JCG/JCG_Ding、LEU、DYP_KB、FM、TE1，宁慈线新增）需导入。注意对方库的 LEU_KB/TE1/DYP_KB/FM GLB 是未修悬浮的旧版，合并时应用本仓库修复版覆盖

### 2026-12-15 分析《CBTC轨旁图编制软件-通用文件格式A.11》文档
- 任务：解析根目录 docx，说明文档用途
- 做法：python zipfile 解包读 word/document.xml 提取全文（3462 段），抽样关键节（概况/Device/附录B）
- 改动：无代码改动
- 验证：确认其为轨旁图编制软件 4 种 XML（block.xml/book.xml/page.xml/SubwayDeviceInfo.xml）的接口格式规范 + 附录A 布尔逻辑语法 + 附录B 设备类型字典（40+ 类）；A.1→A.11 共 11 版
- 遗留：与本项目 Excel→场景 JSON 链路无直接关系；若后续做轨旁图/联锁数据导入再以此为格式依据。追问"柜内元件能否用上"：不能——附录B 是轨旁示意图元（信号机/道岔/进路等），与柜内板卡（BanKa_CI_IO/PSU/TXB 等）无对应关系

### 2026-12-15 部署编辑器到腾讯云服务器
- 任务：把编辑工具 3.0 部署到 1.14.101.252（ubuntu / Pass245.）并输出访问地址
- 做法：`npm run build` → rsync dist/（288M，含 models/samples/draco/data）到 `/var/www/scene-editor`；nginx 80/81/443 已被 voicetest/zanxin 占用，新增站点监听 8090（SPA try_files 回退 + GLB/gltf 缓存头 + gzip）。SSH 免密直连（known_hosts 已有记录），sudo 免密。踩坑：本机 rsync 是老协议版，不支持 `--info=stats1`
- 改动：服务器侧 `/etc/nginx/sites-available/scene-editor`（软链 sites-enabled）；仓库无代码改动
- 验证：外网 curl 页面/11MB GLB/场景 JSON 均 200（0.09s）；Playwright 冒烟：标题正确、无 JS 错误、"进入编辑"按钮在位
- 遗留：8090 端口靠腾讯云安全组放行（已实测可达）；后续更新重复 `npm run build && rsync -az --delete dist/ ubuntu@1.14.101.252:/var/www/scene-editor/` 即可

### 2026-12-15 潮塘样板布局推广至其余十二站
- 任务：按潮塘方式处理宁慈线其余 12 个信号设备室，不改样板和光达参考场景。
- 做法：按真实 GLB 外形及闭合门校准后排柜，维持既有柜序、按原有槽位换算子件变换。掌起保留 13 柜长排；逍林将列端计轴柜 AC1/AC2 作为一组移入相邻空列；逍林、龙山使用更高的正面俯视。
- 改动：12 个场景、`scripts/align_station_layouts.py`、`scripts/check_layout_overlaps.mjs` 与脚本索引。批处理仅针对旧版样例，不应对已校正的槽位重复换算。
- 验证：12 站浏览器复测，169 柜、4688 子件、重叠/越界/出房间均为 0；最小净距掌起 0.303m，其余 0.314–0.315m；28 台双门柜开合通过。逐站对比 ID、编号、所属柜、子件名称/型号一致；生产构建通过。
- 遗留：仅验证柜间净距和柜壳/房间包围盒，不作真实运维净距验收；既有 Excel 缺口仍待客户确认。

### 2026-12-15 潮塘双门柜转正、柜内板卡归位
- 任务：修正截图中两台双门柜朝向和白柜板卡在门外的问题。
- 做法：LSKGG 两片是同一面的左右扇，并非前后门；按原生铰链分别转 ±90° 闭合，再转整柜。按柜体和板卡的实际 GLB 原点、板宽和槽位计算柜内位置，渲染时保留完整壳体、门组。未改共享 GLB。
- 改动：`f572094`；仅重生成潮塘场景数据，其余站未重排。
- 验证：541 件运行时柜外 0 件，ID/名称/编号/归属未变；17 柜无重叠。4 扇门向外开启，中心前移 0.219–0.228m，关门复位误差为 0。构建通过。画面见 `图纸预览/潮塘站-双柜转正与板卡入柜.png`。
- 遗留：其他站未做本轮板卡和双门复验；勿按此前“双门=前后各一扇”的结论批量旋转。

### 2026-12-15 拉开潮塘柜间距、从柜门正面取景
- 任务：相邻柜子之间有明显空隙，打开潮塘站时柜门面向屏幕。
- 做法：以实际柜壳边界调整同排净距，保留柜序与通道；柜门固有正面已统一，不旋转柜体。潮塘标记正面总览点位，两个场景库入口按该方向适配画布。
- 改动：`2226023`；默认画面另存 `图纸预览/潮塘站-柜门正面与柜间距.png`。
- 验证：Playwright 加载 17 柜，最小同排间距 0.312m，无重叠；相机方向（目标指向相机）为 [0,0.749,0.662]，已查看实际首屏。生产构建通过。
- 遗留：其他站未修改，原有复扫待办保留。

### 2026-12-15 修复潮塘站柜体重叠
- 任务：用户反馈潮塘站柜子重叠在一起，优化布局
- 做法：新建 `scripts/check_layout_overlaps.mjs`（Playwright 进入编辑→加载场景→页内 THREE.Box3 只量柜体壳体、排除板卡 children）实测 16 柜包围盒，发现 4 处重叠。根因两层：①计轴柜 GLB 门板敞开导出，包围盒虚高 → `_index.json` size 虚大 → 编辑器按统一高度算出 scale 0.4408 把柜压扁到 0.4m 宽，与邻柜交叠；用 `scripts/close_glb_door.py` 关门重导出后 scale 改 0.6854（实测宽 0.628m，与同排 DCS/LEU 一致）；②DCS 有线网柜 x 0.92→1.03、监测组合柜 x 4.99→4.89 消除残余重叠。踩坑：近距截图机位（<1.5m）被柜门填满或落在家具内部，室内验证只用正俯视（y≥5）；`sm.renderer.camera !== sm.camera`（sameAsRenderer=false）但位姿 set 后稳定，截图方位"相反"是画面左右误判不是 bug
- 改动：`79563c5`——`public/models/计轴柜.glb`、`public/models/_index.json`、`public/samples/信号设备室-潮塘站.json`（scale 1 处 + position 2 处，最小文本替换）、新增 `scripts/close_glb_door.py`、`scripts/check_layout_overlaps.mjs`、`scripts/README.md` 登记
- 验证：运行时扫描输出「运行时重叠： []」；DCS 距 ATS 柜 3.6cm、距计轴柜 19.2cm，监测组合柜距防雷分线柜 4.3cm；正俯视截图 ct_F/ct_G 确认两处交界地面缝隙清晰
- 遗留：其余 12 站计轴柜 scale 0.4408 同样虚高待修；之前"12 站无重叠"结论基于错误原点假设，需用新脚本逐站复扫（`node scripts/check_layout_overlaps.mjs <站名> <端口>`）；用户浏览器需强刷（Cmd+Shift+R）清 GLB 缓存；ATS 柜比排深 0.24m 为可选项

### 2026-12-15 修复悬浮板卡（GLB 几何原点悬空）
- 任务：处理用户反馈的"场景错乱"——多组白色板卡悬浮在柜顶上方、穿破吊顶
- 做法：排查发现不是场景 JSON/渲染逻辑问题，而是 LEU_KB/TE1/DYP_KB/FM 四个 GLB 根节点 translation 残留了导出时的世界坐标（几何悬在原点上方 1.197-1.261m），柜内布置按"原点在底部"放置后这批板卡整体飘高 1.7-2.2m。踩坑：THREE Raycaster 不检查父级 visible，射线诊断时被隐藏吊顶挡住（需沿祖先链过滤）；`Box3.setFromObject(实例)` 会被越界 children 撑大，不能用它判断柜体高度
- 改动：`0a10429`——新增 `scripts/fix_board_origins.py`（幂等），修复 4 个 GLB（平移使几何 x/z 居中、底面归 y=0），场景 JSON 零改动
- 验证：Python 复核 4 个 GLB bbox y=[0,0.18~0.19]；Playwright 扫潮塘/龙山悬浮柜=0、天花板以上 mesh=0；室内截图板卡回柜（LEU柜 4 层板卡墙正常）
- 遗留：参考项目源（scene-editor-dist，他人机器）里的这 4 个 GLB 仍是坏的，若将来重跑 sync-reference-assets.mjs 需重跑 fix_board_origins.py；用户浏览器可能缓存旧 GLB，需强刷

### 2026-12-15 性能验收 + 文档与核对图更新
- 任务：验收 13 站柜内布置后的性能；更新交付物
- 做法：Playwright 有头模式（GPU）测潮塘站加载与 FPS；headless 的 2FPS 是 SwiftShader 软件渲染失真，不可作为结论
- 改动：需求文档 V0.2（仓库外 `../柜内布置与开关门-需求文档.md`）；核对图 3 张更新到 `../图纸预览/`
- 验证：潮塘 560 实例 → 60FPS / 946 draw calls / 130 万三角形 / 加载 7.9s
- 遗留：无

### 2026-12-15 柜内布置推广 13 站 + B 类空壳柜通用内衬
- 任务：样板站方案推广至全部站
- 做法：`scripts/build_scene_interiors.py` 全量跑；无布置表的 48U/ATS 空壳柜自动补 10 层机架板+2 设备单元；发现掌起 2 台 JDX（此前已删）因某次脚本重写恢复，重新删除
- 改动：`2e0e513`（9 站场景 JSON）、`eb03407`（脚本内衬逻辑）
- 验证：龙山 589 / 孔浦 583 / 掌起 678 实例数与 JSON 全一致；龙山 ZXG1 开门板卡墙截图正常
- 遗留：jz/mss 映射缺口待客户确认（见当前状态）

### 2026-12-15 样板站（潮塘）柜内布置渲染
- 任务：按客户 Excel 在柜内生成板卡实例，编号可查看
- 做法：`scripts/build_scene_interiors.py`——Excel 类型→板卡模型映射（BanKa 竖插/GaiBan 机架/TE1/FM 等），槽位→层位、卡位→横向；A 类柜隐藏自带装饰内件（保留壳+门）；踩坑：48U 门板是 Group 非 Mesh 导致注册失败；点击拾取会命中隐藏备用顶棚；点板卡误触关门
- 改动：`32baee9`（SceneManager.ts + 脚本 + 潮塘 JSON 541 件）
- 验证：LSG 开门板卡墙特写；JZJC 148 件分层机架板截图；点击板卡选中成功
- 遗留：无

### 2026-12-15 柜排水平对齐
- 任务：消除柜子间参差缝隙（文字标注点基准导致）
- 做法：横排行内 pz 统一+沿 x 紧贴（gap=0.01）；龙山/逍林为竖排列布局，用"坐标精确去重数"判方向（链式聚类误判过龙山）；图纸大通道（>1.2m）分段保留；潮塘已按图精调跳过
- 改动：`ad1d9f5`（12 站 JSON + SceneManager 交互放宽）
- 验证：龙山 4 列、掌起三行俯视截图整齐；v1 脚本曾误推竖排站，已 git checkout 恢复后用 v3 重跑
- 遗留：无

### 2026-12-15 柜门统一朝南 + 开关门交互 + 数据流水线
- 任务：用户指定柜门统一朝南；实现点击开关门；打通 Excel→布置数据
- 做法：按模型固有正面改 rotY（-x 系=90、+z 系=0，123 柜）；SceneManager 增加门板自动注册（名字含 Men/Door/门）+铰链 pivot 包裹+向外开方向试算+105° 缓动动画（按需渲染循环内推进）；`scripts/build_cabinet_interiors.py` 6 表→`public/data/cabinet-interiors.json`（7478 行，含空槽位）
- 改动：`92b7f18`
- 验证：LSG/KGG 真点击开→关；板卡模型库（BanKa/GaiBan/TE1/FM/LEU_KB 等）与 Excel 类型字段一一对应
- 遗留：无

### 2026-12-15 朝向全面纠错（重大修复）
- 任务：修复 13 站柜体朝向换算全错的问题
- 做法：解剖 10 个柜型 GLB（门板/内部件位置→固有正面）；以 DXF ZHENGMIAN 逐柜标记（215 块）为权威重算 rotY，粗线边交叉验证；渲染端数值验证（门板世界法向量 6/6）
- 改动：`95b4984`（13 站场景按图重建+162 柜朝向修正，顺带清除老模板板卡 children）
- 验证：三种独立方法结论一致
- 遗留：无（后被"统一朝南"覆盖，但 ZHENGMIAN 数据仍在 legacy/recompute_rot2.py）

### 2026-12-11 需求澄清与数据底数
- 任务：柜内布置+开关门需求澄清；客户 Excel 解析
- 做法：4 项决策确认（无交互柜保留外形+通用内部/点击开关门/样板站先行/映射假设+客户确认）；6 个 Excel 全量解析（ci/leu/jz/dyp/mss/ats，7478 行）
- 改动：需求文档 V0.1（仓库外）
- 验证：潮塘 6 类行数与 Excel 一致
- 遗留：映射缺口（见当前状态）

### 2026-12-09~11 按图重建与首轮修复
- 任务：DWG→DXF→13 站设备室重建；潮塘两轮修复；10 站朝向+掌起删 JDX
- 做法：libredwg dwg2dxf 转 15 张布置图（/tmp/dxf，可由仓库外 DWG 重转）；ezdxf 提取机柜位（STATION_MARKS 后固化进 legacy/gen_eqr_real.py）；潮塘按墙线 25.95×8.34m 复位+浅柜 pz 对齐排面
- 改动：并入 `95b4984`
- 验证：E2E 实例数抽查
- 遗留：朝向换算表有误（后被 12-15 全面纠错修复）

### 2026-12-09 品牌化与场景精简（上阶段遗留补录）
- 任务：长沙2号线→宁慈线全面改名；车站场景冗余清理
- 改动：`e295a48`（src 4 文件 + models 元数据 + 车站系列 JSON）
- 验证：tsc 通过
- 遗留：无

### 2026-12-07~08 项目初始化
- 任务：编辑工具 3.0（Vue3+Vite+TS+Three.js 0.169+Element Plus+Pinia 纯前端）入库；28 个基础场景搭建
- 改动：`126802c` 初始提交
- 遗留：无
