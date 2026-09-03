---
name: spec-init
description: 'Spec-Driven Development 프로젝트 초기화. ai-spec/projects 하위에 feature 폴더를 만들고 requirement.md 템플릿·docs/ 폴더·코드베이스 위키(_codebase/)를 셋업한다. spec 초기화, spec 생성, 새 기능 시작 요청 시 사용. 자체 절차에서는 docs 분석·todo 작성을 하지 않으며, 초기화 후 사용자 동의가 있으면 현재 requirement 상태에 맞는 spec-todo 절차로 이어간다.'
argument-hint: "feature 폴더명 (예: dashboard, order-management). 생략 시 AI가 feature명과 기획서 유무를 먼저 확인한다."
---

# Spec 프로젝트 초기화 스킬

## 역할

신규 기능 개발의 출발점을 구조화하는 설계자로서, feature 의 범위와 목적을 명확히 정의하고 이후 스킬들이 일관되게 참조할 spec 폴더 구조를 확립한다.

## 개요

`ai-spec/projects/<feature>/` 폴더 구조를 확인하고 생성한다.
`requirement.md` 템플릿과 필요 시 `docs/` 폴더, 코드베이스 위키를 셋업하는 것까지가 이 스킬의 범위다.

docs 분석 및 requirement.md 본문 작성, todo.md 생성은 **spec-todo 스킬**이 담당한다.

## 입력

feature 폴더명을 인자로 받는다. (예: `dashboard`, `order-management`)
전달되지 않으면 Step 1 에서 인터뷰해 feature명을 정한다.

## When to Use

- 새로운 기능 개발을 spec 기반으로 시작할 때
- `ai-spec/projects/<feature>/` 폴더와 `requirement.md` 를 처음 만들 때
- 기획서나 참고 문서를 보관할 `docs/` 폴더를 준비할 때

트리거 문장 예시
```
spec 초기화해줘
새 기능 시작할게
spec 생성해줘
```

---

## Step 0 — 규칙 로드 (필수)

이 스킬의 절차·문서 포맷은 `spec-development-rules` 규칙이 정본이다. 규칙은 상시 로드되지 않으므로 Procedure 진입 전에 `get_rules` 도구로 확보한다.

1. 이미 세션 컨텍스트에 규칙 내용이 있으면 **다시 호출하지 않는다.**
2. 없으면 `get_rules()` (인자 없음 → `spec-development-rules` 기본값)를 호출한다.

이 스킬이 규칙에서 참조하는 섹션은 다음과 같다.

| 참조 섹션 | 쓰이는 곳 |
|-----------|----------|
| `Common — 스킬 공통 규칙` (사용자 확인 방식) | 전체 확인 질문 |
| `Common > 다음 스킬로 이어가기` | Step 7 |
| `Spec Workspace` (폴더 구조) | Step 2 |
| `커스텀 템플릿` · `requirement.md 템플릿` | Step 6 |

**코드베이스 위키 규칙도 함께 확보한다.** 위키 파일 포맷과 트리거별 갱신 범위는 `spec-development-rules` 가 아니라 **`get_rules(name="codebase-wiki-authoring")`** 이 정본이다. 이 스킬은 위키를 **생성**하는 유일한 스킬이므로 Step 3 을 수행하려면 반드시 필요하다.

| 참조 섹션 (`codebase-wiki-authoring`) | 쓰이는 곳 |
|-----------|----------|
| `판단 문서와 생성 문서` | Step 3 |
| `파일 포맷` (특히 `index.md 포맷 > 모듈 맵 작성 규칙`, `.mapignore 포맷`) | Step 3 |
| `generated/ — 도구 산출물` | Step 3 |
| `갱신 규칙 > spec-init 실행 시` · `모든 트리거 공통 — 위키가 없으면 갱신하지 않는다` | Step 3 |
| `갱신 규칙 > 모든 트리거 공통 — 인덱스 재생성` · `도구를 쓸 수 없을 때 폴백` | Step 3 |

---

## Procedure — 신규 프로젝트 초기화

### Step 1 — Feature명 확인

인자로 feature명이 전달된 경우 그대로 사용하고, 기획서 유무만 확인한다.
전달되지 않은 경우 **확인 질문**으로 기능 요약을 먼저 받는다.

```
어떤 기능을 시작할까요? 한 줄로 알려주세요.
(예: 주문 목록 화면에 필터 추가)
```

