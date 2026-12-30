# Lopaka 项目分析总结

> 分析对象：<https://github.com/sbrin/lopaka>
> 本地克隆版本：`ccd7e9217420ad3651f4d93fcd3de9d26eb1fd80`（2026-10-19，`Merge pull request #283`），克隆目录 `/opt/code/tmp/lopaka/`
> 许可证：Apache-2.0（`LICENSE`）｜技术栈：Vue 3 + TypeScript + Vite + Tailwind/daisyUI，pnpm 10.30.3（`package.json`）
> 官方在线版为作者自维护的 fork：<https://lopaka.app>

## 结论速览

| 问题 | 结论 |
|---|---|
| 它是什么 | 面向嵌入式小屏幕的**网页像素画布编辑器 + C/C++ 代码生成器**：在浏览器里像画像素画一样拖图层，实时生成 u8g2 / TFT_eSPI / AdafruitGFX / LVGL / Flipper Zero 等库的一段绘图代码，粘贴到 Arduino / ESP32 / STM32 工程使用 |
| 能做什么 | 像素级绘制、图层管理、导入图片转位图、42 种预置屏幕尺寸（+自定义）、多平台代码生成、代码反向导入、Flipper Zero 真机实时预览 |
| 不能做什么 | 不是 GUI 框架/运行时；不编译、不烧录（U8g2/TFT_eSPI 等）；不能生成任意业务逻辑、动画、事件处理；切换平台时不支持的图层会被**静默丢弃**；ESP-IDF 的 u8g2 模板 `sendBuffer` 位置有误（见 2.5.4） |
| 中文支持 | **开箱即用：不支持中文显示**。① 界面全英文、无 i18n；② 内置 41 个 BDF + 52 个 GFX + 7 个 TTF 字体经实测 **CJK 字形数均为 0**；③ 编辑器预览对缺失字形静默跳过（不显示、连宽度都不算）；④ 生成代码选 `drawUTF8` 把 UTF-8 字符串原样塞给设备端字体——设备端若无对应 `u8g2_font_*_tr` 中文字库，编译不过或显示空白。静态中文可用「图片位图」绕行，动态中文必须 fork 并补字库管线（见第 3 章） |
| 程序中文（变量名/注释） | 注释可保留中文（UTF-8）；**标识符不支持中文**：`toCppVariableName` 把所有非 `[a-z0-9]` 字符替换成 `_`，如「温度显示」→`____`，且易冲突 |
| 扩展性 | **平台扩展很好**（继承 `Platform` + 写一个 Pug 模板 + 注册一行）；图层/工具扩展中等（需同步改多处注册表与每个平台模板）；字体可构建期「放文件即注册」（Vite glob），但**运行时上传字体 UI 已被注释掉、`uploadFont` 是空桩**；无第三方插件机制、无 i18n 框架，本地化需改造全部 Vue 文件 |

---

## 1. 它能做什么、不能做什么

### 1.1 定位

Lopaka（README 原话：*"open-source graphics editor … for creating graphics for TFT_eSPI, U8g2, AdafruitGFX and Flipper Zero … Draw any graphics and use generated code in your Arduino, ESP32 or STM32 project"*）本质是一个**所见即所得的屏幕画面设计器**：它设计的是「一帧静态画面怎么画」，产出的是「在目标单片机上重现这一帧的一串 API 调用」，而不是一个可交互的界面框架。

### 1.2 能做的事

**画布与编辑**

- 像素级（pixel-perfect）编辑：画布以设备真实像素为单位在离屏 Canvas 上绘制，再按缩放比（默认 400%，`SCALE_LIST`）以最近邻风格放大显示，带标尺、智能对齐参考线、网格参考（`src/draw/virtual-screen.ts`、`src/draw/plugins/`）。
- 42 种预置屏幕尺寸（`src/core/displays.ts`：从 32×8 到 480×320，含 128×64、128×128 等常见 OLED/TFT 尺寸），也支持自定义宽高（`FuiDisplayCustomDialog.vue`）。
- 图层系统：图层列表、排序（决定绘制先后）、分组、锁定（lock）、隐藏（hidden）、覆盖层（overlay，半透明预览、不生成代码）、反色/XOR（inverted）、克隆、复制粘贴（含项目剪贴板）、撤销/重做（`src/core/layers-manager.ts`、`src/core/history.ts`）。
- 工具（`src/editor/tools/`，按平台过滤，见 2.2）：画刷（Paint）、矩形/圆角矩形、圆、椭圆、直线、三角形、多边形、文本、文本域、图片、图标；LVGL 平台另有 Button / Panel / Switch / Slider / Checkbox。
- 属性面板（Inspector）：坐标 x/y、宽高、半径、填充、颜色、字体、文本内容等均可数值输入；每个属性还可「变量化」——在 Inspector 开关后，生成代码中该值会被替换为一个 C 变量并在代码头部声明（`processVarDeclarations`，`src/platforms/platform.ts:170-189`），这是它与外部程序对接的主要方式。

**图片与图标**

- 导入图片（PNG/JPG/GIF 等，`accept="image/*,.gif"`）经向导裁剪/缩放/阈值处理后变为单色位图图层，导出为 XBM 字节数组（见 2.6）；也支持直接粘贴/导入 `.c/.cpp/.ino/.xbm` 位图数组（`ImportFile.vue`）。
- 内置图标包：Flipper Zero 图标（`src/assets/img/flipper/`，数百个 PNG）与 Gaai 图标包（`src/assets/img/gaai/`），构建期由自定义 Vite 插件 `icons-pack` 打包成 base64 数组。

**代码生成（亮点，多平台）**

`src/core/platforms.ts` 注册了 13 个平台。其中 2 个是隐藏平台（Inkplate、Uint32 Bitmap），1 个是无代码生成的 Free Drawing，实际可产出代码的平台如下：

| 平台 id | 目标库/设备 | 字体 | 代码模板 |
|---|---|---|---|
| `u8g2` | U8g2（OLED 单色） | 41 个 BDF | Arduino C++、ESP-IDF C 两套 |
| `tft-espi` | TFT_eSPI / M5 / LovyanGFX | Adafruit 5x7 + 52 GFX | 1 套 |
| `adafruit_gfx` | Adafruit GFX（彩色） | 同上 | 1 套 |
| `adafruit_gfx_mono` | Adafruit GFX 单色 | 同上（复用 mono 模板） | 1 套 |
| `arduino_gfx` | Arduino_GFX | 同上 | 1 套 |
| `lvgl` | LVGL 9（仅 Montserrat 字体，`hasFonts:false` 走对象式 API） | TTF | 1 套 + 图片模板 |
| `flipper` | Flipper Zero/One（原生字体 FontPrimary 等） | 设备原生 | 1 套 |
| `esphome` | ESPHome 显示 | TTF | 1 套 |
| `micropython` | MicroPython（SSD1306 等） | Petme8x8 | 1 套（Python 代码） |
| `gxepd2` | GxEPD2 电子纸 | 复用 Adafruit mono 模板 | 1 套 |
| `inkplate`（隐藏） | Inkplate 电子纸 | 复用 Adafruit mono 模板 | 1 套 |

