# Lopaka 移植 U8g2 `.c` 字体功能 Todolist

> 依据：`lopaka与font结合的总结.md`（Tier 0 + Tier 1 MVP）
> 范围：`.c` 字库解析进入 Lopaka 预览与 u8g2 代码生成；本地上传字体仅本会话有效（持久化不在本轮，见末尾「明确不做」）
> 约束（Lopaka `AGENTS.md`）：先写 Gherkin spec；只测逻辑、不测视觉/DOM；不提交、不推送

## Todolist

- [x] 1. 写 Gherkin spec：`specs/platforms/u8g2-chinese-font.feature`（加载 `.c` 中文字体、精确符号生成、缺字提示、往返导入）
- [x] 2. 实现纯逻辑解析器 `src/draw/fonts/u8g2c-parser.ts`
  - [x] `parseCFontBytes`：定位数组初始化、解 C 字符串转义（`\xNN`、`\NNN`、命名转义）
  - [x] 23 字节头部解析 + 符号提取（`const uint8_t <名>` / `U8G2_FONT_SECTION("<名>")`）
  - [x] 8 位段与 Unicode 目录段遍历（16 位码位、`jumpSize` 跳跃、目录累计偏移）
  - [x] LSB 位流 RLE 解码单字形 → `FontPack`（映射 `bounds/deviceSize/bytes/meta`）
- [x] 3. 解析器逻辑单测 `src/draw/fonts/u8g2c-parser.test.ts`（fixture `.c`：Latin 段 + Unicode 段（含汉字码位）；断言码位集、`symbol`、字形宽高/`fontAscent`）
- [x] 4. 字体类接入
  - [x] `FontFormat.FORMAT_U8G2C = 4`；`Font` 基类加 `symbol` 与 `missingCodePoints()`（默认 `null` = 不支持诊断）
  - [x] `BDFFont` 实现 `missingCodePoints()`（`codePointAt` 迭代）；构造器支持 format 参数
  - [x] 新增 `U8G2CFont extends BDFFont`（重写 `loadFont` 解析步骤，记录 `symbol`）
  - [x] `draw/fonts/index.ts` 工厂加分支；加 `invalidateFont(name)` 供同名替换/删除时清缓存
- [x] 5. 代码生成符号精确化
  - [x] `U8g2Platform.generateSourceCode`：`props.fontName = layer.font.symbol ?? u8g2_font_<title>_tr`
  - [x] `default.pug` / `c_esp_idf.pug`：改用 `layer.fontName` 输出与变化检测
  - [x] `u8g2.parser.ts`：`replace('_tr','')` 改为仅剥尾缀 `/_tr$/`
  - [x] 单测：含中文文本 + `.c` 符号的快照/断言、生成→解析往返保持字体
- [x] 6. 本地 `.c` 上传接线（主编辑器）
  - [x] `session.addCustomFont` 支持本地 `File`（`.c`→`FORMAT_U8G2C`、`.bdf`→`FORMAT_BDF`；沿用云端 asset 形态）；同名替换时失效字体缓存
  - [x] `SelectFont.vue`：u8g2 的 `accept` 加 `.c`、解注导入入口与自定义字体列表、列表改用合并后的 `fontsList`、实现 `uploadFont`（注册→校验加载→选中，失败清条目并提示）
  - [x] `FuiCodeSettings.vue`：可下载字体包含 `FORMAT_U8G2C`，下载扩展名 `.c`
- [x] 7. 缺字警告（Inspector）
  - [x] `TextLayer` 选中时计算 `font.missingCodePoints(text)`，在文本输入下显示缺失字符与 `U+XXXX`
- [x] 8. 字体预览子页（Tier 0）
  - [x] `FontPreview.vue`：`.c` 文件分支新 `U8G2CFont`；`FontRender.vue` 样本文字改为含中文的可输入文本（默认串含汉字）
- [x] 9. 验证：`pnpm test -- src/draw/fonts/u8g2c-parser.test.ts src/platforms/u8g2.test.ts`（逻辑测试）+ `pnpm build` 类型/构建检查；更新本 Todolist 勾选状态
  - 注：实现过程中不提交、不推送（等用户确认后再说）

## 明确不做（本轮范围外）

- IndexedDB 持久化上传字体（本轮仅会话内有效，刷新需重新上传）
- 2015 字体远程目录 / CDN 懒加载 / 按字符搜索索引
- 内嵌字体数组进生成代码（仍为 `setFont` 引用式，`.c` 由用户自行放入固件工程，工具提供下载）
- TTF 子集生成 `.c` 的管线（预览工具本身也不具备此能力）

## 执行记录

- 第 1–3 项完成：spec `specs/platforms/u8g2-chinese-font.feature`；解析器 `src/draw/fonts/u8g2c-parser.ts`（重新实现，未逐字复制预览工具代码）；fixture `__fixtures__/u8g2_font_boutique_bitmap_7x7_t_chinese1.c`；单测 8 例（含 `U8G2CFont` 加载与缺字）。
- 第 4 项完成：`FORMAT_U8G2C`、`Font.symbol/missingCodePoints()`、`BDFFont` 构造器 format 参数与缺字实现、`U8G2CFont`、`loadFont` 工厂分支、`invalidateFont()`（含 test-polyfills mock 补齐）。
- 第 5 项完成：`u8g2.ts` 符号优先级（字库符号 > 注册表 `symbol` > 旧 `_tr` 规则，旧规则用 `title || name` 兜底）；两模板改用 `layer.fontName`；解析器仅剥尾缀 `_tr`。`u8g2.test.ts` 新增 4 例：双模板精确符号、生成→导入往返、缺字。既有 3 个快照未变更。
- 第 6 项完成：`session.addCustomFont` 支持本地 `File` 与 `.c`（注册名剥 `u8g2_font_` 前缀、同名替换失效缓存并返回条目）；`SelectFont` 解注上传入口（u8g2 `accept=.bdf,.c`）、实现 `uploadFont`（注册→校验加载→选中，失败移除并提示）、删除时失效缓存；`FuiCodeSettings` 下载过滤含 `FORMAT_U8G2C`。注：本地字体仍为会话内有效（无持久化，见「明确不做」）。
- 第 7 项完成：Inspector 文本项下显示 `Missing glyphs: U+XXXX, …`（`layer.font.missingCodePoints(text)`，`codePointAt` 迭代）。
- 第 8 项完成：`font-preview` 子页支持 `.c`（`U8G2CFont`），样本文字追加「你好中文预览」，既有 Export BDF 对 `.c` 字库同样生效（FontPack 同构）。
- 第 9 项验证完成（2026-12-28）：`vitest run` 全量 67 文件 / 625 测试全部通过；改动文件无新增 `tsc` 错误（仓库存量错误与本次无关）；`vite build` 在 `--max-old-space-size=4096` 下成功（默认 2 GB 堆会 OOM，属环境限制；`dist/` 已清理）。
- 未提交、未推送（等用户确认）。
