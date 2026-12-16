[한국어](README.ko.md) | **[中文](README.zh.md)** | [English](README.md) | [日本語](README.ja.md)

# Spec-Tools-MCP

一个集中式 MCP 服务器，为各项目提供规范驱动的 AI 智能体技能、规则和提示词。

AI 智能体在对话变长时往往会丢失上下文。Spec-Tools-MCP 通过将所有决策、需求和进度保存在 Markdown 文件中（而非聊天记录），解决了这一问题——任何会话都能从上次中断的地方精确恢复。

## 前置条件

[Node.js](https://nodejs.org) v18 或更高版本（推荐 LTS）。MCP 服务器通过 `npx` 启动，`spec-init` 安装的代码库 wiki 上下文钩子也通过 `node` 运行，因此 Node.js 必须存在于 `PATH` 中。可用 `node -v` 验证。

## 背景

大多数基于规范的开发 MCP 将工作文件（`plan.md`、`todo.md` 等）存储在项目根目录的固定位置。这在单人开发单个功能时运行良好，但在以下情况下会迅速失效：

- **多名开发者**在同一仓库中同时开发不同功能
- **多个子项目**并行推进，需要在它们之间切换或将工作移交给团队成员

由于规范文件存放在根目录，一切都会产生冲突——一位开发者的 `todo.md` 会覆盖另一位的，无从判断哪个计划属于哪个工作流。

Spec-Tools-MCP 正是为此而构建的。每个功能在 `ai-spec/projects/<feature>/` 下拥有独立的文件夹，多名开发者或多个子项目可以在同一仓库中独立推进，互不干扰。只需指向对应的功能文件夹，任何团队成员都能移交或恢复工作。

## 使用方法

通过 MCP 从任何项目直接调用技能——无需复制文件。

#### 1. IDE 配置

**Claude Code**

将 MCP 服务器和 Skills 一起作为插件安装：

```sh
/plugin marketplace add blue03183/spec-tools-mcp
/plugin install spec-tools-mcp@spec-tools-mcp-marketplace
```

重启 Claude Code 后生效。使用 `/mcp` 或 `/skills` 确认安装。

---

**VS Code / GitHub Copilot**

> 若要在 Copilot 聊天中直接调用技能，请使用**插件安装**方式。
> 仅安装 MCP 服务器会在工具名称前添加前缀（`blu_`），且无法在聊天面板中直接调用技能。

**作为插件安装**（MCP 服务器 + Skills 一起安装）：

1. 打开 **Command Palette**（`Cmd+Shift+P` / `Ctrl+Shift+P`）
2. 运行 **Chat: Install Plugin From Source**
3. 粘贴：`https://github.com/blue03183/spec-tools-mcp`

<details>
<summary>生成 .vscode/mcp.json</summary>

使用自动配置生成 `.vscode/mcp.json`：

```bash
npx spec-tools-mcp init
```

VS Code 的 MCP 服务器在 `VSCode Extension Host` 中运行，而非终端，因此 `npx` 和 `node` 命令可能无法被识别。
请在 `.vscode/mcp.json` 中明确指定 `command` 和 env `PATH`：

```json
{
  "servers": {
    "spec-tools-mcp": {
      "type": "stdio",
      "command": "/Users/{用户名}/.nvm/versions/node/v24.11.0/bin/npx",
      "args": ["-y", "spec-tools-mcp@latest"],
      "env": {
        "PATH": "/Users/{用户名}/.nvm/versions/node/v24.11.0/bin:/usr/local/bin:/usr/bin:/bin"
      }
    }
  }
}
```

> 在终端运行 `which npx` 获取 npx 路径，运行 `echo $PATH` 获取 PATH 值。

刷新 IDE 窗口后，前往**扩展** → **MCP 服务器 - 已安装**，右键点击 `spec-tools-mcp`，选择**启动服务器**手动启动。

> **注意：** 重新加载 IDE 窗口后需要手动重启服务器（不会自动重启）。

</details>

<details>
<summary>仅安装 MCP 服务器（一键安装，无法直接调用技能）</summary>

[<img src="https://img.shields.io/badge/VS_Code-Install%20MCP%20Server-0098FF?style=flat-square&logo=visualstudiocode" alt="在 VS Code 中安装">](https://vscode.dev/redirect/mcp/install?name=io.github.blue03183%2Fspec-tools-mcp&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22spec-tools-mcp%40latest%22%5D%2C%22env%22%3A%7B%7D%7D)
[<img src="https://img.shields.io/badge/VS_Code_Insiders-Install%20MCP%20Server-24bfa5?style=flat-square&logo=visualstudiocode" alt="在 VS Code Insiders 中安装">](https://insiders.vscode.dev/redirect?url=vscode-insiders%253Amcp%252Finstall%253F%257B%2522name%2522%253A%2522io.github.blue03183%252Fspec-tools-mcp%2522%252C%2522config%2522%253A%257B%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522spec-tools-mcp%2540latest%2522%255D%252C%2522env%2522%253A%257B%257D%257D%257D)

</details>

---

**Codex CLI**

通过 CLI 安装：
（如果未安装 Codex CLI，请先安装：`npm install -g @openai/codex`）

```bash
codex mcp add spec-tools-mcp -- npx -y spec-tools-mcp@latest
```

或手动配置（`.codex/config.toml`）：

```toml
[mcp_servers.spec-tools-mcp]
command = "npx"
args = ["-y", "spec-tools-mcp@latest"]
```

> 如果项目配置未生效，请使用 `vi ~/.codex/config.toml` 添加到全局配置。

---

**Kiro**

在项目根目录自动配置（需要 `.kiro` 文件夹已存在）：

```bash
npx spec-tools-mcp init
```

如果 `.kiro` 文件夹不存在，请先在 Kiro 中打开项目以创建该文件夹，然后再运行 `init`。此命令会创建 `.kiro/settings/mcp.json`。

或手动创建 `.kiro/settings/mcp.json`：

```json
{
  "mcpServers": {
    "spec-tools-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "spec-tools-mcp"],
      "env": {}
    }
  }
}
```

保存后重启 Kiro，或从 Kiro 功能面板（**MCP 服务器 → spec-tools-mcp → 启动服务器**）手动启动服务器。通过提问"有哪些可用的 MCP 工具？"来验证连接。

---

**Cursor / 其他 IDE**

在项目根目录自动配置：

```bash
npx spec-tools-mcp init
```

自动检测 Claude Code、Cursor、VS Code 和 Kiro，并为每个 IDE 生成对应的配置文件。

或手动添加到 MCP 配置文件：

```json
{
  "servers": {
    "spec-tools-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "spec-tools-mcp@latest"]
    }
  }
}
```

<details>
<summary>使用本地安装路径</summary>

首先安装包：

```bash
npm install spec-tools-mcp --save-dev
```

然后在配置文件中指定本地路径：

```json
{
  "servers": {
    "spec-tools-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["./node_modules/spec-tools-mcp/mcp-server/index.js"]
    }
  }
}
```

</details>

#### 2. 自定义规范目录（可选）

默认情况下，规范文件存储在项目根目录的 `ai-spec/` 下。若要使用其他路径，请设置 `SPEC_ROOT_DIR` 环境变量：

```json
{
  "mcpServers": {
    "spec-tools-mcp": {
      "command": "npx",
      "args": ["-y", "spec-tools-mcp@latest"],
      "env": { "SPEC_ROOT_DIR": "my-specs" }
    }
  }
}
```

#### 3. 重启并验证

添加 MCP 配置后，**重启 AI 智能体**（重新加载 IDE 窗口或重启聊天会话）以使新服务器生效。

通过向 AI 提问来**验证连接**：

```
有哪些可用的 MCP 工具？
```

或直接调用 `get_rules`：

```
get_rules
```

如果服务器已连接，AI 将列出十个工具（`spec_init`、`spec_todo`、`spec_work`、`get_rules`、`spec_status`、`spec_handoff`、`spec_archive`、`spec_search`、`spec_codebase_map`、`spec_baseline`）或返回开发规则文档。

#### 4. 使用技能

MCP 服务器连接后，在 AI 聊天中用自然语言请求技能。

**VS Code（GitHub Copilot — 智能体模式）**

将 Copilot Chat 切换至智能体模式，然后自然地发出请求，或使用 `#` 命令直接调用技能：

```
#spec_init dashboard
#spec_todo dashboard
#spec_work T-01
```

**Claude Code（CLI）**

在 Claude Code 聊天中直接发出请求：

```
用 spec_init 初始化 dashboard
用 spec_todo 分析需求
用 spec_work 处理 T-01
```

#### 5. 可用工具

| 工具 | 描述 | 示例 |
|------|------|------|
| `spec_init` | 初始化新功能规范项目 | `用 spec_init 初始化 dashboard` |
| `spec_todo` | 分析规划文档、进行需求访谈；若变更跨多个模块，在生成 `todo.md` 前先设计 `architecture.md` | `用 spec_todo 分析需求` |
| `spec_work` | 选择执行模式 → 为 todo 项编写计划 → 审批 → 实现 → 验证 | `用 spec_work 处理 T-01` |
| `get_rules` | 通过 `name` 返回规则、流程或模板文档——`spec-development-rules`（默认）、`spec-implementation-rules`（R5~R9）、`codebase-wiki-authoring`、`codebase-wiki`、`change-rationale` 以及 4 个模板。传入 `section` 只返回其中一节 | `显示开发规则` |
| `spec_status` | 显示所有 feature 的 todo 进度和待审批项 | `显示当前规范状态` |
| `spec_handoff` | 生成交接文档，让其他开发者或新会话能立即接手 | `为 dashboard 生成交接文档` |
| `spec_archive` | 将已完成的 feature 从 `projects/` 移至 `archive/` | `归档 dashboard feature` |
| `spec_search` | 从 `_codebase/`（含 `generated/` 索引）返回代码位置和符号；指定 `query` 时只返回匹配的章节，省略时返回 `index.md` + 标题目录 | `在代码库中搜索 OrderService` |
| `spec_codebase_map` | 基于源码重新生成 `_codebase/generated/`（基于正则表达式，不使用 LLM，0 token）——文件列表、导出符号、模块依赖图、目录树 | `重建代码库索引` |
| `spec_baseline` | 把工作区（含未跟踪文件）快照为交叉评审基准点，对比其后的变更，或删除基准点 — 供 `spec_work` 交叉评审使用 | `为 T-01 创建评审基准点` |

**工具角色与预期效果**

**`spec_init`**  
新功能开发开始时调用。在 `ai-spec/projects/<feature>/` 下创建独立的工作空间，使多个功能或开发者可以在同一仓库中无文件冲突地协作。同时为项目公共代码库 wiki（`ai-spec/_codebase/`）提出模块划分方案，经你批准后调用 `spec_codebase_map` 构建机械索引。若检测到对应的配置目录，还会为 Claude Code、Codex、Copilot、Cursor 设置上下文钩子，提醒助手在扫描源码前先查看 `_codebase/`。

**`spec_todo`**  
规划文档准备就绪后执行。分析 `docs/` 中的文件，通过一次只问一个问题的访谈流程编写 `requirement.md`——包含带 ID 标记的约束条件表，供后续文档按 ID 引用。若变更是跨模块的结构性调整（新的数据访问层、库替换、在 3 个以上任务中重复出现的模式），会先起草 `architecture.md` 并获得批准，然后才拆分 `todo.md`——这样任务边界遵循的是经过评审的结构，而非临时决定。

**`spec_work`**  
开始实现或接手上一会话时使用。首先请你选择执行模式：**逐个审阅计划**（单独批准每份 `plan.md`）或**一次运行全部**（你的模式选择即作为剩余任务的一次性预批准）。无论哪种模式都强制执行计划 → 审批 → 实现的门控：先写 `tasks/T-NN-plan.md`，未获批准前禁止实现，并记录一份 `Approval Baseline`（批准时刻 `requirement.md`/`architecture.md`/该 todo 项的快照），使这些文件之后的任何修改都能正确使已过期的批准失效。实现开始时，Agent 会立即将 todo 项标记为 `[ ] IN PROGRESS`——即使会话中途中断，下一个会话也能通过对比计划中声明的变更与实际代码状态来判断剩余范围并继续（无需单独的进度文件）。已完成的任务会汇总进单一的 feature 级 `summary.md`，而不是逐任务记录。代码位置从 `_codebase/` 读取，无需重新扫描工作区；实现过程中新发现的信息会立即写回 `_codebase/`。

**`get_rules`**  
当 AI 需要回顾开发协议时调用。默认的 `spec-development-rules` 涵盖 R1~R4 与通用格式契约；`spec-implementation-rules` 涵盖 R5~R9（计划、审批、实现、验证、报告），仅由 `spec_work` 加载；`codebase-wiki-authoring` 涵盖 wiki 文件格式与更新规则（仅在写入 `_codebase/` 时需要）；`codebase-wiki` 说明如何读取 wiki；`change-rationale` 说明删除代码前如何追溯其成因。4 个模板也以同样方式获取。传入 `section`（如 `R6 > 승인 범위와 구현 중 변경`）只返回一节而非整份文档，随附的代理用它只读取任务所需内容。

**`spec_status`**  
多个功能同时推进、需要全局进度总览时使用。区分显示进行中（`IN PROGRESS`）与未开始（`TODO`）的任务，并一目了然地列出所有 feature 的 todo 完成率及待审批计划，避免遗漏任何审批请求。

**`spec_handoff`**  
向队友交接工作或需要长期暂停某功能时使用。将功能目标、todo 状态、`summary.md` 中最后一次完成的条目，以及进行中任务的计划变更整合为一份文档，让下一个会话或开发者无需重新扫描代码库即可立即接手。

**`spec_archive`**  
功能完全完成后调用。将 feature 文件夹移至 `ai-spec/archive/`，保持 `projects/` 仅保留活跃工作。若存在未完成的 todo，或已有同名归档文件夹，操作将被阻止。

**`spec_search`**  
无需手动打开 `_codebase/` 即可快速查找文件位置或符号。指定 `query` 关键词时，只返回包含该内容的章节。不带 `query` 调用时，仅返回 `index.md` 加上其余 wiki 文件的标题目录（而非完整内容），方便你先了解有什么，再用 query 查询细节。

**`spec_codebase_map`**  
重建 `_codebase/generated/`——wiki 中由代码机械推导出的那一半（文件列表、导出符号、模块依赖图、目录树）。它基于正则表达式，不涉及 LLM，因此调用成本几乎为零，每次读取 wiki 前都会重新运行，而不做新鲜度判断。wiki 的另一半（模块划分、模块专属模式、约定、注意事项）需要判断力，由 Agent 编写，此工具从不生成。 除完整重建外，还有三种不写文件的只读模式：`survey`（按目录统计源文件数及第三方/构建产物候选，无需 `index.md`）、`where`（按名称/API 路由列表查询定义行范围与引用位置）以及 `module`/`unmapped` 诊断。

**`spec_baseline`**  
供 `spec_work` 的交叉评审使用。`create` 把包含已跟踪和未跟踪文件的工作区快照固定到 `refs/spec-baseline/<feature>/<label>`，不改动 index 和工作区；`diff` 以列表或内容形式显示其后的变更（不含 spec 目录）；`drop` 删除基准点。快照会把文件内容保存为 git 对象，因此遇到疑似密钥的新文件（`.env`、`*.pem` 等）或超过 5MB 的文件会停止而不创建（exit 4）。

#### 6. 工作流程

> 图示：[完整工作流程图](docs/workflow.md)（标签为韩语）

1. 使用 `spec_init` **初始化**项目
   - 创建 `ai-spec/projects/{project-name}/` 文件夹，包含 `requirement.md` 模板和可选的 `docs/` 文件夹
   - 为 `ai-spec/_codebase/` 提出模块划分方案，经批准后调用 `spec_codebase_map` 构建机械索引（文件列表、符号、依赖图）
   - 若检测到对应配置目录，设置 IDE 上下文钩子（Claude Code / Codex / Copilot / Cursor）

2. **上传规划文档**（可选）
   - 将 PDF、图片或其他规划文件复制到 `ai-spec/projects/{project-name}/docs/`

3. **运行 `spec_todo`** 分析文档并生成规范文件
   - 读取文档，进行一次只问一个问题的访谈，然后编写 `requirement.md`（含带 ID 标记的约束条件表）——AI 会在继续前请你审阅
   - 若包含 UI 变更，AI 会生成 `preview.html` 预览并在浏览器中打开供审阅
   - 若变更是跨模块的结构性调整，会在拆分任务**之前**先起草 `architecture.md`（结构决策、被否决的方案、迁移策略）并请求批准——这样任务边界遵循的是经过评审的结构，而非临时决定。单模块变更则完全跳过此步
   - 生成简洁任务列表 `todo.md`（T-01、T-02……）
   - 需要端到端验证（界面流程、API 集成）的任务还会生成配对的 E2E 项（如 `T-01E`），仅在其实现任务（`T-01`）完成后才会执行
   - 若 `requirement.md` 已存在，分析内容将追加到现有需求下方

4. **运行 `spec_work`** 实现每个任务
   - AI 首先请你选择执行模式：**逐个审阅计划**，或**一次运行全部**（你的模式选择即作为剩余任务的一次性预批准）
   - AI 为选定任务编写 `tasks/T-NN-plan.md` 并请求审批（若已由批量模式覆盖则跳过）
   - 直接审阅计划文件——若需修改，在 `User Feedback` 部分填写反馈后回复 `修改`
   - 输入 `批准` 或 `继续`，或直接将 `Approval Status` 设为 `[승인]`，即可开始实现。批准时服务器还会记录一份 `Approval Baseline`——当时 `requirement.md`/`architecture.md` 的修改时间加上该 todo 项的快照——使这些文件之后的任何修改都能正确使批准失效，而不是悄悄过期
   - 审批门控在服务器层强制执行：只要计划未显示 `Approval Status = [승인]`，`spec_work` 就返回阻止提示而非实现步骤，因此在你审批前不会编写任何代码。省略 todo 参数时（服务器会解析出当前活跃的 todo）门控同样生效，并且**默认拒绝**——若 `Approval Status` 行缺失或格式错误，会阻止实现而不是放行
   - 实现开始时，Agent 首先将 todo 项标记为 `[ ] IN PROGRESS`——会话中断（如 token 限制）时，下一个会话可以通过对比计划中声明的变更与实际代码状态来检测并恢复
   - 与计划的偏差不会被悄悄覆盖，而是带上标签（`[失败]`/`[确认]`/`[新增变更对象]`/……）追加到计划的“实现中变更”日志，使推理过程得以保留

5. 开启新会话并再次调用 `spec_work` 即可**随时恢复**
   - AI 先在 `todo.md` 中查找 `IN PROGRESS` 项并直接跳转到该任务，再通过对比计划的变更日志与真实代码库（`git status`/`git diff`）来判断剩余范围——没有会过期的独立进度文件
   - `_codebase/` 提供持续积累的代码位置与模式知识，AI 无需每次会话或每个功能都从头扫描代码库

6. 对每个后续任务重复步骤 3–4。每完成一个任务，都会在 feature 级 `summary.md` 中追加一节——这是审阅者了解“改了什么、为什么改”的唯一文档

7. **移交工作**时请求交接文档
   - `spec_handoff` 生成包含功能目标、todo 状态、`summary.md` 中最后完成的条目、以及进行中任务计划变更的简洁文档

8. **功能完成**后归档以保持 `projects/` 整洁
   - `spec_archive` 将文件夹移至 `ai-spec/archive/`——若有未完成的 todo 或同名归档已存在，则会阻止操作

#### 7. 生成的文件夹结构

```
ai-spec
├─ _codebase/                      # 项目公共代码库 wiki（所有功能共享）
│   ├─ index.md                    # 模块划分表（人工/Agent 批准）、项目概览、关键流程
│   ├─ modules/
│   │   └─ <domain>.md             # 按领域：职责 + 模块专属模式（判断性内容）
│   ├─ conventions.md              # 公共约定、命名规则、架构模式
│   ├─ gotchas.md                  # 隐式约束与注意事项（人工编写 / 代码验证）
│   ├─ .mapignore                  # （可选）.gitignore 无法表达的、需要从索引中排除的路径
│   └─ generated/                  # 由 spec_codebase_map 机械生成 —— 切勿手动编辑
│       ├─ summary.md              # 扫描范围、排除项、各模块符号提取覆盖率
│       ├─ dependencies.md         # 模块依赖图（import 级别，唯一可信来源）
│       ├─ tree.md                 # 目录树
│       └─ modules/<domain>.md     # 各模块的文件列表、导出符号、外部依赖
├─ templates/                      # （可选）自定义模板
│   ├─ requirement.md              # 自定义需求模板
│   └─ todo.md                     # 自定义 todo 模板
└─ projects/
    └─ <feature>                   # 每个功能的项目文件夹
        ├─ requirement.md          # 需求文档（唯一可信来源），含带 ID 标记的约束条件表
        ├─ architecture.md         # （条件性）贯穿整个 feature 的结构决策 + 被否决的方案 —— 仅用于跨模块变更
        ├─ preview.html            # UI 预览（包含 UI 变更时生成）
        ├─ todo.md                 # AI 生成的任务列表
        ├─ summary.md              # feature 级变更日志 —— 每完成一个任务追加一节
        ├─ docs/                   # 原始规划文件（PDF、图片等）
        └─ tasks/
            └─ T-NN-plan.md        # 各任务的设计意图、实现方案、审批状态（E2E 任务：T-NNE-plan.md）
```

**代理（Agents）**: 插件还在 `agents/` 中附带三个代理定义。`spec-scaffolder`（用已批准的模块图在后台构建 wiki）、`spec-implementer`（对单个 todo 项执行 plan、实现、验证和记录）、`spec-verifier`（在独立上下文中交叉评审，不修改代码）。`spec_work` 会询问是委派还是在当前会话中执行。仅安装 MCP 时代理不可用，由当前会话直接执行，审批关卡相同。

**`_codebase/` 的作用**：分为两类文件。`generated/**` 在每次调用 `spec_codebase_map` 时从零重建（基于正则表达式，不涉及 LLM，几乎零成本），因此绝不应手动编辑——里面的错误应通过修正模块映射来解决，而不是直接改文件。其余全部是判断性内容，由 Agent 编写（`gotchas.md` 则由人工编写），只有在背后的判断发生变化时才会更新。这种划分意味着文件/符号/依赖数据始终保持最新且无需 token 成本，而更难推导的知识（模块边界为何如此划定、遵循什么模式）则能跨会话持续保留。

**自定义模板**：添加 `ai-spec/templates/requirement.md` 或 `ai-spec/templates/todo.md`，可使用自定义模板格式替代内置默认值。

> **格式约定**：`spec_status`、`spec_work`、`spec_handoff` 和 `spec_archive` 工具会解析这些文件，因此自定义模板必须保留可解析的结构：
> - `todo.md` —— 每一项以 `## [T-NN] 标题` 标题开头，并包含一行含 `[ ] TODO`、`[ ] IN PROGRESS` 或 `[x]` 的 `상태`（状态）行
> - `tasks/T-NN-plan.md` —— 一行 `Approval Status`，其后跟 `[대기]`（待审批）或 `[승인]`（已批准）；若缺失或格式错误，`spec_work` 会为了安全而阻止实现。已批准的计划还应带有记录批准时输入内容的 `Approval Baseline`
> - `requirement.md` —— 保留 `## 기능 목표`（目标）标题，以便 `spec_handoff` 能提取功能目标
>
> 采用此格式之前编写的规范（按任务划分的 `<T-NN>-<摘要>/{plan.md,update.md}` 文件夹格式）仍可正常使用——当 `tasks/T-NN-plan.md` 不存在时，`spec_work` 会回退到旧路径，内置技能会在首次接触时完成迁移。完整约定见 `get_rules`（`name: "spec-development-rules"`）中的“포맷 계약”，迁移规则见“기존 spec 하위 호환”。

#### 8. 注意事项

- `ai-spec/_codebase/` 是持续积累的代码库知识库。通过 `spec_init` 构建一次后，后续所有功能和任务都可直接引用，无需重新扫描工作区——随着项目规模增长，节省的 token 也越来越可观。
- `_codebase/` 是所有 feature 共享的文件。如果多个开发者同时修改同一模块，`generated/**` 可能会产生 git 合并冲突——不要手动合并这些文件，合并完成后重新调用一次 `spec_codebase_map`，让它基于合并后的代码重新生成（它是源码的纯函数，因此只有重新生成的结果才是正确的）。`index.md`/`modules/**`/`conventions.md`/`gotchas.md` 属于判断性文档，可以正常合并。
- 当上下文过长时，AI 的准确性可能下降。建议为每个 TODO 项开启新会话。直接传入任务编号（如 `spec_work T-02`）可直接跳至该项。
- `_codebase/generated/` 在每次调用 `spec_codebase_map` 时都会完整重建，而不是基于 git 做新鲜度判断——扫描基于正则表达式、不涉及 LLM，因此重新运行只需几百毫秒、0 token，且只有内容真正发生变化时才会写文件（不会在空跑时使助手的提示缓存失效）。有无 git 均可正常工作；没有 git 时会回退为直接遍历文件系统（此时不会遵循 `.gitignore`，可用 `.mapignore` 补充）。
- **Token 效率**：为每个 TODO 项开启新会话（长上下文会降低准确性并增加成本），调用 `spec_search` 时带上 `query` 而不是导出整个 wiki，并保持 `_codebase/` 条目简洁、以表格为主，让项目规模增长后搜索和查阅成本仍然低廉。
- **复用技能上下文**：正如 `get_rules` 每个会话只拉取一次，已在上下文中的技能也不会重复拉取。`spec_work` 是例外，因为它必须被重新调用以检查审批门控——在这些重新调用时传入 `skill_loaded=true`，服务器就只返回门控判定结果而省略技能正文。内置技能会自动指示 Agent 这样做。

---

## 更新

新版本发布后，请根据安装方式进行更新。

**Claude Code**

重新运行安装命令，即可替换为最新版本。

```sh
/plugin marketplace add blue03183/spec-tools-mcp
/plugin install spec-tools-mcp@spec-tools-mcp-marketplace
```

**VS Code / GitHub Copilot（插件）**

按照初始安装的相同步骤操作，现有插件将被替换为最新版本。

1. 打开 **Command Palette**（`Cmd+Shift+P` / `Ctrl+Shift+P`）
2. 运行 **Chat: Install Plugin From Source**
3. 粘贴相同的 URL：`https://github.com/blue03183/spec-tools-mcp`

**基于 npx 的配置（Codex CLI、Cursor 等 IDE）**

使用 `npx -y` 的配置每次启动服务器时会自动获取最新版本，无需手动更新。

如果旧版本持续被使用，请运行以下命令刷新缓存：

```bash
npx --yes spec-tools-mcp@latest
```

**本地安装（`npm install --save-dev`）**

```bash
npm update spec-tools-mcp
```

更新后请重启 AI 智能体。

---

## 贡献

欢迎随时贡献！如果您发现了 bug 或有功能建议，请[提交 issue](https://github.com/blue03183/spec-tools-mcp/issues)。同样非常欢迎提交 Pull Request。

## 许可证

MIT