生成选项可在 UI 中开关（`FuiCodeSettings.vue`，存 localStorage）：是否包一层 `void draw()` 函数、是否 PROGMEM、是否包含图片数组声明、是否声明变量、是否输出图层名注释、是否清屏。

**反向导入**

生成代码面板是只读的（Ace 编辑器），但**把一段已有的目标库代码粘贴回页面会自动解析成图层**（`FuiCode.vue` 的 paste 处理 → `session.importCode` → 各平台 `parsers/*.parser.ts`），官方称「edit generated code then paste back」。解析不出的调用会产生 warnings（如找不到字体时回退默认字体）。

**真机预览（仅 Flipper）**

通过 WebSerial + 预置的 `flipper-js` RPC 库连接 Flipper Zero，把当前帧转成 XBM 发到设备做虚拟显示预览（`src/flipper-rpc.ts`）。需要 Chrome 系浏览器支持 Web Serial。

**其他**

- 本地存储：各平台图层、尺寸、缩放、代码设置存浏览器 localStorage，可离线（自托管版）使用；云端工程（Supabase）在 README 所述的 lopaka.app fork 中，本仓库的 `App.vue` 为 sandbox 单机模式。
- WebMCP（新特性）：基于浏览器 WebMCP，让兼容的 AI 助手用自然语言查看/创建/编辑图层（`src/core/webmcp/` 一整套工具与 `src/core/editor-actions.ts`），是编辑器自动化的一种扩展面。

### 1.3 不能做的事 / 明确限制

1. **不是框架、没有运行时**：产出永远是一段同步执行的「画一帧」代码。没有控件状态机、事件回调、页面导航、动画/定时刷新逻辑。LVGL 平台也只是生成静态的一组 `lv_obj_create` + 样式设置，不生成事件代码。
2. **不编译、不烧录、不能验证目标代码**：除 Flipper 预览外，它不调用 Arduino CLI、不生成完整可编译工程（`#include`、setup()/loop()、设备初始化代码要用户自己写；生成代码假设全局已存在 `u8g2` / `tft` 等对象）。代码若引用了不存在的字体符号（如自定义 BDF 名对应的 `u8g2_font_*`），会在用户工程里编译失败，它不负责这一步。
3. **只覆盖每种库的子集 API**：每个平台的 Pug 模板只处理有限的图层类型（u8g2 模板 9 个 `when` 分支，见 2.5.2）。U8g2 的旋转文本、渐变、`drawUTF8` 的具体字库、R 方式的帧缓冲部分刷新等能力它都不涉及。
4. **切换平台会静默丢图层**：模板落到 `default` 分支时只输出一行 `// Unknown layer type xxx` 注释（各模板一致）。在 LVGL 画的 Button 切到 U8g2，代码里就剩注释，界面不报警。这是最容易踩的坑。
5. **填充语义在个别平台不一致**：如 u8g2 模板中三角形恒输出 `drawTriangle`（描边），多边形恒输出「用直线段围成」的描边辅助函数——预览里填了实心，生成到 u8g2 却是空心的（见 2.5.2 表）。
6. **文本能力弱**：单行文本图层不换行、无对齐（左基线排版）、无字距/行距控制（文本域仅部分平台支持且很简化）；字体大小在 u8g2 上不可调（`hasCustomFontSize=false`，靠选字库定字号）。
7. **假定平台特性二值化**：颜色模式由平台特征位决定（彩色 RGB565 / 索引色 / 单色 0-1 / XOR）。u8g2 只有黑、白、XOR 三种绘制色，没有灰度抗锯齿。
8. **部署与浏览器约束**：Editor 假定桌面浏览器鼠标/触摸；`OffscreenCanvas` 在 Safari 等老版本上支持有限；WebSerial 仅 Chromium。本地开发强制 HTTPS（`vite.config.mts`，端口 3000）。

---

## 2. 它是怎么实现的，特别是 u8g2 的画面

### 2.1 总体架构与数据流

```
用户操作（鼠标/触摸/键盘）
  └─> Editor（src/editor/editor.ts）── 插件链逐个消费事件（captured 则停）
        ├─ 工具（tools/*）创建图层
        └─ 插件（plugins/*：Move/Resize/Select/Paint/History/Copy/Group/Zoom/ImageDrop…）
  └─> Session（src/core/session.ts，Vue reactive 单例，全局状态中枢）
        ├─ LayersManager：图层列表、排序、命中测试、序列化
        ├─ VirtualScreen：合成渲染到画布
        ├─ 平台（platforms/*）：决定能力位、字体表、代码模板
        └─ History：撤销/重做栈（与图层变更事件联动）
```

**渲染管线（预览画面怎么来的）**——与设备无关，在浏览器内完成：

1. 每个图层对象自带一块与屏幕同尺寸（或自身尺寸）的 `OffscreenCanvas` 缓冲区（`AbstractLayer.buffer`）。
2. 图层调用其 `renderer.drawXxx()`（`src/draw/renderers/`：默认 `PixelatedDrawingRenderer`，LVGL 用 `SmoothDrawingRenderer`）→ `DrawContext`（`src/draw/draw-context.ts`）在自己的缓冲区上逐像素绘制。像素化算法被刻意写成与单片机库一致：直线用 Bresenham 并归一化方向以保证对称性（注释明言 *"to match hardware Bresenham behavior"*），填充三角形用扫描线 + `Math.trunc` 模拟 C 整数除法，圆/椭圆/圆角矩形用开方逐点算轮廓。
3. `VirtualScreen.redraw()` 按图层顺序把各缓冲区 `drawImage` 合成到屏幕尺寸的离屏画布（inverted 图层用 `globalCompositeOperation='xor'` 实现异或，hidden 跳过、overlay 以 0.3 透明度另绘一层），再 `putImageData` 到可见 HTML Canvas，并用 CSS 按缩放倍数拉伸显示（`src/draw/virtual-screen.ts:170-209`）。
4. 叠加层（Ruler/SmartRuler/Highlight/ResizeIcons 等 `DrawPlugin`）画在单独的覆盖 Canvas 上，不污染画面数据，所以 Flint 的标尺、选框不会被 `grab()`/导出误抓。
5. 图层状态变化（拖拽、面板改属性）触发 `redraw()`；同时代码面板通过 `selectionUpdates/immidiateUpdates` 计数器刷新重新生成代码。

