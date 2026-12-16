#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "fs-extra";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { runCodebaseMap } from "./codebase-map.js";
import { runSpecBaseline } from "./spec-baseline.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KIT_ROOT = path.resolve(__dirname, "..");
const SKILLS_DIR = path.join(KIT_ROOT, "skills");
// get_rules 가 반환할 수 있는 문서. 절차서와 템플릿은 해당 스킬의 references/ 에 둔다.
const RULE_FILES: Record<string, string> = {
  "spec-development-rules": "rules/spec-development-rules.md",
  "codebase-wiki-authoring": "rules/codebase-wiki-authoring.md",
  "codebase-wiki": "rules/codebase-wiki.md",
  "change-rationale": "rules/change-rationale.md",
  "spec-implementation-rules": "skills/spec-work/references/spec-implementation-rules.md",
  "plan-template": "skills/spec-work/references/plan-template.md",
  "summary-template": "skills/spec-work/references/summary-template.md",
  "requirement-template": "skills/spec-init/references/requirement-template.md",
  "architecture-template": "skills/spec-todo/references/architecture-template.md",
};
const SPEC_ROOT_DIR: string = process.env.SPEC_ROOT_DIR ?? "ai-spec";
const PKG_VERSION: string = fs.readJsonSync(path.join(KIT_ROOT, "package.json")).version;

interface CacheEntry { content: string; mtimeMs: number; }
const fileCache = new Map<string, CacheEntry>();

async function cachedRead(filePath: string): Promise<string> {
  const stat = await fs.stat(filePath);
  const cached = fileCache.get(filePath);
  if (cached !== undefined && cached.mtimeMs === stat.mtimeMs) return cached.content;
  const content: string = await fs.readFile(filePath, "utf-8");
  fileCache.set(filePath, { content, mtimeMs: stat.mtimeMs });
  return content;
}

function buildPrefix(label: string): string {
  return `> **[SPEC_ROOT_DIR]** 스펙 파일 루트 경로: \`${SPEC_ROOT_DIR}\`\n> ${label} 내 \`ai-spec/\` 경로가 나오면 이 값으로 대체하여 사용하세요.\n\n`;
}

// 마크다운에서 `A > B` 형태로 지정한 절을 추출한다. 코드 펜스 안의 `#` 은 헤딩으로 보지 않는다.
// 절은 그 헤딩부터 같은 수준 이상의 다음 헤딩 전까지이고, 하위 절을 포함한다.
// 헤딩 텍스트가 `section` 과 같은 절을 우선하고, 없으면 `section` 으로 시작하는 절을 쓴다.
// 같은 이름이 여러 곳이면 모두 이어서 반환한다. 찾지 못하면 null.
function extractSection(content: string, section: string): string | null {
  const lines = content.split("\n");
  const headings: { line: number; level: number; text: string }[] = [];
  let fenced = false;
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) { fenced = !fenced; return; }
    const m = !fenced && l.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (m) headings.push({ line: i, level: m[1].length, text: m[2] });
  });
  const endOf = (idx: number): number => {
    const h = headings[idx];
    for (let k = idx + 1; k < headings.length; k++) if (headings[k].level <= h.level) return headings[k].line;
    return lines.length;
  };
  const parts = section.split(">").map((x) => x.trim()).filter(Boolean);
  let scope = headings.map((_, i) => i);
  for (let n = 0; n < parts.length; n++) {
    const exact = scope.filter((i) => headings[i].text === parts[n]);
    const hit = exact.length ? exact : scope.filter((i) => headings[i].text.startsWith(parts[n]));
    if (!hit.length) return null;
    if (n === parts.length - 1) {
      return hit.map((i) => lines.slice(headings[i].line, endOf(i)).join("\n").trimEnd()).join("\n\n");
    }
    // 다음 단계는 찾은 절의 하위 헤딩에서만 찾는다.
    scope = hit.flatMap((i) => headings.map((_, k) => k).filter((k) => k > i && headings[k].line < endOf(i)));
  }
  return null;
}

async function readSkillText(skillName: string, section?: string): Promise<string> {
  const skillPath = path.join(SKILLS_DIR, skillName, "SKILL.md");
  const raw = await cachedRead(skillPath);
  const content = SPEC_ROOT_DIR !== "ai-spec"
    ? raw.replaceAll("ai-spec/", `${SPEC_ROOT_DIR}/`)
    : raw;
  if (section) {
    const found = extractSection(content, section);
    return buildPrefix("SKILL.md") + (found ?? `❌ \`${section}\` 절을 찾지 못했습니다. section 을 생략하면 전체를 반환합니다.`);
  }
  return buildPrefix("SKILL.md") + content;
}

