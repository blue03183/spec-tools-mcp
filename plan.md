# spec-tools-mcp ↔ voyager-agent-playbook 규칙/스킬 동기화 계획

## 0. 배경

`voyager-agent-playbook`(회사 내부 프로젝트)에서 spec 관련 규칙(`rules/spec-development-rules.md`)과 스킬(`spec-init`·`spec-todo`·`spec-work`)을 실사용하며 대폭 다듬었다. 이번 작업은 그 개선분을 `spec-tools-mcp`(이 저장소, npm 배포 MCP 패키지)에 역이식하는 것이다.

두 저장소를 직접 비교해 확인한 사실은 다음과 같다.

- voyager 의 `rules/spec-development-rules.md` 는 1384줄로, 이 저장소의 같은 파일(699줄, 요약 기준 실측 약 700줄)보다 훨씬 정교하다. R1~R9 단계 번호, 조건부 R3A(아키텍처 설계), ID 참조 계약(`T-NN`/`C-NN`/`AC-NN`/`D-NN`), 항목 파일 경로 변경(`tasks/T-NN-plan.md`), `update.md` 폐지 후 `summary.md` 누적, 승인 신선도(`Approval Baseline`) 등 이 저장소에는 없는 개념이 다수 추가됐다.
- voyager 는 코드베이스 위키 규칙을 `codebase-wiki-authoring.md`(쓰기)와 `codebase-wiki.md`(읽기) 두 파일로 분리했다. 이 저장소는 아직 `spec-development-rules.md` 안에 위키 규칙을 그대로 embed 하고 있다.
- voyager 는 위키의 `generated/` (파일·심볼·의존관계·디렉토리 구조)를 `scripts/codebase-map.mjs`(정규식 기반, LLM 미사용, 1346줄 + 테스트 328줄)로 기계적으로 생성한다. 이 저장소는 이런 스크립트가 없고, 현재 스킬 문서는 에이전트가 직접 판단해 위키 전체를 쓰도록 되어 있다.
- 이 저장소는 실제로 동작하는 MCP 서버(`mcp-server/index.ts`)를 가지고 있어 `get_rules`/`spec_status`/`spec_handoff`/`spec_archive`/`spec_search` 도구가 파일 경로·정규식을 하드코딩해 파싱한다. voyager 에는 이런 도구가 없다(파일을 직접 찾아 읽는 방식). 따라서 규칙 문서만 옮기는 것이 아니라 **도구 코드도 함께 바꿔야** 실제로 동작한다.

## 1. 범위

**포함**: `rules/spec-development-rules.md`, 신설할 `rules/codebase-wiki-authoring.md`·`rules/codebase-wiki.md`, `skills/spec-init`·`spec-todo`·`spec-work`, `mcp-server/index.ts`, 코드베이스 위키 생성 로직(`codebase-map.mjs` 상당), 관련 테스트·문서.

**제외**: voyager 의 `commit`·`create-pr`·`code-review`·`jira-issue`·`notion`·`seller-review`·`node-version-upgrade`·`sync-playbook` 스킬과 `code-style.md`·`css.md`·`language.md`·`naming.md` 규칙. spec 워크플로우와 무관하고 이 저장소의 제품 정체성(spec-driven 전용 MCP 툴킷) 밖이다.

## 2. 확정한 아키텍처 결정 (질의응답 반영)

| 결정 사항 | 선택 | 이유 |
|---|---|---|
| 규칙 파일 분리 | `get_rules` 에 `name` 파라미터 추가, 3개 파일로 분리 | voyager 처럼 위키 규칙을 필요할 때만 지연 로딩해 토큰 절약. 파라미터 추가는 기존 `get_rules()` 무인자 호출과 하위 호환 |
| `codebase-map.mjs` 이식 | MCP 도구로 재구현 (예: `spec_codebase_map`) | 소비 프로젝트에 스크립트 파일을 복사·관리할 필요가 없고, 패키지 업데이트 시 로직이 자동으로 최신화됨. 스킬 문서의 `node .ai/scripts/codebase-map.mjs` 실행 지시를 전부 도구 호출 지시로 바꿔야 함 |

**새로 생기는 트레이드오프**: `spec_codebase_map` 은 이 서버의 첫 "파일시스템에 쓰는" 도구가 된다(기존 도구는 텍스트만 반환하거나 `spec_archive` 처럼 이미 존재하는 폴더 이동만 함). 스캔·쓰기 범위가 프로젝트 루트 전체이므로, 실행 전 대상 디렉토리(`${SPEC_ROOT_DIR}/_codebase/generated/`) 를 명확히 하고 옵션(`--dry-run` 상당)을 노출해야 한다.