**一句话**：预览画面 = 浏览器里用 JS 复刻了一遍目标库的像素算法；导出的代码 = 把同一批图层参数翻译成目标库的原生调用。两条路同源（同一份图层状态），所以「所见即所得」成立的前提就是这两套算法一致——这也是它大量单测用快照锁定生成代码的原因（`src/platforms/__snapshots__/`）。

### 2.2 图层模型（一切皆图层）

- 基类 `AbstractLayer`（`src/core/layers/abstract.layer.ts`）：每个图层有 uid、name、index、color、inverted/overlay/locked/hidden、variables（属性是否变量化）、`modifiers`（属性描述表：get/set、类型、是否可变变量）、`editPoints`（缩放手柄）、OffscreenCanvas 缓冲与 renderer。
- 具体图层（`src/core/layers/*.layer.ts`）：`rect`（含 box/frame 别名）、`circle`/`disc`、`ellipse`、`line`、`triangle`、`polygon`、`string`（TextLayer）、`textarea`、`paint`（手绘位图）、`icon`、以及 LVGL 控件 `button/panel/switch/slider/checkbox`。类型全集在 `src/typings.d.ts` 的 `ELayerType`。
- **装饰器序列化**：`@mapping('别名', 类型)`（`src/core/decorators/mapping.ts`）把字段映射成短 JSON（`p`=position、`d`=text、`f`=font、`t`=type 等），存 localStorage / 云端就是这份短状态数组。平台无关的图层定义 + 平台相关的 `modifiers` 裁剪（构造函数里按 `features` 删除不支持的属性，如 u8g2 删除 color 的大部分语义、删除 fontSize）使「同一图层类服务多平台」。
- 工具与平台的匹配用 `AbstractTool.isSupported(platform)` 硬编码过滤（`src/editor/editor.ts:83` 的 `getSupportedTools`）。有趣的例子：`CircleTool` 对 u8g2 返回 false，取而代之的是 `EllipseTool` 只对 u8g2 等平台开放——所以在 u8g2 上画圆要用椭圆工具拉等宽高（快照里 rx=ry=7 的 ellipse 正是如此），但模板明明支持 `drawCircle`、解析器也能导入圆，只是 UI 没放工具。

### 2.3 编辑器机制

- `Editor.plugins` 是一条责任链，按固定顺序构造（Paint → Add → Resize → Select → Clone → Move → Copy → History → Delete → ImageDrop → Group → Zoom，见 `editor.ts:setContainer`）。事件（mousedown/mousemove/dblclick/键盘/拖放）依次问每个插件，`captured` 即止。缩放/平移以 ZoomPlugin 为单一数据源，其他组件通过它取视口坐标（`getViewportCenterInCanvas`）。
- 工具（Tool）只负责「造出什么图层」，插件负责「如何操作」，图层本身负责「如何画自己、如何编辑自己的手柄」——三层分工意味着新工具的成本主要落在第 4 章所述的那张清单上。

### 2.4 平台与代码生成的抽象

`Platform` 基类（`src/platforms/platform.ts`）定义：

- `features`（`TPlatformFeatures`）：`hasCustomFontSize / hasInvertedColors / hasRGBSupport / hasMonochromeSupport / hasIndexedColors / hasRoundCorners / hasFonts / hasImages / palette / smooth / isHidden / defaultColor / screenBgColor` 等——UI 的颜色面板、属性面板、画刷模式都读这张表来裁剪。
- `fonts: TPlatformFont[]` 与 `displays`：字体菜单与屏幕尺寸下拉的数据源。
- `templates`：`{模板名: {name, template(Pug 编译结果), settings{...}}}`，UI 据此渲染「语法」下拉与设置复选框。
- `generateSourceCode(layers, ctx, screenTitle)`：子类实现，把图层状态经 `getLayerProperties`（按 `@mapping` 展开）+ `processLayerModifiers`（坐标系换算、颜色打包、文本转义、变量声明收集）喂给 Pug 模板。
- `parser`（可选）：把源码反解析回图层状态；`sourceMapParser` 负责把模板生成的 `@uid;@x:` 标记在对外输出时剥掉并建立「代码行 ↔ 图层」映射，供代码面板点选定位（剥离后的代码才是用户拿到的）。

模板文件在 `src/platforms/templates/<平台>/*.pug`，经自定义 Vite 插件 `pug-template` 在构建期编译为函数（`vite-plugins/pug-template.ts`）。快照测试（`u8g2.test.ts` 等）覆盖每个平台的生成结果。

### 2.5 重点：u8g2 的画面是怎么生成的

#### 2.5.1 平台类做的三件事（`src/platforms/u8g2.ts`，仅 108 行）

1. **字体表**：`fonts = [...bdfFonts]`——41 个 BDF 字库（见第 3 章）。
2. **颜色打包**：`packColor()` 把任意颜色压成 `'0'`（黑）或 `'1'`（白）；模板里 inverted 图层另走 `setDrawColor(2)`（XOR）。平台特征：`hasIndexedColors=true`（黑白两色调色板）、`hasInvertedColors=true`、`palette=['#000000','#ffffff']`。这就是为什么 u8g2 的 Inspector 里颜色只剩黑/白切换（`layer-property-capabilities.ts` 还对 u8g2 的 color 属性做了特判）。
3. **图片去重与命名**：遍历图层时，图片图层像素经 `imgDataToXBMP` 转成字节串；内容完全相同的位图复用第一个声明的数组名，避免重复输出几 KB 的数组。命名规则 `image_<图层名>_bits`（图层名经 `toCppVariableName` 清洗）。
4. **文本特殊处理**：文本图层的 `fontName` 置为 `u8g2_font_<字体title>_tr`，模板中以 `u8g2.setFont(u8g2_font_..._tr)` 输出（`_tr` 即 transparent 透明背景模式，与 `setFontMode(1)` 呼应）。

共享的坐标换算在基类 `processLayerModifiers`：圆/椭圆的导出坐标是**中心点**（`position + radius`，因为内部存储的是包围盒左上角），文本的 y 在 u8g2 上**不经基类「减去字体下行高」的修正、直接用 baseline**（`U8g2Platform.getTextPosition` 重写），这与 u8g2 的 `drawStr(x, y)` 以基线定位恰好对齐。

#### 2.5.2 模板生成的代码长什么样（Arduino C++ 版，节选自快照）

`src/platforms/templates/u8g2/default.pug`。以官方测试快照（`u8g2.test.ts.snap`）剥除 `@uid` 标记后的真实输出为准：