async function readSkill(skillName: string, section?: string) {
  return { content: [{ type: "text" as const, text: await readSkillText(skillName, section) }] };
}

const SECTION_PARAM = z.string().optional()
  .describe("전체 대신 이 절만 반환한다. `A > B` 는 A 안의 B 절. 하위 절을 포함한다. 에이전트가 필요한 절만 읽을 때 쓴다.");

// ── 파일시스템 헬퍼 ──────────────────────────────────────────────────────────

function specProjectsPath(): string {
  return path.resolve(process.cwd(), SPEC_ROOT_DIR, "projects");
}

interface TodoItem {
  id: string;
  title: string;
  done: boolean;
  inProgress: boolean;
}

function parseTodos(content: string): TodoItem[] {
  const items: TodoItem[] = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^##\s+\[(T-\d+[E]?)\]\s+(.+)/);
    if (!m) continue;
    const id = m[1];
    const title = m[2].trim();
    let done = false;
    let inProgress = false;
    // 다음 헤딩 전까지 상태 라인을 찾는다. 라인 위치(상위 N줄)에 의존하지 않으며
    // 대소문자·앞뒤 텍스트에 관대하게 매칭한다.
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].startsWith("##")) break;
      if (!/상태/.test(lines[j])) continue;
      if (/\[x\]/i.test(lines[j])) { done = true; break; }
      if (/IN\s*PROGRESS/i.test(lines[j])) { inProgress = true; break; }
    }
    items.push({ id, title, done, inProgress });
  }
  return items;
}

// 신규 경로(`tasks/T-NN-plan.md`)를 우선 조회하고, 없으면 구버전 경로(`<T-NN>-요약/plan.md`)로
// 폴백한다. 이관(파일 이동)은 spec-work 스킬의 절차이므로 이 함수는 옮기지 않고 찾기만 한다.
async function findPlanMd(featDir: string, todoId: string): Promise<string | null> {
  const newPath = path.join(featDir, "tasks", `${todoId}-plan.md`);
  if (await fs.pathExists(newPath)) return newPath;
  try {
    const entries = await fs.readdir(featDir);
    const match = entries.find(e => e.startsWith(`${todoId}-`));
    if (!match) return null;
    const legacyPath = path.join(featDir, match, "plan.md");
    return (await fs.pathExists(legacyPath)) ? legacyPath : null;
  } catch {
    return null;
  }
}

type ApprovalState = "approved" | "pending" | "unknown";

// plan.md 의 Approval Status 를 분류한다.
// [승인] 포함 → approved, [대기] 포함 → pending, 그 외(라인 누락·오타·읽기 실패) → unknown.
// unknown 은 게이트를 안전하게 차단하기 위한 상태이므로 approved 로 취급하지 않는다.
async function readApprovalState(planPath: string): Promise<ApprovalState> {
  try {
    const lines = (await fs.readFile(planPath, "utf-8")).split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes("Approval Status")) continue;
      for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
        const t = lines[j].trim();
        if (!t) continue;
        if (t.includes("[승인]")) return "approved";
        if (t.includes("[대기]")) return "pending";
        return "unknown";
      }
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

// `update.md` 는 구버전 산출물이다(현재 규칙은 summary.md 로 대체). 구버전 spec 하위 호환을
// 위해서만 남겨둔다.
async function findUpdateMd(featDir: string, todoId: string): Promise<string | null> {
  try {
    const entries = await fs.readdir(featDir);
    const match = entries.find(e => e.startsWith(`${todoId}-`));
    if (!match) return null;
    const updatePath = path.join(featDir, match, "update.md");
    return (await fs.pathExists(updatePath)) ? updatePath : null;
  } catch {
    return null;
  }
}

