import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import fs from "fs-extra";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { createServer } from "../mcp-server/index.js";

describe("MCP 서버 로드 확인", () => {
  let client: Client;

  beforeAll(async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverTransport);
    client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  it("10개 도구가 등록되어 있다", async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(10);
    const names = tools.map((t) => t.name);
    expect(names).toContain("spec_init");
    expect(names).toContain("spec_todo");
    expect(names).toContain("spec_work");
    expect(names).toContain("get_rules");
    expect(names).toContain("spec_status");
    expect(names).toContain("spec_handoff");
    expect(names).toContain("spec_archive");
    expect(names).toContain("spec_search");
    expect(names).toContain("spec_codebase_map");
    expect(names).toContain("spec_baseline");
  });

  // ── 기존 도구 ──────────────────────────────────────────────────────────────

  it("spec_init 도구가 SKILL.md 내용을 반환한다", async () => {
    const result = await client.callTool({ name: "spec_init", arguments: {} });
    const text = (result.content[0] as { text: string }).text;
    expect(text.length).toBeGreaterThan(0);
  });

  it("spec_todo 도구가 SKILL.md 내용을 반환한다", async () => {
    const result = await client.callTool({ name: "spec_todo", arguments: {} });
    const text = (result.content[0] as { text: string }).text;
    expect(text.length).toBeGreaterThan(0);
  });

  it("spec_work 인자 없이 호출하면 SKILL.md 내용을 반환한다", async () => {
    const result = await client.callTool({ name: "spec_work", arguments: {} });
    const text = (result.content[0] as { text: string }).text;
    expect(text.length).toBeGreaterThan(0);
  });

  it("get_rules가 spec-development-rules.md 내용을 반환한다", async () => {
    const result = await client.callTool({ name: "get_rules", arguments: {} });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("Spec-Driven Development");
  });

  it("get_rules — name=codebase-wiki-authoring 지정 시 해당 문서를 반환한다", async () => {
    const result = await client.callTool({ name: "get_rules", arguments: { name: "codebase-wiki-authoring" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("판단 문서와 생성 문서");
  });

  it("get_rules — name=codebase-wiki 지정 시 해당 문서를 반환한다", async () => {
    const result = await client.callTool({ name: "get_rules", arguments: { name: "codebase-wiki" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("변경 근거 역추적");
  });

  // ── 신규 도구 ──────────────────────────────────────────────────────────────

  it("spec_status — projects 폴더가 없으면 오류 메시지를 반환한다", async () => {
    const result = await client.callTool({ name: "spec_status", arguments: {} });
    const text = (result.content[0] as { text: string }).text;
    // 테스트 환경에는 ai-spec/projects/ 가 없으므로 오류 메시지 반환
    expect(text.length).toBeGreaterThan(0);
  });

  it("spec_handoff — 존재하지 않는 feature 는 오류 메시지를 반환한다", async () => {
    const result = await client.callTool({ name: "spec_handoff", arguments: { feature: "__nonexistent__" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("찾을 수 없습니다");
  });

  it("spec_archive — 존재하지 않는 feature 는 오류 메시지를 반환한다", async () => {
    const result = await client.callTool({ name: "spec_archive", arguments: { feature: "__nonexistent__" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("찾을 수 없습니다");
  });

  it("spec_work — feature+todo 제공 시 plan.md 없으면 SKILL.md 내용을 반환한다", async () => {
    const result = await client.callTool({
      name: "spec_work",
      arguments: { feature: "__nonexistent__", todo: "T-01" },
    });
    const text = (result.content[0] as { text: string }).text;
    expect(text.length).toBeGreaterThan(0);
  });

  // ── spec_search ──────────────────────────────────────────────────────────────

  it("spec_search — query 없이 호출하면 index.md 본문과 목차를 반환한다", async () => {
    const result = await client.callTool({ name: "spec_search", arguments: {} });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("코드베이스");
    expect(text).toContain("목차");
  });

  it("spec_search — query 매칭 시 해당 섹션을 반환한다", async () => {
    const result = await client.callTool({
      name: "spec_search",
      arguments: { query: "프로젝트" },
    });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("프로젝트");
  });

  it("spec_search — 매칭이 없으면 안내 메시지를 반환한다", async () => {
    const result = await client.callTool({
      name: "spec_search",
      arguments: { query: "ZZ_NO_MATCH_ZZ" },
    });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("찾지 못했습니다");
  });
});

// spec_work 승인 게이트 — 임시 워크스페이스에서 plan.md 상태별 동작을 검증한다.
describe("spec_work 승인 게이트", () => {
  let client: Client;
  let tmpDir: string;
  let cwd: string;

  async function writeFeature(feature: string, todoBody: string, planStatus: string | null) {
    const featDir = path.join(tmpDir, "ai-spec", "projects", feature);
    await fs.ensureDir(featDir);
    await fs.writeFile(path.join(featDir, "requirement.md"), "# req\n## 기능 목표\n목표\n");
    await fs.writeFile(path.join(featDir, "todo.md"), todoBody);
    const taskDir = path.join(featDir, "T-01-demo");
    await fs.ensureDir(taskDir);
    const plan =
      planStatus === null
        ? "# [T-01] demo\n## 설계 목표\n목표\n"
        : `# [T-01] demo\n## 설계 목표\n목표\n\n## Approval Status\n${planStatus}\n\n## User Feedback\n(없음)\n`;
    await fs.writeFile(path.join(taskDir, "plan.md"), plan);
  }

  beforeAll(async () => {
    cwd = process.cwd();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "spec-gate-"));
    process.chdir(tmpDir);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverTransport);
    client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    process.chdir(cwd);
    await fs.remove(tmpDir);
  });

  const todoTodo = "## [T-01] demo\n- 상태: [ ] TODO\n- 작업내용: x\n";

  it("[대기] 상태면 구현을 차단한다", async () => {
    await writeFeature("waiting", todoTodo, "[대기]");
    const result = await client.callTool({ name: "spec_work", arguments: { feature: "waiting", todo: "T-01" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("구현 차단");
  });

  it("[승인] 상태면 구현 절차(SKILL)를 제공한다", async () => {
    await writeFeature("approved", todoTodo, "[승인]");
    const result = await client.callTool({ name: "spec_work", arguments: { feature: "approved", todo: "T-01" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("승인 확인");
    expect(text).not.toContain("구현 차단");
  });

  it("Approval Status 라인이 없으면 안전하게 차단한다 (unknown)", async () => {
    await writeFeature("garbled", todoTodo, null);
    const result = await client.callTool({ name: "spec_work", arguments: { feature: "garbled", todo: "T-01" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("구현 차단");
  });

  it("[승인] 에 주석이 붙어도 승인으로 인식한다", async () => {
    await writeFeature("annotated", todoTodo, "[승인] (2026-06-26 검토 완료)");
    const result = await client.callTool({ name: "spec_work", arguments: { feature: "annotated", todo: "T-01" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("승인 확인");
  });

  it("todo 인자 없이 호출해도 활성 항목의 [대기] plan 을 차단한다", async () => {
    await writeFeature("noarg", todoTodo, "[대기]");
    const result = await client.callTool({ name: "spec_work", arguments: { feature: "noarg" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("구현 차단");
  });

  it("skill_loaded=true 면 승인 경로에서 스킬 본문을 생략한다", async () => {
    await writeFeature("loaded", todoTodo, "[승인]");
    const full = await client.callTool({ name: "spec_work", arguments: { feature: "loaded", todo: "T-01" } });
    const slim = await client.callTool({ name: "spec_work", arguments: { feature: "loaded", todo: "T-01", skill_loaded: true } });
    const fullText = (full.content[0] as { text: string }).text;
    const slimText = (slim.content[0] as { text: string }).text;
    expect(slimText).toContain("승인 확인");
    expect(slimText).toContain("본문을 생략");
    expect(slimText.length).toBeLessThan(fullText.length);
  });
});

// spec_codebase_map — 위키 없음 가드와 실제 산출물 생성을 검증한다.
describe("spec_codebase_map", () => {
  let client: Client;
  let tmpDir: string;
  let cwd: string;

  beforeAll(async () => {
    cwd = process.cwd();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "spec-map-"));
    process.chdir(tmpDir);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverTransport);
    client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    process.chdir(cwd);
    await fs.remove(tmpDir);
  });

  it("index.md 가 없으면 위키를 새로 만들지 않고 안내만 반환한다", async () => {
    const result = await client.callTool({ name: "spec_codebase_map", arguments: {} });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("코드베이스 위키가 없습니다");
    expect(await fs.pathExists(path.join(tmpDir, "ai-spec", "_codebase", "generated"))).toBe(false);
  });

  it("모듈 맵이 있으면 generated/ 를 실제로 생성한다", async () => {
    const codebaseDir = path.join(tmpDir, "ai-spec", "_codebase");
    await fs.ensureDir(codebaseDir);
    await fs.writeFile(
      path.join(codebaseDir, "index.md"),
      [
        "# 코드베이스 인덱스",
        "",
        "## 모듈 맵",
        "| 경로 패턴 | 모듈 | 설명 |",
        "|-----------|------|------|",
        "| `src/order/**` | order | 주문 처리 |",
        "",
      ].join("\n"),
    );
    await fs.ensureDir(path.join(tmpDir, "src", "order"));
    await fs.writeFile(
      path.join(tmpDir, "src", "order", "order.service.ts"),
      "export class OrderService {\n  getList() { return []; }\n}\n",
    );

    const result = await client.callTool({ name: "spec_codebase_map", arguments: {} });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("산출물: 갱신");

    const generatedDir = path.join(codebaseDir, "generated");
    expect(await fs.pathExists(path.join(generatedDir, "summary.md"))).toBe(true);
    expect(await fs.pathExists(path.join(generatedDir, "dependencies.md"))).toBe(true);
    expect(await fs.pathExists(path.join(generatedDir, "tree.md"))).toBe(true);
    const moduleDoc = await fs.readFile(path.join(generatedDir, "modules", "order.md"), "utf-8");
    expect(moduleDoc).toContain("OrderService");
  });

  it("module 지정 시 진단 모드로 동작하고 파일을 다시 쓰지 않는다", async () => {
    const result = await client.callTool({ name: "spec_codebase_map", arguments: { module: "order" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("진단 모드");
    expect(text).toContain("OrderService");
  });

  it("survey 는 index.md 없이도 디렉터리별 소스 수를 낸다 (파일 미기록)", async () => {
    const result = await client.callTool({ name: "spec_codebase_map", arguments: { survey: true, noGit: true } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("정찰 모드");
    expect(text).toContain("디렉터리별 소스 파일 수");
  });

  it("where 는 심볼의 정의 줄 범위를 낸다 (파일 미기록)", async () => {
    const result = await client.callTool({ name: "spec_codebase_map", arguments: { where: ["OrderService"], noGit: true } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("조회 모드");
    expect(text).toContain("src/order/order.service.ts");
  });

  it("모드 옵션을 함께 주면 거부한다", async () => {
    const result = await client.callTool({ name: "spec_codebase_map", arguments: { survey: true, where: ["x"] } });
    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain("모드 옵션은 하나만");
  });

  it("spec_search 가 generated/modules/ 에서 심볼을 찾는다", async () => {
    const result = await client.callTool({ name: "spec_search", arguments: { query: "OrderService" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("generated/modules/order.md");
    expect(text).toContain("OrderService");
  });
});

// spec_handoff — 신규 경로(tasks/T-NN-plan.md · summary.md)와 구버전 update.md 폴백을 검증한다.
describe("spec_handoff — 경로 우선순위", () => {
  let client: Client;
  let tmpDir: string;
  let cwd: string;

  beforeAll(async () => {
    cwd = process.cwd();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "spec-handoff-"));
    process.chdir(tmpDir);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverTransport);
    client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    process.chdir(cwd);
    await fs.remove(tmpDir);
  });

  it("신규 경로: tasks/T-NN-plan.md 의 변경 대상·구현 중 변경과 summary.md 의 마지막 완료 섹션을 반영한다", async () => {
    const featDir = path.join(tmpDir, "ai-spec", "projects", "newstyle");
    await fs.ensureDir(path.join(featDir, "tasks"));
    await fs.writeFile(path.join(featDir, "requirement.md"), "# req\n## 기능 목표\n목표\n");
    await fs.writeFile(
      path.join(featDir, "todo.md"),
      "## [T-01] 첫 항목\n- 상태: [x] 완료\n- 작업내용: x\n\n## [T-02] 둘째 항목\n- 상태: [ ] IN PROGRESS\n- 작업내용: y\n",
    );
    await fs.writeFile(
      path.join(featDir, "summary.md"),
      "# 요약\n\n## 항목별 이력\n\n### [T-01] 첫 항목\n- 완료: 2026-01-01\n- 검증: `npm test` 통과\n",
    );
    await fs.writeFile(
      path.join(featDir, "tasks", "T-02-plan.md"),
      [
        "# [T-02] 둘째 항목",
        "",
        "### 변경 대상",
        "| 파일 | 변경 유형 | 작업 내용 |",
        "|------|-----------|-----------|",
        "| `src/x.ts` | 수정 | x 처리 |",
        "",
        "## 구현 중 변경",
        "- [실패] 시도: A / 결과: 실패 / 변경: B / 근거: 이유",
      ].join("\n"),
    );

    const result = await client.callTool({ name: "spec_handoff", arguments: { feature: "newstyle" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("마지막 완료 항목");
    expect(text).toContain("[T-01] 첫 항목");
    expect(text).toContain("현재 작업 중 (T-02: 둘째 항목)");
    expect(text).toContain("src/x.ts");
    expect(text).toContain("[실패]");
  });

  it("구버전 경로: tasks/T-NN-plan.md 가 없으면 <T-NN>-요약/update.md 로 폴백한다", async () => {
    const featDir = path.join(tmpDir, "ai-spec", "projects", "legacy");
    const legacyDir = path.join(featDir, "T-01-demo");
    await fs.ensureDir(legacyDir);
    await fs.writeFile(path.join(featDir, "requirement.md"), "# req\n## 기능 목표\n목표\n");
    await fs.writeFile(path.join(featDir, "todo.md"), "## [T-01] 항목\n- 상태: [ ] IN PROGRESS\n- 작업내용: x\n");
    await fs.writeFile(path.join(legacyDir, "update.md"), "## 작업 목록\n\n- [x] A\n- [ ] B\n");

    const result = await client.callTool({ name: "spec_handoff", arguments: { feature: "legacy" } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("현재 작업 중 (T-01: 항목)");
    expect(text).toContain("- [x] A");
    expect(text).toContain("- [ ] B");
  });
});

// get_rules·스킬의 section 인자 — 에이전트가 필요한 절만 읽는 경로다.
describe("section 인자", () => {
  let client: Client;

  beforeAll(async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverTransport);
    client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  const text = async (name: string, args: Record<string, unknown>) =>
    ((await client.callTool({ name, arguments: args })).content[0] as { text: string }).text;

  it("get_rules 는 name 으로 절차서와 템플릿도 반환한다", async () => {
    expect(await text("get_rules", { name: "spec-implementation-rules" })).toContain("R6");
    expect(await text("get_rules", { name: "plan-template" })).toContain("Approval Baseline");
    expect(await text("get_rules", { name: "change-rationale" })).toContain("변경 근거 역추적");
  });

  it("section 은 그 절과 하위 절만 반환한다", async () => {
    const out = await text("get_rules", { section: "포맷 계약 > 식별자 계약" });
    expect(out).toContain("## 식별자 계약");
    expect(out).not.toContain("## todo.md 항목 계약");
  });

  it("코드 펜스 안의 # 은 헤딩으로 보지 않는다", async () => {
    // plan-template 의 `## Approval Baseline` 은 예시 코드 블록 안에만 있다.
    const out = await text("get_rules", { name: "plan-template", section: "Approval Baseline" });
    expect(out).toContain("절을 찾지 못했습니다");
  });

  it("스킬 도구도 section 으로 한 절만 반환한다", async () => {
    const out = await text("spec_work", { section: "Step 6A — 교차 검토 (필수)" });
    expect(out).toContain("### Step 6A");
    expect(out).not.toContain("### Step 7");
  });

  it("없는 절이면 안내 문구를 반환한다", async () => {
    expect(await text("get_rules", { section: "없는 절" })).toContain("절을 찾지 못했습니다");
  });
});

// spec_baseline — 교차 검토 기준점을 임시 git 저장소에서 만들고 diff·drop 한다.
describe("spec_baseline", () => {
  let client: Client;
  let tmpDir: string;
  let cwd: string;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: tmpDir, stdio: "pipe" });

  beforeAll(async () => {
    cwd = process.cwd();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "spec-baseline-"));
    git("init", "-q");
    git("config", "user.email", "t@t");
    git("config", "user.name", "t");
    await fs.writeFile(path.join(tmpDir, "a.ts"), "export const a = 1;\n");
    git("add", ".");
    git("commit", "-qm", "init");
    process.chdir(tmpDir);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverTransport);
    client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    process.chdir(cwd);
    await fs.remove(tmpDir);
  });

  const call = async (args: Record<string, unknown>) => {
    const r = await client.callTool({ name: "spec_baseline", arguments: args });
    return { text: (r.content[0] as { text: string }).text, isError: r.isError === true };
  };

  it("기준점 이후의 변경을 untracked 파일까지 잡고 spec 폴더는 뺀다", async () => {
    const created = await call({ action: "create", feature: "f", label: "T-01/base" });
    expect(created.isError).toBe(false);
    const commit = created.text.trim();
    expect(commit).toMatch(/^[0-9a-f]{12}$/);

    await fs.writeFile(path.join(tmpDir, "a.ts"), "export const a = 2;\n");
    await fs.writeFile(path.join(tmpDir, "b.ts"), "export const b = 1;\n");
    await fs.ensureDir(path.join(tmpDir, "ai-spec"));
    await fs.writeFile(path.join(tmpDir, "ai-spec", "x.md"), "spec\n");

    const diff = await call({ action: "diff", commit, nameOnly: true });
    expect(diff.text.split("\n").filter(Boolean).sort()).toEqual(["a.ts", "b.ts"]);
  });

  it("같은 기준점을 다시 만들면 exit 3 으로 거부한다", async () => {
    const again = await call({ action: "create", feature: "f", label: "T-01/base" });
    expect(again.isError).toBe(true);
    expect(again.text).toContain("exit 3");
  });

  it("비밀 파일로 보이는 새 파일이 있으면 exit 4 로 멈춘다", async () => {
    await fs.writeFile(path.join(tmpDir, ".env"), "SECRET=1\n");
    const blocked = await call({ action: "create", feature: "f", label: "T-02/base" });
    expect(blocked.isError).toBe(true);
    expect(blocked.text).toContain("exit 4");
    await fs.remove(path.join(tmpDir, ".env"));
  });

  it("drop 은 feature 아래 기준점을 지운다", async () => {
    const dropped = await call({ action: "drop", feature: "f" });
    expect(dropped.text).toContain("삭제 1개");
  });
});