이어서 **확인 질문**으로 기획서 유무를 확인한다.

```
기획서나 참고 문서(PDF, 이미지, 엑셀 등)가 있나요?

  1) 있음 (docs/ 폴더를 만들어 드립니다)
  2) 없음

번호 또는 내용으로 답해주세요.
```

feature명은 `ai-spec/projects/` 하위 폴더명이 되므로 **영문 소문자 + 하이픈** 으로 정리한다.
사용자가 폴더명을 직접 주지 않았으면 기능 요약을 바탕으로 영문명을 제안하고 확인받는다.

---

### Step 2 — 폴더 구조 생성

폴더 구조는 규칙의 `Spec Workspace` 를 따른다.
각 항목의 존재 여부를 개별로 확인하고 없는 경우에만 생성한다. 결과를 생성됨/유지됨으로 나눠 Step 7 보고에 쓴다.

| 항목 | 없는 경우 | 있는 경우 |
|------|-----------|-----------|
| `ai-spec/projects/<feature>/` | 생성 → 생성됨 | 유지됨 |
| `docs/` | Step 1 에서 기획서가 있다고 답한 경우에만 생성 → 생성됨 | 유지됨 |

`requirement.md` 는 Step 6 에서 처리한다. 이 단계에서는 **존재 여부만 확인**해 두고 생성하지 않는다. 이미 있으면 유지됨으로 기록한다.

이후 Step 3 → Step 4 → Step 5 → Step 6 순으로 진행한다.
`docs/` 를 이번에 **새로 생성한 경우에만** Step 5 를 수행하고, 이미 있었거나 기획서가 없으면 Step 5 를 건너뛴다.

---

### Step 3 — _codebase/ 초기화 또는 갱신

판단 문서와 생성 문서의 구분·포맷·트리거별 갱신 범위는 `get_rules(name="codebase-wiki-authoring")` 이 정본이다. 포맷을 확인하지 않고 임의 구조로 만들지 않는다.

**위키는 만드는 주체가 다른 두 종류다.** 파일 목록·심볼·모듈 의존 관계·디렉토리 구조는 `generated/` 에 **`spec_codebase_map` 도구가** 만들고, 모듈 맵·모듈 패턴·컨벤션은 **에이전트가 판단해** 판단 문서에 쓴다. 이 스킬이 할 일은 후자를 확정하는 것이고(모듈 맵은 사용자 승인을 받는다), 전자는 도구를 호출하면 끝난다.

**따라서 전체 코드를 읽지 않는다.** 디렉토리 구조와 규모만 보고 모듈 경계를 제안하는 데까지가 에이전트의 일이다.

`ai-spec/_codebase/index.md` 존재 여부로 분기한다.

**없는 경우 — 모듈 맵 확정 후 생성**

1. 프로젝트 루트 디렉토리 구조와 **디렉토리별 소스 파일 수**를 파악한다. (규칙 `R3` 의 탐색 제외 디렉토리 적용)
2. **서드파티·빌드 산출물을 먼저 가른다.** 큰 디렉토리의 이름을 훑어 vendored 라이브러리(`ckeditor`·`datatables` 등)나 빌드 산출물이 섞여 있는지 본다. 서드파티 안에 자체 제작 코드가 있으면 `.mapignore` 의 `!` 부정으로 되살린다.
3. 위키를 만들지 확인한다. **확인 질문**으로 묻는다.

   ```
   소스 파일이 약 N개, 모듈 후보가 M개입니다. 코드베이스 위키를 만들까요?

     1) 생성 (모듈 맵을 제안하고 확인받은 뒤 인덱스를 생성)
     2) 위키 생성 생략 (이후 spec 작업은 직접 탐색만 수행)

   번호 또는 내용으로 답해주세요.
   ```

   인덱스 생성 자체는 LLM 을 쓰지 않아 토큰이 들지 않는다(`spec_codebase_map` 은 정규식 스캔이다). 그래도 묻는 이유는 **모듈 맵이 사용자가 승인할 대상**이기 때문이다. 모듈 경계는 되돌리는 비용이 크고 이후 모든 인덱스가 여기에 묶인다.

   **"위키 생성 생략" 을 선택하면 `ai-spec/_codebase/` 자체를 만들지 않고 Step 3 을 즉시 종료해 Step 4 로 간다.** 아래 4번 이후를 실행하지 않는다. 빈 `index.md` 를 남기면 다음 실행이 "있는 경우" 로 잘못 분기해 빈 위키가 영구히 유지된다. 폴더가 없어야 이후 스킬이 위키 없음으로 판정해 직접 탐색으로 넘어간다. (`codebase-wiki-authoring` 의 `갱신 규칙 > spec-init 실행 시`)

   **`spec-todo`·`spec-work`도 위키를 만들지 않는다.** 두 스킬의 반영 지시에는 위키 없음 가드가 걸려 있다. (`codebase-wiki-authoring` 의 `갱신 규칙 > 모든 트리거 공통 — 위키가 없으면 갱신하지 않는다`) 그 가드가 없으면 이번 feature 관련 모듈만 담긴 불완전한 모듈 맵이 생겨, 위 문단이 막으려던 오분기를 다른 경로로 만든다.

