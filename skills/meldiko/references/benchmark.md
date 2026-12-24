# 跨模型设计评测

只在明确要求评测或发布前对比时使用。CLI 离线评测已生成的可信设计稿，不调用模型，不上传项目。普通交付用 review 即可。下文 `meldiko` 可替换为 `node "<插件根目录>/packages/cli/meldiko.mjs"`。

## 准备

运行 `meldiko evaluate --json` 获取 5 道题及样例清单。同题复用相同的脱敏文案、素材、起始项目和工具权限。用不同模型或 Skill 版本在独立新会话完成任务，各重复 3 次。纯文本与可看图的运行分开记录。每轮保存一个独立的设计目录。需比较首稿时，先保存首稿副本。

在清单目录创建 runs.json，内容为数组。各路径相对清单目录，reference 相对各自设计目录。模型和 Skill 用能辨别具体版本的名称。run 为正整数，组内不可重复。date、tokens、iterations（首稿后返工次数）、durationMs 为可选项，未知时省略。不要填估算的零值。

```json
[
  {"case":"booking","model":"local","skill":"baseline","client":"fixture","capability":"text","run":1,"directory":"examples/ridge-line","page":"booking"},
  {"case":"booking","model":"local","skill":"candidate","client":"fixture","capability":"text","run":1,"directory":"candidate","page":"booking"}
]
```

- booking 用源仓库的 examples/ridge-line 副本，保留选择器、动作、状态和凭证。浏览器实际选择 4 人，检查失败、重试、成功和打开凭证。
- workspace 约定 approve 操作，核对两种桌面宽度。portfolio 使用同一组自备的 6 张授权照片。工具核对两种尺寸的必需文字与已加载的 6 张不同图片，照片用带说明的 img。评审者需核对正文、图片、三栏语义和任务完成度。
- restore 需另传 `"reference":"review/original.png"`，比较 1280 × 800 同环境原稿。像素差异需要复核字体和动态内容。
- instance 需传 `"baseline":"examples/ridge-line"`。只允许 booking 的 retry 引用改指定文案，比较项目加载的源码和资源。项目外业务文件另用版本控制核对。

## 运行和判读

`meldiko evaluate runs.json --report review.html --json` 返回分组统计与逐次结果。报告用新文件名，含真实画面，按同题同轮随机排列。先看画面选出更合适的一版或平局，再展开测量。选择只在当前页面有效。单独记录选择理由，不自动写入项目。不要把含敏感画面的报告放进公开仓库。

ok 表示评测执行完整。passed 表示该次的可测条件通过。缺失输入、无效项目和运行错误计入分母并使进程失败。普通视觉提示导致 passed 为 false，加 `--strict` 时也会使进程失败。样式一致性建议、流程提示与审美判断分开阅读。均值附有效样本数 n，缺失成本不作零值。逐题逐模型比较通过数、盲评偏好、返工和消耗，注明样本量和退化项。不要把小样本的结果推断为所有模型的水平。
