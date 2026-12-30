# Lopaka 结合 U8g2 Font Preview 的移植可行性总结

> 结合材料：`lopaka总结.md`（Lopaka，克隆版本 `ccd7e9217420ad3651f4d93fcd3de9d26eb1fd80`，代码位于 `/opt/code/tmp/lopaka/`）与 `u8g2-font-preview总结.md`（U8g2 字体预览工具，HEAD=`4491211`，代码位于 `/opt/code/tmp/u8g2-font-preview/`）
> 问题：能否把 `u8g2-font-preview` 的字体功能移植到 Lopaka 中？

---

## 结论速览

**能移植，而且核心成本比想象中低——但不是把预览站整站搬过去。**

关键原因是两边的字形内部模型几乎同构：`u8g2-font-preview` 解码器输出的 `{dwidth, bbxW, bbxH, bbxX, bbxY, bitmapRows}`，和 Lopaka 的 `FontGlyph {deviceSize, bounds, bytes}`（`src/typings.d.ts:112-121`）是一一可映射的。移植的主体工作不是重写解码器，而是补三块周边：

1. **字体注册与持久化**（本地上传的 `.c` 如何注册、项目重开如何恢复）；
2. **生成代码的字体符号映射**（中文字体符号不带 `_tr` 后缀，现行模板写死后缀会生成不存在的符号）；
3. **缺字提示**（Lopaka 现在缺字静默消失，必须补上，否则子集汉字会悄悄丢字）。

---

## 1. 为什么可行：Lopaka 这边现成有四个接口

| Lopaka 现有机制 | 移植价值 |
|---|---|
| `Font` 抽象（`src/draw/fonts/font.ts`）：`loadFont()` 异步、`drawText()`、`getSize()`；`draw/fonts/index.ts:loadFont()` 已有按名缓存，Inspector 选字体时先 `await loadFont()` 再赋值（`Inspector.vue:227-243`，带锁定屏） | 远程/本地 `.c` 的懒加载、异步解析**不用新写加载流程**，和预览工具的 `fetchU8G2` + 内存缓存模式一致 |
| `BDFFont.loadFont()` 已支持 `File` / URL 字符串 / Vite glob 加载器 / 直接传 `FontPack` 对象四种来源（`bdf.font.ts:17-37`） | `.c` 解析器只要产出 `FontPack`，就能直接复用 `BDFFont.drawText/getSize` 全部渲染逻辑 |
| `encodeBDF()` 已实现 FontPack→BDF（`bdf-parser.ts:129`），且已有独立字体预览子页 `font-preview.html`（Vite 多入口，`src/font-preview/`），能加载本地字体文件、画字形、导出 BDF/GFX | 这是天然的试验田：给它加一个 `.c` 分支，就能把任意上游 `.c` 转成 BDF 喂给主编辑器；其样本文字目前写死 ASCII 32–126（`FontRender.vue:26-29`），需换成可输入文本/含汉字样本 |
| 构建期放文件即注册（`fontTypes.ts` 的 `import.meta.glob('./bdf/*.bdf')` + `vite-plugins/bdf-format.ts` 插件） | 把 `.c` 在离线脚本里转成 `.bdf` 丢进目录即可被主编辑器识别，运行时零新代码、离线可用、项目重开不丢字体 |

### 适配层的映射关系（已验证可对齐）

设 `meta.size.points = ascent_A`（U8g2 头部字节 13），单个字形按如下规则生成 Lopaka 的 `FontGlyph`：

| U8g2 解码结果 | Lopaka `FontGlyph` |
|---|---|
| 码位 `cp` | `code = cp`，`char = String.fromCodePoint(cp)` |
| `dwidth` | `deviceSize = [dwidth, 0]`，`scalableSize = [dwidth, 0]`，`xAdvance = dwidth + 1`（与 BDF 解析器的 DWIDTH 约定一致） |
| `bbxX, bbxY, bbxW, bbxH` | `bounds = [bbxX, bbxY + bbxH − ascent_A, bbxW, bbxH]` |
| `bitmapRows`（逐行 MSB 优先） | `bytes` = 各行字节展平（与 BDF 的 BITMAP 行序、MSB 优先约定相同） |
| 头部 ascent/descent | `meta.properties.fontAscent/fontDescent`，`meta.totalChars` = 字形数 |

按此映射，`BDFFont.drawText` 画出的像素位置与预览工具 `renderText` 的公式等价（行坐标均为 `基线 − bbxY − bbxH + row`），`getSize` 的高度计算也与现有 BDF 字体同语义，`encodeBDF` 还能把 `BBX` 的 y 偏移精确还原为 `bbxY`。