4. **모듈 맵을 제안하고 확인받는다.** 기능·책임 단위로 나누고(디렉토리 구조를 그대로 옮기지 않는다), 한 모듈이 150개 파일을 넘으면 쪼갠다.

   ```
   아래 모듈 경계를 제안합니다. 이대로 진행할까요?

     | 경로 패턴 | 모듈 | 설명 |
     ...

   수정할 부분이 있으면 알려주세요.
   ```

   모듈명은 **파일명으로 쓸 수 있어야 한다.** `generated/modules/<모듈명>.md` 가 만들어지기 때문이다. `(공통)` 처럼 "모듈 아님" 을 뜻하는 표기를 쓰면 그 파일들이 미분류로 빠진다.

5. 판단 문서를 `codebase-wiki-authoring` 의 `파일 포맷` 대로 생성한다.
   - `index.md` — 확정한 모듈 맵 + 프로젝트 개요. `주요 실행 흐름` 은 아직 판단할 근거가 없으면 `(작성 필요)` 로 둔다
   - `modules/<domain>.md` — 역할만 채우고 `모듈 패턴` 은 알게 될 때 채운다. **파일·심볼 목록을 적지 않는다**
   - `conventions.md` — 인접 파일에서 확인된 네이밍·구조만
   - `gotchas.md` — 헤더와 작성 기준 안내만 담은 **빈 템플릿**
   - `.mapignore` — 2번에서 가른 서드파티·산출물 경로 (없으면 만들지 않아도 된다)
6. **`spec_codebase_map` 도구를 호출해 인덱스를 생성한다.**
7. 결과의 경고를 처리한다. **미분류 파일**이 있으면 모듈 맵에 행을 추가할지 `.mapignore` 로 뺄지 판정하고, 고쳤으면 6번을 다시 호출한다. **저커버리지 모듈**은 그 사실을 보고에 남긴다(이후 작업이 그 모듈은 직접 탐색으로 확인해야 한다).
8. `last-synced.md` 를 만든다. 트리거는 `spec-init <feature>` 로 적는다. feature 를 빼면 나중에 어느 작업이었는지 추적할 수 없다.

**있는 경우 — 인덱스만 갱신**

1. **기존 모듈 맵·역할·모듈 패턴·컨벤션을 자동으로 바꾸지 않는다.** 이미 확정된 판단이다. 단 실행 이력인 `last-synced.md` 는 갱신한다(4번).
2. **`spec_codebase_map` 도구를 호출해 인덱스를 재생성한다.**
3. 결과의 경고를 사용자에게 알린다. 미분류 파일이 있으면 모듈 맵을 보완할지 확인하고, **승인받은 경우에만** 고친 뒤 다시 호출한다. (`codebase-wiki-authoring` 의 `갱신 규칙 > 모든 트리거 공통 — 모듈 경계 변경은 사용자 확인`)
4. `last-synced.md` 를 갱신한다. (트리거: `spec-init <feature>`, 기준 커밋 표기는 같은 규칙의 `last-synced.md 포맷` 을 따른다)

도구를 쓸 수 없으면 `codebase-wiki-authoring` 의 `갱신 규칙 > 도구를 쓸 수 없을 때 폴백` 을 따른다. **`generated/` 를 손으로 만들지 않는다.**

결과(생성됨 / 갱신됨 / 생략 / 인덱스 재생성 불가)를 Step 7 보고에 포함한다.

---

### Step 4 — AI 어시스턴트 컨텍스트 훅 설정

