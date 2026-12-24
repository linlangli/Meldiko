# 从界面截图借鉴设计语言

先确定用户希望借鉴的特征，以及必须保留的品牌、内容和操作。忠实补稿走[已有页面流程](from-existing.md)。单张照片或插画的取色与放字建议用 [asset](art-direction.md)。同尺寸原稿验收用 [project_validate](design-review.md)。

## 取一张代表图

- 设计目录内用 `project_inspect` 传 `{"reference":"refs/home.png","page":"home","guide":"记账 手机"}`。只有 reference 必填。page 同取可复用的变量、组件和状态。需要比较内置样稿才加 style:true。thumbnail:true 只附参考图，视觉模型已看到原图时省略。
- 聊天附件在设计目录外时，用插件 CLI 只读分析 `node "<插件根>/packages/cli/meldiko.mjs" inspect "<图片所在目录>" --reference "<文件名>" --json`。不必把参考图复制进项目。没有文件路径但能看图时，直接观察并说明哪些是估计。也可以使用用户从[离线参考页](../atlas/index.html)复制的摘要。
- 支持不超过 12 MB、总像素不超过 8192² 的 PNG、JPEG、WebP、AVIF、SVG。尽量选择单屏截图，长图或带多台设备的拼图容易误判。

## 提取和应用

1. **分区**。layout.insetsPx 为可见内容边距，gutterCentersPct 是可能的栏间留白中心，textStartsPct 是重复出现的文字起点。百分比从图左侧算起。foregroundPct 是与底色差异明显的像素占比。核对分栏是否确实代表并列内容，手机上优先保留主任务。
2. **层级与节奏**。typography.inkHeightsPx 是疑似文字笔画的高度分组，lineStepsPx 是相邻行起点距离，repeatedGapsPx 是重复空隙。比较相对大小和疏密。截图缩放、设备倍率、图标和图案都会影响测量。无法确定字体名、精确字重、CSS 字号或行高。用项目字体试排真实长度的中英文与数字。
3. **颜色**。palette 是代表色，colors 的 background、ink、accent 是候选角色。closeTokens 给出与候选色接近的十六进制主题变量。优先复用已有语义相同的角色。高饱和色可能出自插图，先确认它是否用于操作。原有品牌优先，用户要求换色时例外。
4. **验证**。选一两处能改善当前任务的特征落稿，避免搬用参考图中的品牌、数据和图形。若返回 limited 或缺少字段，保留未知项。先看实际页面，必要时用[只读试排](critique.md)比较调整前后，检查另一种尺寸和异常状态。

例如参考图用两栏和大数字突出结果。账单页可以保留左右对照关系和金额字阶，手机上把筛选放到摘要下方。用长分类名和大额数字核对是否依旧能按列比较。
