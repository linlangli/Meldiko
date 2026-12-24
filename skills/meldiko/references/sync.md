# 业务代码与设计稿同步

先确认用户需要检查差异、从业务更新设计，还是把选定改动落实到业务。仅检查时不写文件。同步只走本地 CLI，MCP 继续限定在设计目录内。以下命令在业务根目录执行，cli 取本 Skill 真实路径向上三级的 packages/cli/meldiko.mjs。

## 先预检

```sh
cli="$HOME/.meldiko/current/packages/cli/meldiko.mjs"
node "$cli" sync ./meldiko --root web --from index.html --id home --json
```

- 用与导入时相同的本地站点根目录和相对入口。整页比较经过导入清理的静态 HTML 及其本地依赖，业务脚本、事件与原型流程不在比较范围。位置记录在 `sync/home.json`，仅存相对入口和摘要，不保存原文或绝对路径。
- differences 列出有差异的文件。source-changed、added 可以从业务更新，design-changed 保留设计侧修改，detached 保留不再引用的文件。affected 列出受影响的画板，关注其他页面也在使用的样式和图片。textChanges 给出两端可定位的纯文本文案差异总数及前五个选择器，按需再查值。
- blocked 为 true 时整批停止。conflict 表示同一文件两端都已变化，untracked 表示缺少可信的共同版本。先按用户意图逐项处理，保留画板上的交互绑定。已有旧稿与导入结果完全一致时可用 pull 建立基线。不要手改摘要或删除设计稿绕过冲突。

## 应用用户指定的修改

每次针对相同参数先做只读预检。应用时在原命令追加 `--apply pull --revision 实际版本`（业务到设计），或 `--apply push --revision 实际版本`（设计到业务）。revision 取刚才输出的值。整页只支持 pull。预检结果变动时重新核对范围。只改文案或主题时优先使用下列两种局部模式，即使没有导入基线也能用。

```sh
node "$cli" sync ./meldiko --root web --from index.html --id home --selector '#heading' --json
node "$cli" sync ./meldiko --root web --from theme.css --token=--accent --json
```

- selector 在两端必须唯一匹配纯文本标签，优先选稳定 ID。保留事件、属性和其他节点。token 指定双方顶层 :root 都有的单个简单变量，默认和项目主题比较。另加 `--id home` 时改为与该画板实际引用的 `assets/imported/theme.css` 比较。检查 source 和 design，长值会截断。涉及多个画板或修改业务文件时核对用户授权范围。
- 局部操作只改目标值，不重置整页基线。整页预检通过且两端对齐后，可再执行一次带新 revision 的 pull 更新基线。重新预览并验证关键流程。改过业务文件时运行项目检查。
- React、Vue、原生项目或包含模板表达式的界面，优先对照脱敏的实际渲染结果、设计变量和组件，按项目约定修改业务源文件。构建产物只用于比对，避免回写。可按[验收方法](design-review.md)对照同尺寸 PNG。