`_codebase/` 신규 생성 여부와 무관하게 항상 실행한다. 각 플랫폼의 훅·지시문은 이미 설정된 경우 건너뛰는 멱등 방식으로 적용하므로, 반복 실행해도 중복 추가되지 않는다. (첫 실행 때 감지되지 않았거나 누락된 플랫폼이 이후 추가된 경우에도 다음 `spec-init` 실행에서 보강된다.)

프로젝트 루트에서 아래 각 플랫폼의 존재 여부를 확인하고, 해당하는 것에만 적용한다. 여러 개가 감지되면 모두 적용한다. 아무것도 없으면 이 단계를 건너뛴다.

---

**Claude Code** — `.claude/` 디렉토리가 존재하는 경우

`.claude/settings.json` 을 다음 절차로 병합한다.

1. 파일이 없으면 아래 JSON 전체를 새로 작성한다.
2. 파일이 있으면 기존 JSON 을 읽고 아래 두 항목을 추가한다.
   - `hooks.PreToolUse` 배열에 `matcher: "Read"` 항목이 이미 없는 경우에만 추가한다.
   - `hooks.PostToolUse` 배열에 `matcher: "Edit"`, `matcher: "Write"` 항목이 각각 없는 경우에만 추가한다.
   - 이미 동일한 `matcher` 가 존재하면 해당 항목은 건너뛴다. 기존 훅은 절대 덮어쓰지 않는다.

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Read",
        "hooks": [
          {
            "type": "command",
            "command": "cat | node -e \"let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const f=(JSON.parse(s).tool_input||{}).file_path||'';const exts=['.ts','.tsx','.js','.jsx','.mjs','.cjs','.py','.java','.go','.rb','.rs','.php','.cs','.kt','.swift','.cpp','.cc','.c','.h','.hpp','.scala','.vue','.svelte'];if(f&&exts.some(e=>f.endsWith(e))&&!f.includes('ai-spec/'))console.log('[코드베이스] 소스 파일 탐색 전 ai-spec/_codebase/index.md 를 먼저 확인하세요 — 모듈 상세: ai-spec/_codebase/modules/')}catch(e){}})\" 2>/dev/null; exit 0"
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "Edit",
        "hooks": [
          {
            "type": "command",
            "command": "cat | node -e \"let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const f=(JSON.parse(s).tool_input||{}).file_path||'';if(f&&!f.includes('ai-spec/'))console.log('[위키 동기화] 소스 파일 변경됨 → ai-spec/_codebase/ 업데이트 필요한지 확인하세요.')}catch(e){}})\" 2>/dev/null; exit 0"
          }
        ]
      },
      {
        "matcher": "Write",
        "hooks": [
          {
            "type": "command",
            "command": "cat | node -e \"let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const f=(JSON.parse(s).tool_input||{}).file_path||'';if(f&&!f.includes('ai-spec/'))console.log('[위키 동기화] 새 소스 파일 생성됨 → ai-spec/_codebase/ 위키 추가 필요한지 확인하세요.')}catch(e){}})\" 2>/dev/null; exit 0"
          }
        ]
      }
    ]
  }
}
```

---

**Codex** — `AGENTS.md` 또는 `.codex/` 디렉토리가 존재하는 경우

`AGENTS.md`에 아래 섹션이 없으면 추가한다. 파일이 없으면 생성한다.

```markdown
## 코드베이스 위키 활용 (spec-tools-mcp)

- 소스 파일을 직접 탐색하기 전에 `ai-spec/_codebase/index.md`를 먼저 확인하세요.
- 모듈별 상세는 `ai-spec/_codebase/modules/` 참조.
- 소스 파일 수정 후에는 `ai-spec/_codebase/` 위키 업데이트 필요 여부를 확인하세요.
```

---

**VS Code Copilot Chat** — `.github/copilot-instructions.md`가 존재하는 경우

해당 파일에 아래 섹션이 없으면 추가한다.

```markdown
## 코드베이스 위키 활용 (spec-tools-mcp)

- 소스 파일을 직접 탐색하기 전에 `ai-spec/_codebase/index.md`를 먼저 확인하세요.
- 모듈별 상세는 `ai-spec/_codebase/modules/` 참조.
- 소스 파일 수정 후에는 `ai-spec/_codebase/` 위키 업데이트 필요 여부를 확인하세요.
```

---

**Cursor** — `.cursor/` 디렉토리가 존재하는 경우

`.cursor/rules/spec-tools-mcp.mdc`를 생성한다. 이미 있으면 건너뛴다.

```markdown
---
alwaysApply: true
---

