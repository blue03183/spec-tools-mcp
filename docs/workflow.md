# Spec-Driven Development 전체 흐름

요구사항은 인터뷰로 채우고, 계획은 승인 게이트를 통과해야 코드가 되고,
모든 결정과 진행 상황은 채팅이 아니라 spec 파일에 남는다.

```mermaid
flowchart TD
  Start(["새 기능 시작"])
  Start --> InitNode

  subgraph SI["1 · spec_init — 초기화"]
    direction TB
    InitNode["feature 폴더 생성<br/>requirement.md 템플릿 생성<br/>_codebase 최초 분석"]
  end

  InitNode --> DocsCheck{"docs/ 에 기획서가<br/>있는가?"}

  subgraph ST["2 · spec_todo — 요구사항 → todo"]
    direction TB
    DocsCheck -- 있음 --> Analyze["A-2 기획서 분석<br/>(이미지 · PDF · 문서)"]
    DocsCheck -- 없음 --> Interview
    Analyze --> Interview["A-3 요구사항 인터뷰<br/>배경 · 목표 · 시나리오<br/>승인기준 · 엣지케이스 · 비목표<br/>(한 번에 하나씩)"]
    Interview --> Confirm["A-4 requirement.md 검토"]
    Confirm --> UICheck{"UI 변경을<br/>포함하는가?"}
    UICheck -- 예 --> Preview["A-5 preview.html 생성"]
    UICheck -- 아니오 --> Explore
    Preview --> Explore["B-2 워크스페이스 탐색"]
    Explore --> TodoGen["B-3 todo.md 생성"]
  end

  TodoGen --> PickTodo

  subgraph SW["3 · spec_work — 계획 → 승인 → 구현"]
    direction TB
    PickTodo["다음 TODO 선택"] --> PlanWrite["Step 3 plan.md 작성"]
    PlanWrite --> Gate{"승인 상태는?"}
    Gate -- 수정 요청 --> PlanWrite
    Gate -- 승인 --> Impl["Step 5 구현 + update.md"]
    Impl --> Review["Step 6 검수 정보 기록"]
    Review --> More{"남은 TODO가<br/>있는가?"}
    More -- 있음 --> PickTodo
  end

  More -- 없음 --> Done(["모든 TODO 완료"])

  KB[("_codebase 위키<br/>index · modules · conventions · gotchas")]
  InitNode -. 생성 .-> KB
  Explore -. 갱신 .-> KB
  Impl -. 갱신 .-> KB
  Review -. 변경 이유 기록 .-> KB
  KB -. 참조 .-> Analyze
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

## 지원 도구

| 도구 | 역할 |
|------|------|
| `get_rules` | 스킬 진입 시 프로토콜을 최초 1회 로드 |
| `spec_status` | feature 진행률 · 승인 게이트 조회 |
| `spec_handoff` | 세션 간 인계 요약 추출 |
| `spec_archive` | 완료된 feature 폴더 보관 |

## 근거 파일

- [rules/spec-development-rules.md](../rules/spec-development-rules.md)
- [skills/spec-init/SKILL.md](../skills/spec-init/SKILL.md)
- [skills/spec-todo/SKILL.md](../skills/spec-todo/SKILL.md)
- [skills/spec-work/SKILL.md](../skills/spec-work/SKILL.md)
