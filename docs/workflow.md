# Spec-Driven Development 전체 흐름

요구사항은 인터뷰로 채우고, 여러 모듈에 걸친 구조 변경이면 아키텍처 설계까지 승인받은 뒤,
계획은 승인 게이트를 통과해야 코드가 되고, 모든 결정과 진행 상황은 채팅이 아니라 spec 파일에 남는다.

```mermaid
flowchart TD
  Start(["새 기능 시작"])
  Start --> InitNode

  subgraph SI["1 · spec_init — 초기화"]
    direction TB
    InitNode["feature 폴더 생성<br/>requirement.md 템플릿 생성<br/>모듈 맵 제안 → 승인 → spec_codebase_map 호출"]
  end

  InitNode --> DocsCheck{"docs/ 에 기획서가<br/>있는가?"}

  subgraph ST["2 · spec_todo — 요구사항 → (조건부 아키텍처) → todo"]
    direction TB
    DocsCheck -- 있음 --> Analyze["A-2 기획서 분석<br/>(이미지 · PDF · 문서)"]
    DocsCheck -- 없음 --> Interview
    Analyze --> Interview["A-3 요구사항 인터뷰<br/>목표 · 시나리오 · 제약(C-NN)<br/>엣지케이스 · 승인기준<br/>(한 번에 하나씩)"]
    Interview --> Confirm["A-4~A-5 requirement.md 작성·검토"]
    Confirm --> UICheck{"UI 변경을<br/>포함하는가?"}
    UICheck -- 예 --> Preview["A-6 preview.html 생성"]
    UICheck -- 아니오 --> Explore
    Preview --> Explore["B-3 워크스페이스 탐색<br/>(spec_codebase_map 호출)"]
    Explore --> ArchCheck{"B-3A 여러 모듈에 걸친<br/>구조 변경인가?"}
    ArchCheck -- 예 --> ArchDraft["architecture.md 작성<br/>제약 조건(AC-NN) · 구조 결정(D-NN)<br/>· 기각한 대안"]
    ArchDraft --> ArchGate{"승인?"}
    ArchGate -- 수정 요청 --> ArchDraft
    ArchCheck -- 아니오 --> TodoGen
    ArchGate -- 승인 --> TodoGen["B-4 todo.md 생성<br/>(architecture.md 있으면 그 분해를 따름)"]
  end

  TodoGen --> ModeSelect

  subgraph SW["3 · spec_work — 실행 모드 → 계획 → 승인 → 구현 → 검증"]
    direction TB
    ModeSelect{"실행 모드 선택<br/>todo별 계획 확인 /<br/>전체 todo 일괄 진행"} --> PickTodo
    PickTodo["다음 TODO 선택<br/>(IN PROGRESS 우선 재개)"] --> PlanWrite["Step 3 tasks/T-NN-plan.md 작성"]
    PlanWrite --> Gate{"승인 상태는?"}
    Gate -- 수정 요청 --> PlanWrite
    Gate -- 승인 (개별 검토 또는<br/>일괄 사전 승인) --> Impl["Step 5 구현<br/>(계획 이탈 시 '구현 중 변경' 태그로 기록)"]
    Impl --> Verify["Step 6 검증<br/>(lint·빌드·테스트 + 필요시 일회성 스크립트)"]
    Verify --> CrossReview["Step 6A 교차 검토<br/>(spec-verifier · spec_baseline 기준점)"]
    CrossReview --> SummaryWrite["Step 7 summary.md 항목 섹션 추가"]
    SummaryWrite --> More{"남은 TODO가<br/>있는가?"}
    More -- 있음 --> PickTodo
  end

  More -- 없음 --> Wrap["summary.md 마무리<br/>(전체 변경 파일 · 승인 기준 대조 · 검수 방법)"]
  Wrap --> Done(["모든 TODO 완료"])

  KB[("_codebase 위키<br/>index·modules·conventions·gotchas (판단 문서)<br/>+ generated/ (spec_codebase_map 산출물)")]
  InitNode -. 모듈 맵 확정 .-> KB
  Explore -. 판단 반영 .-> KB
  Impl -. 판단 반영 .-> KB
  SummaryWrite -. 인덱스 재생성·역추적 색인 갱신 .-> KB
  KB -. 참조 .-> Analyze
  KB -. 참조 .-> Explore
  KB -. 참조 .-> PlanWrite
```

## 범례

| 표기 | 의미 |
|------|------|
| 알약 모양 (`(( ))`) | 시작 / 종료 |
| 사각형 | 작업 단계 |
| 마름모 (`{ }`) | 분기점 · 승인 게이트 |
| 원통 (`[( )]`) | `_codebase` 위키 (영구 저장소) |
| 실선 화살표 | 순차 진행 |
| 점선 화살표 | `_codebase` 참조 / 갱신 |

`architecture.md` 는 조건부 산출물이다. 단일 모듈 수정처럼 구조 결정이 필요 없는 대부분의 작업은 `ArchCheck` 분기에서 바로 `todo.md` 생성으로 건너뛴다.

## 지원 도구

| 도구 | 역할 |
|------|------|
| `get_rules` | 규칙·절차서·템플릿 로드 (`spec-development-rules`(기본)·`spec-implementation-rules`·`codebase-wiki-authoring`·`codebase-wiki`·`change-rationale`·템플릿 4종). `section` 으로 한 절만 |
| `spec_codebase_map` | `_codebase/generated/` 를 정규식 기반으로 재생성 (LLM 미사용, 0토큰). 조회 모드 `survey`(모듈 맵 작성 전 정찰)·`where`(정의 줄 범위 조회) |
| `spec_baseline` | 교차 검토 기준점(작업트리 스냅샷) 생성·diff·삭제 |
| `spec_status` | feature 진행률 · 승인 게이트 조회 |
| `spec_handoff` | 세션 간 인계 요약 추출 (summary.md 마지막 항목 + 진행 중 계획 포함) |
| `spec_archive` | 완료된 feature 폴더 보관 |
| `spec_search` | `_codebase/` (generated/ 포함) 에서 코드 위치·심볼 검색 |

## 근거 파일

- [rules/spec-development-rules.md](../rules/spec-development-rules.md)
- [rules/codebase-wiki-authoring.md](../rules/codebase-wiki-authoring.md)
- [rules/codebase-wiki.md](../rules/codebase-wiki.md)
- [rules/change-rationale.md](../rules/change-rationale.md)
- [skills/spec-work/references/spec-implementation-rules.md](../skills/spec-work/references/spec-implementation-rules.md) (R5~R9)
- [skills/spec-init/SKILL.md](../skills/spec-init/SKILL.md)
- [skills/spec-todo/SKILL.md](../skills/spec-todo/SKILL.md)
- [skills/spec-work/SKILL.md](../skills/spec-work/SKILL.md)
- [agents/](../agents/) (`spec-scaffolder` · `spec-implementer` · `spec-verifier`)