## 3. 단계별 실행 계획

### Phase 1 — 규칙 문서 재작성 ✅ 완료

`rules/spec-development-rules.md` 전면 재작성, `rules/codebase-wiki-authoring.md`·`rules/codebase-wiki.md` 신설 완료. `node .ai/scripts/codebase-map.mjs` 실행 지시는 전부 `spec_codebase_map` 도구 호출로, `commit` 스킬 언급은 일반화(이 패키지에 해당 스킬 없음)로 치환했다. 세 파일 간 상호 참조(`codebase-wiki-authoring`/`codebase-wiki` 섹션명)를 grep 으로 대조해 끊긴 참조가 없음을 확인했다.

<details><summary>원래 계획 (참고용)</summary>


1. `rules/spec-development-rules.md` 전면 개정
   - R1~R9 단계 구조, 조건부 R3A(아키텍처 설계) 도입
   - 식별자 계약(`T-NN`/`C-NN`/`AC-NN`/`D-NN`) 추가
   - 항목 계획 경로를 `<T-NN>-요약/plan.md` → `tasks/T-NN-plan.md` 로 변경, 항목 폴더·`update.md` 폐지
   - feature 단위 `summary.md` 누적 방식 도입 (템플릿, 갱신 시점, 검증 라인 작성 기준 포함)
   - `requirement.md`/`architecture.md` 의 "한눈에" 블록, `제약 조건` 표, 승인 계약(`Approval Baseline` 포함) 추가
   - "기존 spec 하위 호환" · "구버전 항목 경로 이관" 절 추가 (이 저장소에 이미 존재하는 구버전 spec 폴더를 깨뜨리지 않기 위해 필수)
   - `_codebase/` 관련 절은 본문에서 제거하고 Phase 1-2 로 이관, 참조 링크만 남긴다
   - **voyager 원문 그대로 옮기지 않는 부분**: `.ai/scripts/codebase-map.mjs` 실행 지시 → `spec_codebase_map` 도구 호출 지시로 치환. "배포 위치는 툴마다 다르다 (.kiro/steering/, .claude/rules/ ...)" 식의 파일 탐색 폴백 문구 → `get_rules(name=...)` MCP 호출로 치환
   - 검증: 새 문서 안에서 참조하는 모든 섹션 제목(`R3A`, `포맷 계약 > ...` 등)이 실제로 존재하는지 `grep -o '^#.*'` 로 헤딩 목록을 뽑아 상호 대조

2. `rules/codebase-wiki-authoring.md` 신설
   - 판단 문서(`index.md`/`modules/**`/`conventions.md`/`gotchas.md`/`.mapignore`) vs 생성 문서(`generated/**`) 구분
   - 각 파일 포맷, 갱신 규칙(트리거별: spec-init/spec-todo/spec-work/commit 상당), 위키 없음 가드
   - `node .ai/scripts/codebase-map.mjs` 문구를 전부 `spec_codebase_map` 도구 호출로 치환
   - 이 저장소에는 `commit` 스킬이 없으므로 "commit 스킬 실행 시" 절은 제외하거나 "소스 변경을 커밋할 때 공통 원칙"으로 일반화
   - 검증: `codebase-wiki-authoring.md`·`spec-development-rules.md` 상호 참조가 깨지지 않는지 대조

3. `rules/codebase-wiki.md` 신설
   - 위키 읽기 절차, 변경 근거 역추적(`T-NN`→`plan.md`→`architecture.md`→`requirement.md` ID 경유 이동), "위키가 실제 코드와 다를 때", 보존 규칙
   - 검증: 역추적 경로에 등장하는 모든 파일 경로(`tasks/T-NN-plan.md` 등)가 Phase 1-1 에서 확정한 경로와 일치하는지 확인

</details>

### Phase 2 — `spec_codebase_map` 도구 구현 ✅ 완료

