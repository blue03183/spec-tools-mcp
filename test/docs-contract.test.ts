// 규칙·스킬·에이전트 문서끼리 주고받는 절 참조가 실제 헤딩과 맞는지 검사하는 계약 테스트
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 문서 호칭 → 파일. 에이전트 정의의 `읽을 절` 표 첫 열과 본문의 `<문서>` 의 `<절>` 참조가 쓰는 이름이다.
const DOCS: Record<string, string> = {
  "규칙": "rules/spec-development-rules.md",
  "spec-development-rules": "rules/spec-development-rules.md",
  "절차서": "skills/spec-work/references/spec-implementation-rules.md",
  "spec-implementation-rules": "skills/spec-work/references/spec-implementation-rules.md",
  "위키 규칙": "rules/codebase-wiki-authoring.md",
  "codebase-wiki-authoring": "rules/codebase-wiki-authoring.md",
  "codebase-wiki": "rules/codebase-wiki.md",
  "change-rationale": "rules/change-rationale.md",
};
const SKILL_OF_AGENT: Record<string, string> = {
  "spec-implementer": "skills/spec-work/SKILL.md",
  "spec-verifier": "skills/spec-work/SKILL.md",
  "spec-scaffolder": "skills/spec-init/SKILL.md",
};
const SCANNED = [
  "rules/spec-development-rules.md", "rules/codebase-wiki.md", "rules/codebase-wiki-authoring.md", "rules/change-rationale.md",
  "skills/spec-init/SKILL.md", "skills/spec-todo/SKILL.md", "skills/spec-work/SKILL.md",
  "skills/spec-work/references/spec-implementation-rules.md",
  "agents/spec-implementer.md", "agents/spec-verifier.md", "agents/spec-scaffolder.md",
];

const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// 코드 펜스 안의 `#` 은 헤딩이 아니다.
function headings(rel: string): string[] {
  const out: string[] = [];
  let fenced = false;
  for (const l of read(rel).split("\n")) {
    if (/^\s*```/.test(l)) { fenced = !fenced; continue; }
    const m = !fenced && l.match(/^#{1,6}\s+(.+?)\s*$/);
    if (m) out.push(m[1]);
  }
  return out;
}
const HEADINGS = new Map<string, string[]>();
const headingsOf = (rel: string) => { if (!HEADINGS.has(rel)) HEADINGS.set(rel, headings(rel)); return HEADINGS.get(rel)!; };
const resolves = (rel: string, section: string) =>
  section.split(">").map((x) => x.trim()).every((p) => headingsOf(rel).some((h) => h === p || h.startsWith(p)));

describe("문서 간 절 참조", () => {
  it("`<문서>` 의 `<절>` 참조가 실제 헤딩을 가리킨다", () => {
    const broken: string[] = [];
    let checked = 0;
    for (const rel of SCANNED) {
      for (const m of read(rel).matchAll(/`([\w-]+)`\s*의\s*`([^`]+)`/g)) {
        const target = DOCS[m[1]];
        if (!target) continue;
        checked++;
        if (!resolves(target, m[2])) broken.push(`${rel}: ${m[1]} 의 ${m[2]}`);
      }
    }
    expect(checked).toBeGreaterThan(20);
    expect(broken).toEqual([]);
  });

  it("에이전트 정의의 `읽을 절` 표가 실제 헤딩을 가리킨다", () => {
    const broken: string[] = [];
    let checked = 0;
    for (const [agent, skill] of Object.entries(SKILL_OF_AGENT)) {
      const rel = `agents/${agent}.md`;
      for (const line of read(rel).split("\n")) {
        if (!line.startsWith("|")) continue;
        const cells = line.split("|").slice(1, -1).map((c) => c.trim());
        const i = cells.findIndex((c) => c === "스킬" || c in DOCS);
        if (i < 0 || i + 1 >= cells.length) continue;
        const target = cells[i] === "스킬" ? skill : DOCS[cells[i]];
        for (const m of cells[i + 1].matchAll(/`([^`]+)`/g)) {
          // 절 이름이 아닌 인용(`##`, `**굵은 문장**`)은 건너뛴다.
          if (!/[가-힣A-Za-z]/.test(m[1]) || m[1].startsWith("*")) continue;
          checked++;
          if (!resolves(target, m[1])) broken.push(`${rel}: ${cells[i]} ${m[1]}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
    expect(broken).toEqual([]);
  });
});

describe("배포 문서에 남으면 안 되는 playbook 전용 요소", () => {
  const FORBIDDEN = [".ai/scripts", ".kiro/", ".claude/rules", "open-doc", "wiki-query", "interview-redteam", "node .ai"];
  it("스킬·규칙·에이전트에 이 패키지에 없는 경로·스킬 이름이 없다", () => {
    const hits: string[] = [];
    for (const rel of SCANNED) {
      const text = read(rel);
      for (const f of FORBIDDEN) if (text.includes(f)) hits.push(`${rel}: ${f}`);
    }
    expect(hits).toEqual([]);
  });

  it("에이전트·스킬이 호출하는 MCP 도구가 모두 실제로 등록돼 있다", () => {
    const src = read("mcp-server/index.ts");
    for (const tool of ["get_rules", "spec_codebase_map", "spec_baseline", "spec_search", "spec_work", "spec_init", "spec_todo"]) {
      expect(src).toContain(`"${tool}"`);
    }
  });
});
