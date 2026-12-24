# 设计验收

- 普通 `project_validate` 检查引用和静态样式，不执行脚本。对可信项目先看 `preview_open` 或 `project_export` 的 audit。checked 是 HTML 初始画板数，skipped 是跳过的图片数。ok 表示命令成功。提示是复核线索，不能据此承诺所有交互和视觉都正确。
- 聚焦单页可传 `{"visual":true,"page":"home","limit":5}` 给 `project_validate`，更多结果用 next 作为 offset。可选 state 指定页面状态，用 width 和 height 改变本次真实布局视口。预览返回的 audit 检查各页设计尺寸下的初始状态。动态画板重新导出时用 refresh:true。
- 原稿对比传 `{"visual":true,"page":"home","reference":"review/home.png"}`。只用设计目录内与视口同尺寸的脱敏 PNG（1×），不引用 dist。对齐字体、数据、动效和滚动位置。看 audit.comparison 中的差异像素数、百分比和包围框，按需看图，区分内容变化与布局偏移。避免把临时对照图混入交付或提交。
- 对遮挡、裁切、越界先查滚动上下文和实际点击位置。需要目视检查时把提示的 `clip` 或差异包围框传给 `screenshot_capture`，沿用相同 page、state 和视口，只截异常区域。用提示中的 component 或 page 加 selector 定位，修改前重新读取 revision。动态节点可能定位到父元素。常规对比度检查只估算可判断的纯色背景。用 [aesthetic](art-direction.md) 采样图文叠放和渐变处的背景，结合实际截图确认。
- 跨页审查先看预览的 `audit.crossPage`。需要只看这类提示时传 `{"crossPage":true,"limit":5}`，省略 page。只对比同尺寸下的首个状态。`comparedStyles` 是实际可比组数，零组时不能判断一致性。用 `preview_open` 传提示中的 page 和 `compare:peer` 并排复核。参照页取最多画板使用的样式，同票按清单顺序选，仍应以产品约定为准。先查局部样式是否覆盖共享组件，避免直接改动全部实例。
- 为语义相同但结构不同的元素添加同名 `data-meldiko-style="checkout-total"`。用 `data-variant` 或 `data-theme` 区分刻意变体，确认例外后可对该处设置 `data-meldiko-ignore="cross-page"`。
- 样式提示给出文件、行号和示例页。先关注未定义变量，再检查重复硬编码和尺寸偏差。已有业务风格和刻意例外应保留。确认误报后仅在最小元素范围设置 `data-meldiko-ignore="contrast overlap"` 等指定规则，单个 CSS 声明可在前一行写 `/* meldiko-ignore */`。避免为消除提示而隐藏内容或改变需求。