// plan.md 에서 "구현 중 변경" 섹션의 실제 목록 항목(`- `로 시작)만 추출한다.
// HTML 안내 주석·구버전 `(없음)` 만 있으면 변경 없음으로 보고 빈 문자열을 반환한다.
function extractImplementationChanges(planContent: string): string {
  const match = planContent.match(/##\s*구현 중 변경\n([\s\S]*?)(?=\n##|$)/);
  if (!match) return "";
  const items = match[1].split("\n").filter((l) => l.trim().startsWith("- "));
  return items.join("\n");
}

// plan.md 에서 "변경 대상" 표를 추출한다. 계획된 파일 범위를 인계 문서에 보여주기 위함이다.
function extractChangeTargets(planContent: string): string {
  const match = planContent.match(/###\s*변경 대상\n([\s\S]*?)(?=\n##|\n###|$)/);
  return match ? match[1].trim() : "";
}

async function findSummaryMd(featDir: string): Promise<string | null> {
  const p = path.join(featDir, "summary.md");
  return (await fs.pathExists(p)) ? p : null;
}

// summary.md 의 "항목별 이력" 중 마지막 섹션(`### [T-NN] ...`)을 반환한다.
// Common > summary.md 읽기 범위 규칙대로, 다음 세션은 이 섹션만 보면 직전 상태를 파악할 수 있다.
function extractLastSummarySection(summaryContent: string): { title: string; body: string } | null {
  const sections = [...summaryContent.matchAll(/^###\s+(.+)\n([\s\S]*?)(?=\n###\s|\n---|\n##\s|$)/gm)];
  if (!sections.length) return null;
  const last = sections[sections.length - 1];
  return { title: last[1].trim(), body: last[2].trim() };
}

interface Section { heading: string; body: string; }

// 마크다운 본문을 헤딩(`#`~`######`) 단위 섹션으로 분할한다.
function splitSections(content: string): Section[] {
  const lines = content.split("\n");
  const sections: Section[] = [];
  let current: Section = { heading: "", body: "" };
  for (const line of lines) {
    if (/^#{1,6}\s/.test(line)) {
      if (current.heading || current.body.trim()) sections.push(current);
      current = { heading: line, body: "" };
    } else {
      current.body += line + "\n";
    }
  }
  if (current.heading || current.body.trim()) sections.push(current);
  return sections;
}

async function collectMdFiles(dir: string): Promise<string[]> {
  if (!(await fs.pathExists(dir))) return [];
  const entries = await fs.readdir(dir);
  return entries.filter((e) => e.endsWith(".md")).sort().map((e) => path.join(dir, e));
}

// _codebase/ 위키 파일 목록을 수집한다.
// 판단 문서(index → conventions → gotchas → modules/*)를 먼저, 이어서 spec_codebase_map 이
// 만드는 생성 문서(generated/*.md → generated/modules/*.md)를 담는다. 둘 다 검색 대상이다 —
// 파일·심볼 위치는 generated/ 에만 있으므로 이를 빼면 spec_search 로 심볼을 찾을 수 없다.
async function collectCodebaseFiles(codebaseDir: string): Promise<string[]> {
  const files: string[] = [];
  for (const name of ["index.md", "conventions.md", "gotchas.md"]) {
    const p = path.join(codebaseDir, name);
    if (await fs.pathExists(p)) files.push(p);
  }
  files.push(...(await collectMdFiles(path.join(codebaseDir, "modules"))));
  files.push(...(await collectMdFiles(path.join(codebaseDir, "generated"))));
  files.push(...(await collectMdFiles(path.join(codebaseDir, "generated", "modules"))));
  return files;
}

// ── 서버 ──────────────────────────────────────────────────────────────────────

export function createServer() {
  const server = new McpServer({
    name: "spec-tools-mcp",
    version: PKG_VERSION,
  });

  // ── 기존 도구 ──────────────────────────────────────────────────────────────

  server.tool(
    "spec_init",
    "Spec-Driven Development를 위한 프로젝트 초기화. ai-spec/projects/<feature> 폴더 구조와 requirement.md 를 생성한다.",
    {
      feature: z.string().optional().describe("feature 폴더명 (예: dashboard). 생략 시 AI가 인터뷰한다."),
      section: SECTION_PARAM,
    },
    async ({ section }) => readSkill("spec-init", section)
  );

  server.tool(
    "spec_todo",
    "docs/ 기획서를 분석하여 requirement.md 를 작성·보완하고 todo.md 를 생성한다.",
    {
      feature: z.string().optional().describe("feature 폴더명 (예: dashboard). 생략 시 AI가 목록을 확인한다."),
      section: SECTION_PARAM,
    },
    async ({ section }) => readSkill("spec-todo", section)
  );

  server.tool(
    "spec_work",
    "todo.md 항목을 plan.md 작성 → 승인 → 구현 → 완료 보고 순으로 실행한다.",
    {
      feature: z.string().optional().describe("feature 폴더명 (예: dashboard). 생략 시 AI가 목록을 확인한다."),
      todo: z.string().optional().describe("진행할 todo 번호 (예: T-01). 생략 시 첫 번째 미완료 항목을 선택한다."),
      skill_loaded: z.boolean().optional().describe("이 세션에서 spec-work 스킬을 이미 받아 컨텍스트에 있으면 true. true 면 스킬 본문을 생략하고 승인 게이트 판정만 반환하여 토큰을 절약한다."),
      section: SECTION_PARAM,
    },
    async ({ feature, todo, skill_loaded = false, section }) => {
      // section 을 주면 게이트 판정 없이 그 절만 반환한다. 에이전트가 필요한 절을 읽는 경로다.
      if (section) return readSkill("spec-work", section);
      // skill_loaded=true 면 이미 컨텍스트에 있는 스킬을 다시 싣지 않고 짧은 포인터만 반환한다.
      // (get_rules 의 세션당 1회 규칙과 동일한 의도 — 승인 게이트 확인은 매번 필요하므로 본문만 생략)
      const body = skill_loaded
        ? "> ℹ️ spec-work 스킬이 이미 이 세션 컨텍스트에 있어 본문을 생략합니다. 보유한 절차(plan 작성 → 승인 → Step 5~7 구현 → 검수 → 보고)를 따르세요."
        : await readSkillText("spec-work");
      let prefix = "";

      if (feature) {
        const featDir = path.join(specProjectsPath(), feature);
        const todoPath = path.join(featDir, "todo.md");

        // todo 인자가 없으면 todo.md 에서 활성 항목(진행 중 우선, 없으면 첫 미완료)을 해석한다.
        // 이렇게 하면 `spec_work feature=<feature>` 처럼 todo 를 생략해도 승인 게이트가 적용된다.
        let todoId: string | null = todo ? todo.toUpperCase() : null;
        if (!todoId && (await fs.pathExists(todoPath))) {
          const todos = parseTodos(await fs.readFile(todoPath, "utf-8"));
          const active = todos.find((t) => !t.done && t.inProgress) ?? todos.find((t) => !t.done);
          if (active) todoId = active.id;
        }

        if (todoId) {
          // E2E 항목(T-NNE)은 대응 구현 항목(T-NN) 완료 후에만 진행한다.
          if (/^T-\d+E$/.test(todoId)) {
            const baseId = todoId.slice(0, -1);
            if (await fs.pathExists(todoPath)) {
              const base = parseTodos(await fs.readFile(todoPath, "utf-8")).find((t) => t.id === baseId);
              if (base && !base.done) {
                prefix += `> ⚠️ **E2E 선행 조건 미충족**: \`${todoId}\` 는 \`${baseId}\` 구현이 완료된 후 진행해야 합니다. 현재 \`${baseId}\` 는 미완료 상태입니다.\n> 먼저 \`${baseId}\` 를 완료하세요.\n\n`;
              }
            }
          }

          const planPath = await findPlanMd(featDir, todoId);

          if (planPath) {
            const state = await readApprovalState(planPath);
            const rel = path.relative(process.cwd(), planPath);

            if (state === "approved") {
              prefix += `> ✅ **승인 확인**: \`${todoId}\` plan.md 가 **[승인]** 상태입니다. 구현을 진행합니다.\n\n`;
              return { content: [{ type: "text" as const, text: prefix + body }] };
            }

            // pending 또는 unknown(상태 라인 누락·형식 오류) → 안전하게 구현을 차단한다.
            const reason =
              state === "unknown"
                ? `\`${todoId}\` 의 plan.md 에서 Approval Status 를 확인할 수 없습니다 (라인 누락 또는 형식 오류). 안전을 위해 구현을 차단합니다. plan.md 하단의 Approval Status 가 \`[대기]\` 또는 \`[승인]\` 형식인지 확인하세요.`
                : `\`${todoId}\` 의 plan.md 가 **[대기]** 상태입니다. 승인 전에는 구현 절차가 제공되지 않으며, 어떤 구현 코드도 작성하지 않습니다.`;
            const block = [
              `# ⛔ 구현 차단 — 승인 미확인`,
              ``,
              reason,
              `경로: \`${rel}\``,
              ``,
              `## 사용자에게 다음을 안내하세요`,
              `- **승인**: plan.md 를 검토한 뒤 채팅에 "승인"(또는 "진행해")을 입력하거나 Approval Status 를 \`[승인]\` 으로 직접 변경`,
              `- **수정**: plan.md 의 User Feedback 섹션에 수정 내용을 적고 "수정" 으로 응답`,
              ``,
              `## "수정" 응답을 받은 경우에만 수행`,
              `1. 기존 plan.md 와 User Feedback 섹션을 읽어 수정 요청을 파악한다.`,
              `2. plan.md 를 수정 요청에 맞게 재작성한다. (구현 코드는 작성하지 않는다)`,
              `3. Approval Status 를 \`[대기]\` 로 유지하고 다시 승인을 요청한다.`,
              ``,
              `승인이 확인되면 \`spec_work feature=${feature} todo=${todoId}\` 를 다시 호출하세요. 그때 구현 절차가 제공됩니다.`,
            ].join("\n");
            return { content: [{ type: "text" as const, text: prefix + block }] };
          }
        }
      }

      return { content: [{ type: "text" as const, text: prefix + body }] };
    }
  );

  server.tool(
    "get_rules",
    "Spec Development Rules 문서를 반환합니다. name 으로 문서를 고릅니다. spec-development-rules(기본값, R1~R4·포맷 계약·공통 규칙), spec-implementation-rules(R5~R9, spec-work 가 쓴다), codebase-wiki-authoring(위키를 갱신할 때), codebase-wiki(위키를 읽을 때), change-rationale(기존 코드를 지우거나 단순화하기 전 근거 확인), 템플릿 plan-template·summary-template·requirement-template·architecture-template. section 을 주면 그 절만 반환합니다.",
    {
      name: z.enum(Object.keys(RULE_FILES) as [string, ...string[]])
        .optional()
        .describe("반환할 문서. 생략 시 spec-development-rules."),
      section: SECTION_PARAM,
    },
    async ({ name = "spec-development-rules", section }) => {
      const raw = await cachedRead(path.join(KIT_ROOT, RULE_FILES[name]));
      const content = SPEC_ROOT_DIR !== "ai-spec"
        ? raw.replaceAll("ai-spec/", `${SPEC_ROOT_DIR}/`)
        : raw;
      if (section) {
        const found = extractSection(content, section);
        return { content: [{ type: "text" as const, text: buildPrefix("규칙") + (found ?? `❌ \`${section}\` 절을 찾지 못했습니다. section 을 생략하면 전체를 반환합니다.`) }] };
      }
      return { content: [{ type: "text" as const, text: buildPrefix("규칙") + content }] };
    }
  );

  server.tool(
    "spec_baseline",
    "spec-work 교차 검토의 기준점(작업트리 스냅샷)을 만들고, 그 이후의 변경을 보여주고, 지운다. create 는 커밋 ID 를 반환하고, diff 는 기준점 이후 변경(untracked 포함, spec 폴더 제외)을 반환하고, drop 은 기준점 ref 를 삭제한다. 실패하면 첫 줄에 `exit N` 을 붙인다(3 이미 있음 · 4 스냅샷에 담으면 안 되는 새 파일).",
    {
      action: z.enum(["create", "diff", "drop"]).describe("수행할 동작."),
      feature: z.string().optional().describe("feature 폴더명. create·drop 에 필요."),
      label: z.string().optional().describe("기준점 이름. todo별 모드는 `T-03/base`·`T-03/r1`, 일괄 모드는 `batch/base`. drop 은 생략하면 feature 전체."),
      commit: z.string().optional().describe("diff 의 비교 기준 커밋 ID (create 가 반환한 값)."),
      nameOnly: z.boolean().optional().describe("diff 에서 파일 목록만 반환한다."),
      paths: z.array(z.string()).optional().describe("diff 를 이 경로로 좁힌다. 생략하면 spec 폴더를 뺀 전체."),
    },
    async ({ action, feature, label, commit, nameOnly, paths }) => {
      const r = runSpecBaseline({ action, feature, label, commit, nameOnly, paths, specRootDir: SPEC_ROOT_DIR });
      const text = r.code === 0 ? (r.text.trim() || "(변경 없음)") : `exit ${r.code}\n${r.text}`;
      return { content: [{ type: "text" as const, text }], isError: r.code !== 0 };
    }
  );

  server.tool(
    "spec_codebase_map",
    "ai-spec/_codebase/generated/ 를 코드에서 정규식으로 재생성한다 (LLM 미사용, 0토큰). index.md 의 모듈 맵을 입력으로 파일 목록·심볼·모듈 의존 관계·디렉토리 구조를 만든다. 조회·진단 모드는 파일을 쓰지 않는다. survey 는 모듈 맵을 만들기 전 정찰(index.md 불필요), where 는 이름·API 경로로 정의 줄 범위를 찾는 조회, module 은 한 모듈 진단, unmapped 는 미분류 파일 전체 목록이다. 모드는 하나만 줄 수 있다.",
    {
      survey: z.boolean().optional().describe("모듈 맵 확정 전 정찰. 디렉터리별 소스 파일 수와 서드파티·빌드 산출물 후보를 낸다 (index.md 불필요, 파일 미기록)"),
      depth: z.number().int().min(1).optional().describe("survey 의 디렉터리 롤업 깊이 (기본 3)"),
      where: z.array(z.string()).optional().describe("조회어 목록(함수·메서드·클래스 이름, `소속.이름`, API 경로, 큐 이름, 화면 상태, 파일 경로). 정의 줄 범위·참조 위치·판단 문서를 반환 (파일 미기록)"),
      module: z.string().optional().describe("진단할 모듈명 하나만 지정 (파일을 쓰지 않고 결과만 반환)"),
      unmapped: z.boolean().optional().describe("미분류 파일 전체 목록을 반환 (파일을 쓰지 않는 진단 모드)"),
      json: z.boolean().optional().describe("결과를 JSON 문자열로 반환"),
      dryRun: z.boolean().optional().describe("파일을 쓰지 않고 결과만 미리 본다"),
      noGit: z.boolean().optional().describe("git 대신 파일시스템 직접 순회 사용 (git 저장소가 아닐 때)"),
    },
    async ({ survey, depth, where, module, unmapped, json, dryRun, noGit }) => {
      const result = runCodebaseMap({ survey, depth, where, module, unmapped, json, dryRun, noGit });
      return { content: [{ type: "text" as const, text: result.text }], isError: !result.ok };
    }
  );

  // ── 신규 도구 ──────────────────────────────────────────────────────────────

  server.tool(
    "spec_status",
    "모든 feature의 todo 진행 현황과 승인 대기 항목을 요약하여 반환한다.",
    {
      feature: z.string().optional().describe("특정 feature 현황만 볼 경우 폴더명을 지정"),
    },
    async ({ feature }) => {
      const projectsDir = specProjectsPath();

      let features: string[] = [];
      if (feature) {
        features = [feature];
      } else {
        try {
          const entries = await fs.readdir(projectsDir);
          const results = await Promise.all(
            entries.map(async (e) => ({
              name: e,
              isDir: (await fs.stat(path.join(projectsDir, e))).isDirectory(),
            }))
          );
          features = results.filter((r) => r.isDir).map((r) => r.name);
        } catch {
          return { content: [{ type: "text" as const, text: `❌ \`${SPEC_ROOT_DIR}/projects/\` 폴더를 찾을 수 없습니다.` }] };
        }
      }

      if (features.length === 0) {
        return { content: [{ type: "text" as const, text: "진행 중인 feature가 없습니다." }] };
      }

      let report = `# Spec 현황\n\n`;

      for (const feat of features) {
        const featDir = path.join(projectsDir, feat);
        report += `## ${feat}\n`;

        const todoPath = path.join(featDir, "todo.md");
        if (await fs.pathExists(todoPath)) {
          const todos = parseTodos(await fs.readFile(todoPath, "utf-8"));
          const done = todos.filter((t) => t.done);
          const inProgressItems = todos.filter((t) => !t.done && t.inProgress);
          const waiting = todos.filter((t) => !t.done && !t.inProgress);

          report += `- 진행률: ${done.length}/${todos.length} 완료\n`;

          if (done.length === todos.length) {
            report += `- ✅ 모든 작업 완료 (${todos.length}개)\n`;
          } else {
            if (inProgressItems.length > 0) {
              report += `- 진행 중: ${inProgressItems.map((t) => t.id).join(", ")}\n`;
            }
            if (waiting.length > 0) {
              report += `- 대기: ${waiting.map((t) => t.id).join(", ")}\n`;
            }

            const pendingApprovals: string[] = [];
            for (const todo of [...inProgressItems, ...waiting]) {
              const planPath = await findPlanMd(featDir, todo.id);
              if (planPath) {
                const state = await readApprovalState(planPath);
                if (state === "pending") {
                  pendingApprovals.push(`${todo.id}(승인 대기)`);
                }
              }
            }
            if (pendingApprovals.length > 0) {
              report += `- 승인 필요: ${pendingApprovals.join(", ")}\n`;
            }
          }
        } else {
          report += `- todo.md 없음\n`;
        }

        report += "\n";
      }

      return { content: [{ type: "text" as const, text: report }] };
    }
  );

  server.tool(
    "spec_handoff",
    "feature의 현재 상태를 요약한 인계 문서를 생성한다. 다른 개발자나 새 세션이 바로 작업을 이어받을 수 있도록 핵심 정보를 정리한다.",
    {
      feature: z.string().describe("인계할 feature 폴더명"),
    },
    async ({ feature }) => {
      const featDir = path.join(specProjectsPath(), feature);

      if (!(await fs.pathExists(featDir))) {
        return { content: [{ type: "text" as const, text: `❌ feature \`${feature}\` 폴더를 찾을 수 없습니다.` }] };
      }

      let doc = `# [${feature}] 인계 문서\n\n`;

      // 기능 목표
      const reqPath = path.join(featDir, "requirement.md");
      if (await fs.pathExists(reqPath)) {
        const reqContent = await fs.readFile(reqPath, "utf-8");
        const goalMatch = reqContent.match(/##\s*기능 목표\n([\s\S]*?)(?=\n##|$)/);
        if (goalMatch) {
          doc += `## 기능 목표\n${goalMatch[1].trim()}\n\n`;
        }
      }

      // todo 현황
      const todoPath = path.join(featDir, "todo.md");
      if (await fs.pathExists(todoPath)) {
        const todos = parseTodos(await fs.readFile(todoPath, "utf-8"));
        const done = todos.filter((t) => t.done);
        const pending = todos.filter((t) => !t.done);

        doc += `## 진행 현황 (${done.length}/${todos.length} 완료)\n`;
        if (done.length > 0) {
          doc += `- ✅ 완료: ${done.map((t) => `${t.id} ${t.title}`).join(", ")}\n`;
        }
        if (pending.length > 0) {
          doc += `- ⏳ 미완료: ${pending.map((t) => `${t.id} ${t.title}`).join(", ")}\n`;
        }
        doc += "\n";

        // 마지막 완료 항목 (summary.md) — Common > summary.md 읽기 범위에 따라 직전 상태의 요약이다.
        const summaryPath = await findSummaryMd(featDir);
        if (summaryPath) {
          const last = extractLastSummarySection(await fs.readFile(summaryPath, "utf-8"));
          if (last) {
            doc += `## 마지막 완료 항목 (summary.md)\n### ${last.title}\n${last.body}\n\n`;
          }
        }

        // 현재 진행 중인 todo: tasks/T-NN-plan.md 우선, 없으면 구버전 update.md 로 폴백.
        for (const todo of pending) {
          const planPath = await findPlanMd(featDir, todo.id);
          if (planPath) {
            const planContent = await fs.readFile(planPath, "utf-8");
            const changes = extractImplementationChanges(planContent);
            const targets = extractChangeTargets(planContent);
            if (changes || targets) {
              doc += `## 현재 작업 중 (${todo.id}: ${todo.title})\n`;
              if (targets) doc += `### 변경 대상\n${targets}\n\n`;
              if (changes) doc += `### 구현 중 변경\n${changes}\n\n`;
            }
            break;
          }
          const updatePath = await findUpdateMd(featDir, todo.id);
          if (updatePath) {
            const updateContent = await fs.readFile(updatePath, "utf-8");
            const listMatch = updateContent.match(/##\s*작업 목록\n([\s\S]*?)(?=\n##|$)/);
            if (listMatch) {
              doc += `## 현재 작업 중 (${todo.id}: ${todo.title})\n`;
              doc += listMatch[1].trim() + "\n\n";
            }
            break;
          }
        }

        // 다음 작업
        if (pending.length > 0) {
          const next = pending[0];
          doc += `## 다음 작업\n\`spec_work feature=${feature} todo=${next.id}\`\n\n`;
        }
      }

      return { content: [{ type: "text" as const, text: doc }] };
    }
  );

  server.tool(
    "spec_archive",
    "완료된 feature를 ai-spec/archive/ 로 이동하여 보관한다. 미완료 todo가 있으면 force=true 를 지정해야 한다.",
    {
      feature: z.string().describe("아카이브할 feature 폴더명"),
      force: z.boolean().optional().describe("미완료 todo가 있어도 강제 아카이브 (기본값: false)"),
    },
    async ({ feature, force = false }) => {
      const featDir = path.join(specProjectsPath(), feature);

      if (!(await fs.pathExists(featDir))) {
        return { content: [{ type: "text" as const, text: `❌ feature \`${feature}\` 폴더를 찾을 수 없습니다.` }] };
      }

      const todoPath = path.join(featDir, "todo.md");
      if (await fs.pathExists(todoPath)) {
        const todos = parseTodos(await fs.readFile(todoPath, "utf-8"));
        const pending = todos.filter((t) => !t.done);
        if (pending.length > 0 && !force) {
          return {
            content: [{
              type: "text" as const,
              text: `❌ 아카이브 불가: 미완료 todo 가 ${pending.length}개 있습니다.\n미완료: ${pending.map((t) => t.id).join(", ")}\n\n강제 아카이브가 필요하면 \`force=true\` 를 추가하세요.`,
            }],
          };
        }
      }

      const archiveDir = path.resolve(process.cwd(), SPEC_ROOT_DIR, "archive");
      const archiveDest = path.join(archiveDir, feature);

      await fs.ensureDir(archiveDir);

      if (await fs.pathExists(archiveDest)) {
        return {
          content: [{
            type: "text" as const,
            text: `❌ 아카이브 불가: \`${SPEC_ROOT_DIR}/archive/${feature}/\` 폴더가 이미 존재합니다.\n기존 아카이브를 삭제하거나 폴더명을 변경한 후 다시 시도하세요.`,
          }],
        };
      }

      await fs.move(featDir, archiveDest);

      return {
        content: [{
          type: "text" as const,
          text: `✅ \`${feature}\` 아카이브 완료\n\n이동: \`${SPEC_ROOT_DIR}/projects/${feature}/\` → \`${SPEC_ROOT_DIR}/archive/${feature}/\``,
        }],
      };
    }
  );

  server.tool(
    "spec_search",
    "ai-spec/_codebase/ 에 기록된 코드 위치·심볼·패턴을 반환한다. query 지정 시 해당 키워드가 포함된 섹션만 반환하고, 생략 시 index.md 본문과 나머지 위키 파일의 헤딩 목차(TOC)만 반환한다.",
    {
      query: z.string().optional().describe("검색 키워드 (심볼명, 파일 경로 등). 생략 시 index.md + 목차만 반환한다."),
    },
    async ({ query }) => {
      const codebaseDir = path.resolve(process.cwd(), SPEC_ROOT_DIR, "_codebase");

      if (!(await fs.pathExists(codebaseDir))) {
        return { content: [{ type: "text" as const, text: `❌ \`${SPEC_ROOT_DIR}/_codebase/\` 폴더를 찾을 수 없습니다. 먼저 \`spec_init\` 으로 코드베이스 위키를 생성하세요.` }] };
      }

      const files = await collectCodebaseFiles(codebaseDir);
      if (files.length === 0) {
        return { content: [{ type: "text" as const, text: `❌ \`${SPEC_ROOT_DIR}/_codebase/\` 에 위키 파일이 없습니다.` }] };
      }

      if (!query) {
        // 토큰 절약: 전체 덤프 대신 index.md 본문 + 나머지 파일의 헤딩 목차(TOC)만 반환한다.
        // 상세 본문은 query 를 지정해 조회한다.
        const indexPath = path.join(codebaseDir, "index.md");
        let out = "";
        for (const f of files) {
          const rel = path.relative(process.cwd(), f);
          if (f === indexPath) {
            out += `\n\n===== ${rel} =====\n` + (await fs.readFile(f, "utf-8")).trimEnd();
          } else {
            const headings = splitSections(await fs.readFile(f, "utf-8"))
              .map((s) => s.heading.trim())
              .filter((h) => h);
            out += `\n\n===== ${rel} (목차) =====\n` + (headings.length ? headings.join("\n") : "(헤딩 없음)");
          }
        }
        out += `\n\n> 상세 내용은 \`spec_search query=<키워드>\` 로 조회하세요. (예: 심볼명, 파일 경로, 모듈명)`;
        return { content: [{ type: "text" as const, text: out.trim() }] };
      }

      const needle = query.toLowerCase();
      let out = "";
      for (const f of files) {
        const content = await fs.readFile(f, "utf-8");
        const matched = splitSections(content).filter(
          (s) => `${s.heading}\n${s.body}`.toLowerCase().includes(needle)
        );
        if (matched.length === 0) continue;
        const rel = path.relative(process.cwd(), f);
        out += `\n\n===== ${rel} =====\n`;
        for (const s of matched) {
          out += (s.heading ? `${s.heading}\n` : "") + `${s.body.trimEnd()}\n`;
        }
      }

      if (!out.trim()) {
        return { content: [{ type: "text" as const, text: `🔍 \`${query}\` 와 일치하는 내용을 \`${SPEC_ROOT_DIR}/_codebase/\` 에서 찾지 못했습니다.` }] };
      }

      return { content: [{ type: "text" as const, text: `🔍 \`${query}\` 검색 결과\n${out.trimEnd()}` }] };
    }
  );

  return server;
}

export async function startServer(): Promise<void> {
  const transport = new StdioServerTransport();
  await createServer().connect(transport);
}

// 직접 실행(node mcp-server/index.js)일 때만 서버를 시작한다.
// import(테스트, cli.js)로 로드될 때는 부수효과가 없도록 한다.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startServer();
}
