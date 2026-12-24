# 交互状态

按用户的关键任务列出入口、操作、即时反馈、下一状态和退出路径。优先贯通一条完整路径。只补会影响用户判断的加载、空结果、禁用、错误、撤销或重试状态。

- 同屏按钮、筛选、展开用语义控件、CSS 状态或本地 JS。需要直接打开的状态用 flow.states 声明，复用同一份 HTML。结构独立再拆页。
- 跨页用 flow 绑定，先建目标再接入口。多个入口共用详情时验证浏览历史返回和直接打开时的回退。用 data-pass 与 data-bind 传递明确选中的模拟字段。滚动和表单之外的脚本状态需单独设计并实测。
- 动效交代对象来源、去向和操作结果。减少动态效果时仍要看清最终状态。避免关键信息只靠动画或颜色表达。

## 组件变体

用 `project_inspect` 传 `system:true` 和 `query` 查组件参数名。复用样式类、文字和图标，禁用或加载时保持按钮宽度。片段示例为 `<button class="btn {{variant|solid}}" data-action="{{action|}}" disabled="{{disabled|false}}">{{label}}</button>`。页面引用 `<template data-component="button" data-action="buy" data-label="购买"></template>`。只改当前实例就用 `usage.selector` 在页面修改引用属性，如 `{"data-variant":"outline"}`。嵌套时确认外层已转传该参数。

## 同页演示

- 在 flow 声明 `states:[{"id":"form","name":"填写"},{"id":"error","name":"提交失败","retry":"retry"}]`，第一项为初始状态。用 `data-when="form error"` 列出可见状态，始终显示的内容省略。重试动作示例为 `{"element":"retry","action":"state","target":"form"}`。跨页 go 可传 state 直达目标状态。
- 仅当跨多页都要显示时，在表单按钮写 `data-pass="count"`，触发器加 `save:["count"]`，读取页 flow 加 `reads:["count"]`，用 `<output data-bind="count">2</output>` 显示。只用脱敏模拟值。刷新或重置演示会清除数据。
- 从实际入口做 `project_validate`，传 `page` 和 `journeys:true`。复核不可达状态、无出口和已声明却不可用的重试按钮。静态检查按声明的动作和热区走图，需另外试走返回、脚本交互和表单路径。
