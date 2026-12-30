# Lopaka 字体服务（按需缓存代理）Todolist

> 依据：与用户确认的方案——字体请求经自建服务地址暴露（不直连 CDN），未命中时服务从 CDN 拉取并落盘缓存；只有被用到的字体才保留，可查列表、可删除淘汰。
> 取代 `lopaka移植u8g2字体Todolist.md` 中「明确不做」里的远程目录项（Tier 2 改为经字体服务提供）。
> 约束（Lopaka `AGENTS.md`）：先写/更新 Gherkin spec；只测逻辑；不提交、不推送。

## Todolist

- [x] 1. 更新 spec：扩展 `specs/platforms/u8g2-chinese-font.feature`（目录经服务地址提供、缓存未命中回源、删除保留字体）
- [x] 2. 实现字体服务 `tools/font-service/server.js`（Node 内置模块，零依赖）
  - [x] `GET /fonts/<u8g2_font_符号>.c`：命中本地缓存直接返回；未命中从上游拉取、校验、原子落盘后返回（`X-Font-Cache: HIT|MISS`）
  - [x] 名称严格校验（`^u8g2_font_[A-Za-z0-9_]+$`，拒绝路径穿越），上游地址写死（杜绝 SSRF）
  - [x] 并发去重（同一字体只回源一次）、上游 404 短时负缓存、超时与大小上限
  - [x] `GET /fonts/index.json`：列出已保留字体（名称/大小/缓存时间/最近访问）
  - [x] `DELETE /fonts/<符号>.c`、`POST /fonts/warm`：需 `FONT_SERVICE_TOKEN`（未配置时仅本机使用模式）
  - [x] CORS 头与 `Cache-Control`；环境变量：`PORT/HOST/FONT_CACHE_DIR/U8G2_FONT_UPSTREAM/FONT_SERVICE_TOKEN`
- [x] 3. 服务逻辑单测 `tools/font-service/server.test.ts`（注入假上游 fetch + 本机 HTTP 真请求）：未命中回源并落盘、二次命中不重复回源、非法名称拒绝、404 负缓存、index 列表、DELETE 鉴权与删除后重拉
- [x] 4. 客户端配置与目录
  - [x] 运行时配置：`public/config.js`（`window.LOPAKA_CONFIG.u8g2FontBase`）+ `index.html` 引入；类型声明补到 `typings.d.ts`
  - [x] `fontTypes.ts`：字体 base 解析（运行时配置 > `VITE_U8G2_FONT_BASE` > 默认 CDN）；生成 60 个中文/GB 字体目录条目（`name` 去前缀、`symbol` 为完整符号、`file=<base>/<符号>.c`、`FORMAT_U8G2C`）
  - [x] `U8g2Platform.fonts` 追加目录条目（内置 BDF 在前，默认字体不变）
  - [x] `vite.config.mts` 开发代理：`/fonts` → 字体服务（`U8G2_FONT_SERVICE_URL`，默认 `http://127.0.0.1:8787`）
  - [x] `FuiCodeSettings` 字体来源列表纳入目录条目（下载字体按 `.c`）
  - [x] 目录单测：60 条、名称/符号唯一、`file` 拼接正确、含代表字体
- [x] 5. 文档与打包
  - [x] README「U8g2 .c fonts」一节补充字体服务启动、配置方式（同源代理/绝对地址）、保留与淘汰管理、安全提示
  - [x] `package.json` 加 `font-service` script；根 `.gitignore` 忽略服务缓存目录
  - [x] 运行相关测试 + 全量测试 + 构建验证；回填本 Todolist；重新打包源码包（排除 `node_modules` 与服务缓存）

## 执行记录

- 第 1 项完成：`specs/platforms/u8g2-chinese-font.feature` 新增目录经服务提供、回源保留、删除淘汰 3 个场景。
- 第 2 项完成：`tools/font-service/server.js`（零依赖 Node 服务）——命中直发/未命中回源原子落盘、名称白名单校验（上游写死）、并发去重、404 负缓存、超时与大小上限、CORS、`GET /fonts/index.json`、`DELETE`/`POST /fonts/warm`（`FONT_SERVICE_TOKEN` 鉴权）。冒烟中发现并修复 `FONT_CACHE_DIR` 环境变量未生效的 bug。
- 第 3 项完成：`tools/font-service/server.test.ts` 6 例（假上游 + 本机 HTTP 真请求）：MISS→落盘→HIT 不重复回源、非法名称 400、404 负缓存、index 列表、DELETE 鉴权与删后重拉、warm 鉴权与结果。真实上游冒烟：小字体首拉 MISS、再拉 HIT、index 与 400 均正常。
- 第 4 项完成：运行时配置 `public/config.js` + `index.html` 引入 + `window.LOPAKA_CONFIG` 类型；`fontTypes.ts` 三级 base 解析（运行时配置 > `VITE_U8G2_FONT_BASE` > CDN 默认）与 60 个中文字体目录条目；`U8g2Platform.fonts` 追加目录（BDF 在前）；Vite 开发代理 `/fonts` → 服务（`U8G2_FONT_SERVICE_URL`）；`FuiCodeSettings` 下载来源含目录条目。目录单测 5 例（含未加载符号时靠目录 `symbol` 生成精确代码）。
- 第 5 项完成：README 新增「Font service」小节；`package.json` 加 `font-service` script；`.gitignore` 忽略服务缓存。全量测试 69 文件 / 636 用例通过；`vite build`（4 GB 堆）成功且 `dist/config.js` 就位；源码包已重新打包（排除 `node_modules` 与服务缓存）。
- 未提交、未推送。