汉字都在 BMP（U+4E00–U+9FFF）内、每个汉字是单个 UTF-16 码元，现有 `charCodeAt` 遍历天然可用；星平面字符（emoji、CJK 扩展 B）本来就装不进 U8g2 的 u16 Unicode 段，不构成回归。

---

## 2. 哪些功能适合搬、哪些不建议搬

| 预览工具功能 | 处置 | 说明 |
|---|---|---|
| `.c` 二进制解码器（C 字符串字面量解析、23 字节头、8 位段 + Unicode 目录段、LSB 位流 RLE 解码） | ✅ **核心移植**，改写为 TS 的 `u8g2c-parser.ts`，产出 `FontPack` | 约 250 行，是整个移植最有价值的部分 |
| 本地 `.c` 文件加载 | ✅ 移植 | Lopaka 的上传 UI 目前被注释（`SelectFont.vue:177-239`）、`uploadFont()` 是空桩只关弹窗（`:121-126`）、`session.addCustomFont` 对 `.c` 还会默认成 GFX 格式（`session.ts:478-485`），这三处要真正接线 |
| 缺字报告（哪些码位缺失） | ✅ 移植并升级 | 预览工具在状态栏报缺失码位；Lopaka 现在是缺字静默消失、不推进宽度、无提示，这对子集汉字尤其致命。建议给 `Font` 加 `hasGlyph/getMissing()`，在 Inspector 文本输入旁给出缺字警告 |
| 2015 字体清单、高度表、按字符搜索、三态筛选、字形浏览器 | ⚠️ **选择性移植** | 清单/高度表可做成构建期静态目录（建议先只放 60 个专用中文字体）；按字符搜索依赖的覆盖索引剪到 60 个中文字体仍有约 1.3 MB JSON（区段去重后约 0.71 MB），不值得打包，改为选中或短名单字体后懒加载再验覆盖，或运行时拉取；字形浏览器的一键插入意义不大（Lopaka 有真实画布和文本图层） |
| 独立预览页（居中渲染、缩放控件、Wiki 链接栏、筛选侧边栏） | ❌ 不搬 | Lopaka 的文本图层 + VirtualScreen 本身就是超集，整页搬过来是重复建设 |

---

## 3. 必须先修的坑：生成代码的字体符号

预览修好只是第一步，**生成代码的符号映射不修，编译不过**：

- `u8g2.ts:85-86` 已经计算了 `props.fontName`，但两个模板（`templates/u8g2/default.pug:72`、`c_esp_idf.pug:73`）根本不用它，而是写死 `u8g2_font_!{layer.font}_tr`。现有 BDF 字体（6x10、profont22）恰好都以 `_tr` 结尾所以没暴露；中文字体的真实符号是 `u8g2_font_wqy12_t_gb2312`、`..._t_chinese1`、`gb16st_t_1` 这类**不带 `_tr`** 的形态，靠后缀拼接会生成不存在的符号。
- **修法很小**：解析 `.c` 时从数组声明中提取真实符号（`const uint8_t <符号>` 或 `U8G2_FONT_SECTION("<符号>")`，不要猜文件名——本地文件改名时也能对）；平台层据此生成 `props.fontName`（已有该字段，只需改计算来源）；两个模板改用 `layer.fontName` 输出，并同步 `setFont` 变化检测所比较的键。
- **反向导入基本不用改**：`u8g2.parser.ts:23` 本就会剥掉 `u8g2_font_` 前缀，`session.importCode` 再按 `name/title` 匹配已注册字体。前提是注册字体时 `name` 用不带前缀的形式（如 `wqy12_t_gb2312`），与现有 BDF 字体命名习惯一致。建议顺手把解析器的 `replace('_tr', '')` 改成只剥尾缀 `/_tr$/`，避免名字中段含 `_tr` 的字体被误剥。
- **设备端字库的归属问题**：Lopaka 只生成 `setFont` 引用、**不内嵌字体数组**，用户须自行把 `.c` 放进 Arduino/ESP-IDF 工程。中文字体全量包解析后二进制约 200 KB 起，内嵌进生成代码不现实（保持引用式），但代码设置里的字体下载（`FuiCodeSettings.downloadFont`，现仅区分 `.bdf/.h` 扩展名）应扩展为能下载 `.c`，等价于预览工具的「↗ .c 文件」链接。
- **一个现存隐患（目录化时必须处理）**：`getFont(name)` 在找不到已加载字体时静默回退到缓存中第一个字体（`draw/fonts/index.ts:31-37`）；`layersManager.loadFontsForLayers` 只从平台字体表 + `customFonts` 中按名字加载（`layers-manager.ts:672-686`）。若引用了未注册的动态/远程字体，项目重开会悄无声息换错字体。构建期目录（平台字体表静态包含）天然避开此坑；运行时目录则必须保证能凭字体名重建注册条目。

