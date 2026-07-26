# Spec Development Rules
## Spec-Driven Development Protocol

이 저장소의 모든 개발은 **Spec-Driven Development** 방식으로 진행합니다.

AI는 항상 다음 순서를 따릅니다.

```
요구사항 분석 -> (기획서 분석) → 코드 구조 탐색 → todo 작성  → todo 별 작업 설계 계획 → 승인 → 구현 → todo 완료 보고 → 다음 todo 진행
```

코드 작성 전 **반드시 spec 문서를 먼저 작성합니다.**

> **모든 분석·계획·컨텍스트는 MD 파일에만 기록합니다.**
> AI 는 memory tool(세션 메모리, 리포지토리 메모리 등)을 spec 작업에 사용하지 않습니다.
> 채팅은 기록 저장소가 아닙니다. 결정과 상태는 반드시 spec MD 파일에 남깁니다.

---

# Spec Workspace

모든 spec 문서는 다음 위치에서 관리됩니다.

```
ai-spec/
```

각 기능은 **ai-spec/projects/feature_name** 형태의 독립된 spec 폴더를 사용합니다.

예시
```
ai-spec/
  _codebase/              ← 코드베이스 전체 위키 (프로젝트 공용)
    index.md              ← 전체 구조 맵, tech stack, 모듈-경로 매핑, 실행 흐름
    last-synced.md        ← 마지막 분석 시점 (git hash + 트리거)
    modules/
      <domain>.md         ← 도메인별 상세: 주요 파일, 핵심 API, 패턴, 의존성
    conventions.md        ← 공통 컨벤션, 네이밍 규칙, 아키텍처 패턴
    gotchas.md            ← 모듈별 암묵적 제약, 순서 의존성, 주의사항
  projects/
    project1/
    project2/
```

---

각 feature 폴더는 다음과 같은 구조를 가집니다.

```
feature_name/
  requirement.md
  todo.md
  docs/ (기획서 원문 파일 보관 폴더, 존재 시)
  <task 번호>-<요약정보>/
    plan.md
    update.md
```

---

# Requirement Source

프로젝트의 요구사항은 채팅이 아닌 다음 파일에서 관리됩니다.

```
ai-spec/projects/<feature>/requirement.md
```

이 문서는 **Single Source of Truth** 입니다.
AI는 항상 **requirement.md를 먼저 읽어야 합니다.**
`PROJECT_SPEC_DIR` = requirement.md 가 위치한 폴더

---

# Spec Files

각 feature 폴더는 다음 파일을 가집니다.

```
requirement.md
todo.md
```

| file | role |
|-----|-----|
| requirement.md | 요구사항 (Single Source of Truth) |
| todo.md | 어떤 작업이 필요한지 파악하기 위한 심플한 작업 목록 |
| `<T-번호>-<요약정보>/plan.md` | todo 항목별 설계 의도·구현 방법·승인 상태 |
| `<T-번호>-<요약정보>/update.md` | todo 항목별 구현 진행 기록 |

**프로젝트 공용 파일 (`ai-spec/_codebase/`)**

| file | role |
|-----|-----|
| `_codebase/index.md` | 전체 디렉토리 구조, tech stack, 모듈-경로 매핑 테이블 |
| `_codebase/modules/<domain>.md` | 도메인별 주요 파일, 핵심 API, 패턴, 내부·외부 의존성 |
| `_codebase/conventions.md` | 공통 컨벤션, 네이밍 규칙, 아키텍처 패턴 |
| `_codebase/gotchas.md` | 모듈별 암묵적 제약, 순서 의존성, 주의사항 |
| `_codebase/last-synced.md` | 마지막 분석 시점 (git hash + 트리거 + 업데이트 모듈) |

---

# 포맷 계약 (도구 파싱 의존)

`spec_status`·`spec_work`·`spec_handoff`·`spec_archive` 도구는 아래 파일들을 **정규식으로 파싱**한다.
커스텀 템플릿(`ai-spec/templates/`)을 사용하더라도 아래 구조는 **반드시 유지**해야 한다.
구조가 어긋나면 도구가 항목을 인식하지 못해 진행률·승인 게이트·아카이브 차단이 조용히 오작동한다.

## todo.md 항목 계약