```cpp
static const unsigned char image_xxx_bits[] U8X8_PROGMEM = {0x00,0x1C,...}; // 图片图层

void draw(void) {
    u8g2.clearBuffer();
    u8g2.setFontMode(1);
    u8g2.setBitmapMode(1);
    // box_xxx
    u8g2.setDrawColor(1);
    u8g2.drawBox(107, 46, 18, 15);
    // str_xxx
    u8g2.setDrawColor(0);
    u8g2.setFont(u8g2_font_profont22_tr);
    u8g2.drawStr(3, 11, "Text");
    u8g2.setFont(u8g2_font_6x10_tr);
    u8g2.drawUTF8(30, 38, "ячсмитьбю");
    // circle_xxx
    u8g2.drawCircle(20, 41, 12);
    // ellipse_xxx
    u8g2.drawFilledEllipse(21, 37, 13, 8);
    // 图片
    u8g2.drawXBMP(0, 0, 128, 64, image_xxx_bits);
    u8g2.sendBuffer();
}
```

生成规则要点：

- **图层顺序 = 输出顺序**（按 `index` 排序），这就是 z-order 与覆盖关系的全部语义；模板在颜色变化时才发一条 `setDrawColor`（优化，单测 `emits setDrawColor only when … changes` 专门锁此行为，spec 在 `specs/platforms/u8g2-draw-color.feature`）。
- **PROGMEM 开关**决定数组是否带 `U8X8_PROGMEM` 限定、图片调用是 `drawXBMP` 还是 `drawXBM`。
- 设置项：`wrap`（包不包 `void draw()`）、`progmem`、`declare_vars`、`include_images`、`comments`（图层名注释）、`clear_screen`（是否 `clearBuffer()`）。
- `@uid;` 与 `@x:` 等标记是给编辑器源码映射用的，`SourceMapParser` 在返回给用户前已全部剥除；粘贴回编辑器时解析器靠注释（图层名）+ 调用参数重建图层。

#### 2.5.3 图层类型 → u8g2 API 映射表（两套模板基本一致）

| Lopaka 图层 | Arduino (Cpp) 模板 | ESP-IDF (C) 模板 | 备注 |
|---|---|---|---|
| rect（填充/描边分离） | `drawBox` / `drawFrame` | `u8g2_DrawBox` / `DrawFrame` |  |
| rect（圆角 radius>0） | `drawRBox` / `drawRFrame` | `u8g2_DrawRBox` / `DrawRFrame` | radius=0 时走直角版 |
| circle | `drawDisc` / `drawCircle` | `DrawDisc` / `DrawCircle` | UI 工具对 u8g2 被禁用，靠椭圆工具或导入 |
| ellipse | `drawFilledEllipse` / `drawEllipse` | 同名 C 版 |  |
| line | `drawLine` | `u8g2_DrawLine` |  |
| triangle | `drawTriangle`（**恒描边**） | `DrawTriangle`（恒描边） | fill 属性被忽略，预览填色会变空心 |
| polygon | 生成独立辅助函数、内含逐段 `drawLine`（**恒描边**） | 同左，函数签名带 `u8g2_t*` | fill 被忽略 |
| string（ASCII） | `drawStr` | `u8g2_DrawStr` | 以 `^[\x00-\x7F]*$` 判定 |
| string（非 ASCII） | `drawUTF8` | `u8g2_DrawUTF8` | 中文即走此路，成败全看设备端字库（第 3 章） |
| paint / icon（图片） | `drawXBMP`（PROGMEM 时）/ `drawXBM` | `u8g2_DrawXBM` | 两类图层共用一条分支（Pug `when 'paint'` 空块落穿到 `icon`） |
| dot（单像素） | **无** → `// Unknown layer type dot` | `u8g2_DrawPixel` | 两模板不一致！Arduino 版画点会被丢（画点可用 Paint 工具点一下） |
| button/panel/switch/slider/checkbox/textarea 等 | **无** → 仅注释 | **无** → 仅注释 | LVGL 专属层在 u8g2 上全部丢失 |

#### 2.5.4 ESP-IDF 模板的一个已知问题

`c_esp_idf.pug` 末尾：当 `wrap=true` 时，先输出闭合大括号 `}`，**之后**才输出 `u8g2_SendBuffer(&u8g2);`（第 93-96 行），快照里清晰可见：

```c
void draw(void) {
    ...
}
u8g2_SendBuffer(&u8g2);
```

这段在文件作用域是非法 C 代码，用户拿 ESP-IDF 模板时需手动把 `SendBuffer` 挪回函数内（或关掉 wrap 自己组装）。Arduino 模板没有此问题（`sendBuffer` 在闭合前）。属于「模板层 bug、复制前要核对」的实例，也提醒：生成代码**必须在目标环境实际编译一次**再用。

#### 2.5.5 预览像素与真机像素的一致性

- 几何：预览绘制器（`DrawContext.pixelate*`）与 u8g2 的像素结果**力求一致但不保证逐点相同**——直线/填充三角形是刻意按硬件算法复刻的（同方向归一化的 Bresenham、整除截断），圆/椭圆则是自有开方近似，与 u8g2 内部算法可能差 1 像素。
- 文字：预览逐字读取 BDF 字形位图（`BDFFont.drawText` 按字节逐位画 `rect`），用的是与设备端同一套字形数据，所以「字长什么样」是准的；但当字符不在字库里时预览**直接跳过且不推进 x**（第 3.2 节），真机 U8g2 则按其字库的缺省行为渲染——两者会不一致。
- 图片：预览先把原图二值化进图层缓冲区，导出时按 alpha>127 取点转 XBM，预览/导出同源，可见即所得。

### 2.6 图片位图格式（u8g2 的 XBM 数组）

`src/utils.ts:imgDataToXBMP`：按行优先、行内字节对齐（每行 `ceil(w/8)` 字节），像素取点规则为 `alpha>127`（即二值化结果的有效像素），bit 序为行内 LSB 在前（`1 << (x%8)`）。这正是 u8g2 `drawXBMP` 期望的 XBM 布局，所以图片图层导出的字节数组可直接喂给设备。反向的 `xbmpToImgData` 供解析器导入使用。

### 2.7 反向解析（代码 → 图层）

`src/platforms/parsers/u8g2.parser.ts`（141 行）用正则切分调用与参数（基类 `AbstractParser.parseSourceCode` 还处理 `const char*`/`#define` 变量池与位图数组池），识别 `drawBox/drawFrame/drawCircle/drawDisc/drawEllipse/drawLine/drawTriangle/drawStr/drawUTF8/drawXBM(P)/setFont` 等并映射回状态对象；C 版（`u8g2_*`）同样支持，`setFont` 后记住当前字体名。导入的是**子集**：表达式参数、循环、自己写的辅助函数等都会被忽略或产生 warning；未声明的位图数组会跳过并警告。粘贴导入默认以追加方式叠加到当前画面（`session.importCode(text, true)`）。

---

## 3. 中文与「程序中文」的字体支持

先把三个不同的问题拆开：① 软件界面是中文吗？② 屏幕上能显示中文吗？③ 生成的 C 程序里中文标识符/注释/字符串处理如何？三者结论完全不同。

