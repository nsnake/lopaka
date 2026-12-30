# U8g2 字体浏览器集成 Todolist

> 依据：`doc/需求/20261230.md` + 方案讨论结论（2026-12-30 拍板）
> 拍板项：1=History SPA 路由；2=目录可缓存、手动刷新；3=做到 Tier 2（与源项目齐平）
> 约束（`AGENTS.md`）：先写 Gherkin spec；只测逻辑、不测视觉/DOM；不提交、不推送

## Todolist

- [x] 1. Gherkin spec：`specs/font-browser/font-browser.feature`（导航、目录、缓存刷新、筛选、按字符搜、预览、字形浏览器、本地文件、带入编辑器、多语言、深链兼容）
- [x] 2. 纯逻辑模块 `src/font-browser/catalog.ts`
  - [x] 字体名拆解（family/mode/charset，模式码 t/h/m/8，长后缀 t+gb2312/all）
  - [x] charsetKey（含新增 `zh` 中文类：chinese、gb2312*、gb16st/gb24st）
  - [x] Wiki 清单 Markdown 解析（名称去重、wiki 链接、分组 slug）
  - [x] 三态筛选循环、按名称/高度/模式/字符集/码位覆盖过滤
  - [x] 码位区间工具（ranges 构建、二分查找、全含判断）
  - [x] Unicode 区块分组（双语标签）与预览缺字统计（按字符出现次数计渲染数、缺失码位去重）
  - [x] 逻辑测试 `catalog.test.ts`（21 例）
- [x] 3. 数据层 `src/font-browser/data.ts`
  - [x] 清单运行时拉取（Wiki 双 URL 回退）；localStorage 缓存（版本+抓取时间戳），手动刷新强制失效重拉
  - [x] 高度静态表 `public/u8g2-fonts/heights.json` 与字形索引 `public/u8g2-fonts/glyph-index.json` 懒加载；手动刷新时 `no-cache` 重拉
  - [x] 生成脚本 `tools/font-catalog/generate-catalog.js`（`pnpm font-catalog`）已实际生成 2019 个字体并与源项目参考索引对账
- [x] 4. History SPA 路由与应用外壳
  - [x] `src/router.ts`：`/` 编辑器、`/fonts` 目录、`/fonts/:symbol` 预览、`/fonts/local` 本地预览、`/font-preview.html` 重定向
  - [x] 顶层 `App.vue` 改为外壳（顶导航 + RouterView），现编辑器迁至 `EditorPage.vue`（懒加载，字体页不加载 session；构建产物已确认独立 chunk）
  - [x] `AppTopNav.vue` 顶部跳转导航（含 LanguageSelect，FuiEditor 内重复项已移除）
  - [x] Dockerfile 增加 nginx `try_files` 回退配置（新增 `nginx.conf`）
  - [x] dev 代理收窄为字体文件正则，避免 `/fonts` 路由被字体服务代理拦截
- [x] 5. 目录页 `FontCatalogPage.vue`（筛选状态与 URL query 同步、长列表增量展示、手动刷新按钮 + 缓存时间提示）
- [x] 6. 预览页 `FontPreviewPage.vue`（文本/画布/缩放、URL query 同步、离屏渲染、缺字报告、复制符号、Wiki/.c 链接、本地 .c/.bdf 加载、导出 BDF/GFX、字形浏览器点击插入、渲染请求序号防竞态）
- [x] 7. 编辑器带入：`/?font=<symbol>&text=...` 深链（U8g2 平台注册字体 + 文本图层），query 用后清除
- [x] 8. i18n：`nav` + `fontBrowser` 命名空间 en/zh 双包补齐（parity 测试通过）
- [x] 9. 旧独立字体预览页下线（移除 `font-preview.html` 多入口与 `src/font-preview/`，保留路由重定向）
- [x] 10. 验证：逻辑测试全绿（73 文件/681 例）+ `vite build` 成功；`vite preview` 实测 `/`、`/fonts`、`/fonts/<symbol>`、`/fonts/local`、`/font-preview.html` 与两份静态数据均 200

## 明确不做

- 浏览器内全量后台索引 2015 个字体（改用静态索引文件）
- 把字体文件本身打包进仓库（仍经 CDN/字体服务按需加载）
- DOM/视觉渲染测试（遵仓库约定只测逻辑）

## 执行记录

- 第 1 项完成：spec `specs/font-browser/font-browser.feature`（14 个场景，覆盖拍板项）。
- 第 2–3 项完成（2026-12-30）：`catalog.ts`/`data.ts`/`editorFont.ts` 及 31 例逻辑测试；生成脚本实跑两轮，2019 个字体全部索引成功（首轮 59 个大字体被 jsDelivr 403，加 raw 源回退后补齐）。与源项目参考 `glyph-index.json` 对账：2015 个共同字体中仅 7 个 `t_all`/`tiny5` 的 ranges 不同——源项目其生成脚本用顺序走法会在 jumpSize==0 处提前截断，我方目录走法与 Lopaka 运行时解码器（及独立复核的顺序全程走法）一致，计数更高。
- 第 4–10 项完成（2026-12-30）：History SPA 外壳 + 顶部导航 + 目录/预览两页 + 编辑器带入 + i18n + nginx 回退 + 旧入口下线；全量测试 73 文件/681 例通过，`vite build` 成功（`EditorPage`/`session` 与字体页已分 chunk，数据文件仅在字体页懒加载），`vite preview` 深层路由实测均 200。`dist/` 已清理。
- 未提交、未推送（等用户确认）。
- 后续变更（2026-12-30）：字体目录改由生成器产出静态 `public/u8g2-fonts/catalog.json` 并在服务端分发（方案 A）；客户端不再运行时拉取 Wiki 清单、不再写 `localStorage`，手动刷新改为回源校验静态文件。同期 dev 服务器 HTTPS 改为环境变量开关（默认 HTTP，`HTTPS=true` 开启）。详见 `doc/变更/2026-12-30-字体目录服务端静态缓存.md` 与 `doc/变更/2026-12-30-dev服务器HTTPS环境变量开关.md`，已随代码一并提交。