- 각 항목은 `## [T-NN] 제목` 형식의 H2 헤딩으로 시작한다. (`T-NN` 또는 E2E 항목 `T-NNE`)
- 같은 항목 블록(다음 `##` 헤딩 전) 안에 `상태` 를 포함하는 라인이 있어야 한다.
- 상태 판정 규칙(대소문자 무시).
  - `[x]` 포함 → 완료
  - `IN PROGRESS` 포함 → 진행 중
  - 그 외(`[ ] TODO`) → 미시작

```markdown
## [T-01] 항목 제목
- 상태: [ ] TODO
```

> 위는 도구가 파싱하는 **최소 요건**이다. 작성 시 실제로 채우는 전체 필드(작업내용 등)는 `Step 4 — todo` 의 `todo 항목 형식` 이 유일한 정의다 — 다른 문서에서 이 템플릿을 다시 정의하지 않고 항상 이 섹션을 참조한다.

## plan.md 승인 계약

- 파일 어딘가에 `Approval Status` 텍스트를 포함하는 라인이 있어야 한다.
- 그 다음 비어있지 않은 라인에 `[대기]` 또는 `[승인]` 이 포함되어야 한다. (앞뒤 주석은 허용)
- 위 형식을 찾지 못하면 `spec_work` 는 **승인을 안전하게 차단**한다. (구현 절차를 제공하지 않음)

```markdown
## Approval Status
[대기]
```

## requirement.md 계약

- `spec_handoff` 는 `## 기능 목표` 헤딩 아래 내용을 인계 문서의 목표로 추출한다.
- 커스텀 템플릿을 쓰더라도 `## 기능 목표` 헤딩을 유지하면 인계 문서가 완전해진다.

---

# _codebase/ — 코드베이스 위키

코드베이스 전체에 대한 공용 인덱스로, 모든 feature 작업에서 반복 탐색을 방지한다.
`spec-init` 최초 실행 시 생성되며, `spec-work` Step 7 구현 중(즉시) 및 Step 8 완료 시(최종) 영향받은 모듈을 갱신한다.

> **토큰 효율.** 위키가 비대해지면 탐색·검색 비용이 커지므로, 각 파일은 표 중심으로 간결하게 유지한다. 산문 설명보다 "심볼·파일·한 줄 설명" 표를 우선하고, 본문 코드 복사는 지양한다.

> **동시 수정 안전성 — 전체 재작성 금지.** `_codebase/`는 모든 feature가 공유하므로 여러 개발자가 같은 모듈을 동시에 작업할 수 있다. 이때 `modules/<domain>.md` 등을 **파일 전체 재생성**으로 갱신하면, 두 사람의 변경 줄이 겹치지 않아 git 이 충돌로 인식하지 못하고 한쪽이 조용히 사라질 수 있다. 항상 변경이 필요한 **행·섹션만 부분 수정**한다 — 그래야 실제로 충돌이 나도 git 이 이를 잡아내어 사람이 병합을 검토하게 된다.

> **의존 관계 SSOT.** 모듈 간 의존 관계(module→module 엣지)의 Single Source of Truth 는 `index.md` 의 "모듈 의존 관계" 표 한 곳이다. `modules/<domain>.md` 에는 이 엣지를 다시 표로 적지 않는다. 같은 엣지를 두 곳에서 관리하면 한쪽만 갱신될 때 그래프가 모순되어 LLM 의 관계 파악이 오히려 나빠지기 때문이다. `modules/<domain>.md` 의 "외부 의존성" 표에는 프로젝트 외부(npm 패키지 등) 의존만 기재한다.

> **트리거 표기 규칙 (feature명 포함).** `spec-work` 트리거는 todo 번호만 적으면 안 된다. `T-01`, `T-02` 는 feature마다 새로 시작하는 번호라서, 여러 feature가 쌓이면 "T-03"만으로는 어느 feature의 작업인지 특정할 수 없다. 반드시 `spec-work <feature>/T-NN` 형식으로 feature명을 함께 적는다. (예: `spec-work dashboard/T-03`) `spec-todo` 는 아직 todo 번호가 없는 워크스페이스 탐색(B-2) 단계이므로 `spec-todo <feature>` 형식(T-NN 없이 feature명만)을 쓴다. `spec-init`은 전체 코드베이스 대상이라 feature명이 필요 없다.
>
> **변경 이유를 위키에 직접 남긴다.** `ai-spec/projects/<feature>/` 폴더는 `spec_archive` 로 다른 경로에 옮겨지므로, 그 안의 plan.md·requirement.md 를 가리키는 경로나 링크를 `_codebase/` 에 저장해도 언젠가 끊어진다. 대신 "왜 이렇게 바뀌었는지"를 한 줄로 요약해 `_codebase/` 안에 직접 복사해 둔다 (아래 `핵심 API` 표의 "변경 이유" 컬럼 참조). 이 요약은 plan.md 의 "설계 목표"를 압축한 것이면 충분하며, 전체 내용을 옮기지 않는다.