### 3.1 软件界面：全英文，无 i18n

- 代码中没有 i18n 框架、没有语言包目录、没有任何 `$t()`/`useI18n` 调用（对 `src/` 全量检索确认）；`index.html` 为 `lang="en"`。
- 所有文案硬编码在 Vue 模板与 `title`/`placeholder` 属性里（`Select`、`Enter text...`、`Reset display`、`Cannot delete a font…` 等）和 TypeScript 字符串里（tools 的 `title`、Inspector 标签表等）。
- 影响：中文用户只能用浏览器自带翻译（会破坏布局且对 Canvas 无帮助），或 fork 后自行替换字符串。想做真正的汉化需要引入 vue-i18n 并抽取数百条文案，属中等规模改造（见 4.4）。

### 3.2 屏幕中文显示：开箱不支持（实测证据）

#### 3.2.1 内置字体盘点：没有一个含 CJK 字形

仓库内置字体分三处，全部实测：

| 来源 | 数量 | 覆盖范围实测 |
|---|---|---|
| `src/draw/fonts/bdf/*.bdf`（41 个：5x7、6x10、profont10-29、t0_11-t0_22、timR10-24 等） | 41 | 逐个脚本扫描 `ENCODING` 值：**U+4E00–U+9FFF（CJK）命中数全部为 0**。字形最多的是 t0 系列（3075 字形，含西里尔/符号），profont 系列仅 256 字（Latin-1） |
| `src/draw/fonts/gfx/*.h`（52 个 Adafruit GFX 字体：FreeSans/FreeSerif/FreeMono 各字重、Org_01、Picopixel、Petme8x8、Tiny3x3） | 52 | `GFXfont` 定义的码点区间全部为 `0x20–0x7E`（ASCII 可见字符），如 FreeSans9pt7b 定义为 0x20–0x7E 共 95 字形 |
| `src/draw/fonts/ttf/*.ttf`（Roboto、Montserrat、Fira Code、Ubuntu、Merriweather 等 7 个）及历史遗留的 `fonts/` 与 `src/assets/fonts/`（两处为同一组 6 个 TTF） | 13（按不重复文件计） | 逐个解析 TTF `cmap` 表：码点总数 103–1551，**CJK 命中全部为 0**（这些都是纯西文字体） |
| Flipper 原生字体 | — | 平台定义为设备原生四字体，本就无中文（且与 u8g2 无关） |

> 结论一句话：**Lopaka 自带的任何字体都不包含一个汉字**。它对俄语的支持（6x10 等含西里尔字母，快照中 `drawUTF8("ячсмитьбю")`）证明「非 ASCII → drawUTF8」的管线本身是通的，缺的只是中文字形数据。

#### 3.2.2 预览画布的行为：缺字静默消失

- BDF 渲染（`bdf.font.ts:56-80`）与 GFX 渲染（`gfx.font.ts`）逐字符 `charCodeAt` 取码点，`if (glyphs.has(charCode))` 才绘制并推进 x；**否则跳过、不推进、不报错、不画方框（tofu）**。`getSize` 同样只累计有字形的字符宽度。
- 结果：你在文本框里输入「温度 25℃」，u8g2 平台选任何内置字体，预览画布上汉字全部隐形（只剩数字/空格），文本框宽度自适应也按缺字计算——摆位会在导出后错位。界面对此没有任何提示（如缺字警告）。
- 编码层面的说明：BMP 内汉字（U+4E00–U+9FFF）的 UTF-16 码元是单个值，`charCodeAt` 本可以正确索引到 BDF 的 `ENCODING 20013` 这类码点——即**解析器天生支持 CJK 码点，卡住的只有「有没有那个字形文件」**；而增补字符（emoji 等，代理对 charCodeAt 会拆成两个半码）则必然错位，代码没有用 `codePointAt`/`for…of` 处理。

#### 3.2.3 生成代码的行为：字符串原样输出，成败看设备端字库

- 模板用正则 `/^[\x00-\x7F]*$/` 判断：全 ASCII 用 `drawStr`，否则用 `drawUTF8`；字符串内容直接以 `"${text}"` 嵌入（仅在 `processLayerModifiers` 中转义引号）。所以生成结果里汉字是 UTF-8 原文：`u8g2.drawUTF8(30, 38, "温度显示");`
- 但 Lopaka **不生成 u8g2 字体文件**：它只输出 `u8g2.setFont(u8g2_font_<名字>_tr)` 的引用，假定该字库已存在于用户的 U8g2 库中。内置 BDF 名字（如 `6x10`、`profont22`）与官方 U8g2 字库同名，所以英文字体「开箱即编译」；若按第 3.4 节自制中文字库，必须保证 BDF 文件名与自己加入 U8g2 的字体符号严格对应，否则编译失败。
- 唯一与字体文件有关的导出功能在代码设置面板：列出当前画面用到的字体并可下载其 `.bdf`/`.h` 源文件（`FuiCodeSettings.vue:downloadFont`）——下载的是**现成的西文字库源文件**，方便用户拿去用 bdfconv 等外部工具转成设备字体，但仓库内没有任何「TTF 子集化 + 光栅化 → u8g2 字体」的工具链（`tools/` 里只有 bytes2svg 与 MicroPython 字体脚本，与此无关）。

#### 3.2.4 其它平台的中文情形（顺带说明）

- TTF 系平台（LVGL/ESPHome/Freestyle）：预览用浏览器 `FontFace` + Canvas `fillText`（`ttf.font.ts`），浏览器会用系统字体回退显示汉字，所以**预览里能看到中文**，但内置 TTF 又没有汉字字形，预览与真机（LVGL 需另配中文字库、ESPHome 需自定义字体文件）同样对不上；且自定义 TTF 上传 UI 同样处于禁用状态（见 3.4 C）。
- GFX 系平台（TFT_eSPI 等）：预览走 `GFXFont`，缺字跳过同上；生成端走 `setFreeFont`，设备端 `.h` 字库若无中文，`print("温度")` 输出空白/方框。
- bdf2gfx 转换器明确只收录 `32 ≤ encoding ≤ 126` 的 ASCII 字符（`bdf2gfx.ts:77`），所以「拿中文字库转 GFX 格式」这条内置路径会把汉字全部丢弃。

### 3.3 「程序中文」：字符串可中文、标识符不可中文、注释可中文