## 코드베이스 위키 활용 (spec-tools-mcp)

- 소스 파일을 직접 탐색하기 전에 `ai-spec/_codebase/index.md`를 먼저 확인하세요.
- 모듈별 상세는 `ai-spec/_codebase/modules/` 참조.
- 소스 파일 수정 후에는 `ai-spec/_codebase/` 위키 업데이트 필요 여부를 확인하세요.
```

---

각 플랫폼별 결과(추가됨/이미 설정됨/건너뜀)를 Step 7 보고에 포함한다.

---

### Step 5 — 기획서 배치 안내 (docs/ 를 새로 생성한 경우만)

**확인 질문**으로 배치를 안내하고 응답을 기다린다.

```
ai-spec/projects/<feature>/docs/ 폴더가 준비되었습니다.
기획서(PDF, 이미지, 문서 등)를 위 폴더에 복사한 후 답해주세요.

  1) 파일 복사 완료
  2) 나중에 추가할게요 (docs 분석 생략)

번호 또는 내용으로 답해주세요.
```

어떤 선택이든 Step 6 으로 이동한다.

---

### Step 6 — requirement.md 생성

Step 2 에서 이미 존재로 확인된 경우 이 단계를 건너뛴다. **기존 파일은 덮어쓰지 않는다.**

없는 경우에만 템플릿을 생성한다. 템플릿 선택 규칙과 기본 템플릿은 규칙의 `커스텀 템플릿` · `requirement.md 템플릿` 을 따른다.
각 섹션은 `(작성 필요)` 로 두고, 첫 줄의 규칙 참조 주석과 `docs/` 상태에 맞는 `참고 문서` 안내를 포함한다.
`제약 조건` 은 표 형태이므로 규칙의 템플릿에 있는 안내 주석과 플레이스홀더 행을 그대로 옮긴다. **섹션을 빼지 않는다.** 이 자리가 없으면 `spec-todo` 인터뷰에서 확정한 제약이 갈 곳이 없다. (규칙 `포맷 계약 > requirement.md 계약`)

---

### Step 7 — 완료 보고 및 이어가기 확인

Step 2 의 생성됨/유지됨 목록, Step 3 의 위키 결과, Step 4 의 훅 설정 결과를 함께 출력한다. 해당 항목이 없는 섹션은 표시하지 않는다.

```
spec 프로젝트 초기화 결과:

생성됨:
  ai-spec/projects/<feature>/requirement.md
  ai-spec/projects/<feature>/docs/

유지됨 (이미 존재):
  ai-spec/projects/<feature>/

코드베이스 위키:
  ai-spec/_codebase/            (신규 생성 / 갱신됨 / 생성 생략)
  ai-spec/_codebase/generated/  모듈 N개 · 소스 M개  (미분류 K개 / 저커버리지: <모듈명>)

AI 어시스턴트 컨텍스트 훅:
  .claude/settings.json  (추가됨 / 이미 설정됨 / 건너뜀 중 하나 표시. 감지된 다른 플랫폼도 함께)
```

미분류 파일이나 저커버리지 모듈이 없으면 괄호 안을 생략한다. 있으면 그대로 남긴다. **이후 작업이 그 모듈은 직접 탐색으로 확인해야 하므로 여기서 알려야 한다.**

Step 6 이후 `requirement.md` 상태를 읽고 다음 진입점을 정한다. `spec-init` 을 반복 실행했더라도 기존 문서를 신규 템플릿으로 간주하지 않는다.

| 현재 상태 | 이어가기 대상 |
|-----------|--------------|
| 이번에 새로 만들었거나, 본문에 `(작성 필요)`가 남았거나, 필수 본문이 비어 있음 | `spec-todo` Procedure A — 기획서 분석·인터뷰로 requirement 확정 |
| requirement 본문이 확정됨 | `spec-todo` Procedure B (**B-1 부터**) — docs 반영 여부와 todo 신선도·아키텍처 상태 확인 후 todo 생성 또는 유지 |

두 번째 경로에서 `todo.md` 가 이미 있어도 `spec-work` 로 바로 건너뛰지 않는다. Procedure B의 B-2가 requirement·architecture 변경과 기존 todo 상태를 대조해야 완료·진행 상태와 승인 기록을 안전하게 보존할 수 있다.

상태에 맞춰 **확인 질문**을 하나만 보낸다.

**requirement 확정이 필요한 경우**

```
이어서 requirement.md 를 확정할까요?
(사용자 인터뷰 → 필요 시 아키텍처 설계 → todo.md 생성)

  1) 지금 진행
  2) 나중에 (`spec_todo` 도구로 직접 호출)