---

## 4. 推荐路线（按代价递增）

### Tier 0 — 先在子页验证（约半天）

给 `font-preview.html` 加 `.c` 分支：新解析器产出 `FontPack` → 复用现有渲染与 Export BDF。产物可把上游 `.c` 精确转成主编辑器能吃的 BDF。

> 注意：不能直接搬上游同名的 BDF 文件——那是全量基础字库，会和设备端的子集变体（如只含 314 个汉字的 `chinese1`）对不上，预览会出现真机没有的字。必须从精确变体的 `.c` 解码转换。

### Tier 1 — 主编辑器 MVP（约 2–3 天）

新增 `FontFormat.FORMAT_U8G2C` + `U8G2CFont`（可继承 `BDFFont` 只重写 `loadFont` 的解析步骤，并给 `BDFFont` 构造器加可选 format 参数）、`loadFont` 工厂加分支、解注 `SelectFont` 上传（u8g2 平台 `accept` 改 `.bdf,.c`）、修符号映射与双模板、加缺字警告。

需先向用户讲清的限制：本地上传的 `File` 目前没有持久层，项目重开会丢（`loadAssetsFonts` 是 TODO，`session.ts:467-469`），补 IndexedDB 持久化约再加 1–2 天；或者走 Tier 0 转 BDF 的构建期路线绕开持久化问题。

### Tier 2 — 目录化（可选，2–4 天）

给 u8g2 平台挂静态目录（先 60 个中文字体：名称、符号、高度、字形数），`.c` 文件走 CDN 懒加载或只打包小子集（`chinese1/2/3` 文本 16–58 KB 量级可打包，27 个 gb2312 变体合计约 8–10 MB 不可打包）；选择器加搜索框（现在是纯列表，`SelectFont.vue:240-250`）。2015 全量目录 + 筛选器 + 字符索引要 1–2 周，不建议一步到位。

### 两条路线的取舍

| 路线 | 运行时是否需要 `.c` 解码器进应用包 | 离线可用 | 持久化 |
|---|---|---|---|
| 构建期 BDF（Tier 0 产物入 `fonts/bdf/`） | 否（只在离线转换时用） | ✅ | ✅ 字体表静态常驻 |
| 运行时 `.c`（Tier 1） | 是 | 本地文件可以，远程目录不行 | ❌ 需自建（IndexedDB 等） |

给固定子集做 fork 时，**构建期 BDF 路线通常更划算**；想要"用户随时上传 `.c`"的产品能力才需要 Tier 1。

---

## 5. 风险与规范

- **许可**：`u8g2-font-preview` 仓库没有 LICENSE 文件，把它的解码代码逐字抄进 Apache-2.0 的 Lopaka 需要先确认权利；更稳妥的做法是按已分析清楚的 U8g2 字体格式重新实现（工作量相当）。上游各个字体的许可逐个不同，运行时从 CDN 拉取可规避再分发问题，但代价是破坏 Lopaka 的离线自托管模式。
- **规范（Lopaka `AGENTS.md`）**：新功能先在 `specs/` 下写 Gherkin（可新建 `specs/platforms/u8g2-chinese-font.feature` 或扩展现有字体相关 spec）；只测逻辑不测画面——解析器用小型 `.c` fixture 做单测（正如预览工具那样，须含 8 位段与 Unicode 段两段用例）、代码生成用快照断言精确符号、解析器往返用例；不经允许不提交。
- **性能**：全量 gb2312 的 `.c` 文本约 600 KB、7539 个字形，浏览器内解析在数百毫秒量级，且选字体时已有锁定屏流程（`Inspector.vue` 的 `session.lock()`），可接受；`loadFont` 按名缓存保证只解析一次。

---

## 6. 建议的下一步

先做 **Tier 0**（成本最低，立刻能验证 `.c`→BDF→主编辑器预览的完整链路），验证通过后再决定 Tier 1 走"运行时 `.c` 上传"还是"构建期 BDF 目录"。若按此推进，实施顺序为：

1. 写 spec（`specs/platforms/u8g2-chinese-font.feature`）：用户可加载 `.c` 中文字体作为 u8g2 文本字体、缺字时给出提示、生成代码引用精确符号。
2. 实现 `u8g2c-parser.ts`（纯逻辑）+ 单测 fixture。
3. `U8G2CFont` 接入 `FontFormat`/`loadFont` 工厂，子页与主编辑器各验一遍。
4. 修生成器符号映射（`u8g2.ts` + 两模板）与解析器尾缀剥离，补快照与往返测试。
5. 缺字警告（`Font.hasGlyph/getMissing` + Inspector 提示）。
6. 视需要补持久化（IndexedDB）或构建期转 BDF 的脚本/流程说明。