| 对象 | 处理 | 例子 |
|---|---|---|
| 显示字符串（text 属性、变量化文本） | 原文 UTF-8 嵌入引号；转义仅引号 `"`，不转义反斜杠——文本含 `\` 时需注意 | `const char* xx_temperature = "温度";` / `drawUTF8(x, y, "温度")` |
| 图层名（name）用于注释 | 模板 `// !{layer.name}` 原样输出，中文注释在 UTF-8 源文件里完好，解析回图层时也保留 | `// 温度标签` |
| 图层名/屏幕标题用于 C 标识符 | `toCppVariableName`（`utils.ts:530`）：`[^a-z0-9]` 全部替换为 `_`（大小写不敏感），数字开头加 `_` 前缀，C++ 关键字加尾 `_` | `温度显示`→`____`；`温度_显示`→`_____`；`draw温度`→`draw____`；`123温度`→`_123__`；`void draw<screenTitle>()` 对中文标题会生成 `draw____()` 这类难读名 |
| 图片数组名、变量名 | 同上，且多个中文名彼此冲突（如「温度」/「湿度」都变 `__`，靠计数后缀区分图层名重名逻辑在图片声明处才有处理） | `image____bits` |
| 字体名（font title） | 直接拼 `u8g2_font_{title}_tr`，中文标题会生成非法符号 | 见注，实际字体名都为英文文件名，风险在自定义字体命名时 |

实测验证（按仓库正则运行）：`温度显示 → ____`、`中文变量 temperature → _____temperature`。所以「生成的程序用中文命名变量/函数」只能靠用户导出后手动改名（改名后失去与图层名的对应，粘贴回编辑器时靠注释恢复名称，靠 `@uid` 映射已在导出时剥离——改名不影响再次导入解析，但函数名会被当作普通调用忽略）。

一个正面细节：源码映射标记 `@uid;@x:` 中的 uid 是随机 `[a-z0-9]` 串，与中文无关，这条链路不受中文影响。

### 3.4 中文显示的可行路径（按代价排序）

**A. 静态位图绕行（零改代码，今天可用）**
在系统图片编辑器/浏览器里渲染好中文文字（任意字体、字号），导出 PNG 后导入 Lopaka 图片图层，或在 Lopaka 里用画刷/PaintLayer 逐像素画。导出为 XBM 数组绘制，u8g2 无需中文字库。代价：文字不可再编辑、数值变化（如温度数字旁的汉字标签可固定、数字本身用 ASCII 字体变量显示）、占用字节数为宽×高/8（16px 高的一行 10 字约 160×16/8=320 字节，可接受）。这是「固定中文标签 + 动态 ASCII 数字」最务实的分工。

**B. Fork：构建期加入中文字体（小规模子集，中等代价）**
把一个已生成好的 BDF 中文字库文件丢进 `src/draw/fonts/bdf/`，Vite 的 glob（`fontTypes.ts`）会自动把它注册为可选字体，`bdf-format` Vite 插件构建时解析为字形表——**预览端零代码改动即可显示/度量汉字**（前提：BMP 码点、字形齐全）。同时在设备端工程里加入同名 U8g2 字体（须保证 `u8g2_font_<文件名>_tr` 符号一致）。字库生成在仓库外完成：用 FontForge / python fontTools + 渲染管线把选定汉字集（GB2312 一级常用字约 3755 字，或按项目子集几十字）光栅化为 12×12 / 16×16 BDF，再转 u8g2 字体。容量粗算：16×16 每字 32 字节位图，100 字 ≈ 3.2KB（+U8g2 索引开销），3755 字 ≈ 120KB——小 OLED（128×64）上通常按项目子集做，不要全量字库。

**C. 恢复运行时自定义字体上传（代码半成品，开发者可接）**
`SelectFont.vue` 中导入字体的整块 UI 被注释（`<!-- TODO: add support for local fonts -->`，第 177-239 行），`uploadFont()` 是空桩只关弹窗（第 121-126 行，注释着 `// addCustomFont(asset)` 与 `// TODO: add a local fonts support`）；但下层其实齐备：`session.addCustomFont`（按扩展名定 BDF/GFX 格式、从 Supabase 资产 URL 注册）、`loadFont` 支持 `File` 输入（`BDFFont`/`TTFFont`/`GFXFont` 均能读 File）、选择菜单的数据结构本来就合并了 `customFonts`。历史上应是云版用 Supabase 存字体文件，本地版把入口关了。对 u8g2 平台的 accept 仅 `.bdf`，且 GFX→BDF 的互转是注释掉的 TODO 代码（第 100-112 行）。fork 时需要：解注 UI、把 `uploadFont` 改为真正写入 `customFonts` 并持久化（小字体塞 localStorage/IndexedDB）、补删除校验（已有 `fontsUsed` 禁删逻辑的骨架）。

**D. TTF → GFX 在线转换（非 u8g2 平台，管线未通）**
`SelectFontWizard.vue` 用 npm 包 `truetype2gfx` 把用户 TTF 按像素高转换并预览、生成 `.h`，逻辑完整，但同样挂在被注释的上传入口下未启用；且如前所述 bdf2gfx 只保留 ASCII，转换中文 TTF（如思源黑体子集）的实际字集范围须实测该第三方包对 CJK 码点的处理，不可假定可用。

**路径选择建议**：固定标签 → A；少量动态中文（如菜单项、状态字）→ B（子集 BDF 方案同时解决预览与设备端）；想要「用户随时上传字体」类产品功能 → C + B 的组合，且需自研子集生成管线。

### 3.5 若要正式支持中文，需要补的清单

1. 字库管线：TTF 子集化（按 GB2312/项目词表）→ 光栅化 → BDF（预览）与 U8g2 字体 `.c`（设备）双份导出，可考虑集成到仓库 `tools/`。
2. 文本渲染：`charCodeAt` 改 `codePointAt` + `for…of` 迭代；缺字时画占位框或 fallback 到 `DEFAULT_CHAR` 并在 UI 给出缺字警告；`getSize` 同步修正。
3. 字体运行期管理：恢复上传入口 + 持久化 + 与工程的云同步（或本地版 IndexedDB），u8g2 侧限制为 BDF/GFX 互转路径打通。
4. 标识符策略：图层名/标题转 C 标识符时做拼音转码或强制英文名 + 中文仅作注释，并对清洗后冲突自动加序号。
5. 界面汉化：引入 vue-i18n 并抽取硬编码文案（见 4.4）。
6. 测试：在 `u8g2.test.ts` 快照之外补一条中文字符串用例（断言 `drawUTF8` 输出与缺字宽度计算），并加对应 Gherkin spec（仓库规范要求新功能先写 spec）。

---

## 4. 扩展性

### 4.1 平台扩展（最成熟，适合贡献者路径）

新增一个目标库平台的标准步骤（以现有平台代码为参照）：