## index.md 포맷

```markdown
# 코드베이스 인덱스

## 프로젝트 개요
- 기술 스택: ...
- 진입점: ...
- 주요 의존성: ...

## 모듈 맵
| 경로 패턴 | 모듈 | 설명 |
|-----------|------|------|
| `src/auth/**` | [auth](modules/auth.md) | 인증/인가 |
| `src/orders/**` | [orders](modules/orders.md) | 주문 처리 |

## 모듈 의존 관계
| 모듈 | 이 모듈이 사용하는 모듈 | 이 모듈을 사용하는 모듈 |
|------|------------------------|------------------------|
| auth | - | orders, payments |
| orders | auth, payments | - |

## 주요 실행 흐름
| 흐름 | 진입점 | 경로 |
|------|--------|------|
| 주문 생성 | `POST /orders` | OrderController → OrderService → PaymentService → OrderRepository |
| 로그인 | `POST /auth/login` | AuthController → AuthService → UserRepository |

## 디렉토리 구조
(트리 형식, 각 디렉토리에 한 줄 설명)
```

## modules/\<domain\>.md 포맷

```markdown
# <모듈명> 모듈

## 역할
(이 모듈이 담당하는 도메인)

## 주요 파일
| 파일 | 역할 |
|------|------|
| `src/auth/auth.service.ts` | 인증 핵심 로직 |

## 핵심 API
| 심볼 | 타입 | 파일 | 설명 | 변경 이유 (트리거) |
|------|------|------|------|--------------------|
| `AuthService` | class | `src/auth/auth.service.ts` | ... | 최초 작성 (spec-init) |
| `AuthService.refresh()` | method | `src/auth/auth.service.ts` | 리프레시 토큰 재발급 | 레이트리밋 추가 (spec-work rate-limit/T-01)<br>모바일 세션 만료 이슈 대응 (spec-work auth-refresh/T-02) |

> "변경 이유" 컬럼은 plan.md 의 설계 목표를 한 줄로 압축한 요약 + `spec-work <feature>/T-NN` 트리거다. spec-init 으로 최초 생성된 행은 "최초 작성 (spec-init)" 으로 남긴다.
> **덮어쓰지 않고 쌓는다.** 같은 심볼이 나중에 다른 feature에 의해 또 바뀌면, 기존 이유를 지우지 말고 **최신 항목을 위에 추가**한다 (한 줄에 `<br>` 로 구분). 최대 3개까지만 유지하고, 4번째가 추가되면 가장 오래된 항목을 제거한다 — 토큰 효율을 위해 전체 이력이 아니라 최근 맥락만 남긴다.

## 모듈 패턴
(이 모듈 고유의 코딩 패턴, 컨벤션)

<!-- 모듈 간 의존 관계(module→module)는 index.md "모듈 의존 관계" 표가 SSOT 다. 여기에 다시 적지 않는다. -->

## 외부 의존성
| 대상 | 위치 | 용도 |
|------|------|------|
| `JwtService` | `@nestjs/jwt` | JWT 토큰 발급 |

## 마지막 업데이트
YYYY-MM-DD — <트리거 (예: spec-init / spec-work <feature>/T-03)>
```

## last-synced.md 포맷

```markdown
# 동기화 상태

## 마지막 동기화
- 일시: YYYY-MM-DD
- Git Hash: <hash>
- 트리거: spec-init / spec-work <feature>/T-NN
- 업데이트된 모듈: <모듈명 목록>

## 이력
| 일시 | Git Hash | 트리거 | 업데이트 모듈 |
|------|----------|--------|--------------|
| 2026-05-14 | abc123 | spec-init | 전체 |
| 2026-05-20 | def456 | spec-work dashboard/T-03 | orders |
```

## conventions.md 포맷

```markdown
# 프로젝트 컨벤션

## 네이밍 규칙
| 대상 | 규칙 | 예시 |
|------|------|------|
| 파일명 | kebab-case | `user-service.ts` |
| 클래스 | PascalCase | `UserService` |

## 아키텍처 패턴
(전체 코드베이스에 공통으로 적용되는 레이어 구조, 패턴, 설계 원칙)

## 공통 유틸
| 심볼 | 파일 | 설명 |
|------|------|------|
| `formatDate` | `src/utils/date.ts` | 날짜 포맷 공통 함수 |

## 마지막 업데이트
YYYY-MM-DD — <트리거 (예: spec-init / spec-work <feature>/T-03)>
```

## gotchas.md 포맷

> **작성 주체 및 기준.**
> - 사람이 직접 작성·관리하는 것을 원칙으로 한다.
> - 에이전트는 구현 중 코드 실행·테스트·빌드 과정에서 **직접 확인된** 제약만 추가할 수 있다.
>   추가 가능한 예: 트랜잭션 경계 위반으로 테스트 실패, 호출 순서를 바꿨을 때 실제로 오류 발생
>   추가 불가한 예: 코드를 읽고 "이럴 것 같다"고 추론한 제약, 아직 검증되지 않은 가정
> - 코드 분석만으로 암묵적 제약 전체를 도출할 수 없으므로, 확인되지 않은 내용은 절대 추가하지 않는다.

```markdown
# 암묵적 제약 · 주의사항

## <모듈명>
- <제약 또는 주의사항 한 줄>
- <순서 의존성이나 사이드이펙트 설명>

## orders
- PaymentService.charge() 완료 확인 전에 Order 상태를 CONFIRMED 로 변경하면 안 된다
- 재고 차감은 반드시 트랜잭션 내부에서만 수행한다

## auth
- JWT 만료 검증은 미들웨어가 처리하므로 서비스 레이어에서 중복 검증하지 않는다

## 마지막 업데이트
YYYY-MM-DD — <트리거 (예: spec-init / spec-work <feature>/T-03)>
```

## _codebase/ 갱신 규칙

> **git 사용 불가 시 폴백.** 아래 규칙은 git 저장소를 전제로 한다.
> `git` 명령이 없거나(저장소 아님·커밋 없음) 실패하면 git hash 비교를 건너뛴다.
> - `spec-init` — 증분 판단이 불가하므로 `_codebase/` 가 있어도 영향 모듈을 직접 판단해 갱신하거나, 불확실하면 전체 재분석한다.
> - `spec-work` — 변경 파일 목록은 git 대신 `update.md` 의 변경 파일 목록을 기준으로 삼는다.
> - `last-synced.md` 의 Git Hash 는 `N/A` 로 기록하고 일시·트리거만 남긴다.

### spec-init 실행 시
- `_codebase/` 없음 → 전체 코드베이스 분석 후 전체 모듈 생성
- `_codebase/` 있음 → `last-synced.md` 에서 git hash 읽기 → `git log <hash>..HEAD --name-only` 로 변경 파일 확인 → `index.md` 모듈 맵 기준으로 영향받는 모듈만 재분석

### spec-todo B-2 워크스페이스 탐색 시
- `_codebase/` 에 없는 정보를 새로 발견한 경우에만 해당 `modules/<domain>.md` 에 반영한다 (아직 코드 변경은 없으므로 "변경 이유" 컬럼에는 기재하지 않는다)
- `last-synced.md` 갱신 (일시, git hash, 트리거는 `spec-todo <feature>` 형식, 업데이트 모듈)

### spec-work Step 8 완료 시
- `update.md` 변경 파일 목록 기준으로 영향받는 모듈 파악
- 해당 `modules/<domain>.md` 업데이트 (신규 심볼, 변경된 API, 패턴 반영)
- 신규·변경된 심볼은 "핵심 API" 표의 "변경 이유" 컬럼에 plan.md 설계 목표를 한 줄 요약 + `spec-work <feature>/T-NN` 트리거로 기재한다. 기존 항목을 덮어쓰지 않고 위에 추가하며, 최대 3개까지만 유지한다 (초과 시 가장 오래된 항목 제거)
- 모듈 간 의존 관계가 변경된 경우 `index.md` 의 "모듈 의존 관계" 표(SSOT)만 갱신한다. (`modules/<domain>.md` 에는 module→module 엣지를 적지 않는다)
- 실행 흐름이 추가·변경된 경우 `index.md` 주요 실행 흐름 테이블 갱신
- 구현 중 발견한 암묵적 제약·주의사항이 있으면 `gotchas.md` 에 추가
- 신규 파일/디렉토리가 생긴 경우 `index.md` 모듈 맵도 갱신
- `last-synced.md` 갱신 (일시, git hash, `spec-work <feature>/T-NN` 형식의 트리거, 업데이트 모듈)

---

# Common — 스킬 공통 규칙

## 스킬 진입 시 공통 사전 조건

모든 스킬은 이 문서(rules)를 숙지한 상태에서 Procedure를 진행한다.

**`get_rules` 호출 규칙**
- 현재 세션에서 아직 `get_rules`를 호출하지 않은 경우에만 호출한다.
- 이미 호출하여 규칙이 컨텍스트에 있는 경우 재호출하지 않는다.

**스킬 컨텍스트 재사용 규칙**
- 동일 세션에서 이미 받은 스킬(spec-init·spec-todo·spec-work)의 본문은 컨텍스트에 남아 있으므로, 같은 스킬을 다시 받을 목적만으로 도구를 재호출하지 않는다.
- 단 `spec_work` 는 승인 게이트 확인을 위해 반복 호출이 필요하다. 이때 이미 spec-work 스킬을 보유한 경우 `skill_loaded=true` 로 호출한다. 서버가 게이트 판정만 반환하고 스킬 본문을 생략하여 토큰을 절약한다.

**`spec_status` 호출 규칙**
- 세션에서 처음으로 `spec_work` 를 실행하기 전, feature 가 컨텍스트에 이미 확인된 경우에만 `spec_status feature=<feature>` 를 호출한다.
- feature 가 불명확한 경우에는 spec_status 를 호출하지 않고 AI 가 직접 projects 폴더를 확인하여 사용자에게 선택을 요청한다.
- 이미 호출하여 현황이 컨텍스트에 있는 경우 재호출하지 않는다.

## 질문 도구 선택

실행 환경에 따라 아래 도구를 사용한다.

| 환경 | 사용 도구 |
|------|-----------|
| Copilot (VS Code) | `vscode_askQuestions` |
| Claude Code | `AskUserQuestion` |
| Cursor | 에이전트 기본 질문 방식 (전용 도구 없으면 채팅으로 선택지 제시) |
| 그 외 / 미확인 환경 | 채팅으로 선택지를 번호와 함께 제시하고 사용자 응답을 기다린다 |

---

# requirement.md 템플릿 규칙

## 커스텀 템플릿 확인

`requirement.md` 생성 전 커스텀 템플릿 존재 여부를 먼저 확인한다.

| 확인 경로 | 존재하는 경우 | 없는 경우 |
|-----------|--------------|-----------|
| `ai-spec/templates/requirement.md` | 해당 파일 내용을 템플릿으로 사용 | 아래 기본 템플릿 사용 |

> 커스텀 템플릿을 사용하더라도 `requirement.md` 첫 줄의 get_rules 참조 지시문은 반드시 포함한다.

## 기본 템플릿

> 아래 템플릿 첫 줄의 get_rules 참조 지시문(HTML 주석)은 커스텀 템플릿을 사용하더라도 반드시 포함한다.

```markdown
<!-- 이 spec 을 다루는 AI 는 작업 전 get_rules 를 호출하여 Spec Development Rules 를 먼저 숙지하세요. -->
# <Feature명> 요구사항

## 배경 및 이유
(작성 필요)

## 기능 목표
(작성 필요)

## 사용자 시나리오
(작성 필요)

## 승인 기준
- [ ] (작성 필요)

## 엣지케이스
(작성 필요)

## 비목표 (Non-goals)
(작성 필요)

## 참고 문서
<!-- docs/ 폴더에 파일이 있는 경우 아래에 목록을 기재합니다 -->
(없음)
```

`docs/` 폴더가 생성된 경우 "참고 문서" 섹션 안내 문구:

```markdown
## 참고 문서
<!-- docs/ 폴더에 파일을 넣은 후 spec-todo 스킬로 분석을 요청하세요 -->
(없음)
```

`docs/` 폴더에 파일이 확인된 경우 파일명을 목록으로 기재한다:

```markdown
## 참고 문서
- docs/기획서_v1.pdf
- docs/화면설계서.png
```

---

# Step 1 — Requirement Analysis

```
PROJECT_SPEC_DIR/requirement.md
```

requirement.md 내용을 바탕으로 다음을 분석합니다.

- 배경 및 이유
- 기능 목표
- 사용자 시나리오
- 승인 기준
- 엣지케이스
- 비목표 (Non-goals)

requirement.md가 없으면 **구현하지 않습니다.**

---

# Step 2 — Design Document Analysis (docs/ 존재 시)

`PROJECT_SPEC_DIR/docs/` 폴더가 존재하는 경우, **Step 3 진행 전에 반드시 먼저 수행합니다.**

```
PROJECT_SPEC_DIR/docs/
```

해당 폴더의 파일(PDF, 이미지, 문서 등)은 **기획서**입니다.
requirement.md 는 기획서를 바탕으로 작성된 요약본일 수 있으므로,
**기획서 원문을 우선 기준으로 삼아 requirement.md 와 대조합니다.**

첨부 파일을 분석한 내용을 바탕으로 요구사항에서 추가해야 할 항목이 있는지 확인하고, 내용 수정이 필요한경우 requirement.md 하단에 문서를 바탕으로 추가된 내용을 사용자가 알수 있게 추가 후 사용자에게 requirement.md 수정 여부를 알려줍니다.

---

# Step 3 — Workspace Discovery

탐색 우선순위를 반드시 아래 순서로 따른다. 상위 단계에서 충분한 정보를 얻은 경우 하위 단계로 내려가지 않는다.

**0단계 — `_codebase/` 존재 여부 및 신선도 확인**
- `ai-spec/_codebase/` 폴더가 없으면 1단계를 건너뛰고 2단계로 이동한다.
- 폴더가 있으면 `last-synced.md` 를 읽어 마지막 동기화 git hash 를 확인한다.
  `git log <hash>..HEAD --oneline` 으로 이후 커밋이 존재하면 해당 모듈 정보가 오래되었을 수 있음을 인지하고, 1단계에서 얻은 정보를 그대로 신뢰하지 않고 2단계로 보완한다.

**1단계 — `_codebase/` 위키 참조 (프로젝트 공용)**
`ai-spec/_codebase/index.md` 의 모듈 맵에서 현재 작업과 관련된 도메인을 파악하고
해당 `modules/<domain>.md` 를 읽는다. 관련 파일 경로·API·패턴이 모두 파악되면 워크스페이스를 탐색하지 않는다.

**2단계 — 워크스페이스 직접 탐색 (최후 수단)**
1단계에서 정보가 부족하거나 `_codebase/` 가 없는 경우에만 최소 범위로 탐색한다.
탐색으로 새로 파악한 정보는 즉시 `ai-spec/_codebase/modules/<domain>.md` 에 반영한다.
해당 파일이 없으면 새로 생성한다. 신규 도메인이 생긴 경우 `index.md` 모듈 맵도 함께 갱신한다.

**탐색 제외 디렉토리 (모든 단계 공통)**
아래 디렉토리는 소스 코드가 아니므로 탐색에서 제외한다.
`node_modules/`, `.git/`, `dist/`, `build/`, `out/`, `coverage/`, `.next/`, `.nuxt/`, `__pycache__/`, `venv/`, `.venv/`

---

# Step 4 — todo

요구사항 (requirement.md) 을 기반으로 다음 파일을 생성합니다.

```
PROJECT_SPEC_DIR/todo.md
```

## todo.md 역할: 어떤 작업을 해야 할지 파악하기 위한 심플한 작업 목록

todo.md 는 어떤 작업이 필요한지 한눈에 파악할 수 있는 심플한 작업 목록입니다.
각 항목의 구체적인 구현 방법은 plan.md 에서 다루며, todo 항목은 작업 제목과 간단한 맥락 정도만 담습니다.

## todo 항목 형식

```markdown
## [T-01] 항목 제목
- 상태: [ ] TODO
- 작업내용: 대략적인 구현 방법과 힌트
```

## todo 상태값

| 상태 | 의미 |
|------|------|
| `[ ] TODO` | 아직 시작하지 않은 항목 |
| `[ ] IN PROGRESS` | 구현이 시작되었으나 완료되지 않은 항목 (중단 포함) |
| `[x] 완료` | 구현 및 검수 정보 기록까지 완료된 항목 |

에이전트는 구현을 시작하는 순간 해당 항목의 상태를 `[ ] IN PROGRESS` 로 변경한다.
세션이 중단되어도 `IN PROGRESS` 상태를 보고 중단된 작업을 식별하고 재개할 수 있다.

## todo 예시

```markdown
## [T-01] getList 메서드 추가
- 상태: [ ] TODO
- 대상 파일: `src/order/order.service.ts`
- 작업내용: product.getList 패턴을 참고해서 order.getList 메서드를 구현합니다.
```

## E2E 테스트 항목 (`T-NNE`)

구현 항목과 별개로 종단(end-to-end) 검증이 필요한 경우, 대응하는 구현 항목 번호에 `E` 접미사를 붙인 항목을 만든다.

- 형식: 구현 항목이 `T-03` 이면 그 E2E 항목은 `T-03E` 로 작성한다.
- 생성 기준: 사용자 시나리오·승인 기준이 화면 흐름이나 API 통합 동작 검증을 요구할 때만 만든다. 단위 로직만 있는 항목에는 만들지 않는다.
- 실행 순서: `T-NNE` 는 대응 구현 항목 `T-NN` 이 `[x] 완료` 된 후에만 진행한다. (spec-work 가 진입 시 선행 항목 완료 여부를 확인한다)

```markdown
## [T-03] 주문 목록 화면 구현
- 상태: [ ] TODO
- 작업내용: 주문 목록 조회 화면과 페이지네이션을 구현합니다.

## [T-03E] 주문 목록 화면 E2E 테스트
- 상태: [ ] TODO
- 작업내용: T-03 완료 후 목록 조회→페이지 이동 시나리오를 E2E로 검증합니다.
```

---

# Step 5 — Implementation Planning

완료상태가 아닌 각 todo 항목별로 <todo 번호 + 요약정보>로 폴더를 생성하고 폴더 하위에 plan.md 파일을 생성합니다.

```
PROJECT_SPEC_DIR/<todo 번호>-<요약정보>/plan.md
```

## plan.md 역할: WHY / WHAT

plan.md 는 **설계 의도와 기술 결정의 근거**를 담습니다.

plan.md 포함 내용

- 설계 목표
- 어떻게 구현할지
- Approval Status
- User Feedback

Approval Status 기본값

```
[대기]
```

가능한 상태

```
[대기] [승인]
```

Approval Status 와 User Feedback 은 페이지 제일 하단으로 위치합니다.
계획수립시 추가로 분석된 코드 구조·패턴은 즉시 `ai-spec/_codebase/modules/<domain>.md` 에 반영합니다.

---

# Step 6 — Approval Gate

모든 todo 항목의 plan.md 가 생성되었다면 첫번째 todo 항목의 plan.md 의 승인 절차를 진행합니다.
다음 상태가 아니면 **코드를 작성하지 않습니다.**

```
Approval Status = [승인]
```

## 승인 요청 형식

plan.md 작성 또는 수정 후 **plan.md 전체를 채팅에 출력하지 않습니다.**
계획이 수립완료되었음을 사용자에게 알리고 다음 문장으로 마칩니다.
사용자가 plan.md 를 확인하면 되므로 계획 요약정보도 출력하지 않습니다.

```
plan.md 의 내용 확인 후 아래 명령으로 응답해주세요.

  승인   → 구현을 시작합니다
  수정   → plan.md 의 User Feedback 섹션에 수정 내용 입력 후 "수정" 응답
```


## 승인 신호

- 사용자가 `승인`
- 사용자가 `진행해`
- plan.md Approval Status 를 `[승인]` 로 직접 변경

## 승인 신호 수신 시 처리 (필수)

사용자가 채팅으로 `승인` 또는 `진행해` 를 입력한 경우, 구현으로 넘어가기 전에
plan.md 의 Approval Status 를 `[승인]` 으로 업데이트한다.
(사용자가 직접 변경한 경우 이 단계를 생략한다.)

## 수정 요청 처리

```
1. 사용자가 plan.md 의 User Feedback 섹션에 수정 내용 입력
2. 사용자가 채팅에 "수정" 응답
3. Agent 가 User Feedback 를 읽어 계획 재수립
4. Approval Status 를 [대기] 로 초기화
5. 승인 재요청
```

---

# Step 7 — Implementation

## 작업 절차

```
1. plan.md 와 `ai-spec/_codebase/modules/<domain>.md`, `ai-spec/_codebase/gotchas.md` 를 참조하면서 구현을 진행합니다.
2. 구현 중 _codebase/ 에 없는 새 심볼·파일·패턴을 발견하면 update.md 작업 목록에 메모합니다.
   (세션이 중단되어도 Step 8 에서 누락 없이 반영할 수 있도록 기록을 남깁니다.)
3. 진행상황은 같은 경로의 update.md 파일에 기록합니다. (예: ai-spec/projects/<feature>/T-01-항목명/update.md) - 해당 파일이 없는경우 파일을 생성합니다.
4. update.md 의 작업 목록별 작업이 완료될때마다 작업 목록에 체크 표시([x])를 합니다.
   (작업이 중간에 중단되어도 update.md 내용을 바탕으로 중단된 작업을 이어나갈 수 있도록)
5. 모든 구현이 완료되면 검수에 필요한 정보를 update.md 에 기록합니다. (아래 update.md 검수 섹션 참고)
6. 모든 작업이 완료되면 상위 경로의 todo.md 에서 해당 작업의 상태를 [x] 완료로 변경합니다.
```

## update.md 구조

update.md 는 두 섹션으로 구성됩니다.

### 1. 작업 목록 섹션 (구현 중 관리)

구현 진행 중 작업 단위별로 체크리스트를 관리합니다.

```markdown
## 작업 목록

- [ ] 작업 항목 A
- [ ] 작업 항목 B
- [x] 완료된 항목 C
```

### 2. 검수 섹션 (구현 완료 후 작성)

모든 구현이 완료된 후 **다른 세션에서 검수가 가능하도록** 다음 내용을 작성합니다.

```markdown
## 검수

### 참조 문서
- todo.md: `PROJECT_SPEC_DIR/todo.md` 의 대상 작업 항목 (예: [T-01])
- plan.md: `PROJECT_SPEC_DIR/<T-번호>-<요약정보>/plan.md`

### 변경 파일 목록
| 파일 경로 | 변경 유형 | 주요 변경 내용 |
|-----------|-----------|----------------|
| `경로/파일명.ts` | 신규/수정/삭제 | 변경한 내용 요약 |

### 검수 항목
(requirement.md 의 승인 기준 항목을 읽어 아래와 같이 채웁니다)
- [ ] <승인 기준 항목>: 어느 파일의 어느 부분에서 어떻게 구현되었는지

### 엣지케이스 확인
(requirement.md 의 엣지케이스 항목을 읽어 아래와 같이 채웁니다 — 승인 기준과 별도로, 각 엣지케이스가 실제로 처리됐는지 확인합니다)
- [ ] <엣지케이스 항목>: 어떻게 처리했는지

### 검수 방법
검수자가 직접 확인할 수 있는 방법을 기술합니다. (실행 방법, 확인할 화면/동작 등)
```

> 검수 세션 진입 시: `todo.md` → `plan.md` → `update.md` 순서로 읽고 검수 항목을 확인합니다.

# Step 8 — Reporting & Next Steps

작업이 완료되면 사용자에게 보고하고 다음 todo 가 있는경우 다음 작업을 진행할지 사용자에게 묻습니다.

`_codebase/` 최종 업데이트 (필수) — Step 7 메모 포함 변경 전체를 반영합니다.

- 변경된 파일 구조·코드 위치·스키마·의존성을 `ai-spec/_codebase/modules/<domain>.md` 에 반영합니다.
- 신규·변경된 심볼은 **핵심 API** 표의 "변경 이유" 컬럼에 plan.md 설계 목표를 한 줄 요약 + `spec-work <feature>/T-NN` 트리거로 기재합니다. (feature 폴더는 나중에 archive 로 옮겨지므로 링크 대신 요약을 직접 복사해 둡니다) 기존 항목은 덮어쓰지 않고 위에 추가하며, 최대 3개까지만 유지합니다.
- 모듈 간 의존 관계가 추가·변경·제거된 경우 `index.md` 의 **모듈 의존 관계** 표(SSOT)를 갱신합니다. (`modules/<domain>.md` 에는 module→module 엣지를 별도로 적지 않습니다)
- 실행 흐름이 추가·변경된 경우 `index.md` 의 **주요 실행 흐름** 테이블을 갱신합니다.
- 구현 중 코드에서 직접 확인된 암묵적 제약·주의사항을 `gotchas.md` 에 반영합니다. (위의 `gotchas.md 포맷` 섹션 작성 기준 참조)
- 신규 파일·디렉토리가 생긴 경우 `index.md` 모듈 맵도 갱신합니다.
- `last-synced.md` 를 최신 git hash 로 업데이트합니다.

`_codebase/` 는 다음 task 의 유일한 코드 위치 참조 소스이므로 항상 최신 상태를 유지해야 합니다.

# Step 9 — todo 항목이 추가되는 경우

todo.md 의 항목이 추가되어 사용자의 추가개발 요청이 있을경우 Step 5 ~ Step 8 을 반복합니다.

