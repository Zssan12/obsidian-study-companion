# CSC5056 现场 7 分钟展示与 2 分钟实时 Demo 逐拍脚本

> **课程评分结构（参考 `final(2).pdf`）：** 整场汇报共 **7 分钟**（建议 **5 分钟项目概述 + 2 分钟实时 Demo**），全组每位成员必须出席并开口发言；其中 **Final Application Demonstration 占汇报 40/100 分**，**README 占应用 5/100 分**。

---

## 一、上台前 60 秒准备清单（Pre-Stage Checklist）

1. **打开展示应用（无需个人电脑，在线直开为主 + 离线压缩包兜底）：**
   - **在线首选（GitHub Pages）：** 直接在教室电脑浏览器打开 **`https://zssan12.github.io/obsidian-study-companion/`**。
   - **离线兜底（Windows 教室电脑）：** 解压 `StudyCompanion-Portable.zip`，双击 **`Start-Windows.bat`**（自动起内置 PowerShell 本地服务并弹浏览器）。
   - **离线兜底（macOS 教室电脑）：** 解压 `StudyCompanion-Portable.zip`，双击 **`Start-Mac.command`**（若首次被 Gatekeeper 拦截，右键 → **打开** → **打开**）。
2. **确认界面处于干净初始态：**
   - 打开右上角 **`?`（帮助与演示路线）** 或状态胶囊 **`Demo + Grounded` / `示例 + 本地检索`** → 点击左下角 **`一键重置演示状态` / `Reset demo state`**。
   - 确认当前文档为 `LongDoc-RAG.pdf`、页码停在 `07 / 14`、语言切换为展示主语言（建议先用 **中文** 或 **English**，脚本里标注了双语按钮名）。
3. **准备真实 PDF 文件备用：**
   - 桌面或解压目录 `assets/LongDoc-RAG.pdf`（或本组真实课程论文 PDF）放在顺手位置，供 `1:35` 步骤导入演示。
4. **浏览器窗口：** 全屏或最大化（推荐 `1280×720` 以上投影分辨率），缩放 `100%`。

---

## 二、5 分钟概述 → 2 分钟 Demo 衔接词（约 5 秒）

> **口播衔接：**
> *"To address the 'Too Long to Read' problem where AI summaries sound confident while hiding experimental caveats, we built Study Companion. Let me walk you through a 2-minute live demo of our final application."*
> （中文参考：「针对长文档阅读中 AI 总结容易自信幻觉、漏掉实验条件与例外的问题，我们做了 Study Companion。下面用两分钟现场演示完整闭环。」）

---

## 三、2 分钟实时 Demo 逐拍操作路径（Exact Click & Talk Track）

### 第 1 拍（0:00–0:25）· 极简阅读空间、双语切换与离线查词
- **目标分值亮点：** Source-First 交互设计（`<=48px` 单行顶栏、高占比 PDF 舞台、双语无缝切换、零依赖离线词典 + 隔离追问）。
- **逐拍点击路径：**
  1. **展示界面与滚动：** 指出顶部单行栏（无多余侧栏遮挡），用滚轮或触摸板向下轻微滚动 `LongDoc-RAG.pdf`（观察底部页码 `07 / 14` → `08 / 14` 实时同步）。
  2. **拖拽/折叠演示（3 秒快展）：** 点击右上角 **`收起助手` / `Collapse AI`**，展示 PDF 瞬间铺满视口（`>95%`），再点 **`展开助手` / `Show AI`** 恢复分栏；可顺手点顶栏 **`目标:` / `Goal:`** 胶囊说明阅读目的可随时编辑。
  3. **切换双语：** 点击右上角 **`English` / `中文`** 按钮切换界面语言（展示仅切换界面与解释，原文与用户笔记保持原样不被改写）。
  4. **划词查词与隔离追问：** 回到第 7 页，鼠标双击或划选英文单词 **`cohort`** → 弹出悬浮工具条显示 **离线 ECDICT 音标与中文释义** → 点击 **`Quick Ask` / `快速追问`**，输入 `8.4 个百分点是什么意思？`（或点预设）提交，展示独立浮窗不污染主线，随后点击关闭浮窗 `×`。
- **口播要点（约 25 秒）：**
  > *"First, notice the source-first layout: a compact single-row top bar leaves over two-thirds of the screen for the paper, and we can collapse the AI panel with one click. Switching between English and Chinese translates only the UI, never altering the source text. Highlighting an unfamiliar term like 'cohort' gives an instant offline dictionary lookup, and Quick Ask lets us ask a quick side question without cluttering our main thread."*

---

### 第 2 拍（0:25–1:00）· 混合 RAG 问答、条件/例外校验与侧边标记轨
- **目标分值亮点：** 直击 **"Too Long to Read"** 选题痛点——拒绝盲目自信，提供 **透明证据来源 + 条件/例外校验卡 + 表格行级原文溯源 + 阅读焦点与标记轨**。
- **逐拍点击路径：**
  1. **一键触发对比问答：** 在右侧 **`提问` / `Ask`** 标签页，点击预设问题 **`A 和 B 的结果能直接比较吗？` / `Can we directly compare results A and B?`**。
  2. **展示校验卡与差异表：** 等回答出来后，指出 **`透明证据与条件/例外校验` / `Evidence & Exception Check`** 卡片（显式标出检索到的原文证据片段与关联条件/例外），并点击展开回答中的 **`查看实验条件（4 项差异）` / `Show experimental conditions (4 differences)`**。
  3. **行级精准溯源：** 在差异表里点击 **`Temperature (0.2)`** 旁边的 **`原文` / `Source`** 按钮 → 左侧论文自动跳回第 6 页并**高亮 Table S6 对应整行**。
  4. **切换阅读焦点与标记轨：** 点击阅读区顶部的 **`查例外与条件` / `Exceptions & Conditions`** 焦点胶囊，再点击右侧边缘极细的 **`标记轨`（琥珀色例外刻度）**，演示不用通读全文即可直达风险与例外段落；结束后点回 **`全部` / `All`**。