1. 在 `src/platforms/` 新建类继承 `Platform`（或继承最接近的平台，如 `GxEPD2Platform extends AdafruitPlatform` 只改调色板、`packColor` 映射与模板引用）；
2. 设置构造器特征位（颜色模式、是否单色、字体表、默认色等）；
3. 在 `src/platforms/templates/<新平台>/` 写 Pug 模板（可复用已有模板只改差异处），模板 `settings` 即 UI 设置项来源；
4. 在 `src/core/platforms.ts` 注册一行 `id: new XxxPlatform()`；
5. 可选：写 `parsers/xxx.parser.ts` 并挂到 `parser` 字段以获得代码反导入；
6. 可选：重写 `createRenderer()` 提供平台专属预览算法（LVGL 的平滑渲染即如此）；重写 `displays` 提供专属尺寸集（Inkplate 即如此）；
7. 按 `AGENTS.md` 规范先在 `specs/platforms/` 写 Gherkin，再在 `src/platforms/xxx.test.ts` 加快照测试。

成本判断：与现有库 API 形状接近（同为立即模式绘图调用）→ **低**，`uint32-raw` 甚至只有一种「整帧转 uint32 数组」模板、几十行即可；若目标是声明式 UI 框架（类 LVGL 的对象树），成本**高**，因为要新增图层类、工具、渲染器、模板的一整套（如 LVGL 平台 181 行平台类 + 多图层 + 平滑渲染器）。

限制：平台注册是编译期静态表，没有运行时插件发现/懒加载；UI 中的平台下拉、模板下拉纯由注册表驱动，所以「加平台」基本不需要改 Vue 视图——这是它扩展性最好的部分。

### 4.2 图层 / 工具 / 属性扩展（中等成本，但触点多）

新增一种图层一般要同步改动约 6 处，缺一处就会在某平台静默失效：

| 步骤 | 位置 |
|---|---|
| ① 图层类：继承 `AbstractLayer`，实现 `startEdit/edit/stopEdit/draw/updateBounds`，用 `@mapping` 声明可序列化字段、定义 `modifiers` 属性表 | `src/core/layers/*.layer.ts` |
| ② 注册类型：`ELayerType` 联合类型、两处 `LayerClassMap`（`session.ts` 与 `layers-manager.ts` 各一份重复定义，新增时别漏） | `src/typings.d.ts`、`src/core/session.ts`、`src/core/layers-manager.ts` |
| ③ 渲染器接口：如需新画法，在 `AbstractDrawingRenderer` 加抽象方法，Pixelated/Smooth 两个子类都要实现 | `src/draw/renderers/` |
| ④ 工具：继承 `AbstractTool`，实现 `createLayer`、可选 `isSupported(platform)`，并在 `Editor.tools` 注册表加一行（`editor.ts`） | `src/editor/tools/`、`src/editor/editor.ts` |
| ⑤ 平台模板：每个目标平台的 Pug 模板里加 `when '新类型'` 分支——**不加则该平台仅输出注释静默丢弃**，这是最常见的遗漏 | `src/platforms/templates/*/*.pug` |
| ⑥ 解析器（可选）：在各平台 parser 里加调用识别以支持反导入 | `src/platforms/parsers/` |

属性（modifier）是相对独立的扩展点：给图层加属性只需在 `modifiers` 表里加一项（get/set/类型/是否可变量化），Inspector 表单、变量声明、序列化主要靠反射 `@mapping` 自动拾取；但属性名是闭合联合类型 `TModifierName`，新增名要改类型定义。`isLayerPropertySupported`（`layer-property-capabilities.ts`）还按平台/功能位过滤显示，含少量 u8g2 特判，扩展时需留意。

编辑器插件（移动/复制/缩放/历史等跨图层操作）是另一条扩展线：继承 `AbstractEditorPlugin` 并加入插件链构造函数即可（注意顺序影响事件消费优先级）。

### 4.3 字体扩展

- **构建期（现行有效，最简单）**：把 `.bdf` 放入 `src/draw/fonts/bdf/`、`.h`（GFX）放入 `gfx/`、`.ttf` 放入 `ttf/` 即被 glob 自动注册为平台可选字体（按文件名字典序）——前提是文件名能与目标库符号对应；解析由构建期 Vite 插件（`bdf-format`/`gfx-format`）在打包时完成，运行时只拿字形表，性能好。
- **新增字体格式**：四步——`FontFormat` 枚举加项、`src/draw/fonts/` 新增 `Font` 子类（`loadFont/drawText/getSize`）、`loadFont` 工厂 switch 注册、（构建期格式需再加 Vite 插件）。`Font` 基类还负责从名字里剥 hash 前缀得到 `title`，命名规范影响生成符号。
- **运行期（半成品）**：见 3.4-C。用户上传管线的「数据层」（`customFonts` 注册、`loadFont(File)`）已备，但 UI 入口被注释、持久化未接（`loadAssetsFonts` 是空 TODO），自托管 fork 需自己补完。若在 fork 内只需少量固定字体，构建期方案 B 足矣。

### 4.4 其它扩展面

| 扩展点 | 方式 | 评价 |
|---|---|---|
| 屏幕尺寸 | 改 `displays.ts` 预置表，或运行时自定义对话框 | 易，无代码方案即覆盖任意尺寸 |
| 图标包 | 新增 `*.icons.pack` 文件（声明 source 目录与排序），Vite 插件自动打包目录内 `*_WxH.png` | 易，适合行业图标集 |
| 图片导入 | 向导已通用；新格式靠浏览器解码 | 已够用 |
| 代码设置项 | 模板 `settings` 对象即 UI 数据源 | 易 |
| 程序化操作 | `EditorActions`（`src/core/editor-actions.ts`）是框架无关的操作层，WebMCP 工具挂在其上；也可被自有前端/测试驱动 | 中等偏好，是二次开发的推荐切入点 |
| WebMCP/AI 操作 | 新增工具挂在 `webmcp-*` 注册流程上，注意结构 token/锁机制 | 新且复杂，现成能力在持续演进 |
| 界面汉化/i18n | **无框架**，需引入 vue-i18n 并抽取全部硬编码英文（Vue 模板、title 常量、toast 文案、spec 驱动的标签表），是一次横向重构 | 弱，当前最大缺口之一 |
| 云端协作/工程 | 本仓库为 sandbox 单机（localStorage）；Supabase 依赖在 `package.json` 中存在但核心代码未用（`App.vue` 重置 `customFonts`/走 `initSandbox`），工程/分享能力在宿主 fork 中 | 自托管需自建后端或接受单机模式 |
| 第三方插件 | 无插件协议/清单/沙箱，全部扩展须改源码并重新构建（pnpm build，Docker 亦然） | 弱——定位是「可魔改的开源编辑器」而非「插件生态」 |

### 4.5 工程规范对其扩展的约束（正反两面）

- 正面：`AGENTS.md`/`CONTRIBUTING.md` 要求新功能先写 `specs/` 下镜像 `src/` 的 Gherkin spec、逻辑测试与实现同目录（`*.test.ts`）、代码生成用快照锁定，平台测试运行方式：`pnpm test -- src/platforms/u8g2.test.ts`。这使平台/图层扩展有迹可循、不易回归。
- 反面：快照文化意味着改模板的输出格式会触发大量快照 diff，需要逐个核对平台；`TModifierName`、`ELayerType` 等闭合类型与多处重复注册表使扩张面比「一个接口」更大。