`codebase-map.mjs` 의 스캔·글롭·정규식·렌더링·원자적 쓰기 로직을 `mcp-server/codebase-map.ts` 로 이식했다(`// @ts-nocheck` — 알고리즘 정확성을 우선해 타이핑 리스크를 피함). CLI(`process.argv`/`process.exit`/`console.log`)를 `export function runCodebaseMap(opts): { ok, text }` 로 재작성하고, `mcp-server/index.ts` 에 `spec_codebase_map` MCP 도구로 등록했다. 같은 파일을 여는 김에 Phase 3-1(`get_rules` 의 `name` 파라미터, `spec-development-rules`/`codebase-wiki-authoring`/`codebase-wiki` 세 문서 분기)도 함께 반영했다.

- **원본과 다른 점**: voyager 의 `__tests__/codebase-map.test.mjs`(내부 함수 단위테스트, 328줄)를 그대로 옮기지 않고, 이 저장소의 기존 테스트 스타일(MCP 클라이언트로 도구를 호출하는 통합 테스트)에 맞춰 `test/index.test.ts` 에 새 테스트를 작성했다 — 위키 없음 가드, 실제 파일 생성(임시 워크스페이스에 `index.md`+소스 파일을 두고 `generated/` 산출물 확인), `module` 진단 모드 3가지를 검증한다.
- 컴파일 산출물(`mcp-server/codebase-map.js`·`.d.ts`·`.d.ts.map`)은 기존 `index.js` 와 동일하게 `.gitignore` 에 추가했다.
- **검증 결과**: `npm run build` 통과, `npm test` 23개 전체 통과(신규 9개 도구 등록 확인 포함), 이 저장소 자신에 대해 실제로 도구를 호출해(`dryRun` → 실제 실행) `ai-spec/_codebase/generated/` 산출물을 육안 확인 — `mcp-server/index.ts` 의 `createServer`/`startServer` 심볼과 외부 의존성(`@modelcontextprotocol/sdk` 등)을 정확히 추출했다. 확인 후 검증용 산출물은 삭제했다(`ai-spec/` 전체가 `.gitignore` 대상이라 애초에 추적되지 않음).

<details><summary>원래 계획 (참고용)</summary>

1. `codebase-map.mjs` 의 스캔/정규식/글롭 로직을 TypeScript 모듈(`mcp-server/codebase-map.ts`)로 포팅. 산출물 경로만 `${SPEC_ROOT_DIR}/_codebase/generated/` 로 파라미터화(현재 `SPEC_ROOT_DIR` 환경변수 패턴 재사용)
2. 옵션(`module`, `unmapped`, `json`, `dryRun`, `noGit`)을 zod 스키마로 노출하는 `spec_codebase_map` 도구를 `mcp-server/index.ts` 에 등록
3. `.mapignore` 파서, `.gitignore` 유사 문법 처리 로직 포함 이식
4. voyager 원본 테스트(`__tests__/codebase-map.test.mjs`, 328줄)를 vitest 로 이식해 회귀 검증
5. 검증: `npm run build && npm test` 통과, 실제로 이 저장소 자신에 대해 `spec_codebase_map` 을 실행해 `ai-spec/_codebase/generated/` 산출물이 합리적인지 육안 확인

</details>

### Phase 3 — `mcp-server/index.ts` 기존 도구 개편 ✅ 완료

- `get_rules` 의 `name` 파라미터는 Phase 2 작업 중 같은 파일을 여는 김에 이미 반영함 (위 참고).
- `findPlanMd`: `tasks/T-NN-plan.md` 를 우선 조회하고, 없으면 구버전 `<T-NN>-*/plan.md` 로 폴백. 이관(파일 이동)은 하지 않는다 — 그건 `spec-work` 스킬의 절차.
- `spec_handoff`: `findUpdateMd` 를 "구버전 전용"으로 재정의하고, 새 헬퍼 `extractImplementationChanges`(plan.md 의 `구현 중 변경` 실제 목록만 추출)·`extractChangeTargets`(`변경 대상` 표 추출)·`findSummaryMd`·`extractLastSummarySection`(summary.md 의 마지막 `### [T-NN]` 섹션)를 추가했다. "현재 작업 중" 섹션은 `tasks/T-NN-plan.md` 를 우선 쓰고 없으면 구버전 `update.md` 의 "작업 목록"으로 폴백하며, 그 위에 "마지막 완료 항목(summary.md)" 섹션을 새로 추가했다.
- `readApprovalState` 는 변경 없음. `Approval Baseline` 신선도 판정은 도구가 아니라 스킬 절차(에이전트 판단) 영역으로 남겼다.
- `spec_status`는 `findPlanMd` 를 그대로 재사용하므로 경로 변경이 자동 반영됨(코드 수정 불필요). `spec_archive` 는 변경 없음.
- `spec_search`: `collectCodebaseFiles` 를 확장해 `generated/*.md`·`generated/modules/*.md` 도 검색 대상에 포함시켰다 — 파일·심볼 위치가 이제 `generated/` 에만 있으므로 빠뜨리면 `spec_search` 로 심볼을 찾을 수 없었다.
- **검증**: `test/index.test.ts` 에 (1) 신규 `tasks/T-NN-plan.md`+`summary.md` 경로로 `spec_handoff` 가 "변경 대상"·"구현 중 변경"·"마지막 완료 항목"을 채우는 케이스, (2) 구버전 `<T-NN>-요약/update.md` 폴백 케이스, (3) `spec_search` 가 `generated/modules/` 의 심볼을 찾는 케이스를 추가. `npm run build && npm test` 26개 전체 통과.