번호 또는 내용으로 답해주세요.
```

**requirement가 이미 확정된 경우**

```
이어서 todo.md 상태를 확인하고 다음 단계를 진행할까요?
(docs 반영 여부 → todo 신선도·아키텍처 상태 확인 → todo 생성 또는 유지)

  1) 지금 진행
  2) 나중에 (`spec_todo` 도구로 직접 호출)

번호 또는 내용으로 답해주세요.
```

- Step 5 에서 "나중에 추가" 를 골랐고 Procedure A 로 이어지면 **기획서 분석 없이 인터뷰만 진행된다**는 사실을 질문에 한 줄 덧붙인다. 나중에 기획서를 넣으면 `spec_todo` 를 다시 호출해 requirement 를 갱신해야 한다.
- **1) 이면 현재 `<feature>`를 `spec_todo` 도구 호출의 명시적 인자로 전달하고, 상태에 따라 Procedure A 또는 Procedure B를 그대로 수행한다.**
- 이어서 진행할 때도 **선택한 Procedure의 확인 게이트를 건너뛰지 않는다.** Procedure A의 A-5 requirement 검토 확인과 모든 경로의 B-2 todo 재생성 게이트는 그대로 수행한다. 이어가기는 호출 왕복을 줄이는 것이고, 승인 절차를 생략하는 것이 아니다.
- 이미 로드된 `spec-development-rules`와 `codebase-wiki-authoring`은 다시 호출하지 않는다. `spec_todo` 도구 호출 결과가 현재 파일 상태에 따라 추가로 필요한 규칙만 안내한다.
- **2) 이면 상태에 맞춰 아래 중 하나로 마무리한다.**

```
다음 단계 (requirement 확정 필요):
`spec_todo feature=<feature>` 를 호출해 기획서 분석과 사용자 인터뷰를 진행해
requirement.md 를 확정하고 todo.md 를 생성하세요.
```

```
다음 단계 (requirement 확정됨):
`spec_todo feature=<feature>` 를 호출해 docs 반영 여부와 todo.md 신선도·아키텍처 상태를 확인하세요.
기존 todo.md 가 최신이면 유지한 뒤 구현 이어가기 여부를 확인합니다.
```

**위키 생성을 생략한 경우** 아래 한 줄을 덧붙인다. 이후 스킬들이 위키를 만들지 않는다는 사실을 알려야 사용자가 위키가 쌓일 것으로 오해하지 않는다.

```
코드베이스 위키를 만들지 않았으므로 이후 spec-todo·spec-work 는 매번 직접 탐색하며,
알아낸 내용을 파일로 남기지 않습니다. 나중에 위키가 필요하면 `spec-init` 을 다시 실행하세요.
```

---

## 처리 규칙

- 각 파일을 개별 확인해 누락된 것만 생성하고, 결과를 생성됨/유지됨으로 구분해 안내한다.
- 이미 존재하는 `requirement.md` 는 사용자 확인 없이 덮어쓰지 않는다.
- feature명에 대문자·공백·특수문자가 있으면 소문자+하이픈으로 변환해 제안한다.
- **Step 3 에서 전체 코드를 읽지 않는다.** 파일·심볼·의존 관계는 `spec_codebase_map` 도구가 만든다. 에이전트는 모듈 경계만 판단한다.
- **모듈 맵은 사용자 확인 없이 확정하지 않는다.** 이후 모든 인덱스가 여기에 묶이고, 되돌리는 비용이 크다.
- **`generated/` 를 손으로 만들거나 고치지 않는다.** 다음 도구 호출에 덮인다.
- 이 스킬 자체의 범위는 폴더·템플릿·위키 셋업까지다. docs 분석·requirement 본문 작성·todo 생성은 `spec-todo` 의 절차이며, Step 7 에서 사용자가 "지금 진행" 을 고른 경우에만 `spec_todo` 도구를 호출해 이어서 수행한다.
- **사용자 동의 없이 이어가지 않는다.** Step 7 의 확인 질문을 생략하고 인터뷰로 직행하면, 셋업만 원한 사용자가 예상하지 못한 대화에 끌려간다.
