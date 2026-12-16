**[한국어](README.ko.md)** | [中文](README.zh.md) | [English](README.md) | [日本語](README.ja.md)

# Spec-Tools-MCP

프로젝트 전반에 걸쳐 스펙 기반 AI 에이전트 스킬, 규칙, 프롬프트를 제공하는 중앙화된 MCP 서버입니다.

AI 에이전트는 대화가 길어질수록 컨텍스트를 잃는 경향이 있습니다. Spec-Tools-MCP는 모든 결정, 요구사항, 진행 상황을 채팅 기록이 아닌 마크다운 파일에 저장함으로써 이 문제를 해결합니다. 어떤 세션에서든 정확히 중단된 지점부터 재개할 수 있습니다.

## 사전 요구사항

[Node.js](https://nodejs.org) v18 이상 (LTS 권장). MCP 서버는 `npx`로 실행되고, `spec-init`이 설치하는 코드베이스 위키 컨텍스트 훅도 `node`로 동작하므로 Node.js가 `PATH`에 있어야 합니다. `node -v`로 확인하세요.

## 배경

대부분의 스펙 기반 개발 MCP는 작업 파일(`plan.md`, `todo.md` 등)을 프로젝트 루트의 고정된 위치에 저장합니다. 혼자 하나의 기능을 개발할 때는 잘 작동하지만, 다음과 같은 상황에서는 금세 한계에 부딪힙니다.

- **여러 개발자**가 같은 저장소에서 서로 다른 기능을 동시에 작업하는 경우
- **여러 서브 프로젝트**가 동시에 진행 중이고 전환하거나 동료에게 인계해야 하는 경우

스펙 파일이 루트 레벨에 있으면 모든 것이 충돌합니다 — 한 개발자의 `todo.md`가 다른 개발자의 것을 덮어쓰고, 어떤 계획이 어떤 작업에 속하는지 알 수 없게 됩니다.

Spec-Tools-MCP는 바로 이런 상황을 위해 만들어졌습니다. 각 기능은 `ai-spec/projects/<feature>/` 아래 독립된 폴더를 가지므로, 여러 개발자나 서브 프로젝트가 같은 저장소에서 서로 간섭 없이 독립적으로 진행할 수 있습니다. 적절한 기능 폴더를 가리키는 것만으로 누구든지 작업을 인계받거나 재개할 수 있습니다.

## 사용법
### 1. MCP 서버 설치

MCP를 통해 모든 프로젝트에서 스킬을 직접 호출합니다 — 파일 복사 불필요.

**Claude Code**

MCP 서버와 Skills를 플러그인으로 한 번에 설치합니다:

```sh
/plugin marketplace add blue03183/spec-tools-mcp
/plugin install spec-tools-mcp@spec-tools-mcp-marketplace
```

Claude Code를 재시작하면 활성화됩니다. `/mcp` 또는 `/skills` 로 확인하세요.

---

**VS Code / GitHub Copilot**

> Copilot 채팅에서 스킬을 직접 호출하려면 **플러그인 설치**를 사용하세요.
> MCP 서버만 설치하면 툴 이름에 접두어(`blu_`)가 붙고 채팅창에서 스킬을 바로 불러올 수 없습니다.

**플러그인으로 설치** (MCP 서버 + Skills 함께 설치):

1. **Command Palette** 열기 (`Cmd+Shift+P` / `Ctrl+Shift+P`)
2. **Chat: Install Plugin From Source** 실행
3. 다음 URL 붙여넣기: `https://github.com/blue03183/spec-tools-mcp`


<details>
<summary>.vscode/mcp.json 생성</summary>

자동 설정으로 `.vscode/mcp.json`을 생성합니다:

```bash
npx spec-tools-mcp init
```

VS Code의 MCP 서버는 터미널이 아닌 `VSCode Extension Host`에서 실행되기 때문에 `npx` 및 `node` 명령어가 인식되지 않을 수 있습니다.
`.vscode/mcp.json`에 `command`와 env `PATH`를 명시적으로 지정하세요:

```json
{
  "servers": {
    "spec-tools-mcp": {
      "type": "stdio",
      "command": "/Users/{사용자이름}/.nvm/versions/node/v24.11.0/bin/npx",
      "args": ["-y", "spec-tools-mcp@latest"],
      "env": {
        "PATH": "/Users/{사용자이름}/.nvm/versions/node/v24.11.0/bin:/usr/local/bin:/usr/bin:/bin"
      }
    }
  }
}
```

> `which npx`로 npx 경로를, `echo $PATH`로 PATH 값을 확인하세요.

설정 후 IDE 창을 새로고침하고, `확장` → `MCP 서버 - 설치됨`에서 `spec-tools-mcp` 서버를 우클릭 → **서버 시작**으로 수동 실행하세요.

> **주의:** IDE 창을 새로고침하면 서버를 다시 시작해야 합니다 (자동 재시작되지 않음).

</details>

<details>
<summary>MCP 서버만 설치 (원클릭, 스킬 직접 호출 불가)</summary>

[<img src="https://img.shields.io/badge/VS_Code-Install%20MCP%20Server-0098FF?style=flat-square&logo=visualstudiocode" alt="VS Code에 설치">](https://vscode.dev/redirect/mcp/install?name=io.github.blue03183%2Fspec-tools-mcp&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22spec-tools-mcp%40latest%22%5D%2C%22env%22%3A%7B%7D%7D)
[<img src="https://img.shields.io/badge/VS_Code_Insiders-Install%20MCP%20Server-24bfa5?style=flat-square&logo=visualstudiocode" alt="VS Code Insiders에 설치">](https://insiders.vscode.dev/redirect?url=vscode-insiders%253Amcp%252Finstall%253F%257B%2522name%2522%253A%2522io.github.blue03183%252Fspec-tools-mcp%2522%252C%2522config%2522%253A%257B%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522spec-tools-mcp%2540latest%2522%255D%252C%2522env%2522%253A%257B%257D%257D%257D)

</details>

---

**Codex CLI**

CLI로 설치:
(codex CLI 가 설치되어있지 않다면 설치해주세요. `npm install -g @openai/codex`)

```bash
codex mcp add spec-tools-mcp -- npx -y spec-tools-mcp@latest
```

또는 수동 설정 (`.codex/config.toml`):

```toml
[mcp_servers.spec-tools-mcp]
command = "npx"
args = ["-y", "spec-tools-mcp@latest"]
```

> 프로젝트 설정이 적용되지 않는 경우 `vi ~/.codex/config.toml`로 전역 설정에 추가하세요.

---

**Kiro**

프로젝트 루트에서 자동 설정 (`.kiro` 폴더가 이미 존재해야 함):

```bash
npx spec-tools-mcp init
```

`.kiro` 폴더가 없다면 먼저 Kiro에서 프로젝트를 열어 폴더를 생성한 뒤 `init`을 실행하세요. `.kiro/settings/mcp.json`이 생성됩니다.

또는 `.kiro/settings/mcp.json`을 직접 생성합니다:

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

저장 후 Kiro를 재시작하거나 Kiro 기능 패널(**MCP 서버 → spec-tools-mcp → 서버 시작**)에서 MCP 서버를 수동으로 시작하세요. `사용 가능한 MCP 도구가 뭐야?`라고 물어 연결을 확인할 수 있습니다.

---

**Cursor / 기타 IDE**

프로젝트 루트에서 자동 설정:

```bash
npx spec-tools-mcp init
```

Claude Code, Cursor, VS Code, Kiro를 자동으로 감지하고 각각에 맞는 설정 파일을 생성합니다.

또는 수동으로 MCP 설정 파일에 추가:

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
<summary>로컬 설치 경로 사용</summary>

먼저 패키지를 설치합니다:

```bash
npm install spec-tools-mcp --save-dev
```

설정 파일에서 로컬 경로를 지정합니다:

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

#### 2. 커스텀 스펙 디렉토리 (선택)

기본적으로 스펙 파일은 프로젝트 루트의 `ai-spec/` 아래에 저장됩니다. 다른 경로를 사용하려면 `SPEC_ROOT_DIR` 환경 변수를 설정하세요:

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

#### 3. 재시작 및 확인

MCP 설정을 추가한 후 **AI 에이전트를 재시작**하세요 (IDE 창 새로고침 또는 채팅 세션 재시작).

**연결 확인**은 AI에게 다음과 같이 질문하세요:

```
사용 가능한 MCP 도구가 뭐야?
```

또는 `get_rules`를 직접 호출하세요:

```
get_rules
```

서버가 연결되면 AI가 열 가지 도구(`spec_init`, `spec_todo`, `spec_work`, `get_rules`, `spec_status`, `spec_handoff`, `spec_archive`, `spec_search`, `spec_codebase_map`, `spec_baseline`)를 나열하거나 개발 규칙 문서를 반환합니다.

#### 4. 스킬 사용법

MCP 서버가 연결되면 AI 채팅에서 자연어로 스킬을 요청하세요.

**VS Code (GitHub Copilot — 에이전트 모드)**

Copilot Chat을 에이전트 모드로 전환한 후 자연스럽게 요청하거나, `#` 명령으로 스킬을 직접 호출하세요:

```
#spec_init dashboard
#spec_todo dashboard
#spec_work T-01
```

**Claude Code (CLI)**

Claude Code 채팅에서 직접 요청하세요:

```
spec_init으로 dashboard 초기화해줘
spec_todo로 요구사항 분석해줘
spec_work로 T-01 진행해줘
```

#### 5. 사용 가능한 도구

| 도구 | 설명 | 예시 |
|------|------|------|
| `spec_init` | 새 기능 스펙 프로젝트 초기화 | `spec_init으로 dashboard 초기화해줘` |
| `spec_todo` | 기획서 분석·요구사항 인터뷰 수행, 여러 모듈에 걸친 변경이면 `todo.md` 생성 전에 `architecture.md` 설계 | `spec_todo로 요구사항 분석해줘` |
| `spec_work` | 실행 모드 선택 → todo 항목 계획 수립 → 승인 → 구현 → 검증 | `spec_work로 T-01 진행해줘` |
| `get_rules` | `name` 으로 규칙·절차서·템플릿 문서 반환 — `spec-development-rules`(기본값)·`spec-implementation-rules`(R5~R9)·`codebase-wiki-authoring`·`codebase-wiki`·`change-rationale`·템플릿 4종. `section` 을 주면 한 절만 반환 | `개발 규칙 보여줘` |
| `spec_status` | 전체 feature의 todo 진행 현황 및 승인 대기 항목 표시 | `현재 스펙 현황 알려줘` |
| `spec_handoff` | 다른 개발자나 새 세션이 바로 이어받을 수 있는 인계 문서 생성 | `dashboard 인계 문서 만들어줘` |
| `spec_archive` | 완료된 feature를 `projects/`에서 `archive/`로 이동 | `dashboard 아카이브해줘` |
| `spec_search` | `_codebase/`(`generated/` 인덱스 포함)에서 코드 위치·심볼을 반환. `query` 지정 시 해당 섹션만 필터링, 생략 시 `index.md` + 헤딩 목차 반환 | `코드베이스에서 OrderService 검색해줘` |
| `spec_codebase_map` | 소스에서 `_codebase/generated/`를 재생성 (정규식 기반, LLM 미사용, 0토큰) — 파일 목록·심볼·모듈 의존 관계·디렉토리 구조 | `코드베이스 인덱스 다시 만들어줘` |
| `spec_baseline` | 작업트리(untracked 포함)를 교차 검토 기준점으로 스냅샷하고, 그 이후 변경을 diff 하거나 기준점을 삭제 — `spec_work` 교차 검토가 사용 | `T-01 검토 기준점 만들어줘` |

**도구별 역할과 기대 효과**

**`spec_init`**  
새 기능 개발을 시작할 때 호출합니다. `ai-spec/projects/<feature>/` 아래 독립된 작업 공간을 생성해 다른 기능이나 다른 개발자 파일과의 충돌 없이 작업할 수 있게 합니다. 또한 프로젝트 공용 코드베이스 위키(`ai-spec/_codebase/`)의 모듈 맵을 제안하고, 승인받으면 `spec_codebase_map`을 호출해 기계적 인덱스를 만듭니다. 해당 설정 디렉터리가 있으면 Claude Code·Codex·Copilot·Cursor용 컨텍스트 훅도 함께 설정해, 소스를 탐색하기 전에 `_codebase/`를 먼저 확인하도록 유도합니다.

**`spec_todo`**  
기획서나 요구사항이 준비된 후 실행합니다. `docs/` 폴더의 파일을 분석하고 한 번에 하나씩 묻는 인터뷰를 거쳐 `requirement.md`를 작성합니다 — 이후 문서들이 ID로 참조하는 제약 조건 표도 포함됩니다. 여러 모듈에 걸친 구조 변경(새 데이터 접근 계층, 라이브러리 교체, 3개 이상 작업에 반복되는 패턴)이면 `todo.md`를 쪼개기 전에 `architecture.md`를 먼저 작성해 승인받습니다 — 그래야 작업 단위가 임기응변이 아니라 검토된 구조를 따릅니다.

**`spec_work`**  
실제 구현을 시작하거나 이전 세션을 이어받을 때 사용합니다. 먼저 실행 모드를 선택하게 합니다 — **계획별 검토**(각 계획을 개별 승인) 또는 **전체 일괄 진행**(모드 선택 자체가 남은 작업들에 대한 일회성 사전 승인). 어느 쪽이든 계획 작성 → 승인 → 구현의 게이트를 강제하며, `tasks/T-NN-plan.md`를 먼저 작성하고 승인 전에는 구현을 차단합니다. 승인 시점의 `requirement.md`/`architecture.md`/todo 항목 스냅샷을 `Approval Baseline`으로 기록해두어, 나중에 그 파일들이 바뀌면 승인이 자동으로 무효화됩니다. 구현 시작 시 todo 항목을 즉시 `[ ] IN PROGRESS`로 표시하므로, 세션이 중단되어도 다음 세션이 계획에 적힌 변경 목록과 실제 코드 상태를 대조해 남은 범위를 판정하고 재개할 수 있습니다(별도 진행 기록 파일이 필요 없습니다). 완료된 작업은 항목별 로그 대신 feature 단위의 `summary.md` 하나에 누적됩니다. 코드 위치는 워크스페이스를 재탐색하는 대신 `_codebase/`를 참조하며, 구현 중 새로 발견한 정보는 즉시 `_codebase/`에 반영합니다.

**`get_rules`**  
AI가 개발 프로토콜을 확인해야 할 때 호출합니다. 기본값인 `spec-development-rules`는 R1~R9 절차를 다루고, `codebase-wiki-authoring`은 위키 파일 포맷과 갱신 규칙(`_codebase/`에 쓸 때만 필요), `codebase-wiki`는 위키를 읽는 방법과 코드가 왜 그렇게 됐는지 역추적하는 방법을 다룹니다. 필요한 문서만 로드하면 위키를 건드리지 않는 세션은 더 가볍게 유지됩니다.

**`spec_status`**  
여러 기능이 동시에 진행 중일 때 전체 현황을 파악하고 싶을 때 사용합니다. 모든 feature의 todo 완료율, 진행 중(`IN PROGRESS`) 항목과 대기(`TODO`) 항목을 구분해 표시하며, 승인이 필요한 plan을 한눈에 보여줘 승인 대기 항목을 놓치지 않도록 합니다.

**`spec_handoff`**  
팀원에게 작업을 인계하거나 장기간 해당 기능을 중단해야 할 때 사용합니다. 기능 목표, todo 현황, `summary.md`의 마지막 완료 항목, 진행 중인 작업의 계획된 변경사항을 하나의 문서로 정리해 새 세션이나 다른 개발자가 코드베이스 재탐색 없이 바로 이어받을 수 있게 합니다.

**`spec_archive`**  
기능 개발이 완전히 완료된 후 호출합니다. feature 폴더를 `ai-spec/archive/`로 이동시켜 `projects/`를 활성 작업만 남긴 상태로 유지합니다. 미완료 todo가 있거나 동명 아카이브가 이미 존재하면 차단됩니다.

**`spec_search`**  
`_codebase/`를 직접 열지 않고도 파일 위치나 심볼을 빠르게 조회할 때 사용합니다. `query` 키워드를 지정하면 해당 내용이 포함된 섹션만 반환합니다. `query` 없이 호출하면 `index.md`와 나머지 위키 파일의 헤딩 목차만 반환하므로(전체 덤프가 아님), 무엇이 있는지 먼저 파악한 뒤 상세는 query로 조회할 수 있습니다.

**`spec_codebase_map`**  
위키에서 기계적으로 도출되는 절반인 `_codebase/generated/`(파일 목록, 내보낸 심볼, 모듈 의존 관계 그래프, 디렉토리 구조)를 재생성합니다. 정규식 기반이라 LLM이 관여하지 않으므로 호출 비용이 사실상 0에 가깝고, 신선도 판정 없이 위키를 읽기 직전마다 재호출됩니다. 위키의 나머지 절반(모듈 맵, 모듈 고유 패턴, 컨벤션, 주의사항)은 판단이 필요한 영역으로 에이전트가 작성하며, 이 도구가 만들지 않습니다. 전체 재생성 외에 파일을 쓰지 않는 조회 모드가 셋 있습니다. `survey`(디렉터리별 소스 수와 서드파티·빌드 산출물 후보, `index.md` 없이도 가능), `where`(이름·API 경로 목록의 정의 줄 범위와 참조 위치), `module`/`unmapped` 진단입니다.

**`spec_baseline`**  
`spec_work` 교차 검토가 사용합니다. `create`는 tracked·untracked 파일을 모두 담은 작업트리 스냅샷을 index·작업트리를 건드리지 않고 `refs/spec-baseline/<feature>/<label>` 에 고정하고, `diff`는 그 이후 변경(spec 폴더 제외)을 목록 또는 내용으로 보여주며, `drop`은 삭제합니다. 스냅샷은 파일 내용을 git 객체로 남기므로 비밀 파일로 보이는 새 파일(`.env`·`*.pem` 등)이나 5MB 초과 파일이 있으면 만들지 않고 멈춥니다(exit 4).

#### 6. 워크플로우

> 그림으로 보기: [전체 흐름 다이어그램](docs/workflow.md)

1. `spec_init`으로 프로젝트 **초기화**
   - `ai-spec/projects/{project-name}/` 폴더 생성, `requirement.md` 템플릿 및 선택적 `docs/` 폴더 생성
   - `ai-spec/_codebase/`의 모듈 맵을 제안하고, 승인되면 `spec_codebase_map`을 호출해 기계적 인덱스(파일 목록·심볼·의존 관계)를 생성
   - 해당 설정 디렉터리가 있으면 IDE 컨텍스트 훅(Claude Code / Codex / Copilot / Cursor)을 설정

2. **기획서 업로드** (선택)
   - PDF, 이미지 등 기획 파일을 `ai-spec/projects/{project-name}/docs/`에 복사

3. **`spec_todo` 실행** — 기획서 분석 및 스펙 파일 생성
   - docs를 읽고 한 번에 하나씩 묻는 인터뷰를 진행한 뒤 `requirement.md`(ID 태그가 붙은 제약 조건 표 포함) 작성 — AI가 계속 진행 전 검토 요청
   - UI 변경이 포함된 경우 `preview.html` 미리보기를 생성하고 브라우저에서 열어 검토 요청
   - 여러 모듈에 걸친 구조 변경이면 `architecture.md`(구조 결정·기각한 대안·전환 전략)를 작성해 작업을 쪼개기 **전에** 승인을 받음 — 그래야 작업 단위가 임기응변이 아니라 검토된 구조를 따름. 단일 모듈 변경이면 완전히 건너뜀
   - 심플한 작업 목록 `todo.md` 생성 (T-01, T-02, …)
   - 화면 흐름·API 통합 검증이 필요한 항목은 E2E 항목(예: `T-01E`)이 함께 생성되며, 대응 구현 항목(`T-01`) 완료 후에만 진행됨
   - `requirement.md`가 이미 있으면 분석 내용을 기존 요구사항 아래에 추가

4. **`spec_work` 실행** — 각 작업 구현
   - AI가 먼저 실행 모드를 선택하게 함 — **계획별 개별 검토** 또는 **전체 일괄 진행**(모드 선택 자체가 남은 작업의 일회성 사전 승인이 됨)
   - AI가 선택된 작업의 `tasks/T-NN-plan.md`를 작성하고 승인 요청(일괄 모드가 이미 커버하는 경우는 제외)
   - 계획 파일을 직접 검토 — 수정이 필요하면 `User Feedback` 섹션에 내용 입력 후 `수정` 응답
   - `승인` 또는 `진행해`를 입력하거나 `Approval Status`를 `[승인]`으로 직접 바꾸면 구현 시작. 승인 시 서버가 `Approval Baseline`(그 시점의 `requirement.md`/`architecture.md` 수정 시각 + todo 항목 스냅샷)도 함께 기록해, 나중에 그 파일들을 수정하면 승인이 조용히 낡는 대신 정확히 무효화됨
   - 승인 게이트를 서버 레벨에서 강제 적용 — 계획이 `Approval Status = [승인]`이 아니면 `spec_work`는 구현 절차 대신 차단 안내를 반환하므로 승인 전에는 코드가 작성되지 않음. todo 인자를 생략해도(서버가 활성 todo를 판정) 게이트가 적용되며, `Approval Status` 라인이 없거나 형식이 잘못되면 **안전하게 차단**함
   - 구현 시작 시 가장 먼저 todo 항목 상태를 `[ ] IN PROGRESS`로 표시 — 세션이 중단되어도(토큰 한도 등) 다음 세션이 계획에 적힌 변경사항과 실제 코드 상태를 대조해 감지·재개 가능
   - 계획과 달라진 부분은 조용히 덮어쓰지 않고 태그(`[실패]`/`[확인]`/`[변경 대상 추가]`/…)와 함께 계획의 `구현 중 변경` 로그에 추가되어 판단 근거가 남음

5. 새 세션에서 `spec_work`를 호출하면 **언제든 재개** 가능
   - AI가 todo.md에서 `IN PROGRESS` 항목을 먼저 찾아 해당 작업으로 이동한 뒤, 계획의 변경 로그를 실제 코드베이스(`git status`/`git diff`)와 대조해 남은 범위를 판정 — 낡을 수 있는 별도 진행 파일이 없음
   - `_codebase/`가 누적된 코드 위치·패턴 지식을 제공하여 매 세션·기능마다 처음부터 코드베이스를 재탐색하지 않아도 됨

6. 이후 작업은 3~4단계 반복. 완료된 작업마다 feature 단위 `summary.md`에 섹션이 하나씩 추가되어, 검수자가 무엇이 왜 바뀌었는지 확인할 유일한 문서가 됨

7. **작업 인계** 시 인계 문서 요청
   - `spec_handoff`가 기능 목표, todo 현황, `summary.md`의 마지막 완료 항목, 진행 중인 작업의 계획된 변경사항을 하나의 문서로 생성

8. **기능 완료** 후 아카이브하여 `projects/` 정리
   - `spec_archive`가 폴더를 `ai-spec/archive/`로 이동 — 미완료 todo가 있거나 동명 아카이브가 이미 존재하면 차단

#### 7. 생성 폴더 구조

```
ai-spec
├─ _codebase/                      # 프로젝트 공용 코드베이스 위키 (전체 기능 공유)
│   ├─ index.md                    # 모듈 맵 (사람/에이전트 승인), 프로젝트 개요, 주요 흐름
│   ├─ modules/
│   │   └─ <domain>.md             # 도메인별: 역할 + 모듈 고유 패턴 (판단 기반 작성)
│   ├─ conventions.md              # 공통 컨벤션, 네이밍 규칙, 아키텍처 패턴
│   ├─ gotchas.md                  # 암묵적 제약·주의사항 (사람 작성 / 코드에서 검증된 항목)
│   ├─ .mapignore                  # (선택) .gitignore로 표현할 수 없는, 인덱스에서 뺄 경로
│   └─ generated/                  # spec_codebase_map 이 기계적으로 생성 — 직접 수정 금지
│       ├─ summary.md              # 스캔 범위, 제외 내역, 모듈별 심볼 추출 커버리지
│       ├─ dependencies.md         # 모듈 의존 관계 그래프 (import 수준, SSOT)
│       ├─ tree.md                 # 디렉토리 구조
│       └─ modules/<domain>.md     # 모듈별 파일 목록, 내보낸 심볼, 외부 의존성
├─ templates/                      # (선택) 커스텀 템플릿
│   ├─ requirement.md              # 커스텀 요구사항 템플릿
│   └─ todo.md                     # 커스텀 todo 템플릿
└─ projects/
    └─ <feature>                   # 기능별 프로젝트 폴더
        ├─ requirement.md          # 요구사항 문서 (Single Source of Truth), ID 태그 제약 조건 표 포함
        ├─ architecture.md         # (조건부) feature 전체를 관통하는 구조 결정 + 기각한 대안 — 여러 모듈에 걸친 변경일 때만
        ├─ preview.html            # UI 미리보기 (UI 변경이 포함된 경우 생성)
        ├─ todo.md                 # AI가 생성한 작업 목록
        ├─ summary.md              # feature 단위 변경 로그 — 완료된 작업마다 섹션 추가
        ├─ docs/                   # 원본 기획 파일 (PDF, 이미지 등)
        └─ tasks/
            └─ T-NN-plan.md        # 작업별 설계 의도, 구현 방법, 승인 상태 (E2E 작업: T-NNE-plan.md)
```

**에이전트**: 플러그인은 `agents/` 에 에이전트 정의 셋도 함께 제공합니다. `spec-scaffolder`(승인된 모듈 맵으로 위키를 백그라운드에서 작성), `spec-implementer`(todo 항목 하나의 plan·구현·검증·기록), `spec-verifier`(분리된 컨텍스트의 교차 검토, 코드를 고치지 않음)입니다. `spec_work`는 위임할지 현재 세션에서 진행할지 묻습니다. MCP 만 설치하면 에이전트를 쓸 수 없어 현재 세션이 직접 수행하며, 승인 게이트는 같습니다.

**`_codebase/` 역할**: 두 종류의 파일로 나뉩니다. `generated/**`는 `spec_codebase_map`을 호출할 때마다 처음부터 다시 만들어지므로(정규식 기반, LLM 미사용, 사실상 무료) 절대 손으로 고치지 않습니다 — 틀린 내용이 있으면 그 파일이 아니라 모듈 맵을 고칩니다. 나머지는 전부 판단이 필요한 영역이라 에이전트가(`gotchas.md`는 사람이) 작성하며, 근거가 되는 판단이 바뀔 때만 변경됩니다. 이 구분 덕분에 파일·심볼·의존성 데이터는 토큰 비용 없이 항상 최신이고, 도출하기 어려운 지식(모듈 경계를 그렇게 정한 이유, 따르는 패턴)은 세션을 넘어 지속됩니다.

**커스텀 템플릿**: `ai-spec/templates/requirement.md` 또는 `ai-spec/templates/todo.md`를 추가하면 기본 내장 형식 대신 직접 정의한 템플릿을 사용할 수 있습니다.

> **포맷 계약**: `spec_status`·`spec_work`·`spec_handoff`·`spec_archive` 도구가 이 파일들을 파싱하므로, 커스텀 템플릿도 파싱 가능한 구조는 유지해야 합니다.
> - `todo.md` — 각 항목은 `## [T-NN] 제목` 헤딩으로 시작하고, `[ ] TODO`·`[ ] IN PROGRESS`·`[x]` 중 하나를 포함하는 `상태` 라인이 있어야 함
> - `tasks/T-NN-plan.md` — `Approval Status` 라인 다음에 `[대기]`(대기) 또는 `[승인]`(승인)이 와야 함. 없거나 형식이 잘못되면 `spec_work`가 안전하게 구현을 차단함. 승인된 계획에는 승인 당시 입력을 기록한 `Approval Baseline`도 함께 있어야 함
> - `requirement.md` — `## 기능 목표` 헤딩을 유지해야 `spec_handoff`가 기능 목표를 추출할 수 있음
>
> 이 포맷 이전에 작성된 spec(작업별 `<T-NN>-<요약>/{plan.md,update.md}` 폴더 형식)도 계속 동작합니다 — `tasks/T-NN-plan.md`가 없으면 `spec_work`가 구버전 경로로 폴백하고, 번들 스킬이 처음 손댈 때 이관합니다. 전체 계약은 `get_rules`(`name: "spec-development-rules"`)의 "포맷 계약"을, 이관 규칙은 "기존 spec 하위 호환"을 참고하세요.

#### 8. 참고 사항

- `ai-spec/_codebase/`는 지속적인 코드베이스 지식 베이스 역할을 합니다. `spec_init`으로 한 번 구축해두면, 이후 모든 기능과 작업에서 워크스페이스 재탐색 없이 참조할 수 있어 프로젝트가 성장할수록 토큰 절약 효과가 커집니다.
- `_codebase/`는 모든 feature가 공유하는 파일입니다. 여러 개발자가 같은 모듈을 동시에 작업하면 `generated/**`에서 git merge 충돌이 날 수 있습니다 — 이 파일들은 손으로 병합하지 말고, 머지가 끝난 뒤 `spec_codebase_map`을 다시 호출해 머지된 코드에서 재생성하세요(소스의 순수 함수이므로 재생성한 결과만이 정답입니다). `index.md`/`modules/**`/`conventions.md`/`gotchas.md`는 판단 기반 문서라 정상적으로 병합됩니다.
- 컨텍스트가 너무 길어지면 AI 정확도가 저하될 수 있습니다. 각 TODO 항목마다 새 세션을 시작하는 것을 권장합니다. 작업 번호를 직접 전달하면 (예: `spec_work T-02`) 해당 항목으로 바로 이동합니다.
- `_codebase/generated/`는 git 기준 신선도 판정 없이 `spec_codebase_map`을 호출할 때마다 전체를 다시 만듭니다 — 정규식 스캔이라 LLM이 관여하지 않으므로 재실행 비용이 수백 밀리초·0토큰이며, 내용이 실제로 바뀐 경우에만 파일을 씁니다(변경이 없으면 어시스턴트의 프롬프트 캐시를 깨지 않습니다). git 유무와 무관하게 동작하며, git이 없으면 파일시스템을 직접 순회하는 방식으로 폴백합니다(이때 `.gitignore`가 반영되지 않으므로 `.mapignore`로 보완하세요).
- **토큰 효율**: TODO 항목마다 새 세션을 시작하고(긴 컨텍스트는 정확도를 떨어뜨리고 비용을 늘림), 위키 전체를 덤프하는 대신 `query`를 지정해 `spec_search`를 호출하며, `_codebase/` 항목을 간결하고 표 중심으로 유지해 프로젝트가 커져도 탐색·검색 비용이 낮게 유지되도록 하세요.
- **스킬 컨텍스트 재사용**: `get_rules`를 세션당 한 번만 가져오듯, 이미 컨텍스트에 있는 스킬은 다시 가져오지 않습니다. `spec_work`는 승인 게이트를 확인하기 위해 재호출이 필요하다는 점에서 예외인데, 이때는 `skill_loaded=true`를 전달하면 서버가 게이트 판정만 반환하고 스킬 본문은 생략합니다. 번들된 스킬이 이를 자동으로 지시합니다.

---

## 업데이트

새 버전이 출시된 경우 설치 방식에 따라 업데이트합니다.

**Claude Code**

설치 명령어를 다시 실행하면 최신 버전으로 교체됩니다.

```sh
/plugin marketplace add blue03183/spec-tools-mcp
/plugin install spec-tools-mcp@spec-tools-mcp-marketplace
```

**VS Code / GitHub Copilot (플러그인)**

설치 시와 동일하게 진행합니다. 기존 플러그인이 최신 버전으로 교체됩니다.

1. **Command Palette** 열기 (`Cmd+Shift+P` / `Ctrl+Shift+P`)
2. **Chat: Install Plugin From Source** 실행
3. 동일한 URL 붙여넣기: `https://github.com/blue03183/spec-tools-mcp`

**npx 기반 (Codex CLI, Cursor, 기타 IDE)**

`npx -y` 기반 설정은 서버 시작 시 최신 버전을 자동으로 가져옵니다. 별도 작업이 필요 없습니다.

오래된 버전이 계속 사용되는 경우 아래 명령으로 캐시를 갱신하세요.

```bash
npx --yes spec-tools-mcp@latest
```

**로컬 설치 (`npm install --save-dev`)**

```bash
npm update spec-tools-mcp
```

업데이트 후에는 AI 에이전트를 재시작하세요.

---

## 기여하기

기여는 언제나 환영합니다! 버그를 발견하거나 기능 요청이 있으시면 [이슈를 등록](https://github.com/blue03183/spec-tools-mcp/issues)해주세요. Pull Request도 적극 환영합니다.


## 라이선스

MIT