<details><summary>원래 계획 (참고용)</summary>

1. `get_rules` 에 `name: z.enum(["spec-development-rules","codebase-wiki-authoring","codebase-wiki"]).optional()` 추가, 기본값은 기존과 동일하게 `spec-development-rules`
2. `findPlanMd`: 신규 경로 `tasks/T-NN-plan.md` 를 우선 조회하고, 없으면 구버전 `<T-NN>-*/plan.md` 로 폴백 조회(자동 이동은 하지 않음 — 이관은 스킬 절차의 몫)
3. `findUpdateMd` 및 `spec_handoff` 의 "현재 작업 중" 섹션: `update.md` 대신 `summary.md` 의 마지막 완료 항목 섹션 + 진행 중 항목의 `tasks/T-NN-plan.md` 를 참조하도록 변경
4. `readApprovalState` 는 `[대기]`/`[승인]` 판정 로직 유지(변경 없음). `Approval Baseline` 신선도 판정은 도구가 아니라 스킬 절차(에이전트 판단) 영역으로 남긴다
5. `spec_status`, `spec_archive`, `spec_search` 는 `todo.md` 포맷 계약이 그대로 유지되므로 큰 변경 없음. `spec_search` 의 `collectCodebaseFiles` 에 `generated/` 하위 파일 포함 여부만 검토
6. 검증: `test/index.test.ts` 에 신규/구버전 경로 혼재 케이스, `get_rules(name=...)` 분기, `spec_handoff` 의 summary.md 기반 응답을 추가하고 전부 통과

</details>

### Phase 4 — 스킬 재작성 ✅ 완료

세 SKILL.md 를 voyager 내용 기반으로 전면 재작성했다.

- `skills/spec-init/SKILL.md`: Step 0 규칙 로드를 `get_rules()`/`get_rules(name="codebase-wiki-authoring")` 호출로 명시. `_codebase/` 초기화(Step 3)에 모듈 맵 확정 → `spec_codebase_map` 호출 → 미분류/저커버리지 경고 처리 흐름 반영. **이 저장소 고유의 Step 4(Claude/Codex/Copilot/Cursor 훅 설정)는 voyager에 없는 내용이라 그대로 보존**하고 번호만 유지했다.
- `skills/spec-todo/SKILL.md`: Procedure A/B 구조, B-3A(아키텍처 설계, 조건부), `requirement.md` 제약 조건 ID 발급, `todo.md` 재생성 게이트(requirement+architecture 이중 입력)를 전부 반영.
- `skills/spec-work/SKILL.md`: 실행 모드 선택, `tasks/T-NN-plan.md` 경로, `Approval Baseline`, "구현 중 변경" 4태그 체계, `summary.md` 갱신, E2E 선행 조건, 작업 재개 판정을 전부 반영. `skill_loaded=true` 재호출 안내를 Step 0 에 유지. Step 8 "커밋 안내"는 voyager 의 `commit` 스킬 참조를 이 패키지에 없는 스킬이므로 일반 git 안내로 대체.
- 모든 파일에서 `node .ai/scripts/codebase-map.mjs` → `spec_codebase_map` 도구 호출로, 파일 경로 기반 스킬 탐색(`.kiro/skills/...` 등) → MCP 도구 호출(`spec_todo`/`spec_work`)로 치환.