- **口播要点（约 35 秒）：**
  > *"When we ask whether Method A and Method B can be directly compared, the system doesn't just give a vague yes or no. Every answer includes an Evidence & Exception Check card and structured experimental differences. Clicking 'Source' on Temperature 0.2 jumps straight to and highlights that exact row in Table S6 on page 6. With the Reading Purpose Focus and side Marker Rail, readers can jump directly to caveats and exceptions without reading every page."*

---

### 第 3 拍（1:00–1:35）· 可回查笔记、双向回跳与 Obsidian 导出
- **目标分值亮点：** 完整学习闭环——从回答整理为可编辑的结构化笔记，保留块级出处、支持双向回跳核验与 Markdown 导出。
- **逐拍点击路径：**
  1. **收集回答：** 点击刚才那条对比回答下方的 **`整理这条回答` / `Create note from answer`**。
  2. **两步整理与保存：** 在弹窗第一步勾选 **`限制条件` / `Limitation`**（展示每个块下方的出处页码标签）→ 点 **`下一步` / `Next`** → 输入标题（如 `CSC5056 Demo Note`）→ 点 **`保存笔记` / `Save note`**。
  3. **双向回跳验证：** 自动进入笔记详情页，点击笔记内任意一个 **`p. 06`** 来源按钮 → 跳回论文第 6 页并高亮原段，同时顶栏出现 **`返回刚才的笔记` / `Back to your note`** → 点击它瞬间回到刚才的笔记详情。
  4. **一键导出：** 点击右上角 **`导出 Markdown` / `Export Markdown`**（生成带 YAML frontmatter 与页码来源的 `.md` 文件）。
- **口播要点（约 35 秒）：**
  > *"Verified insights can be saved with 'Create note from answer'. Each block—finding, limitation, open question—keeps its exact page provenance. From any saved note, one click jumps back to the original paragraph to verify, and one click returns right back to the note, ready to export as clean Obsidian Markdown."*

---

### 第 4 拍（1:35–2:00）· 真实 PDF 导入、混合分块检索与目录学习进度
- **目标分值亮点：** 证明系统不是静态假数据——支持任意本地真实 PDF 解析（PDF.js + 客户端 BM25 & TF-IDF 混合检索）、章节学习进度与离线/真大模型双保险。
- **逐拍点击路径：**
  1. **导入真实 PDF：** 点击顶栏左侧文档名胶囊 **`LongDoc-RAG.pdf · 14p`**（或右上角导入图标）→ 选择或拖入本地真实 PDF（可用本包自带 `assets/LongDoc-RAG.pdf` 或课程论文 PDF）→ 等待 `PDF.js` 渲染出真实页面画布。
  2. **真 PDF 混合检索提问：** 在右侧输入框输入一个与该 PDF 相关的问题（如 `What limitations or differences prevent comparing A and B?`）并回车发送，展示本地分块检索同样能产出 **Evidence & Exception Check** 与页码引用。
  3. **目录学习进度与离线兜底：** 点击右侧 **`目录` / `Contents`** 标签，展示章节进度统计与 **`讲解本节` / `Teach`** 按钮；最后指一下顶栏 **`Demo + Grounded`** 胶囊，说明可随时接入真实 LLM API，断网时则自动由本地混合 RAG 兜底。
- **口播要点（约 25 秒）：**
  > *"Finally, this works on any real local PDF—not just sample data. Importing a PDF parses its pages and text layers locally with PDF.js, chunks the document for hybrid BM25 and TF-IDF retrieval, and tracks section-by-section study progress. Everything runs offline in the browser, with optional Live AI when an API key is configured. Thank you!"*

---

## 四、现场防翻车预案（Contingency & Fallback Plan）

| 突发状况 | 现场处理方法（< 5 秒恢复） |
| :--- | :--- |
| **教室电脑没装 Python / Node** | Windows 直接双击 `Start-Windows.bat`（内置 PowerShell 服务，零依赖）；macOS 直接双击 `Start-Mac.command`（内置通用 Go 静态服务器兜底）。 |
| **macOS 提示未验证开发者拦截** | 在 Finder 里 **右键 `Start-Mac.command` → 打开 → 打开**；或在终端运行 `xattr -dr com.apple.quarantine .`。 |
| **Windows 提示未知发布者拦截** | 点击弹窗 **`更多信息` → `仍要运行`**；或右键 `Start-Windows.bat` → 属性 → 勾选 **解除锁定**。 |
| **默认端口 8842 被占用** | 无需任何操作：Windows / macOS 启动脚本与 `launch.py` 均会自动顺延探测 `8842–8861` 空闲端口并打开对应网址。 |
| **教室断网或 Live API 超时** | 全程保持 **`Demo + Grounded` / `示例 + 本地检索`** 模式即可；所有 ECDICT 词典、PDF.js 渲染、BM25+TF-IDF 检索均在本地完成，0 网络依赖。 |
| **时间紧（到 1:35 剩不到 20 秒）** | 第 4 拍可改为在文档库直接切换到内置 `RAG-Evaluation-Notes.md` 或 `assets/LongDoc-RAG.pdf`，重点点开 **`Contents`** 进度与 **`Teach`** 即可收尾。 |
| **演练后要恢复初始状态** | 点右上角 **`?`** 或状态胶囊 → 点 **`一键重置演示状态` / `Reset demo state`**，1 秒恢复干净状态。 |