### 4.6 扩展性评级（针对中文嵌入式场景主观打分，5 分制）

| 维度 | 评分 | 理由 |
|---|---|---|
| 新增目标平台 | ★★★★☆ | 基类 + 模板 + 一行注册；类 Adafruit 的库可复用模板 |
| 新增图层/控件 | ★★★☆☆ | 机制清晰但触点 6 处、双份注册表、每平台都要写模板分支 |
| 新增/更换字体（构建期） | ★★★★☆ | 放文件即注册；但符号名必须与设备端字库对齐 |
| 用户运行时上传字体 | ★★☆☆☆ | 底层齐备、UI 与持久化未接线 |
| 中文字体支持 | ★★☆☆☆ | 解析器可吃 CJK 码点，但无字库、无生成管线、无缺字提示 |
| 界面本地化（中文 UI） | ★☆☆☆☆ | 无 i18n，须横向重构 |
| 自动化/二次集成 | ★★★☆☆ | EditorActions + WebMCP 有雏形，但无公开插件 API |

---

## 5. 对「中文 OLED + u8g2」场景的实际建议

1. **英数符号、图形、图标界面**：直接用，体验成熟，生成代码质量稳定（颜色去重、图片去重、紧凑的 setDrawColor 输出都有单测保障）。
2. **固定中文标签**：用图片图层承载（系统字体在外部渲染成 PNG 再导入），数字/单位等动态部分保留 ASCII 文本图层变量化——零改代码、真机必显示。
3. **动态中文文本**（菜单、状态、消息）：规划一次 fork 工作：构建期子集 BDF（3.4-B）+ 设备端同名 u8g2 字体 + 缺字警告优化；工作量主要在字库生成管线而非编辑器本体。不要指望「上传一个思源黑体 TTF 就能用」——u8g2 平台只收 BDF，且运行时入口尚需接线。
4. **取代码前**：核对目标平台模板的图层覆盖表（2.5.3），尤其三角形/多边形填充语义、dot 图层、ESP-IDF 的 sendBuffer 位置；并在目标工程真实编译一次。
5. **图层/屏幕命名用英文**：中文只放注释与字符串内容，标识符问题（`____`）从命名习惯上规避。

---

## 附录 A：关键证据索引（文件路径）

| 论点 | 证据位置 |
|---|---|
| 平台注册表（13 平台） | `src/core/platforms.ts` |
| Platform 基类、features、modifier 处理、变量声明 | `src/platforms/platform.ts` |
| u8g2 平台类（字体=全部 BDF、0/1 颜色、图片去重、_tr 字体名） | `src/platforms/u8g2.ts` |
| u8g2 Arduino/ESP-IDF 模板、drawUTF8 判定、ESP-IDF sendBuffer 位置 | `src/platforms/templates/u8g2/default.pug`、`c_esp_idf.pug` |
| u8g2 生成代码快照（含西里尔 drawUTF8 实例） | `src/platforms/__snapshots__/u8g2.test.ts.snap`、`src/platforms/u8g2.test.ts` |
| u8g2 反解析 | `src/platforms/parsers/u8g2.parser.ts` |
| 字体 inventory 与 glob 注册 | `src/draw/fonts/fontTypes.ts`、`src/draw/fonts/bdf/`（41）、`gfx/`（52）、`ttf/`（7） |
| BDF/GFX 缺字跳过、无推进 | `src/draw/fonts/bdf.font.ts`、`gfx.font.ts` |
| BDF 解析（ENCODING 码点、charCode 语义） | `src/draw/fonts/bdf-parser.ts` |
| bdf2gfx 仅 ASCII 32–126 | `src/draw/fonts/bdf2gfx.ts:77` |
| TTF 浏览器渲染 | `src/draw/fonts/ttf.font.ts` |
| 自定义字体入口被注释 / uploadFont 空桩 | `src/components/fui/inspector/SelectFont.vue:24-37,100-126,177-239`；`src/core/session.ts:467-498`（`loadAssetsFonts` TODO、`addCustomFont`） |
| TTF→GFX 向导（truetype2gfx；未接通的入口） | `src/components/fui/inspector/SelectFontWizard.vue` |
| C 标识符清洗规则 | `src/utils.ts:530-580`（`toCppVariableName`） |
| XBM 位图打包/解包 | `src/utils.ts:259`（`imgDataToXBMP`）、`:496`（`xbmpToImgData`） |
| 图层基类与修饰器协议 | `src/core/layers/abstract.layer.ts`；序列化装饰器 `src/core/decorators/mapping.ts` |
| 编辑器插件链与工具注册 | `src/editor/editor.ts`、`src/editor/tools/`、`src/editor/plugins/` |
| 预览合成（OffscreenCanvas、XOR、overlay） | `src/draw/virtual-screen.ts:170-209` |
| 像素化算法与硬件对齐意图 | `src/draw/draw-context.ts:82-114,275-312` |
| 屏幕尺寸表 | `src/core/displays.ts` |
| 代码设置 UI 与字体源文件下载 | `src/components/fui/FuiCodeSettings.vue` |
| Flipper WebSerial 预览 | `src/flipper-rpc.ts`、`src/components/fui/FuiEditor.vue` |
| 构建期字体/图标/Pug 插件 | `vite-plugins/bdf-format.ts`、`gfx-format.ts`、`icons-pack.ts`、`pug-template.ts` |
| 贡献与规范流程 | `CONTRIBUTING.md`、`AGENTS.md`、`specs/platforms/u8g2-draw-color.feature` |

## 附录 B：字体 CJK 覆盖的实测方法（可复现）

分析时对仓库字体做了全量脚本扫描，结论「CJK=0」并非抽样猜测：

1. **BDF（41 个）**：正则提取每个文件全部 `ENCODING <n>`，统计 `0x4E00 ≤ n ≤ 0x9FFF` 的个数——全部 0；最高码点多为 65533（替换字符），如 6x10 含 64 个西里尔字形（U+0410–U+044F）。
2. **TTF（`src/draw/fonts/ttf/` 7 个 + `fonts/` 6 个）**：手工解析 sfnt 目录与 `cmap` 表（format 4/12），展开码点集合统计 CJK——全部 0（如 Roboto cmap 约 922 码点、Fira Code 约 1551 码点，均为西文）。
3. **GFX（52 个）**：`GFXfont` 结构体的首末码点定义全部为 `0x20–0x7E`（逐个文件核对）。
4. **标识符清洗**：按 `toCppVariableName` 正则对中文样例运行，得到 `温度显示→____` 等结果（见 3.3）。