**검증**: 세 스킬 파일이 참조하는 모든 규칙 섹션명(R1~R9, `포맷 계약 > ...`, `codebase-wiki-authoring`/`codebase-wiki` 의 하위 섹션 등)을 grep 으로 추출해 Phase 1~3 산출물의 실제 헤딩과 전수 대조 — 끊긴 참조 없음. `npm run build && npm test` 26개 전체 통과(스킬 본문은 런타임에 파일로 읽히므로 기존 테스트가 이미 회귀를 커버).

<details><summary>원래 계획 (참고용)</summary>

1. `skills/spec-init/SKILL.md`: Step 0 을 "이미 세션에 규칙이 있으면 재호출 안 함, 없으면 `get_rules` 호출"로 유지하되 3파일 분리에 맞춰 `codebase-wiki-authoring` 로드 시점 명시. `_codebase/` 초기화 절차에 모듈 맵 확정 → `spec_codebase_map` 호출 → 미분류/저커버리지 경고 처리 흐름 반영. 기존 Step 4(IDE 훅 설정)는 유지
2. `skills/spec-todo/SKILL.md`: Procedure A/B 구조 유지, B-3A(아키텍처 설계, 조건부) 신규 추가, `requirement.md` 제약 조건 ID 발급 로직, `todo.md` 재생성 게이트(입력 2개: requirement+architecture) 반영
3. `skills/spec-work/SKILL.md`: 실행 모드 선택(todo별 계획 확인 / 전체 todo 일괄 진행), `tasks/T-NN-plan.md` 경로, `Approval Baseline` 기록, "구현 중 변경" 4태그 체계(`[실패]`/`[확인]`/`[변경 대상 *]`/`[승인 범위 변경]`), `summary.md` 갱신, E2E(`T-NNE`) 선행 조건, 작업 재개 판정(코드 대조) 반영. 기존 `skill_loaded` 파라미터 방식과의 정합성 유지
4. 검증: 각 SKILL.md 가 참조하는 규칙 섹션명을 전부 추출해 Phase 1 산출물의 헤딩과 1:1 대조하는 스크립트성 점검(간단히 grep 비교)

</details>

### Phase 5 — 하위 호환 검증 ✅ 완료

이 저장소 자신의 `ai-spec/projects/upgrade/`(구버전 `T-NN-요약/{plan.md,update.md}` 형식, 8개 항목 전부 `[x] 완료`)를 스크래치 디렉터리에 복사해 실데이터로 검증했다(**실제 저장소 이력은 건드리지 않음** — 복사본에서만 T-08 하나를 `[ ] IN PROGRESS` + `Approval Status: [대기]` 로 되돌려 미완료 시나리오를 재현).

- `spec_status feature=upgrade` → "7/8 완료 · 진행 중: T-08 · 승인 필요: T-08(승인 대기)" 정확히 보고.
- `spec_work feature=upgrade todo=T-08` → 구버전 경로(`T-08-npx-지원/plan.md`)를 `findPlanMd` 폴백으로 정확히 찾아 `[대기]` 승인 게이트로 올바르게 차단.
- `spec_handoff feature=upgrade` → 구버전 `plan.md` 의 `### 변경 대상` 표를 그대로 추출해 "현재 작업 중" 섹션에 반영. (구버전 템플릿도 `### 변경 대상` 헤딩을 이미 쓰고 있어 신규 추출 정규식과 우연이 아니라 구조적으로 호환됨. `## 구현 중 변경` 섹션은 구버전에 없으므로 자연스럽게 생략됨)
- `findPlanMd` 가 `null` 을 반환하는 (plan.md 자체가 없는) 극단적 구버전 케이스는 Phase 3 의 합성 테스트가 이미 커버 — 그 경우에만 `update.md` 의 "작업 목록" 폴백이 실제로 쓰인다.

**결론**: 구버전 경로 폴백은 이 저장소가 가진 유일한 실제 구버전 데이터로 검증됐고, 승인 게이트·진행 상태 판정 모두 이관 없이(파일을 옮기지 않고 읽기만 해서) 정확히 동작한다. `기존 spec 하위 호환`(제약 조건 섹션 없음 등)은 이 저장소의 `upgrade/requirement.md` 자체에 제약 조건 섹션이 없어 자연히 함께 검증됨 — `R1` 선행조건 판정이 이를 "사전 조건 실패"로 오판하지 않는지는 Step 0/B-1 의 "본문에 (작성 필요) 가 남아있는지"만 검사하는 로직이라 영향 없음을 코드 검토로 확인.

### Phase 6 — 문서·버전 정리 ✅ 문서 반영 완료 / 버전·배포는 대기 중

