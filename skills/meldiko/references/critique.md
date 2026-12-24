# 审稿与局部打磨

选择最能暴露风险的一页和状态，用 `project_validate` 传 `{"page":"booking","review":true,"state":"offline","width":360,"height":640}`。按[视觉方向](art-direction.md)审稿时改用 aesthetic:true，同一次返回 review 和截图建议。review 包含视觉检查，仅对可信 HTML 使用。短流程希望主操作在首屏时传 primary，值为 data-action。省略时取状态的 retry 或可见的 data-meldiko-primary 标记。长表单允许滚动。metrics 是当前视口的测量值。

1. 能看图时先用总览缩略图核对焦点和分组，必要时用 screenshot_capture 看指定状态或裁剪区域。文字模型根据测量、语义和流程判断，标明未目视验证。检查首屏先传达了什么、下一步能否找到、状态和结果是否清楚、去掉品牌名后还有哪些项目特征。0 条提示也需核对任务。
2. 先处理操作受阻、内容丢失，再解决层级和装饰。指出元素、用户影响和一项具体调整。用户只要求评审时到此为止。
3. 新建或允许改稿时，默认打磨一次。对可测量的问题，把局部 patches 与 `polish:{"state":"offline","width":360,"height":640}` 一起传给 page_update，沿用原 primary 和 revision。工具会先试渲染，也会复查默认视口的初始状态。核对 applied 与 reason。未应用时不要自动绕过保护。审美取舍按下文试排。共享组件和交互更改沿用常规补丁流程。
4. 复核修改的页面及受影响的相邻状态，必要时检查另一个宽度。保持原有导航、触控面积和信息完整性。不要用隐藏、删除、忽略提示或缩小字体换取检查通过。

## 局部改动拿不准时

只在需要验证取舍时，用一次 `project_validate` 对照两版。简单修改直接沿用常规流程。有原稿 revision 时一起传。

```json
{"page":"booking","state":"offline","width":360,"height":640,"trial":[{"selector":".landscape","style":{"height":"clamp(108px, 100svh - 510px, 55vw)"}}]}
```

先问「收短装饰图后，重试按钮是否完整，原来的操作是否还在」。读 `trial.before/after` 的 primary、controls、issues 与 suggestions。palette 是截图代表色，mostDetail 是明暗变化密集区，不能据此判断主体是否被裁掉。需要时传 thumbnail:true，先看原稿再看试稿。只比较指定视口和状态，试稿不落盘。控件减少要查原因。试排不会替你选稿，提示减少也可能源自信息丢失。

- 主次操作同样突出时，先确认它们是否真的有主次。文案含糊、占位文字、标题层级接近时，对照上下文和已确认的用词。并列选择、工具栏和刻意克制的排版可以保留。
- 用户允许修改且效果合适时，沿用返回的 revision 和同一组补丁发给 page_update。可测问题仍走 polish 保护。复查其他尺寸和状态。用户只要求比较时，交付差异和建议即可。