- `README.md`: Available Tools 표에 `spec_codebase_map` 추가, `get_rules` 설명을 `name` 파라미터 기준으로 갱신, 8개 도구 설명 전부를 실행 모드·`architecture.md`·`tasks/T-NN-plan.md`·`Approval Baseline`·`summary.md` 개념에 맞춰 재작성. Workflow(8단계)·Generated Folder Structure(트리 다이어그램 + 포맷 계약 안내)를 새 구조로 전면 갱신하고, 구버전 호환 안내를 명시적으로 추가.
- `docs/workflow.md`: Mermaid 다이어그램에 실행 모드 선택 노드, 조건부 아키텍처 설계 분기(B-3A)와 승인 게이트, `tasks/T-NN-plan.md` 경로, `summary.md` 기록 단계, `spec_codebase_map`/판단 문서 이원화를 반영해 전면 재작성.
- **다국어 동기화 ✅ 완료**: `README.ko.md`·`README.zh.md`·`README.ja.md` 세 번역본의 "5. 사용 가능한 도구"~"8. 참고 사항" 섹션을 영문 README 최신 내용에 맞춰 번역·반영했다(`spec_codebase_map` 추가, 실행 모드·`architecture.md`·`tasks/T-NN-plan.md`·`Approval Baseline`·`summary.md` 개념, 새 폴더 구조, 포맷 계약 안내, 구버전 호환 안내 포함). 세 파일 모두 이번 세션 이전부터 있던 번역 누락(예: 포맷 계약 블록, Notes 항목 3개)까지 함께 따라잡았다. `Approval Status`의 `[대기]`/`[승인]` 등 도구가 실제로 파싱하는 문자열은 세 언어 모두 한국어 원문을 그대로 유지했다(파일 포맷 계약이라 번역하면 파싱이 깨짐). 승인 응답 예시 문구(`승인`/`진행해` 등 채팅으로 답하는 자연어 표현)는 도구가 파싱하지 않는 자연어이므로 각 언어로 번역했다.
- **버전·배포**: 결정 사항(4절)대로 **major** 로 정했지만, `package.json` 버전 숫자를 지금 올리지 않았다. `npm version major` 는 실행과 동시에 git 커밋·태그를 만들기 때문에(이 저장소의 `version` 스크립트가 `.claude-plugin/plugin.json` 등 매니페스트 동기화 후 커밋에 포함시킴), 사용자가 실제로 릴리즈를 요청하는 시점에 `release` 스킬(또는 `npm version major`)로 한 번에 처리하는 것이 안전하다. **커밋도 아직 하지 않았다** — 이 세션에서 만든 모든 변경은 작업트리에만 있다.

## 4. 결정 완료 사항

- `spec_codebase_map` 은 voyager 원칙(신선도 판정 없이 읽기 직전 매번 재생성)대로 **자동 실행**한다. 사용자 확인 없이 도구가 파일을 쓴다
- 버전은 **major 업데이트**로 진행한다
- 이번 작업의 spec 산출물은 이 `plan.md` 로 충분하다. `ai-spec/projects/` 하위에 별도 feature 를 만들지 않는다

## 진행 순서

Phase 1 부터 순차 진행. 각 Phase 완료 시 이 파일의 해당 절에 완료 표시를 남긴다.

## 5. 파일 매핑 요약

| voyager 원본 | spec-tools-mcp 반영 위치 | 비고 |
|---|---|---|
| `rules/spec-development-rules.md` | `rules/spec-development-rules.md` | 전면 개정, MCP 도구 호출 방식으로 문구 치환 |
| `rules/codebase-wiki-authoring.md` | `rules/codebase-wiki-authoring.md` (신설) | `commit` 스킬 관련 절만 일반화 |
| `rules/codebase-wiki.md` | `rules/codebase-wiki.md` (신설) | 그대로 |
| `scripts/codebase-map.mjs` + 테스트 | `mcp-server/codebase-map.ts` + vitest | 스크립트→MCP 도구 재구현 |
| `skills/spec-init/SKILL.md` | `skills/spec-init/SKILL.md` | 개정 |
| `skills/spec-todo/SKILL.md` | `skills/spec-todo/SKILL.md` | 개정 |
| `skills/spec-work/SKILL.md` | `skills/spec-work/SKILL.md` | 개정 |
| (해당 없음) | `mcp-server/index.ts` | 도구 파싱 로직 개편 (voyager 에 대응물 없음) |
