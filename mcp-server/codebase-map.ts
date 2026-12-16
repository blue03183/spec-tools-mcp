// @ts-nocheck
/**
 * codebase-map.ts  (voyager-agent-playbook 의 scripts/codebase-map.mjs 이식)
 *
 * `ai-spec/_codebase/index.md` 의 "모듈 맵" 표를 입력으로 받아, 코드에서 기계적으로
 * 다시 만들 수 있는 인덱스를 `ai-spec/_codebase/generated/` 에 생성한다.
 *
 *   generated/summary.md            스캔 대상·제외·추출 커버리지·미분류 파일
 *   generated/dependencies.md       모듈 의존 관계 (SSOT)
 *   generated/tree.md               디렉토리 구조
 *   generated/modules/<모듈>.md      모듈별 파일·심볼·외부 의존성
 *
 * LLM 을 쓰지 않는다. 글롭 + 정규식이라 토큰 비용이 0 이고, 읽기 직전에 매번 돌리는 것을
 * 전제로 설계됐다. 그래서 신선도 판정(git hash 비교 등)이 필요하지 않다.
 *
 * 담당 범위.
 *   - 이 모듈이 만드는 것: 파일 목록, 심볼(export) 목록, 모듈 의존 관계, 외부 의존성, 디렉토리 구조
 *   - 이 모듈이 만들지 않는 것: 모듈 맵, 모듈 패턴, 주요 실행 흐름, conventions, gotchas
 *     전부 코드에서 도출되지 않는 판단이므로 사람·에이전트가 `_codebase/` 루트에서 관리한다.
 *
 * 산출물은 결정적이며, 내용이 같으면 파일을 다시 쓰지 않는다.
 * 매번 재작성하면 워크스페이스 파일이 계속 바뀌어 어시스턴트의 프롬프트 캐시가 무효화된다.
 *
 * 사용법 — `spec_codebase_map` MCP 도구를 통해서만 호출된다. `runCodebaseMap(opts)` 를 직접
 * import 해서 쓸 수도 있다.
 *   runCodebaseMap({})                        // 프로젝트 전체
 *   runCodebaseMap({ survey: true })          // 모듈 맵 확정 전 정찰 (index.md 불필요, depth 로 깊이 조절)
 *   runCodebaseMap({ where: ['a', 'POST /x'] }) // 정의 줄 범위·참조·판단 문서 조회 (파일 안 씀)
 *   runCodebaseMap({ module: 'orders' })      // 특정 모듈만 (진단 전용, 파일을 쓰지 않음)
 *   runCodebaseMap({ unmapped: true })        // 미분류 파일 전체 목록(절단 없음)
 *   runCodebaseMap({ root: '/path' })         // 프로젝트 루트 지정(테스트용)
 *   runCodebaseMap({ json: true })            // 요약을 JSON 으로 반환
 *   runCodebaseMap({ dryRun: true })          // 파일을 쓰지 않고 결과만 보고
 *   runCodebaseMap({ noGit: true })           // git 대신 직접 순회
 *
 * 배제는 세 겹이며, 프로젝트별 예외는 `ai-spec/_codebase/.mapignore` 에 적는다.
 * (`.gitignore` 문법 · 경로는 프로젝트 루트 기준 · 더 빼기만 한다)
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const TAG = "[codebase-map]";

// ── 옵션 (호출마다 갱신되는 모듈 스코프 컨텍스트) ────────────────────────────
const SPEC_ROOT_DIR: string = process.env.SPEC_ROOT_DIR ?? "ai-spec";

export interface CodebaseMapOptions {
  root?: string;
  module?: string;
  unmapped?: boolean;
  json?: boolean;
  dryRun?: boolean;
  noGit?: boolean;
  survey?: boolean;
  depth?: number;
  where?: string[];
}

let OPT: {
  root: string;
  onlyModule?: string;
  unmappedOnly: boolean;
  json: boolean;
  dryRun: boolean;
  useGit: boolean;
  survey: boolean;
  surveyDepth?: string;
  where: string[] | null;
};
let PROJECT_ROOT: string;
let WIKI_DIR: string;
let INDEX_MD: string;
let OUT_DIR: string;
let MAPIGNORE: string;

// 호출 한 번의 로그·본문을 모아 최종 텍스트로 반환한다. console.log/process.exit 대신 쓴다.
let OUTBUF: string[] = [];
const log = (m: string) => OUTBUF.push(`${TAG} ${m}`);
const echo = (m: string) => OUTBUF.push(m);

// ── 스캔 대상 정의 ───────────────────────────────────────────────────────
//
// 배제는 세 겹이다. 하나만으로는 프로젝트마다 뚫린다.
//   1) .gitignore 존중  — 1순위. 각 프로젝트가 이미 관리하는 정보라 차이를 자동 흡수한다.
//   2) 고정 목록        — gitignore 에 없어도 항상 제외할 것.
//   3) 생성물 휴리스틱  — gitignore 에 없는데 커밋된 번들 대비.

// 이름만으로 확실히 판단되는 것만 넣는다.
// `lib`·`public`·`static` 은 프로젝트마다 의미가 갈려(실제 소스일 수 있다) 넣지 않는다.
// 그런 디렉터리는 모듈 맵에 없으면 "미분류" 로 보고해 사람이 한 번 판정하게 한다.
const HARD_EXCLUDE_DIRS = new Set([
  "node_modules", ".git", ".agent-sync",
  "dist", "build", "out", "coverage",
  ".next", ".nuxt", ".output", ".wxt", ".turbo", ".svelte-kit", ".expo",
  ".cache", "vendor", "bower_components", "jspm_packages",
  "__pycache__", "venv", ".venv",
]);

const SOURCE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue"]);

// `*.min.js` 는 배포용 번들이다. 크기가 작아도 소스로 다루지 않는다.
const isMinified = (p: string) => /\.min\.[cm]?js$/.test(p);

// 테스트 파일. `.spec`·`.test` 관례와 `__tests__` 디렉터리를 따른다.
//
// 심볼 인덱스에서 분리한다. 세 가지 이유가 있다.
//   1) 테스트는 대개 아무것도 export 하지 않아 커버리지 분모만 키운다(= 낮은 커버리지로 오판된다)
//   2) 테스트가 모듈 경계를 넘어 import 하면 운영 코드에 없는 가짜 의존 엣지가 생긴다
//   3) 위치가 네이밍 관례로 정해져 있어 색인이 필요 없다
// 대신 모듈별 개수는 보고한다. 테스트 유무는 알아야 하는 정보다.
// **지원 확장자 전체에 같은 규칙을 적용한다.** `.vue` 를 빼면 `Foo.spec.vue` 가 운영 코드로
// 집계돼 가짜 의존 엣지와 낮은 커버리지를 만든다.
const isTestFile = (p: string) => /(?:\.|-)(?:spec|test)\.(?:[cm]?[jt]sx?|vue)$/.test(p)
  || p.split("/").includes("__tests__")
  || p.split("/").includes("__mocks__");

// 타입 선언 파일은 구현이 아니다. 심볼로 잡으면 구현 파일과 중복된다.
const isDeclarationFile = (p: string) => p.endsWith(".d.ts") || p.endsWith(".d.mts") || p.endsWith(".d.cts");

// 512KB 를 넘는 소스 파일은 사실상 번들이다.
const MAX_FILE_BYTES = 512 * 1024;

// 중괄호 확장 상한. 조합 폭발로 패턴 수천 개가 생기는 것을 막는다.
const MAX_BRACE_EXPANSION = 64;
const MAX_BRACE_DEPTH = 8;

// 심볼 추출 커버리지 기준. 이 값 미만이면 그 모듈은 직접 탐색으로 보완해야 한다.
const COVERAGE_THRESHOLD = 80;
// 이 수 미만이면 비율이 튀므로 표본이 작다는 사실을 함께 알린다.
const SMALL_SAMPLE = 5;

// ── 정찰(--survey) 기준 ─────────────────────────────────────────────────
//
// 롤업 깊이 기본값. 모듈 경계는 대개 1~3 깊이에서 갈리고, 더 깊이 펼치면 잎 디렉터리
// 수백 줄이 쏟아져 정찰이 원래 줄이려던 컨텍스트를 다시 늘린다.
const SURVEY_DEPTH = 3;
// 텍스트 모드에서 후보 표를 자르는 상한. 전체는 `--json` 으로 본다.
const SURVEY_CANDIDATE_LIMIT = 40;

// 경로에 섞여 들어오는 보이지 않는 문자(제로폭 공백·BOM·워드 조이너·NBSP).
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00A0]/g;

// ── 유틸 ────────────────────────────────────────────────────────────────
const toPosix = (p: string) => p.split(path.sep).join("/");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 코드포인트 기반 고정 비교자. **`localeCompare` 를 쓰지 않는다.**
// 그쪽은 실행 환경의 locale 에 따라 순서가 달라져 산출물이 비결정적이 된다.
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** 파일 경로가 속한 디렉터리. 루트 직속 파일은 `(루트)` 로 묶는다. */
const dirOf = (f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '(루트)');

/**
 * 글롭의 구체성 점수. 첫 와일드카드 앞의 리터럴 길이다.
 *
 * 파일이 여러 패턴에 걸릴 때 **더 구체적인 패턴이 이겨야** 한다.
 * 실제 위키는 `src/modules/ai/` 를 `src/modules/ai/nodes/` 보다 위에 적는다(부모 먼저).
 * 표 순서대로 먼저 걸린 것을 쓰면 하위 모듈이 부모에게 전부 흡수된다.
 */
function globSpecificity(glob: string) {
  const segs = glob.split("/");
  let literalSegs = 0;   // 와일드카드가 전혀 없는 경로 세그먼트 수
  let literalChars = 0;  // 전체 리터럴 문자 수
  let single = 0;        // `*`·`?` 개수 (`**` 보다 구체적)
  let deep = 0;          // `**` 개수 (가장 느슨하다)

  for (const s of segs) {
    if (!/[*?]/.test(s)) { literalSegs++; literalChars += s.length; continue; }
    if (s === "**") { deep++; continue; }
    literalChars += s.replace(/[*?]/g, "").length;
    single += (s.match(/[*?]/g) ?? []).length;
  }
  return { literalSegs, literalChars, single, deep };
}

/**
 * 구체성 비교자. 큰 쪽이 먼저 온다(내림차순 정렬용).
 *
 * **첫 와일드카드 위치만 쓰면 안 된다.** `src/**` 와 `src/*​/feature/**` 는 첫 와일드카드가
 * 같은 자리(4)라 점수가 같아지고, 표에서 먼저 나온 부모 패턴이 이겨 하위 모듈이 흡수된다.
 *
 * 지원하는 우선순위는 아래 네 단계뿐이다. 실제 glob 포함 관계를 계산하지는 않는다.
 */
function compareSpecificity(a: any, b: any) {
  return b.spec.literalSegs - a.spec.literalSegs      // 1. 리터럴 세그먼트가 많은 쪽
    || b.spec.literalChars - a.spec.literalChars      // 2. 리터럴 문자가 많은 쪽
    || b.spec.single - a.spec.single                  // 3. `*` 를 많이 쓴 쪽 (`**` 보다 좁다)
    || a.spec.deep - b.spec.deep                      // 4. `**` 가 적은 쪽
    || a.rank - b.rank;                               // 5. 모두 같으면 표에 먼저 나온 행
}

/**
 * 중괄호 밖의 구분자로만 문자열을 나눈다.
 *
 * 모듈 맵 한 셀에 여러 패턴을 쉼표로 적는데, 패턴 안에도 `{a,b}` 형태의 쉼표가 있다.
 * 단순 `split(',')` 을 쓰면 중괄호 그룹이 쪼개져 아무것도 매칭하지 않는다.
 */
function splitTopLevel(text: string, sep: string) {
  const out: string[] = [];
  let buf = "";
  let depth = 0;
  for (const ch of text) {
    if (ch === "{") depth++;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    if (ch === sep && depth === 0) { out.push(buf); buf = ""; continue; }
    buf += ch;
  }
  out.push(buf);
  return out;
}

// 중괄호 확장이 상한·깊이를 넘었을 때 던진다. 정상 배열과 섞이지 않게 별도 타입으로 둔다.
class BraceLimitError extends Error {}

/**
 * 중괄호 확장. `a/{x,y}/b` → `a/x/b`, `a/y/b`. 중첩도 처리한다.
 * 짝이 맞지 않으면 원문을 그대로 돌려준다(패턴을 조용히 망가뜨리지 않는다).
 * 상한·깊이 초과 시 `BraceLimitError` 를 던진다. 호출자가 그 패턴을 건너뛰고 경고한다.
 */
function expandBraces(pattern: string, depthLeft = MAX_BRACE_DEPTH, acc = { n: 0 }): string[] {
  const open = pattern.indexOf("{");
  if (open === -1) {
    // 확장 결과를 **만드는 중에** 개수를 센다. 전부 만든 뒤 검사하면 조합 폭발을 막지 못한다.
    if (++acc.n > MAX_BRACE_EXPANSION) throw new BraceLimitError("조합 수 초과");
    return [pattern];
  }
  if (depthLeft <= 0) throw new BraceLimitError("중괄호 중첩 깊이 초과");

  let depth = 0;
  let close = -1;
  for (let i = open; i < pattern.length; i++) {
    if (pattern[i] === "{") depth++;
    else if (pattern[i] === "}") { depth--; if (depth === 0) { close = i; break; } }
  }
  if (close === -1) {
    if (++acc.n > MAX_BRACE_EXPANSION) throw new BraceLimitError("조합 수 초과");
    return [pattern]; // 짝이 안 맞으면 원문 그대로
  }

  const head = pattern.slice(0, open);
  const tail = pattern.slice(close + 1);
  const parts = splitTopLevel(pattern.slice(open + 1, close), ",").map((p) => p.trim());
  const out: string[] = [];
  for (const p of parts) out.push(...expandBraces(`${head}${p}${tail}`, depthLeft - 1, acc));
  return out;
}

/**
 * 글롭 패턴을 정규식으로 바꾼다. `**`, `*`, `?` 를 지원한다.
 * 중괄호는 `expandBraces` 가 미리 펼쳐 두므로 여기서는 다루지 않는다.
 */
function globToRegExp(glob: string): RegExp {
  const g = glob.replace(/^\.\//, "").replace(/\/+$/, "/**");
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") {
      if (g[i + 1] === "*") {
        // `**/` 는 0개 이상의 디렉터리, `**` 는 나머지 전부
        if (g[i + 2] === "/") { re += "(?:.*/)?"; i += 2; } else { re += ".*"; i += 1; }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += escapeRe(c);
    }
  }
  return new RegExp(`^${re}$`);
}

/** 경로 구성요소 중 하나라도 고정 배제 목록에 걸리면 제외한다. */
function isHardExcluded(relPosix: string) {
  return relPosix.split("/").some((seg) => HARD_EXCLUDE_DIRS.has(seg));
}

// ── 프로젝트별 배제 (.mapignore) ─────────────────────────────────────────
//
// `ai-spec/_codebase/.mapignore` 에 프로젝트가 자기 판단을 적는다.
// `.gitignore` 에는 넣을 수 없는(= 커밋해야 하는) 파일을 인덱스에서만 빼는 자리다.
// 예: 서드파티 클라이언트 스크립트, 배포용으로 커밋한 정적 자산.
//
// 문법은 **`.gitignore` 와 유사한 제한 문법**이다. 같지 않다. `globToRegExp` 가 처리하는 것은
// `*`·`**`·`?` 뿐이고, 나머지 특수 문법은 리터럴 문자로 escape 된다.
//
//   지원:   `*`  `**`  `?`  `/` 접두 고정  `/` 접미 디렉터리 한정  `!` 부정  전체줄 `#` 주석
//   미지원: 문자 클래스 `[a-z]`  backslash escape `\#`·`\!`  중괄호 `{a,b}`  줄 끝 주석
//
// 미지원 문법은 **매칭 실패로 조용히 무효가 되는** 종류의 오류라서 파싱 단계에서 경고한다.
// (모듈 맵 패턴은 `expandBraces` 를 거치므로 `{a,b}` 가 동작한다. 이 파일은 거치지 않는다.)
//
// **경로는 프로젝트 루트 기준**이다(.mapignore 위치가 아니다).
// `git ls-files` 가 이미 `.gitignore` 를 적용한 뒤에 걸리므로 **더 빼기만 한다.**
// `!` 부정은 이 파일 안에서 앞선 규칙이 뺀 것을 되살릴 뿐, `.gitignore` 가 뺀 것은 되살리지 못한다.
//
// 한 가지 의도된 차이: 실제 `.gitignore` 는 부모 디렉터리가 배제되면 그 하위를 `!` 로 되살릴 수
// 없다. 여기서는 조상 후보를 전부 검사하고 마지막 매칭이 이기므로 `src/libs/` 를 뺀 뒤
// `!src/libs/mine/` 로 되살릴 수 있다. vendored 디렉터리 안에 자체 코드가 섞인 경우가 흔해서다.

/**
 * `.mapignore` 한 줄을 규칙으로 바꾼다. 주석·빈 줄은 null.
 * `/` 가 포함되면 루트 기준 고정, 없으면 모든 깊이의 이름에 매칭.
 */
function parseIgnoreLine(raw: string, lineNo: number, warn: (m: string) => void) {
  let line = raw.trim();
  if (!line || line.startsWith("#")) return null;

  // 아래 셋은 모두 "패턴이 아무것도 매칭하지 않는데 오류도 안 난다" 로 끝난다.
  // 배제하려던 파일이 인덱스에 그대로 남으므로 사용자가 알아채기 어렵다.
  if (/\s#/.test(line)) {
    warn(`.mapignore:${lineNo} 줄 끝 주석은 지원되지 않습니다. 주석을 별도 줄로 옮기세요. 이 줄은 패턴 전체로 해석됩니다: ${line}`);
  }
  if (/\[[^\]]*\]/.test(line)) {
    warn(`.mapignore:${lineNo} 문자 클래스 \`[...]\` 는 지원되지 않고 리터럴로 취급됩니다. \`*\`·\`?\` 로 바꾸거나 줄을 나누세요: ${line}`);
  }
  if (line.includes("{") || line.includes("}")) {
    warn(`.mapignore:${lineNo} 중괄호 확장 \`{a,b}\` 는 이 파일에서 지원되지 않고 리터럴로 취급됩니다(모듈 맵 패턴과 다릅니다). 줄을 나누세요: ${line}`);
  }
  if (line.includes("\\")) {
    warn(`.mapignore:${lineNo} backslash escape 는 지원되지 않고 리터럴 \`\\\` 로 취급됩니다. 경로 구분자는 \`/\` 를 쓰세요: ${line}`);
  }

  let negate = false;
  if (line.startsWith("!")) { negate = true; line = line.slice(1).trim(); }
  let dirOnly = false;
  if (line.endsWith("/")) { dirOnly = true; line = line.slice(0, -1); }
  if (!line) return null;
  const anchored = line.includes("/");
  if (line.startsWith("/")) line = line.slice(1);
  return { negate, dirOnly, re: globToRegExp(anchored ? line : `**/${line}`) };
}

/**
 * `.mapignore` 규칙으로 판정 함수를 만든다. 규칙이 없으면 null.
 *
 * 경로 자체와 **모든 조상 디렉터리**를 후보로 검사한다. 그래야 `dist/` 처럼
 * 디렉터리를 가리키는 규칙이 그 하위 전체를 뺀다. 마지막에 매칭된 규칙이 이긴다.
 */
function loadIgnoreMatcher() {
  if (!fs.existsSync(MAPIGNORE)) return { match: null as any, ruleCount: 0, warnings: [] as string[] };
  const warnings: string[] = [];
  const rules = fs.readFileSync(MAPIGNORE, "utf8").split(/\r?\n/)
    .map((line, i) => parseIgnoreLine(line, i + 1, (m) => warnings.push(m)))
    .filter(Boolean) as any[];
  if (!rules.length) return { match: null as any, ruleCount: 0, warnings };

  const match = (relPosix: string) => {
    const parts = relPosix.split("/");
    const candidates = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
    let ignored = false;
    for (const r of rules) {
      // dirOnly 규칙은 파일 자신(마지막 후보)에 매칭시키지 않는다.
      const scope = r.dirOnly ? candidates.slice(0, -1) : candidates;
      if (scope.some((c) => r.re.test(c))) ignored = !r.negate;
    }
    return ignored;
  };
  return { match, ruleCount: rules.length, warnings };
}

/**
 * 번들·미니파이·자동 생성 파일을 판별한다.
 * 한 줄이 1000자를 넘으면 사람이 쓴 소스가 아니라고 본다.
 */
function looksGenerated(src: string): string | null {
  // 1) 명시적 표식이 가장 강한 신호다.
  const head = src.slice(0, 500);
  if (/@generated|AUTO-?GENERATED|DO NOT EDIT|Code generated by/i.test(head)) return "자동 생성 표식";

  // 2) 줄 길이 통계를 낸다. **긴 줄 하나만으로 판정하지 않는다.**
  //    GraphQL 쿼리·SVG·긴 정규식·base64 상수를 담은 정상 소스가 오판된다.
  let lines = 0;
  let longLines = 0;
  let maxLen = 0;
  let start = 0;
  for (;;) {
    const nl = src.indexOf("\n", start);
    const len = (nl === -1 ? src.length : nl) - start;
    lines++;
    if (len > 1000) longLines++;
    if (len > maxLen) maxLen = len;
    if (nl === -1) break;
    start = nl + 1;
  }

  // 3) 사실상 한 줄인 거대 파일 = 미니파이 번들.
  if (lines <= 3 && src.length > 20000) return `미니파이 추정 (${lines}줄 ${Math.round(src.length / 1024)}KB)`;
  // 4) 긴 줄이 전체의 상당 비율이면 생성물로 본다. 한두 줄이면 정상 소스로 둔다.
  if (longLines >= 5 && longLines / lines > 0.2) return `장문 줄 비율 높음 (${longLines}/${lines})`;
  // 5) 한 줄이 극단적으로 길면(20KB 초과) 사람이 쓴 코드로 보기 어렵다.
  if (maxLen > 20000) return `단일 줄 ${Math.round(maxLen / 1024)}KB`;
  return null;
}

// ── 모듈 맵 파싱 ─────────────────────────────────────────────────────────
/**
 * `index.md` 의 "모듈 맵" 표를 읽는다.
 *
 *   ## 모듈 맵
 *   | 경로 패턴 | 모듈 | 설명 |
 *   |-----------|------|------|
 *   | `src/auth/**` | [auth](modules/auth.md) | 인증/인가 |
 *
 * 실제 위키를 파싱하며 확인한 허용 형태.
 *   - 모듈 열: 마크다운 링크(`[auth](...)`) 또는 평문
 *   - 경로 열: 한 셀에 **쉼표로 여러 패턴** (`src/guards/, src/decorators/`)
 *   - 트레일링 슬래시(`src/modules/ai/`) — `src/modules/ai/**` 로 해석
 *   - 같은 모듈이 여러 행에 등장
 *
 * 모듈명이 파일명으로 쓸 수 없는 형태(`(공통)` 처럼 별도 모듈 없음을 뜻하는 표기)면
 * 그 행을 건너뛰고 경고한다. 억지로 파일을 만들면 `(공통).md` 같은 산출물이 생긴다.
 */
function parseModuleMap(indexText: string, warn: (m: string) => void) {
  // `.`·`..` 과 윈도우 예약 이름은 파일명으로 쓸 수 없다.
  const SAFE_NAME = /^[A-Za-z0-9가-힣._-]+$/;
  const RESERVED = /^(?:\.|\.\.|con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  const seenFold = new Map<string, string>(); // case-fold 한 이름 -> 원래 이름
  // "모듈 맵" 헤딩 다음 표만 읽는다. 다른 표(의존 관계·실행 흐름)를 섞으면 안 된다.
  const heading = /^##[ \t]*모듈[ \t]*맵[ \t]*$/m.exec(indexText);
  if (!heading) return { modules: new Map(), order: [] as string[], patterns: [] as any[] };
  const rest = indexText.slice(heading.index + heading[0].length);
  const nextHeading = /^##[ \t]/m.exec(rest);
  const section = nextHeading ? rest.slice(0, nextHeading.index) : rest;
  // 경고에 index.md 의 실제 행 번호를 실어 보내기 위한 오프셋.
  // section 의 첫 줄은 헤딩 행의 잔여이므로 `headingLine + (lineNo - 1)` 이 원문 행이 된다.
  const headingLine = indexText.slice(0, heading.index).split(/\r?\n/).length;

  const modules = new Map<string, any>();
  const order: string[] = [];
  const patterns: any[] = []; // 평탄화한 {name, glob, re, spec, rank} — 구체성 순으로 정렬해 소유권을 판정한다
  let lineNo = 0;

  for (const line of section.split(/\r?\n/)) {
    lineNo++;
    const t = line.trim();
    if (!t.startsWith("|")) continue;
    if (/^\|[\s|:-]+\|$/.test(t)) continue; // 구분선

    const cells = t.slice(1, t.endsWith("|") ? -1 : undefined).split("|").map((c) => c.trim());
    if (cells.length < 2) continue;

    let rawCell = cells[0].replace(/`/g, "").trim();
    if (!rawCell || /^경로/.test(rawCell)) continue; // 헤더 행

    // 보이지 않는 문자를 걷어낸다. 실제 위키에서 `src/api/*/<U+200B>*.module.ts` 처럼
    // 제로폭 공백이 섞여 있었고, 리터럴로 이스케이프되어 **아무것도 매칭하지 않았다.**
    // 눈으로는 정상이라 원인 파악이 어렵다. 고쳐 쓰되 반드시 알린다.
    if (INVISIBLE.test(rawCell)) {
      // 행 번호를 함께 낸다. `<?>` 로 패턴 안 위치는 알 수 있지만 원문에서 그 행을 찾는 데
      // 별도 검색이 필요했다. 눈에 보이지 않는 문자라 육안으로는 대조할 수 없다.
      warn(`모듈 맵 패턴에 보이지 않는 문자가 있어 제거했습니다(index.md ${headingLine + lineNo - 1}행을 고쳐 주세요): ${rawCell.replace(INVISIBLE, "<?>")}`);
      rawCell = rawCell.replace(INVISIBLE, "");
    }

    const linked = /\[([^\]]+)\]\([^)]*\)/.exec(cells[1]);
    const name = (linked ? linked[1] : cells[1]).replace(/`/g, "").trim();
    if (!name) continue;
    if (!SAFE_NAME.test(name) || RESERVED.test(name)) {
      warn(`모듈 맵의 모듈명을 파일명으로 쓸 수 없어 건너뜁니다: "${name}" (경로: ${rawCell})`);
      continue;
    }

    // **대소문자만 다른 모듈명을 허용하면 플랫폼마다 결과가 갈린다.**
    // macOS·Windows 는 `Auth.md` 와 `auth.md` 가 같은 파일이라 뒤에 쓴 쪽이 앞을 덮고,
    // Linux 는 둘 다 생겨 산출물이 달라진다. 충돌하면 만들지 않고 경고한다.
    const fold = name.toLowerCase();
    if (seenFold.has(fold) && seenFold.get(fold) !== name) {
      warn(`모듈명이 대소문자만 달라 충돌합니다: "${name}" vs "${seenFold.get(fold)}". 이 행을 건너뜁니다(플랫폼마다 결과가 달라짐).`);
      continue;
    }
    seenFold.set(fold, name);

    if (!modules.has(name)) {
      modules.set(name, { name, globs: [] as string[], desc: cells[2] ?? "" });
      order.push(name);
    }
    const m = modules.get(name);
    if (!m.desc && cells[2]) m.desc = cells[2];

    // 한 셀에 쉼표로 여러 패턴을 적을 수 있다.
    // 쉼표 분리는 **중괄호 밖에서만** 해야 `{shop,settings}` 가 쪼개지지 않는다.
    for (const raw of splitTopLevel(rawCell, ",").map((g) => g.trim()).filter(Boolean)) {
      m.globs.push(raw);
      let expanded: string[];
      try {
        expanded = expandBraces(raw);
      } catch (e) {
        if (!(e instanceof BraceLimitError)) throw e;
        warn(`모듈 맵 패턴의 중괄호 확장을 중단했습니다(${(e as Error).message}, 상한 ${MAX_BRACE_EXPANSION}·깊이 ${MAX_BRACE_DEPTH}). 이 패턴은 무시됩니다: ${raw}`);
        continue;
      }
      for (const glob of expanded) {
        patterns.push({ name, glob, re: globToRegExp(glob), spec: globSpecificity(glob), rank: lineNo });
      }
    }
  }

  // 구체성 내림차순, 같으면 표에 먼저 나온 것 우선.
  patterns.sort(compareSpecificity);
  return { modules, order, patterns };
}

// ── 파일 목록 수집 ───────────────────────────────────────────────────────
/**
 * 스캔 대상 파일의 프로젝트 상대 경로(posix) 목록을 만든다.
 *
 * git 이 있으면 `git ls-files --cached --others --exclude-standard` 를 쓴다.
 * 중첩 `.gitignore`·부정 패턴(`!`)·`.git/info/exclude` 까지 git 이 이미 정확히 처리하므로
 * gitignore 문법을 직접 구현하지 않는다.
 */
function collectFiles({ trackExcluded = false } = {}) {
  let files: string[] | null = null;
  let source = "git ls-files (.gitignore 존중)";

  if (OPT.useGit) {
    try {
      const out = execFileSync(
        "git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
        { cwd: PROJECT_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024 },
      );
      files = out.split("\0").filter(Boolean);
    } catch {
      files = null;
    }
  }

  if (files === null) {
    source = OPT.useGit ? "직접 순회 (git 사용 불가 — .gitignore 미반영)" : "직접 순회 (noGit 옵션)";
    files = [];
    const walk = (dir: string) => {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (HARD_EXCLUDE_DIRS.has(e.name)) continue;
          walk(abs);
        } else if (e.isFile()) {
          files!.push(toPosix(path.relative(PROJECT_ROOT, abs)));
        }
      }
    };
    walk(PROJECT_ROOT);
  }

  // 확장자를 **먼저** 걸러야 카운트가 의미를 갖는다. 순서를 뒤집으면 저장소의 모든 비소스
  // 파일이 집계에 들어오고, 그중에 이 도구가 방금 만든 `.md` 산출물도 포함돼
  // 요약 내용이 실행마다 달라진다(= 결정성 깨짐).
  const { match: ignoreMatch, ruleCount, warnings } = loadIgnoreMatcher();

  const excluded = { hard: 0, declaration: 0, minified: 0, mapignore: 0 };
  // 정찰은 개수만으로 판단할 수 없다. "번들 12개" 가 아니라 "`public/vendor` 아래 번들 12개"
  // 여야 `.mapignore` 후보가 되므로, 그 모드에서만 경로를 함께 모은다.
  // 기본값이 false 인 이유는 대형 저장소에서 쓰지도 않을 배열을 메모리에 쌓지 않기 위해서다.
  const excludedPaths = trackExcluded ? { minified: [] as string[], mapignore: [] as string[] } : null;
  const kept: string[] = [];
  for (const f of files) {
    if (!SOURCE_EXT.has(path.extname(f))) continue;
    if (isHardExcluded(f)) { excluded.hard++; continue; }
    if (isDeclarationFile(f)) { excluded.declaration++; continue; }
    if (isMinified(f)) { excluded.minified++; excludedPaths?.minified.push(f); continue; }
    if (ignoreMatch?.(f)) { excluded.mapignore++; excludedPaths?.mapignore.push(f); continue; }
    kept.push(f);
  }
  kept.sort();
  return { files: kept, excluded, excludedPaths, source, mapignoreRules: ruleCount, warnings };
}

// ── 심볼 추출 ────────────────────────────────────────────────────────────
//
// 2층(모듈 시스템)과 3층(프레임워크 어댑터)으로 나눈다.
// React·React Native·Next.js 는 3층이 필요하지 않다. 그쪽에서 추출이 안 되던 원인은
// 프레임워크가 아니라 `export default <식별자>` 라는 표준 ESM 문법을 놓친 것이었다.

// 키워드와 이름 사이의 구분자는 `[ \t*]+` 하나로 둔다(제너레이터의 `*` 포함).
// 키워드 쪽에 `function[ \t*]+` 처럼 구분자를 붙이면 그 부분이 공백을 먹고
// 뒤에 오는 필수 공백이 실패해 **`export function foo` 가 통째로 누락된다.**
const RE_ESM_DECL = /^[ \t]*export[ \t]+(?:default[ \t]+)?(?:async[ \t]+)?(?:(?:abstract[ \t]+)?class|function|const|let|var|type|interface|enum)[ \t*]+([A-Za-z_$][\w$]*)/gm;
const RE_ESM_DEFAULT_IDENT = /^[ \t]*export[ \t]+default[ \t]+([A-Za-z_$][\w$]*)[ \t]*;?[ \t]*$/gm;
// 아래 둘은 `.test()` 로만 쓴다. **`g` 플래그를 붙이면 안 된다.**
// `g` 정규식은 `lastIndex` 를 객체에 남기고, `matchAll` 은 그 값을 이어받아 스캔을 시작한다.
// 모듈 수준 상수를 여러 파일에 재사용하므로, 한 파일에서 `.test()` 가 남긴 offset 때문에
// 다음 파일의 앞부분이 통째로 건너뛰어진다(= 파일 순서에 따라 심볼이 조용히 누락된다).
const RE_ESM_DEFAULT_EXPR = /^[ \t]*export[ \t]+default[ \t]+(?![A-Za-z_$][\w$]*[ \t]*;?[ \t]*$)(?!(?:async[ \t]+)?(?:class|function|const|let|var|type|interface|enum)\b)/m;
const RE_ESM_NAMED = /^[ \t]*export[ \t]*\{([^}]*)\}/gm;
const RE_ESM_STAR = /^[ \t]*export[ \t]*\*(?:[ \t]+as[ \t]+([A-Za-z_$][\w$]*))?[ \t]+from/gm;
const RE_CJS_NAMED = /^[ \t]*(?:module\.exports\.([A-Za-z_$][\w$]*)|exports\.([A-Za-z_$][\w$]*))[ \t]*=/gm;
// `module.exports = class Foo extends Bar` 처럼 우변에 이름이 있는 형태.
// 이걸 빼면 CommonJS 프로젝트의 심볼이 전부 `module.exports` 로만 나와 조회에 쓸 수 없다.
const RE_CJS_DEFAULT_NAMED = /^[ \t]*module\.exports[ \t]*=[ \t]*(?:async[ \t]+)?(?:class|function)[ \t*]+([A-Za-z_$][\w$]*)/gm;
const RE_CJS_DEFAULT = /^[ \t]*module\.exports[ \t]*=/m; // `.test()` 전용 — g 금지 (위 주석 참고)
// 3층 — 프레임워크 어댑터.
//
// 런타임 DI 로 결합하는 프레임워크는 import 해석만으로 모듈 관계를 만들 수 없다.
// 이름으로 등록하고 이름으로 꺼내 쓰므로, 등록 지점과 참조 지점을 따로 잡아 이어야 한다.
//
//   AngularJS : `.service('memberSVC', ...)`  등록만 잡는다.
//               참조는 함수 파라미터 이름으로 주입되어 정규식으로 판별할 수 없다.
//   ActionHero: `api.member = ...` 등록과 `api.member` 참조를 모두 잡아 엣지까지 만든다.
const RE_NG_REGISTER = /\.(controller|service|factory|directive|component|filter|provider|value|constant)\(\s*['"]([^'"]+)['"]/g;
// 선언형 `angular.module('name', [...])` 만 심볼로 본다. 쉼표 유무로 조회형과 구분한다.
// **`[` 를 요구하지 않는다.** 실제 코드는 쉼표와 `[` 사이에 의존성 설명 주석 블록을 넣는다.
// 조회형 `angular.module('name')` 은 아무것도 선언하지 않으므로 심볼이 아니다.
const RE_NG_MODULE = /angular\s*\.\s*module\(\s*['"]([^'"]+)['"]\s*,/g;

// ActionHero 런타임 레지스트리. 등록은 문장 앞의 대입만 인정한다(`==` 비교와 구분).
const RE_DI_REGISTER = /^[ \t]*api\.([a-zA-Z_$][\w$]*)[ \t]*=(?!=)/gm;
const RE_DI_REFERENCE = /\bapi\.([a-zA-Z_$][\w$]*)/g;

// ActionHero 의 Action·Task 는 `this.name` 에 선언한 문자열로 라우팅된다.
// 클래스명이 아니라 이 값이 실제 조회 키(`pay/pushTaxBill`)라서 함께 잡는다.
// `this.name` 은 흔한 표현이므로 actionhero 를 참조하는 파일에서만 적용한다.
const RE_AH_MARKER = /(?:require\(\s*['"]actionhero['"]|from\s*['"]actionhero['"])/;
const RE_AH_ROUTE = /^[ \t]*this\.name[ \t]*=[ \t]*['"]([^'"]+)['"]/gm;

// 무언가를 내보내려는 **흔적**이 있는지 보는 느슨한 검사. 위 추출 정규식보다 헐거워야 한다.
//
// 심볼이 0개인 이유는 두 가지고, 대응이 정반대다.
//   - 애초에 내보낼 것이 없다 → 정상. webpack 엔트리(CSS·벤더 import 만), `String.prototype` 확장,
//     AngularJS 조회형 설정 블록(`angular.module('x').config(...)`)이 여기 해당한다.
//   - 흔적은 있는데 못 잡았다 → 추출 실패 의심. 직접 탐색으로 보완해야 한다.
// 구분하지 않으면 전자가 저커버리지로 집계되어, 볼 것도 없는 모듈에 탐색 비용을 쓰게 만든다.
const RE_LOOSE_EXPORT = /^[ \t]*export\b|module\.exports|^[ \t]*exports\.|\.(?:controller|service|factory|directive|component|filter|provider|value|constant)\s*\(|angular\s*\.\s*module\s*\(/m;

/** 파일 본문에서 내보내는 심볼을 추출한다. `[{ name, kind }]` 를 반환한다. */
function extractSymbols(src: string) {
  const found = new Map<string, string>(); // name -> kind (먼저 잡힌 kind 를 유지한다)
  const add = (name: string | undefined, kind: string) => {
    const n = name?.trim();
    if (!n) return;
    if (!found.has(n)) found.set(n, kind);
  };

  for (const m of src.matchAll(RE_ESM_DECL)) add(m[1], "esm");
  for (const m of src.matchAll(RE_ESM_DEFAULT_IDENT)) add(m[1], "default");
  for (const m of src.matchAll(RE_ESM_NAMED)) {
    for (const part of m[1].split(",")) {
      // `A as B` 는 외부에 노출되는 이름(B)을 쓴다. `type A` 접두어는 떼낸다.
      const alias = /(?:^|\s)as\s+([A-Za-z_$][\w$]*)\s*$/.exec(part);
      const raw = alias ? alias[1] : part.replace(/^\s*type\s+/, "").trim();
      if (/^[A-Za-z_$][\w$]*$/.test(raw)) add(raw, "esm");
    }
  }
  for (const m of src.matchAll(RE_ESM_STAR)) add(m[1] ?? "* (재export)", "reexport");
  for (const m of src.matchAll(RE_CJS_NAMED)) add(m[1] ?? m[2], "cjs");
  let hasNamedCjsDefault = false;
  for (const m of src.matchAll(RE_CJS_DEFAULT_NAMED)) { add(m[1], "cjs"); hasNamedCjsDefault = true; }
  for (const m of src.matchAll(RE_NG_REGISTER)) add(m[2], `ng:${m[1]}`);
  for (const m of src.matchAll(RE_NG_MODULE)) add(m[1], "ng:module");
  if (RE_AH_MARKER.test(src)) {
    for (const m of src.matchAll(RE_AH_ROUTE)) add(m[1], "route");
  }

  // 무명 기본 내보내기는 이름이 없으므로 자리표시자로 한 번만 기록한다.
  // 우변에 이름이 있었으면 자리표시자를 넣지 않는다. 같은 대상이 두 번 나온다.
  // 두 정규식은 g 플래그가 없어 lastIndex 를 남기지 않는다.
  if (RE_ESM_DEFAULT_EXPR.test(src)) add("(무명 default)", "default");
  if (!hasNamedCjsDefault && RE_CJS_DEFAULT.test(src)) add("module.exports", "cjs");

  return [...found.entries()].map(([name, kind]) => ({ name, kind }))
    .sort((a, b) => byCodePoint(a.name, b.name));
}

// ── 정의 위치 추출 (--where 전용) ─────────────────────────────────────────
//
// `generated/modules/*.md` 는 파일 단위 색인이라 "어느 파일인가" 까지만 답한다. 구현을 확인하려면
// 그 파일을 통째로 읽어야 하는데, 파일럿에서 `ChatController.js` 는 4,694줄이었고 필요한 것은
// 그중 함수 하나였다. 이 절은 **함수·메서드 단위의 줄 범위**를 내서 그 범위만 읽게 한다.
//
// export 만 보는 `extractSymbols` 와 대상이 다르다. 구현은 export 되지 않는 곳에 있다 —
// 클래스 메서드, AngularJS 컨트롤러 안의 `$scope.x = function`, 팩토리가 반환하는 객체의 속성.
//
// **정적 산출물에 넣지 않는다.** 메서드까지 `generated/modules/*.md` 에 쓰면 그 파일이 몇 배로 커져,
// 이 기능이 줄이려던 읽기 비용을 되레 키운다. 조회 시점에만 계산해 stdout 으로 낸다.
//
// 줄 범위는 정규식 + 괄호 짝 맞추기로 얻는 **추정값**이다. 문자열·주석·템플릿·정규식 리터럴은 건너뛰지만
// 파서가 아니므로 드물게 어긋난다. 두 가지로 방어한다. 끝 줄을 못 찾으면 시작 줄만 낸다(지어내지 않는다).
// 범위 안에 같거나 얕은 들여쓰기의 다른 정의가 시작하면 `suspect` 로 표시한다 — 범위가 다음 정의까지
// 늘어난 경우는 읽는 사람이 알아채기 어려워서, 스크립트가 감지할 수 있는 만큼은 알린다.

const RE_DEF_CLASS = /^[ \t]*(?:export[ \t]+)?(?:default[ \t]+)?(?:abstract[ \t]+)?class[ \t]+([A-Za-z_$][\w$]*)/gm;
const RE_DEF_CJS_CLASS = /^[ \t]*module\.exports[ \t]*=[ \t]*class[ \t]+([A-Za-z_$][\w$]*)/gm;
const RE_DEF_FUNCTION = /^[ \t]*(?:export[ \t]+)?(?:default[ \t]+)?(?:async[ \t]+)?function[ \t]*\*?[ \t]*([A-Za-z_$][\w$]*)[ \t]*(?=[(<])/gm;
// 우변이 함수인 대입. 함수 판정은 lookahead 로만 하고 소비하지 않는다 — 블록 탐색이 매치 끝에서 시작한다.
// 인자 목록 `\([^()]*\)` 에는 괄호를 허용하지 않는다. 허용하면 `(_.filter(list, (o) => …))[0]` 같은 호출 안의 화살표와
// `((n) => …)(x)` 즉시 실행을 정의로 잡았다. `async()`(공백 없음)와 제네릭 화살표 `<T>(v: T): T =>` 는 받는다.
const FN_RHS = String.raw`(?:async[ \t]*)?(?=function\b|(?:<[^>\n]*>)?\([^()]*\)[ \t]*(?::[^=\n]+)?=>|[A-Za-z_$][\w$]*[ \t]*=>)`;
const RE_DEF_VAR_FN = new RegExp(String.raw`^[ \t]*(?:export[ \t]+)?(?:const|let|var)[ \t]+([A-Za-z_$][\w$]*)[ \t]*(?::[^=\n]+)?=[ \t]*${FN_RHS}`, 'gm');
// `const systemActionHandlers = {` 처럼 함수를 담는 객체. 속성의 소속(`systemActionHandlers.x`)을 밝히려고 잡는다.
const RE_DEF_VAR_OBJ = /^[ \t]*(?:export[ \t]+)?(?:const|let|var)[ \t]+([A-Za-z_$][\w$]*)[ \t]*(?::[^=\n]+)?=[ \t]*(?=\{)/gm;
// `$scope.sendMessage = function`, `handlers.go_screen = async () =>`, `exports.foo = ...`
const RE_DEF_MEMBER = new RegExp(String.raw`^[ \t]*((?:[A-Za-z_$][\w$]*\.)+)([A-Za-z_$][\w$]*)[ \t]*=[ \t]*${FN_RHS}`, 'gm');
// 클래스 필드 화살표 함수 `private handle = async (x) => {`. React·TS 프로젝트에서 흔하다.
const RE_DEF_FIELD = new RegExp(String.raw`^[ \t]*(?:(?:public|private|protected|static|readonly|override)[ \t]+)*([A-Za-z_$][\w$]*)[ \t]*(?::[^=\n]+)?=[ \t]*${FN_RHS}`, 'gm');
// 객체 리터럴 속성 `executeSystemAction: (a, b) => {`, `list: function () {`
const RE_DEF_PROP = new RegExp(String.raw`^[ \t]*([A-Za-z_$][\w$]*|'[^'\n]+'|"[^"\n]+")[ \t]*:[ \t]*${FN_RHS}`, 'gm');
// 클래스 메서드와 객체 메서드 축약형의 **머리**만 잡는다. 이름 다음 `(` 까지다.
// 인자 목록은 정규식으로 판정하지 않는다. `@Res({ passthrough: true })`·`new ParseArrayPipe({...})`·중첩
// 인라인 타입처럼 괄호가 두 겹 이상이면 정규식이 놓치고, 그러면 데코레이터가 엉뚱한 메서드에 붙었다.
// 인자는 `methodBody` 가 괄호 짝으로 건너뛰고, 그 뒤에 본문 `{` 가 오는지로 호출문(`foo(a);`)과 가른다.
const RE_DEF_METHOD_HEAD = /^[ \t]*(?:(?:public|private|protected|static|async|override|readonly|get|set)[ \t]+)*\*?[ \t]*([A-Za-z_$][\w$]*)[ \t]*(?:<[^>\n]*>)?[ \t]*(?=\()/gm;
// `catch` 는 여기 없다. 예외 필터의 `catch(exception, host)` 는 메서드다. 대신 클래스 바로 안이 아니면 버린다(아래 소속 판정 뒤).
// 제어문·연산자 키워드는 `if (x) {` 처럼 메서드와 모양이 같다. `delete` 는 넣지 않는다 —
// `async delete(...)` 는 유효한 메서드이고(실제 `DELETE /api/work/delete` 핸들러), `delete obj.x` 는 `(` 가 붙지 않는다.
const METHOD_NOT_NAMES = new Set([
  'if', 'for', 'while', 'switch', 'function', 'return', 'with', 'else', 'do', 'try',
  'typeof', 'new', 'await', 'yield', 'super', 'import', 'require', 'void', 'throw', 'case',
]);
// AngularJS ui-router 상태. 화면 이동을 상태 이름(`main.work`)으로 하므로 조회 키가 된다.
const RE_DEF_STATE = /\.state\(\s*['"]([^'"]+)['"]\s*,/g;
const RE_STATE_URL = /^[ \t]*url[ \t]*:[ \t]*['"]([^'"]+)['"]/m;

// NestJS 라우트. 컨트롤러 접두어 + 메서드 경로를 합쳐 `POST /app/home/calendar/add` 로 만든다.
// API 경로로 묻는 일이 많은데(로그·프론트 호출 코드에서 보이는 것이 경로다) 경로는 심볼이 아니라 색인에 없었다.
const RE_NEST_CONTROLLER = /@Controller\(\s*(?:['"`]([^'"`]*)['"`]|(\{[^)]*?\}))?\s*\)/g;
// 경로는 문자열 하나 또는 배열(`@Get(['a', 'a/:id'])`)이다. 배열이면 경로마다 라우트를 만든다.
const RE_NEST_ROUTE = /@(Get|Post|Put|Patch|Delete|All|Options|Head)\(\s*(?:['"`]([^'"`]*)['"`]|\[([^\]]*)\])?\s*\)/g;
// 큐·메시지 핸들러. 큐 이름(`gmp.backend.carrierWork`)과 잡 이름이 조회 키다.
const RE_NEST_PROCESSOR = /@Processor\(\s*['"`]([^'"`]+)['"`]/g;
const RE_NEST_HANDLER = /@(Process|MessagePattern|EventPattern)\(\s*['"`]([^'"`]+)['"`]/g;

/** 줄 시작 오프셋 표. `lineAt` 이 이진 탐색으로 1-기준 줄 번호를 낸다. */
function lineStarts(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}
function lineAt(starts, idx) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= idx) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

// 이 문자 뒤의 `/` 는 나눗셈이 아니라 정규식 리터럴 시작이다.
// `<`·`>` 는 넣지 않는다. JSX 닫는 태그 `</div>` 를 정규식으로 오인해 줄 끝까지 삼킨다.
const REGEX_PREV = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '~', '^', '']);
// 이 키워드 뒤의 `/` 도 정규식이다. 직전 **문자**만 보면 `return /\{/` 를 나눗셈으로 읽고 그 안의 `{` 를 센다.
const REGEX_PREV_WORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof']);
const isWordChar = (c) => /[\w$]/.test(c);

// 지금 훑는 파일이 JSX(`.jsx`·`.tsx`)인가. `extractDefinitions` 가 파일마다 정한다.
// 스캐너가 여러 겹으로 서로를 부르므로 인자로 끝까지 넘기는 대신 모듈 상태로 둔다. 동기 코드라 섞이지 않는다.
let jsxMode = false;

/**
 * 직전 토큰 상태. 정규식 리터럴 판정에 직전 문자·직전 단어·`=>` 여부가 필요하다.
 * `note(c, i)` 로 공백이 아닌 문자를 하나씩 먹인다.
 */
function tokenState(init = '') {
  const st = { prev: init, word: '', arrow: false };
  st.note = (src, i) => {
    const c = src[i];
    if (isWordChar(c)) {
      st.word = isWordChar(src[i - 1] ?? "") && st.word ? st.word + c : c;
    } else {
      st.word = '';
    }
    st.arrow = c === '>' && src[i - 1] === '=';
    st.prev = c;
  };
  st.regexOk = () => st.arrow || (isWordChar(st.prev) ? REGEX_PREV_WORDS.has(st.word) : REGEX_PREV.has(st.prev));
  return st;
}

/**
 * `i` 에서 문자열·주석·템플릿·정규식이 시작하면 그 끝 다음 위치를, 아니면 -1 을 돌려준다.
 * 괄호 짝을 셀 때 문자열 안의 `{` 를 세면 범위가 통째로 어긋나므로 모든 스캐너가 공유한다.
 */
function skipNonCode(src, i, st) {
  const c = src[i];
  const n = src[i + 1];
  if (c === '/' && n === '/') {
    const nl = src.indexOf('\n', i);
    return nl < 0 ? src.length : nl;
  }
  if (c === '/' && n === '*') {
    const e = src.indexOf('*/', i + 2);
    return e < 0 ? src.length : e + 2;
  }
  // JSX 텍스트의 따옴표는 문자열이 아니다. `Don't worry {open && (` 의 `'` 를 문자열로 읽으면 같은 줄의 `{` 를 삼켜
  // 바깥 함수를 일찍 닫았다. 코드의 문자열은 단어 문자나 `>`(화살표 제외)에 **붙어서** 시작하지 않는다.
  if (jsxMode && (c === '"' || c === "'") && (isWordChar(src[i - 1] ?? '') || (src[i - 1] === '>' && src[i - 2] !== '='))) return -1;
  if (c === '"' || c === "'") {
    // 줄바꿈에서 멈춘다. JSX 텍스트의 아포스트로피(`Don't`)가 파일 끝까지 삼키는 것을 막는다.
    for (let j = i + 1; j < src.length; j++) {
      if (src[j] === '\\') { j++; continue; }
      if (src[j] === c || src[j] === '\n') return j + 1;
    }
    return src.length;
  }
  if (c === '`') {
    for (let j = i + 1; j < src.length; j++) {
      if (src[j] === '\\') { j++; continue; }
      if (src[j] === '`') return j + 1;
      if (src[j] === '$' && src[j + 1] === '{') {
        const end = matchBrace(src, j + 1);
        if (end < 0) return src.length;
        j = end;
      }
    }
    return src.length;
  }
  // JSX 자기 닫힘 `/>` 는 정규식이 아니다. `<Header title={t} />` 의 `/` 는 직전이 `}` 라 정규식으로 읽히고,
  // 같은 줄의 `{` 를 삼켜 바깥 함수를 일찍 닫았다.
  // JSX 텍스트의 `{done}/{all}` 도 같다. `}` 뒤 `/` 를 정규식으로 읽으면 줄 끝까지 삼킨다.
  if (c === '/' && n !== '>' && st.regexOk() && !(jsxMode && st.prev === '}')) {
    let inClass = false;
    for (let j = i + 1; j < src.length; j++) {
      const d = src[j];
      if (d === '\\') { j++; continue; }
      if (d === '\n') return j;
      if (inClass) { if (d === ']') inClass = false; continue; }
      if (d === '[') inClass = true;
      else if (d === '/') return j + 1;
    }
    return src.length;
  }
  return -1;
}

const c0 = (src, i) => src[i] === '/' && (src[i + 1] === '/' || src[i + 1] === '*');
const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

/** `open` 위치의 여는 괄호(`{`·`(`)와 짝인 닫는 괄호의 위치. 못 찾으면 -1. */
function matchPair(src, open) {
  const o = src[open];
  const cl = o === '(' ? ')' : '}';
  let depth = 0;
  const st = tokenState();
  for (let i = open; i < src.length; i++) {
    const skip = skipNonCode(src, i, st);
    if (skip >= 0) { i = skip - 1; st.prev = 'a'; st.word = ''; continue; }
    const c = src[i];
    if (c === o) depth++;
    else if (c === cl) { depth--; if (depth === 0) return i; }
    if (!isSpace(c)) st.note(src, i);
  }
  return -1;
}
const matchBrace = (src, open) => matchPair(src, open);

/**
 * `:` 뒤 타입 표기를 건너뛰고 본문 `{` 의 위치를 낸다. 본문이 없으면 -1.
 *
 * 타입 자리의 `{` 는 객체 타입(`getShape(): { a: number } {`)이고, 타입이 끝난 뒤의 `{` 가 본문이다.
 * 둘은 직전 토큰으로 가른다 — `:`·`|`·`&`·`=>` 뒤면 타입이 올 자리, 이름·`]`·`)`·`}`·`>` 뒤면 타입이 끝난 자리다.
 *
 * `=>` 는 두 가지다. 괄호 묶음 바로 뒤면 함수 타입(`() => void`)이고, 그 밖이면 화살표 함수 자체의 화살표다
 * (`(a): Promise<X> => {`). 후자면 `{ arrow: 화살표 다음 위치 }` 를 내고 본문 판정은 호출한 쪽이 한다.
 */
function skipReturnType(src, from) {
  let expecting = true;
  let angle = 0;
  const st = tokenState(':');
  for (let i = from; i < src.length && i < from + 2000; i++) {
    const skip = skipNonCode(src, i, st);
    if (skip >= 0) { i = skip - 1; expecting = false; continue; }
    const c = src[i];
    if (isSpace(c)) continue;
    if (c === '<') { angle++; expecting = true; } else if (c === '>' && src[i - 1] !== '=') { angle--; expecting = false; } else if (c === '(' || c === '[') {
      const e = c === '(' ? matchPair(src, i) : src.indexOf(']', i);
      if (e < 0) return null;
      i = e;
      expecting = false;
      // `]` 뒤의 `=>` 는 화살표 함수 자체의 화살표다(`(raw): string[] => {`). `)` 로 두면 함수 타입(`() => void`)으로
      // 읽어 본문 `{` 를 타입 객체로 건너뛰고, 범위가 1줄로 잘린 채 정답처럼 나왔다(실측 22건).
      st.prev = c === '(' ? ')' : ']';
      continue;
    } else if (c === '{') {
      if (angle > 0 || expecting) {
        const e = matchPair(src, i);
        if (e < 0) return null;
        i = e;
        expecting = false;
        st.prev = '}';
        continue;
      }
      return { open: i };
    } else if (c === '|' || c === '&' || c === ',' || c === ':' || c === '?') expecting = true;
    else if (c === '=' && src[i + 1] === '>') {
      if (angle === 0 && st.prev !== ')') return { arrow: i + 2 };
      expecting = true; i++; st.prev = '>'; continue;
    } else if (c === ';' || c === '=') return null;
    else expecting = false;
    st.note(src, i);
  }
  return null;
}

/**
 * 메서드 머리(`name(` 직전) 뒤에서 본문 `{` 의 위치를 낸다. 본문이 없으면 -1 — 호출문이다.
 * 인자 목록은 괄호 짝으로 통째로 건너뛰므로 인자 안의 괄호·중괄호·주석이 몇 겹이든 상관없다.
 */
function methodBody(src, at) {
  if (src[at] !== '(') return -1;
  const close = matchPair(src, at);
  if (close < 0) return -1;
  for (let i = close + 1; i < src.length; i++) {
    const c = src[i];
    if (isSpace(c)) continue;
    if (c === '{') return i;
    if (c === ':') return skipReturnType(src, i + 1)?.open ?? -1;
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      i = skipNonCode(src, i, tokenState()) - 1;
      continue;
    }
    return -1;
  }
  return -1;
}

/**
 * 정의 이름 뒤에서 본문 `{` 를 찾는다. 본문이 없는 정의(`x: () => a + 1,`)면 문장이 끝난 위치를 낸다.
 *
 * `baseParen` 은 호출 인자 안에서 시작할 때 쓴다. `.controller('X', ['$s', function ($s) {` 는
 * 정규식이 `(` 를 이미 소비했으므로 그 안의 `,` 는 문장 끝이 아니다.
 * `allowComma` 는 `class A implements B, C {` 처럼 본문 전에 쉼표가 오는 선언에 쓴다.
 *
 * 꺾쇠(`<`)는 **시그니처 구간에서만** 제네릭으로 센다. 본문 없는 화살표의 식(`row => row.cnt < 0 ? …`)에서
 * 비교 연산을 제네릭으로 세면 문장 끝을 놓쳐 범위가 수십 줄 늘어났다. `=>` 뒤 `{` 가 아닌 것이 오면 식 구간이다.
 */
function findBlock(src, from, { baseParen = 0, allowComma = false } = {}) {
  let paren = baseParen;
  let bracket = 0;
  let angle = 0;
  let inExpr = false;
  let afterArrow = false;
  let seenParen = false;
  const st = tokenState(src[from - 1] ?? '');
  const limit = Math.min(src.length, from + 4000);
  for (let i = from; i < limit; i++) {
    const skip = skipNonCode(src, i, st);
    if (skip >= 0) {
      const comment = c0(src, i);
      i = skip - 1;
      if (comment) continue;
      st.prev = 'a'; st.word = '';
      if (afterArrow) { inExpr = true; afterArrow = false; }
      continue;
    }
    const c = src[i];
    if (isSpace(c)) continue;
    if (afterArrow && paren === baseParen) {
      afterArrow = false;
      if (c !== '{') inExpr = true;
    }
    if (c === '(') { paren++; seenParen = true; }
    else if (c === ')') { if (paren === 0) return { open: -1, stop: i }; paren--; }
    else if (c === '[') bracket++;
    else if (c === ']') { if (bracket === 0) return { open: -1, stop: i }; bracket--; }
    // 괄호 안(인자 기본값 `a = n < 3`)의 `<` 는 세지 않는다. 인자 안의 중괄호는 이미 짝으로 건너뛰므로 꺾쇠가 필요 없다.
    // 제네릭 화살표 `= <T extends { id: any }>(list) =>` 는 인자보다 먼저 `<` 가 온다. 그 안의 `{` 를 본문으로 보면 1줄로 잘렸다.
    else if (c === '<' && !inExpr && paren === baseParen && (isWordChar(st.prev) || !seenParen)) angle++;
    else if (c === '<' && inExpr && isWordChar(st.prev)) {
      // 식 안의 제네릭 호출 `SetMetadata<string, Meta>(...)`. `<…>` 가 같은 줄에서 닫히고 바로 `(` 가 오면 통째로 건너뛴다.
      // 건너뛰지 않으면 꺾쇠 안의 `,` 를 문장 끝으로 읽어 범위가 잘렸다. 비교 연산(`a < b`)은 `>(` 로 닫히지 않으므로 그대로 둔다.
      const g = /^<[\w$\s,.|&\[\]{}:?'"<>]*?>(?=\()/.exec(src.slice(i, i + 200));
      if (g && !g[0].includes('\n')) { i += g[0].length - 1; st.prev = '>'; st.word = ''; continue; }
    }
    else if (c === '>' && angle > 0 && src[i - 1] !== '=') angle--;
    else if (c === '=' && src[i + 1] === '>' && paren === baseParen && angle === 0) { afterArrow = true; st.note(src, i); i++; st.note(src, i); continue; }
    else if (c === ':' && !inExpr && paren === baseParen && bracket === 0 && angle === 0) {
      // 반환 타입. 타입 자리의 `{}` 를 본문으로 오인하지 않도록 따로 훑는다.
      const r = skipReturnType(src, i + 1);
      if (r?.open !== undefined) return { open: r.open, stop: r.open };
      if (r?.arrow === undefined) return { open: -1, stop: i };
      i = r.arrow - 1;
      afterArrow = true;
      st.prev = '>';
      st.arrow = true;
      continue;
    } else if (c === '{') {
      // 인자 기본값·구조분해·제네릭 안의 중괄호는 본문이 아니다.
      if (paren === baseParen && angle === 0 && !inExpr) return { open: i, stop: i };
      const e = matchBrace(src, i);
      if (e < 0) return { open: -1, stop: i };
      i = e;
      st.prev = '}';
      st.word = '';
      continue;
    } else if (paren <= baseParen && bracket === 0 && angle === 0) {
      if (c === ';' || c === '}' || (c === ',' && !allowComma)) return { open: -1, stop: i };
    }
    st.note(src, i);
  }
  return { open: -1, stop: -1 };
}

// 범위 의심 판정 대상. 컨테이너(클래스·AngularJS 등록·객체)는 안쪽을 들여쓰지 않는 코드가 흔해 제외한다.
const SUSPECT_KINDS = new Set(['function', 'method', 'member', 'property', 'field']);
// 상태 정의는 설정 객체라 그 안의 것을 "소속" 으로 묶지 않는다.
const isContainerKind = (k) => k !== 'state';
const indentOf = (src, starts, line) => {
  let n = 0;
  for (let i = starts[line - 1]; i < src.length && (src[i] === ' ' || src[i] === '\t'); i++) n += src[i] === '\t' ? 2 : 1;
  return n;
};

/**
 * 파일의 주석·문자열·템플릿 구간 `[[시작, 끝), ...]`. 정의·데코레이터 정규식은 원문 전체에 돌기 때문에
 * `// .state('main.insight', {` 같은 주석 처리된 코드도 정의로 잡았다. 그 경우 주석 줄 중간에서 블록을 찾기 시작해
 * 파일 끝까지 2,567줄을 하나의 상태로 냈다. 정의 머리가 이 구간 안이면 버린다.
 */
function nonCodeRanges(src) {
  const ranges = [];
  const st = tokenState();
  for (let i = 0; i < src.length; i++) {
    const skip = skipNonCode(src, i, st);
    if (skip >= 0) {
      if (src[i] !== '/' || c0(src, i)) ranges.push([i, skip]); // 정규식 리터럴은 정의를 담지 않으므로 뺀다
      i = skip - 1;
      st.prev = 'a';
      st.word = '';
      continue;
    }
    if (!isSpace(src[i])) st.note(src, i);
  }
  return ranges;
}
function inRanges(ranges, idx) {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (idx < ranges[mid][0]) hi = mid - 1;
    else if (idx >= ranges[mid][1]) lo = mid + 1;
    else return true;
  }
  return false;
}

/**
 * 데코레이터가 붙은 정의의 줄. 데코레이터 뒤에서 **다른 데코레이터·주석·빈 줄만** 건너뛰고,
 * 처음 만나는 코드 줄을 낸다. "N줄 안의 첫 메서드" 로 찾으면, 바로 아래 핸들러를 인식하지 못했을 때
 * 그 아래의 다른 메서드(private 헬퍼)가 라우트를 받았다. 틀린 정의를 정답처럼 내는 것보다 버리는 편이 안전하다.
 */
function decoratedLine(src, starts, from) {
  let i = from;
  while (i < src.length) {
    const c = src[i];
    if (isSpace(c)) { i++; continue; }
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) { i = skipNonCode(src, i, tokenState()); continue; }
    if (c === '@') {
      const m = /^@[A-Za-z_$][\w$.]*/.exec(src.slice(i, i + 200));
      if (!m) return null;
      i += m[0].length;
      while (src[i] === ' ' || src[i] === '\t') i++;
      if (src[i] === '(') {
        const e = matchPair(src, i);
        if (e < 0) return null;
        i = e + 1;
      }
      continue;
    }
    return lineAt(starts, i);
  }
  return null;
}

/**
 * 파일 본문에서 정의와 그 줄 범위를 뽑는다. `[{ name, kind, line, end, owner, route, version, suspect }]`.
 * `end` 가 null 이면 끝을 찾지 못한 것이다. 시작 줄만 믿는다.
 */
function extractDefinitions(src, { jsx = false } = {}) {
  jsxMode = jsx;
  try {
    return extractDefinitionsInner(src);
  } finally {
    jsxMode = false;
  }
}

function extractDefinitionsInner(src) {
  const starts = lineStarts(src);
  const masked = nonCodeRanges(src);
  // TS 타입 블록(`interface X {`, `type X = {`). 그 안의 `handleClose: () => void` 는 구현이 아니라 타입 시그니처다.
  // 정의로 내면 구현 1개 곁에 타입 줄 여러 개가 같은 등급의 정답으로 섞였다(gmp2016 45건).
  const typeBlocks = [];
  for (const m of src.matchAll(/^[ \t]*(?:export[ \t]+)?(?:declare[ \t]+)?(?:interface[ \t]+[A-Za-z_$][\w$]*[^{\n]*|type[ \t]+[A-Za-z_$][\w$]*[^=\n]*=[ \t]*)\{/gm)) {
    if (inRanges(masked, m.index + (m[0].length - m[0].trimStart().length))) continue;
    const open = m.index + m[0].length - 1;
    const close = matchBrace(src, open);
    if (close > open) typeBlocks.push([open, close + 1]);
  }
  // 화살표 뒤가 타입으로 끝나는 속성(`onClick: (e) => void;`)도 타입 시그니처다. 객체 리터럴 안의 타입 표기다.
  const RE_TYPE_TAIL = /=>[ \t]*(?:void|boolean|string|number|any|unknown|never|null|undefined|Promise<[^>\n]*>|[A-Z][\w$.]*(?:<[^>\n]*>)?(?:\[\])?)[ \t]*[;,]?[ \t]*$/;
  // 정의 머리(선행 공백 다음 첫 글자)가 주석·문자열 안이면 정의가 아니다.
  const headIn = (m) => inRanges(masked, m.index + (m[0].length - m[0].trimStart().length));
  const defs = [];
  const seen = new Set();
  const push = (name, kind, index, open, stop, extra = {}) => {
    const line = lineAt(starts, index);
    const key = `${line}:${name}`;
    if (seen.has(key)) return null; // 같은 줄을 여러 정규식이 잡는다(함수 대입 = 멤버 대입 등)
    seen.add(key);
    let end = null;
    let viaBrace = false;
    if (open >= 0) {
      const close = matchBrace(src, open);
      if (close >= 0) { end = lineAt(starts, close); viaBrace = true; }
    } else if (stop >= 0) {
      end = lineAt(starts, stop);
      // 1줄 범위 방어선. 본문을 못 찾아 시작 줄에서 멈췄는데 그 줄이 `{`·`=>`·`(` 로 끝나면 범위가 잘린 것이다.
      // 1줄 범위는 "끊긴 것" 이 아니라 "한 줄짜리 함수" 로 읽혀 알아채기 어렵다. 지어내지 않고 끝 줄 미확인으로 낸다.
      if (end === line) {
        const text = src.slice(starts[line - 1], starts[line] ?? src.length).replace(/\/\/.*$/, '').trimEnd();
        if (/(?:\{|=>|\()$/.test(text)) end = null;
      }
    }
    const d = { name, kind, line, end, owner: null, route: null, viaBrace, ...extra };
    defs.push(d);
    return d;
  };
  const add = (name, kind, index, from, opts, extra) => {
    const key = `${lineAt(starts, index)}:${name}`;
    if (seen.has(key)) return null;
    const { open, stop } = findBlock(src, from, opts);
    return push(name, kind, index, open, stop, extra);
  };

  for (const m of src.matchAll(RE_DEF_CLASS)) if (!headIn(m)) add(m[1], 'class', m.index, m.index + m[0].length, { allowComma: true });
  for (const m of src.matchAll(RE_DEF_CJS_CLASS)) if (!headIn(m)) add(m[1], 'class', m.index, m.index + m[0].length, { allowComma: true });
  for (const m of src.matchAll(RE_DEF_FUNCTION)) if (!headIn(m)) add(m[1], 'function', m.index, m.index + m[0].length);
  for (const m of src.matchAll(RE_DEF_VAR_FN)) if (!headIn(m)) add(m[1], 'function', m.index, m.index + m[0].length);
  for (const m of src.matchAll(RE_DEF_VAR_OBJ)) if (!headIn(m)) add(m[1], 'object', m.index, m.index + m[0].length);
  for (const m of src.matchAll(RE_DEF_MEMBER)) if (!headIn(m)) {
    const prefix = m[1].slice(0, -1).split('.');
    const last = prefix[prefix.length - 1];
    // `$scope.x`·`this.x` 의 접두어는 소속을 알려주지 않는다. 그때 소속은 감싸는 정의로 정한다.
    const named = !['$scope', '$rootScope', 'this', 'self', 'vm', 'exports', 'module', 'scope', '$ctrl'].includes(last);
    add(m[2], 'member', m.index, m.index + m[0].length, {}, named ? { ownerHint: last } : {});
  }
  for (const m of src.matchAll(RE_DEF_FIELD)) if (!headIn(m)) {
    if (METHOD_NOT_NAMES.has(m[1])) continue;
    add(m[1], 'field', m.index, m.index + m[0].length);
  }
  for (const m of src.matchAll(RE_DEF_PROP)) if (!headIn(m) && !inRanges(typeBlocks, m.index + m[0].length) && !RE_TYPE_TAIL.test(src.slice(m.index, src.indexOf('\n', m.index) >>> 0))) add(m[1].replace(/^['"]|['"]$/g, ''), 'property', m.index, m.index + m[0].length);
  for (const m of src.matchAll(RE_DEF_METHOD_HEAD)) if (!headIn(m)) {
    if (METHOD_NOT_NAMES.has(m[1])) continue;
    const open = methodBody(src, m.index + m[0].length);
    if (open >= 0) push(m[1], 'method', m.index, open, -1, m[1] === 'catch' ? { maybeCatch: true } : {});
  }
  // 등록은 이름 다음에 구현 인자가 온다(`.controller('X', fn)`). 인자가 이름 하나뿐인 것은 조회다 —
  // jQuery `.filter(':nth-child(7)')`, lodash `.filter('depot_no')`, `inputEl.controller('ngModel')`. 이걸 등록으로 잡으면
  // 컨트롤러 범위 안에 "다른 등록" 이 생겨 정상 범위가 의심으로 표시됐다.
  for (const m of src.matchAll(RE_NG_REGISTER)) {
    if (headIn(m) || !/^\s*,/.test(src.slice(m.index + m[0].length, m.index + m[0].length + 40))) continue;
    add(m[2], `ng:${m[1]}`, m.index, m.index + m[0].length, { baseParen: 1, allowComma: true });
  }
  for (const m of src.matchAll(RE_DEF_STATE)) if (!headIn(m)) {
    const d = add(m[1], 'state', m.index, m.index + m[0].length, { baseParen: 1 });
    if (d && d.end) {
      const body = src.slice(starts[d.line - 1], starts[d.end] ?? src.length);
      const url = RE_STATE_URL.exec(body);
      if (url) d.route = url[1];
    }
  }

  // 소속: 이 정의를 감싸는 가장 안쪽 정의. 같은 줄에서 시작하는 것은 감싸지 않는다.
  defs.sort((a, b) => a.line - b.line || byCodePoint(a.name, b.name));
  const open = []; // 줄 순서로 훑으며 아직 닫히지 않은 컨테이너 스택
  for (const d of defs) {
    while (open.length && !(open[open.length - 1].line < d.line && d.line <= open[open.length - 1].end)) open.pop();
    const best = open.length ? open[open.length - 1] : null;
    d.ownerDef = best;
    d.owner = d.ownerHint ?? best?.name ?? null;
    delete d.ownerHint;
    if (d.end && d.end > d.line && isContainerKind(d.kind)) open.push(d);
  }
  // `catch` 메서드는 클래스 바로 안일 때만 남긴다. 그 밖은 줄바꿈 뒤에 쓴 `catch (e) {` 절이다.
  for (let k = defs.length - 1; k >= 0; k--) {
    if (defs[k].maybeCatch && defs[k].ownerDef?.kind !== 'class') defs.splice(k, 1);
    else delete defs[k].maybeCatch;
  }

  // 범위 의심. 스크립트가 감지할 수 있는 범위 오류를 알린다. 세 신호다.
  //   1) 함수류의 범위 안에서 같거나 얕은 들여쓰기의 다른 정의가 시작한다 → 다음 정의까지 늘어났다
  //   2) 함수류의 닫는 `}` 줄 들여쓰기가 시작 줄과 다르다 → 엉뚱한 짝에서 닫혔다(일찍·늦게 모두)
  //   3) 상태·AngularJS 등록의 범위 안에서 같은 종류의 등록이 시작한다 → 등록은 서로 중첩되지 않는다
  for (let a = 0; a < defs.length; a++) {
    const d = defs[a];
    if (!d.end || d.end <= d.line) continue;
    const ind = indentOf(src, starts, d.line);
    if (SUSPECT_KINDS.has(d.kind)) {
      if (d.viaBrace && Math.abs(indentOf(src, starts, d.end) - ind) > 2) { d.suspect = true; continue; }
      for (let b = a + 1; b < defs.length && defs[b].line <= d.end; b++) {
        if (defs[b].line > d.line && indentOf(src, starts, defs[b].line) <= ind) { d.suspect = true; break; }
      }
    } else if (d.kind === 'state' || d.kind.startsWith('ng:')) {
      for (let b = a + 1; b < defs.length && defs[b].line <= d.end; b++) {
        const k = defs[b].kind;
        if (defs[b].line > d.line && (k === 'state' || k.startsWith('ng:'))) { d.suspect = true; break; }
      }
    }
  }

  // 데코레이터를 그것이 붙은 정의에 잇는다. 데코레이터 묶음 바로 다음 코드 줄의 정의만 받는다.
  const target = (m, kinds) => {
    if (inRanges(masked, m.index)) return null;
    // 데코레이터 인자 전체를 괄호 짝으로 건너뛴다. 정규식 매치는 인자 중간에서 끝날 수 있다(`@Processor('q', opts)`).
    const p = src.indexOf('(', m.index);
    const e = p >= 0 ? matchPair(src, p) : -1;
    if (e < 0) return null;
    const line = decoratedLine(src, starts, e + 1);
    return line ? defs.find((d) => d.line === line && kinds.includes(d.kind)) ?? null : null;
  };
  // 접두어를 읽지 못한 컨트롤러(`@Controller(PREFIX)`, `path: ['a', 'b']`, `version: ['1', '2']`)는 라우트를 만들지 않는다.
  // 접두어 없이 합치면 `GET /list` 같은 틀린 경로가 정확 일치로 나온다. 모르면 버린다.
  for (const m of src.matchAll(/@Controller\(/g)) {
    const c = target(m, ['class']);
    if (c) c.prefixUnknown = true;
  }
  for (const m of src.matchAll(RE_NEST_CONTROLLER)) {
    const c = target(m, ['class']);
    if (!c) continue;
    if (m[2] && /\b(?:path|version)\s*:\s*[^'"`\s]/.test(m[2])) continue; // 배열·변수 값
    c.prefixUnknown = false;
    if (m[2]) {
      // 객체형 `@Controller({ version: '1.1', path: 'api/order' })`. 버전은 URI 버전 접두어가 된다.
      c.prefix = /\bpath\s*:\s*['"`]([^'"`]*)['"`]/.exec(m[2])?.[1] ?? '';
      c.ctrlVersion = /\bversion\s*:\s*['"`]([^'"`]+)['"`]/.exec(m[2])?.[1] ?? null;
    } else {
      c.prefix = m[1] ?? '';
    }
  }
  for (const m of src.matchAll(RE_NEST_PROCESSOR)) {
    const c = target(m, ['class']);
    if (c) c.route = m[1];
  }
  for (const m of src.matchAll(RE_NEST_ROUTE)) {
    const d = target(m, ['method']);
    if (!d || d.ownerDef?.prefixUnknown) continue;
    const prefix = d.ownerDef?.prefix ?? '';
    const paths = m[3] !== undefined ? [...m[3].matchAll(/['"`]([^'"`]*)['"`]/g)].map((x) => x[1]) : [m[2] ?? ''];
    // 한 메서드에 라우트 데코레이터를 쌓을 수 있다(`@Get('healthyCheck') @Get('healthy-check')`). 누적한다.
    d.routes = [...(d.routes ?? []), ...paths.map((p) => `${m[1].toUpperCase()} ${`/${[prefix, p].join('/')}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1')}`)];
    d.route = d.routes[0];
    if (d.ownerDef?.ctrlVersion) d.version = d.ownerDef.ctrlVersion;
  }
  // 메서드 단위 `@Version('1.2')` 는 컨트롤러 버전을 덮는다.
  for (const m of src.matchAll(/@Version\(\s*['"`]([^'"`]+)['"`]\s*\)/g)) {
    const d = target(m, ['method']);
    if (d) d.version = m[1];
  }
  for (const m of src.matchAll(RE_NEST_HANDLER)) {
    const d = target(m, ['method']);
    if (d && !d.route) d.route = m[2];
  }
  // ActionHero 의 `this.name = 'pay/pushTaxBill'` 은 그 줄을 감싸는 클래스의 조회 키다.
  if (RE_AH_MARKER.test(src)) {
    for (const m of src.matchAll(RE_AH_ROUTE)) {
      const line = lineAt(starts, m.index);
      const cls = defs.filter((d) => d.kind === 'class' && d.end && d.line < line && line <= d.end).pop();
      if (cls && !cls.route) cls.route = m[1];
    }
  }

  // 5. 데코레이터가 붙은 정의는 범위를 첫 데코레이터 줄부터 낸다. Nest 핸들러의 인가(`@Authenticate`·`@UseGuards`·`@Public`)는
  //    메서드 머리 위에 있어서, 머리부터 읽으면 security-review 가 인가 판정 재료 없이 판단했다.
  for (const m of src.matchAll(/^[ \t]*@[A-Za-z_$]/gm)) {
    if (headIn(m)) continue;
    const at = m.index + m[0].length - 2;
    const name = /^@[A-Za-z_$][\w$.]*/.exec(src.slice(at, at + 200));
    if (!name) continue;
    let i = at + name[0].length;
    while (src[i] === ' ' || src[i] === '\t') i++;
    if (src[i] === '(') { const e = matchPair(src, i); if (e < 0) continue; i = e + 1; }
    const line = decoratedLine(src, starts, i);
    const d = line && defs.find((x) => x.line === line && (x.kind === 'method' || x.kind === 'class' || x.kind === 'field'));
    if (!d) continue;
    const from = lineAt(starts, at);
    if (from < d.line && (!d.from || from < d.from)) d.from = from;
  }
  for (const d of defs) { delete d.ownerDef; delete d.prefix; delete d.ctrlVersion; delete d.viaBrace; delete d.prefixUnknown; }
  return defs;
}

// ── import 추출과 해석 ───────────────────────────────────────────────────
const RE_IMPORT_FROM = /(?:^|[\s;}])import\s+[^'";]*?from\s*['"]([^'"]+)['"]/g;
const RE_IMPORT_BARE = /(?:^|[\s;}])import\s*['"]([^'"]+)['"]/g;
const RE_IMPORT_DYNAMIC = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
const RE_REEXPORT_FROM = /(?:^|[\s;}])export\s+(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^}]*\})\s*from\s*['"]([^'"]+)['"]/g;
const RE_REQUIRE = /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g;

/** 파일 본문에서 import 대상 문자열을 모은다. */
function extractImports(src: string) {
  const specs = new Set<string>();
  for (const re of [RE_IMPORT_FROM, RE_IMPORT_BARE, RE_IMPORT_DYNAMIC, RE_REEXPORT_FROM, RE_REQUIRE]) {
    for (const m of src.matchAll(re)) specs.add(m[1]);
  }
  return [...specs];
}

/**
 * jsonc 를 JSON 으로 정리한다. 주석 제거와 트레일링 콤마 제거를 **문자열을 인식하며** 수행한다.
 *
 * 정규식으로 하면 안 된다. tsconfig 의 경로 별칭 `"@modules/*": ["modules/*"]` 에 든 `/*` 를
 * 블록 주석 시작으로 오인해 파일 뒷부분을 통째로 삼킨다. 그러면 파싱이 실패하고 모든 별칭
 * import 가 외부 패키지로 분류되어 모듈 의존 관계가 빈 표로 나온다.
 */
function stripJsonc(text: string): string {
  let out = "";
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      out += c;
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 1; // for 루프의 i++ 와 합쳐 '*/' 를 건너뛴다
      continue;
    }
    if (c === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === "}" || text[j] === "]") continue; // 트레일링 콤마는 버린다
    }
    out += c;
  }
  return out;
}

/**
 * tsconfig.json 의 `baseUrl`·`paths` 를 읽어 비상대 경로 해석기를 만든다. 없으면 빈 배열.
 *
 * 이게 없으면 Nest·Next 프로젝트의 `@types`·`@modules/*` 형태 import 가 전부
 * 외부 패키지로 잡혀 모듈 의존 관계가 비게 된다.
 */
function loadTsconfigOptions(file: string, seen = new Set<string>()): any {
  const abs = path.resolve(file);
  if (seen.has(abs) || !fs.existsSync(abs)) return {}; // 순환 참조 방지
  seen.add(abs);

  let cfg: any;
  try {
    cfg = JSON.parse(stripJsonc(fs.readFileSync(abs, "utf8")));
  } catch {
    return {};
  }

  // `extends` 를 재귀로 먼저 병합한다. 자식이 부모를 덮어쓴다.
  // 상속을 무시하면 base tsconfig 에만 alias 를 둔 프로젝트에서 모듈 의존 관계가 빈다.
  // 상대 경로만 따라간다. 패키지 이름(`@tsconfig/node20/tsconfig.json` 등)은 지원하지 않는다.
  let inherited: any = {};
  const ext = cfg?.extends;
  const chain = Array.isArray(ext) ? ext : (ext ? [ext] : []);
  for (const e of chain) {
    if (typeof e !== "string" || !e.startsWith(".")) continue;
    const target = path.resolve(path.dirname(abs), e.endsWith(".json") ? e : `${e}.json`);
    const parent = loadTsconfigOptions(target, seen);
    // `paths` 는 얕은 병합이 아니라 통째로 교체되는 것이 tsc 동작이다.
    inherited = { ...inherited, ...parent };
  }

  const own = cfg?.compilerOptions ?? {};
  const merged = { ...inherited, ...own };
  // 경로 값은 그 파일 기준 상대이므로, 프로젝트 루트 기준으로 다시 계산해 둔다.
  if (own.baseUrl !== undefined) merged.__baseDir = path.dirname(abs);
  else if (inherited.__baseDir) merged.__baseDir = inherited.__baseDir;
  return merged;
}

function loadPathResolvers() {
  const file = path.join(PROJECT_ROOT, "tsconfig.json");
  if (!fs.existsSync(file)) return [] as Array<(spec: string) => string | null>;
  const co = loadTsconfigOptions(file);
  if (co.baseUrl !== undefined && co.__baseDir && path.resolve(co.__baseDir) !== path.resolve(PROJECT_ROOT)) {
    // baseUrl 이 루트가 아닌 tsconfig 에서 왔으면 그 위치 기준으로 접두어를 보정한다.
    const rel = toPosix(path.relative(PROJECT_ROOT, path.resolve(co.__baseDir, co.baseUrl)));
    co.baseUrl = rel === "" ? "." : rel;
  }
  const baseUrl = co.baseUrl ? toPosix(path.normalize(co.baseUrl)).replace(/^\.\/?/, "").replace(/\/$/, "") : null;
  const join = (...xs: (string | null | undefined)[]) => xs.filter(Boolean).join("/").replace(/\/+/g, "/");

  const resolvers: Array<(spec: string) => string | null> = [];
  for (const [pattern, targets] of Object.entries(co.paths ?? {})) {
    const starred = pattern.endsWith("/*");
    const head = starred ? pattern.slice(0, -2) : pattern;
    for (const target of Array.isArray(targets) ? targets : [targets]) {
      const tHead = ((starred ? (target as string).replace(/\/\*$/, "") : (target as string))).replace(/^\.\//, "");
      resolvers.push((spec: string) => {
        if (starred) {
          if (!spec.startsWith(`${head}/`)) return null;
          return join(baseUrl, tHead, spec.slice(head.length + 1));
        }
        return spec === head ? join(baseUrl, tHead) : null;
      });
    }
  }
  // baseUrl 단독 해석은 paths 다음에 시도한다. paths 가 더 구체적이다.
  if (baseUrl !== null) resolvers.push((spec: string) => join(baseUrl, spec));
  return resolvers;
}

const RESOLVE_EXT = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue"];

/** 후보 경로를 실제 파일 집합에 맞춰 확정한다. 확장자 생략·index 파일을 시도한다. */
function resolveCandidate(candidate: string, fileSet: Set<string>): string | null {
  const c = candidate.replace(/^\.\//, "");
  for (const ext of RESOLVE_EXT) {
    if (fileSet.has(c + ext)) return c + ext;
  }
  for (const ext of RESOLVE_EXT.slice(1)) {
    if (fileSet.has(`${c}/index${ext}`)) return `${c}/index${ext}`;
  }
  return null;
}

/**
 * import 문자열을 프로젝트 내부 파일 경로로 해석한다.
 * 해석되면 내부 의존, 안 되면 외부 패키지로 본다.
 */
function resolveImport(fromFile: string, spec: string, fileSet: Set<string>, resolvers: Array<(spec: string) => string | null>): string | null {
  if (spec.startsWith(".")) {
    const abs = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec));
    return resolveCandidate(abs, fileSet);
  }
  for (const r of resolvers) {
    const cand = r(spec);
    if (!cand) continue;
    const hit = resolveCandidate(cand, fileSet);
    if (hit) return hit;
  }
  return null;
}

/** 외부 패키지 이름을 정규화한다. `@scope/pkg/sub` → `@scope/pkg`, `lodash/get` → `lodash` */
function packageName(spec: string): string {
  if (spec.startsWith("node:")) return spec;
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

// ── 정찰 (--survey) ─────────────────────────────────────────────────────
//
// 모듈 맵을 확정하기 **전에** 필요한 재료만 낸다.
//
// 이 모드가 따로 있는 이유. 나머지 모드는 `index.md` 의 모듈 맵을 입력으로 받으므로 위키가
// 없으면 아무것도 하지 못한다. 그런데 모듈 맵을 처음 쓰는 시점에 가장 필요한 것이 "디렉터리별로
// 소스가 몇 개인가" 와 "어디가 서드파티·빌드 산출물인가" 다. 둘 다 코드에서 기계적으로 도출되므로
// 에이전트가 워크스페이스를 훑어 추정할 일이 아니다. 그 추정 비용이 정찰 모드가 없앤 비용이다.
//
// **판단은 하지 않는다.** 서드파티 여부를 확정하거나 모듈 경계를 제안하지 않고 근거만 낸다.
// 디렉터리 이름으로 추측하지도 않는다(`HARD_EXCLUDE_DIRS` 주석대로 `lib`·`public`·`static` 은
// 프로젝트마다 의미가 갈린다). 아래 신호는 전부 파일 내용과 크기에서 나온 것이다.

/** `looksGenerated` 의 사유에서 가변 수치를 떼어내 집계 가능한 종류 이름으로 만든다. */
const genKind = (reason) => reason.replace(/\s*\(.*$/, '').replace(/\s*\d+KB$/, '').trim();

/**
 * 소스 파일 수를 조상 디렉터리로 누적한다. `maxDepth` 까지만 펼친다.
 *
 * 깊이를 자르는 것은 표시만이고 집계는 자르지 않는다. 깊이 3 노드의 수는 그 아래 전체를
 * 포함한다. 그래야 "`src/api` 아래 340개" 라는 모듈 경계 판단이 나온다.
 */
function rollupDirs(files, maxDepth) {
  const counts = new Map();
  let rootFiles = 0;
  for (const f of files) {
    const parts = f.split('/');
    if (parts.length === 1) { rootFiles++; continue; }
    const limit = Math.min(parts.length - 1, maxDepth);
    for (let i = 1; i <= limit; i++) {
      const dir = parts.slice(0, i).join('/');
      counts.set(dir, (counts.get(dir) ?? 0) + 1);
    }
  }
  const dirs = [...counts.keys()].sort(byCodePoint)
    .map((dir) => ({ dir, count: counts.get(dir), depth: dir.split('/').length - 1 }));
  return { dirs, rootFiles };
}

/**
 * 디렉터리별로 서드파티·빌드 산출물 신호를 센다.
 *
 * 신호는 세 가지다. **`.mapignore` 로 이미 제외된 것은 세지 않는다** — 사용자가 판정을 끝낸
 * 경로이므로 후보로 다시 올리면 같은 결정을 반복하게 된다.
 */
function surveySignals(files, excludedPaths) {
  const stats = new Map();
  const at = (dir) => {
    let s = stats.get(dir);
    if (!s) {
      s = { dir, source: 0, generated: 0, oversized: 0, unreadable: 0, minified: 0, kinds: new Map() };
      stats.set(dir, s);
    }
    return s;
  };

  for (const f of files) {
    const s = at(dirOf(f));
    s.source++;
    const abs = path.join(PROJECT_ROOT, f);
    let stat;
    try { stat = fs.statSync(abs); } catch { s.unreadable++; continue; }
    // 크기 초과는 읽지 않고 신호로만 센다. 정식 실행도 이 파일을 건너뛰므로 판정 기준이 같다.
    if (stat.size > MAX_FILE_BYTES) { s.oversized++; continue; }
    let src;
    try { src = fs.readFileSync(abs, 'utf8'); } catch { s.unreadable++; continue; }
    const reason = looksGenerated(src);
    if (reason) {
      s.generated++;
      const k = genKind(reason);
      s.kinds.set(k, (s.kinds.get(k) ?? 0) + 1);
    }
  }
  // 번들(`.min.js`)은 `collectFiles` 가 이미 뺐으므로 `files` 에 없다. 경로를 따로 받아 센다.
  for (const f of excludedPaths.minified) at(dirOf(f)).minified++;

  return [...stats.values()]
    .map((s) => ({
      dir: s.dir,
      source: s.source,
      generated: s.generated,
      oversized: s.oversized,
      unreadable: s.unreadable,
      minified: s.minified,
      kinds: [...s.kinds.keys()].sort(byCodePoint),
      signal: s.generated + s.oversized + s.minified,
    }))
    .filter((s) => s.signal > 0)
    .sort((a, b) => b.signal - a.signal || byCodePoint(a.dir, b.dir));
}

function survey() {
  const { files, excluded, excludedPaths, source, mapignoreRules, warnings } =
    collectFiles({ trackExcluded: true });

  const depth = Number.parseInt(OPT.surveyDepth ?? '', 10);
  let maxDepth = SURVEY_DEPTH;
  if (OPT.surveyDepth !== undefined) {
    if (Number.isInteger(depth) && depth >= 1) maxDepth = depth;
    else warnings.push(`--depth 값이 1 이상의 정수가 아닙니다: "${OPT.surveyDepth}" — 기본값 ${SURVEY_DEPTH} 을 씁니다.`);
  }

  // 정식 실행과 같은 기준으로 중단한다. 여기서 빈 결과를 내면 지원 범위 밖 스택에서
  // "디렉터리가 하나도 없다" 는 잘못된 재료로 모듈 맵을 짜게 된다.
  if (files.length === 0) {
    return { error: 'unsupported-or-empty', excluded, source, mapignoreRules, warnings };
  }

  return {
    ...rollupDirs(files, maxDepth),
    candidates: surveySignals(files, excludedPaths),
    fileCount: files.length,
    maxDepth,
    excluded,
    source,
    mapignoreRules,
    warnings,
    hasWiki: fs.existsSync(INDEX_MD),
  };
}

// ── 분석 ────────────────────────────────────────────────────────────────
function analyze(): any {
  const { files, excluded, source, mapignoreRules, warnings } = collectFiles();

  const indexText = fs.readFileSync(INDEX_MD, "utf8");
  const { modules, order, patterns } = parseModuleMap(indexText, (m) => warnings.push(m));
  if (!modules.size) return { error: "no-module-map" };

  // 모듈 맵은 있는데 지원 확장자 소스가 하나도 없다 → 지원 범위 밖 스택이거나 빈 프로젝트.
  // **아무것도 쓰지 않고 중단한다.** 여기서 진행하면 Java·Python 프로젝트에서 기존
  // `generated/` 가 빈 내용으로 덮이고, 그 빈 인덱스가 최신처럼 읽힌다.
  // 진짜 빈 프로젝트와 미지원 스택을 구분할 수 없으므로 안전한 쪽을 택한다.
  if (files.length === 0) {
    return { error: "unsupported-or-empty", excluded, source, mapignoreRules, warnings };
  }

  const fileSet = new Set(files);
  const resolvers = loadPathResolvers();

  // 파일 → 모듈 판정. `patterns` 는 구체성 내림차순이라 하위 경로 패턴이 부모를 이긴다.
  const moduleOf = new Map<string, string>();
  const unmapped: string[] = [];
  for (const f of files) {
    const hit = patterns.find((p) => p.re.test(f));
    if (hit) moduleOf.set(f, hit.name);
    else unmapped.push(f);
  }

  const targets = OPT.onlyModule ? [OPT.onlyModule] : order;
  if (OPT.onlyModule && !modules.has(OPT.onlyModule)) {
    return { error: "unknown-module", known: order };
  }

  const result = new Map<string, any>(); // 모듈명 -> 분석 결과
  const edges = new Map<string, Set<string>>();  // 모듈명 -> Set(사용하는 모듈)
  const skipped = { generated: 0, tooLarge: 0, unreadable: 0 };
  const edgeStats = { import: 0, di: 0 };

  // 런타임 DI 는 파일을 다 읽은 뒤에야 이을 수 있다. 등록 지점이 참조 지점보다 뒤에 있을 수 있어서다.
  const diRegistry = new Map<string, string>(); // 등록 이름 -> 등록한 파일
  const diRefs: Array<{ owner: string; names: Set<string> }> = [];

  for (const name of targets) {
    result.set(name, {
      name, desc: modules.get(name).desc, globs: modules.get(name).globs,
      files: [] as any[], scanned: 0, withSymbols: 0, tests: 0, sideEffect: 0,
      externals: new Map<string, number>(), unresolved: new Map<string, number>(), skipped: [] as any[],
    });
    edges.set(name, new Set());
  }

  for (const [file, owner] of moduleOf) {
    if (!result.has(owner)) continue;
    const bucket = result.get(owner);

    // 테스트 파일은 개수만 세고 심볼·의존 분석에서 뺀다.
    if (isTestFile(file)) { bucket.tests++; continue; }

    // 건너뛴 파일은 **경로와 소유 모듈까지 남긴다.** 전역 개수만 세면 그 파일이
    // 모듈 파일 목록·tree·커버리지에서 조용히 사라져, 인덱스가 완전한 것처럼 읽힌다.
    let stat;
    try { stat = fs.statSync(path.join(PROJECT_ROOT, file)); } catch {
      skipped.unreadable++; bucket.skipped.push({ path: file, why: "읽기 실패" }); continue;
    }
    if (stat.size > MAX_FILE_BYTES) {
      skipped.tooLarge++;
      bucket.skipped.push({ path: file, why: `크기 초과 (${Math.round(stat.size / 1024)}KB)` });
      continue;
    }

    let src: string;
    try { src = fs.readFileSync(path.join(PROJECT_ROOT, file), "utf8"); } catch {
      skipped.unreadable++; bucket.skipped.push({ path: file, why: "읽기 실패" }); continue;
    }
    const gen = looksGenerated(src);
    if (gen) { skipped.generated++; bucket.skipped.push({ path: file, why: gen }); continue; }

    bucket.scanned++;
    const symbols = extractSymbols(src);
    if (symbols.length) bucket.withSymbols++;
    else if (!RE_LOOSE_EXPORT.test(src)) bucket.sideEffect++;
    bucket.files.push({ path: file, symbols, sideEffect: !symbols.length && !RE_LOOSE_EXPORT.test(src) });

    for (const spec of extractImports(src)) {
      const internal = resolveImport(file, spec, fileSet, resolvers);
      if (internal) {
        const target = moduleOf.get(internal);
        if (target && target !== owner && !edges.get(owner)!.has(target)) {
          edges.get(owner)!.add(target);
          edgeStats.import++;
        }
      } else if (spec.startsWith(".")) {
        // **상대 경로인데 해석되지 않은 것은 외부 패키지가 아니다.**
        // 그냥 `packageName()` 에 넣으면 `./types`·`./style.css` 가 전부 `.` 이라는
        // 가짜 패키지로 집계돼 외부 의존성 표를 오염시킨다.
        // 지원 확장자 밖(css·json·asset)이거나 배제된 파일을 가리키는 경우다.
        bucket.unresolved.set(spec, (bucket.unresolved.get(spec) ?? 0) + 1);
      } else {
        const pkg = packageName(spec);
        bucket.externals.set(pkg, (bucket.externals.get(pkg) ?? 0) + 1);
      }
    }

    // 런타임 DI: 등록과 참조를 모아두고 루프가 끝난 뒤 잇는다.
    for (const m of src.matchAll(RE_DI_REGISTER)) {
      if (!diRegistry.has(m[1])) diRegistry.set(m[1], file);
    }
    const refs = new Set<string>();
    for (const m of src.matchAll(RE_DI_REFERENCE)) refs.add(m[1]);
    if (refs.size) diRefs.push({ owner, names: refs });
  }

  // 등록 이름이 이 저장소 안에서 발견된 것만 잇는다.
  // 프레임워크 코어가 제공하는 이름(`api.config` 등)은 레지스트리에 없어 자동으로 걸러진다.
  for (const { owner, names } of diRefs) {
    if (!edges.has(owner)) continue;
    for (const name of names) {
      const target = moduleOf.get(diRegistry.get(name) ?? "");
      if (target && target !== owner && !edges.get(owner)!.has(target)) {
        edges.get(owner)!.add(target);
        edgeStats.di++;
      }
    }
  }

  for (const b of result.values()) b.files.sort((a: any, c: any) => byCodePoint(a.path, c.path));
  unmapped.sort();

  return {
    modules, order, targets, result, edges, unmapped, excluded, skipped, source,
    edgeStats, diRegistered: diRegistry.size, mapignoreRules, warnings,
    fileCount: files.length,
  };
}

// ── 산출물 렌더링 ────────────────────────────────────────────────────────
const HEADER = [
  "<!-- 자동 생성 — 직접 수정 금지. `spec_codebase_map` 도구로 재생성한다. -->",
  "<!-- 코드 위치를 찾는 색인이며 동작의 근거가 아니다. 정확한 동작은 항상 실제 코드로 확인한다. -->",
].join("\n");

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
/**
 * 파일 목록을 디렉터리별로 묶어 개수 내림차순으로 돌려준다.
 *
 * 미분류 판정의 단위는 파일이 아니라 디렉터리다. "openapi/v1.0/work 아래 22개" 를 보면
 * work 모듈의 누락 경로임이 바로 드러나지만, 파일 118줄을 훑어서는 그 판단이 나오지 않는다.
 */
function groupByDir(files: string[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const f of files) counts.set(dirOf(f), (counts.get(dirOf(f)) ?? 0) + 1);
  // 동수 타이브레이커도 `byCodePoint` 를 쓴다. `localeCompare` 는 실행 환경의 locale 에 따라
  // 순서가 달라지고, 이 결과가 `summary.md` 에 그대로 렌더되므로 산출물이 비결정적이 된다.
  return [...counts].sort((a, b) => b[1] - a[1] || byCodePoint(a[0], b[0]));
}

// 커버리지 분모. 사이드이펙트 전용 파일은 내보낼 것이 없으므로 제외한다.
const coverageBase = (b: any) => b.scanned - b.sideEffect;

function renderSummary(a: any): string {
  const rows = a.targets.map((name: string) => {
    const b = a.result.get(name);
    const d = coverageBase(b);
    const cov = d ? `${b.withSymbols} (${pct(b.withSymbols, d)}%)` : "해당 없음";
    const flag = b.skipped.length ? ` ⚠건너뜀 ${b.skipped.length}` : "";
    return `| ${name} | ${b.scanned} | ${b.tests} | ${b.sideEffect} | ${cov}${flag} |`;
  });

  const out = [
    HEADER, "", "# 생성 인덱스 요약", "",
    "## 스캔 범위", "",
    `- 파일 목록 출처: ${a.source}`,
    `- 스캔 대상 소스 파일: ${a.fileCount}개`,
    `- 소스 확장자 파일 중 제외: 배제 디렉터리 ${a.excluded.hard}개 · 타입 선언(\`.d.ts\`) ${a.excluded.declaration}개 · 번들(\`.min.js\`) ${a.excluded.minified}개`,
    a.mapignoreRules
      ? `- \`.mapignore\` (규칙 ${a.mapignoreRules}개): ${a.excluded.mapignore}개 제외`
      : "- `.mapignore`: 없음 (프로젝트별 배제가 필요하면 `ai-spec/_codebase/.mapignore` 를 만든다)",
    `- 건너뜀: 생성물 판정 ${a.skipped.generated}개 · 크기 초과 ${a.skipped.tooLarge}개 · 읽기 실패 ${a.skipped.unreadable}개`,
    `- 의존 엣지: import ${a.edgeStats.import}건 · 런타임 DI ${a.edgeStats.di}건`,
    "",
    "## 모듈별 심볼 추출 커버리지", "",
    "커버리지가 낮은 모듈은 정규식으로 잡히지 않는 등록 방식을 쓰는 것이다.",
    "**심볼이 없다는 뜻이 아니다.** 그 모듈은 `R3` 2단계(직접 탐색)로 확인한다.",
    "",
    "분모에서 두 종류를 뺀다. 남겨두면 볼 것도 없는 모듈이 저커버리지로 집계된다.",
    "",
    "- **테스트**: 대개 아무것도 export 하지 않는다",
    "- **사이드이펙트**: 내보내려는 흔적 자체가 없다 (webpack 엔트리, `prototype` 확장, 설정 블록)",
    "",
    "`추출대상` 은 **테스트를 이미 제외한 수**이고 커버리지 분모는 `추출대상 - 사이드이펙트` 다.",
    "모듈이 가진 총 파일 수를 보려면 `추출대상 + 테스트` 를 더한다.",
    "",
    "| 모듈 | 추출대상 | 테스트 | 사이드이펙트 | 심볼 추출됨 |",
    "|------|----------|--------|--------------|-------------|",
    ...rows,
    "",
  ];

  out.push("## 미분류 파일", "");
  if (!a.unmapped.length) {
    out.push("- 없음. 모든 소스 파일이 모듈 맵 패턴에 매칭됐다.", "");
  } else {
    const dirs = groupByDir(a.unmapped);
    out.push(
      `모듈 맵의 어느 경로 패턴에도 걸리지 않은 파일 ${a.unmapped.length}개다. 사람이 둘 중 하나로 판정한다.`,
      "",
      "- 인덱스에 필요하다 → `index.md` 의 \"모듈 맵\" 에 행을 추가한다",
      "- 소스가 아니다(서드파티·배포용 자산) → `ai-spec/_codebase/.mapignore` 에 경로를 적는다",
      "",
      `### 디렉터리별 (${dirs.length}개)`,
      "",
      "판정 단위는 디렉터리다. 한 디렉터리가 통째로 빠져 있으면 대개 기존 모듈의 누락 경로다.",
      "",
      "| 디렉터리 | 개수 |",
      "|----------|------|",
      ...dirs.map(([dir, n]) => `| \`${dir}\` | ${n} |`),
      "",
      "### 파일",
      "",
      ...a.unmapped.slice(0, 100).map((f: string) => `- \`${f}\``),
    );
    if (a.unmapped.length > 100) {
      out.push(
        `- ... 외 ${a.unmapped.length - 100}개`,
        "",
        "전체 목록은 `spec_codebase_map` 도구를 `unmapped: true` 로 호출해 확인한다. (파일을 쓰지 않는 진단 모드)",
      );
    }
    out.push("");
  }
  return `${out.join("\n").trimEnd()}\n`;
}

function renderDependencies(a: any): string {
  // 역방향 엣지는 정방향에서 계산한다. 한 곳에서만 관리해야 그래프가 모순되지 않는다.
  const usedBy = new Map<string, Set<string>>(a.order.map((n: string) => [n, new Set<string>()]));
  for (const [from, tos] of a.edges) {
    for (const to of tos as Set<string>) {
      if (!usedBy.has(to)) usedBy.set(to, new Set());
      usedBy.get(to)!.add(from);
    }
  }
  const fmt = (s?: Set<string>) => (s && s.size ? [...s].sort().join(", ") : "-");

  return `${[
    HEADER, "", "# 모듈 의존 관계", "",
    "모듈 간 의존 관계(module→module 엣지)의 SSOT 다. `modules/<모듈>.md` 에는 적지 않는다.",
    "",
    `엣지 출처: 내부 import 해석 ${a.edgeStats.import}건 · 런타임 DI 해석 ${a.edgeStats.di}건`
    + (a.diRegistered ? ` (등록 이름 ${a.diRegistered}개 발견)` : ""),
    "",
    "**잡지 못하는 것.** 문자열로 조립한 동적 경로, 그리고 함수 파라미터 이름으로 주입되는",
    "AngularJS 의존성. 표가 비어 있어도 결합이 없다는 뜻이 아니다.",
    "",
    "| 모듈 | 이 모듈이 사용하는 모듈 | 이 모듈을 사용하는 모듈 |",
    "|------|------------------------|------------------------|",
    ...a.targets.map((n: string) => `| ${n} | ${fmt(a.edges.get(n))} | ${fmt(usedBy.get(n))} |`),
    "",
  ].join("\n").trimEnd()}\n`;
}

function renderTree(a: any): string {
  // 소스 파일을 담은 디렉터리만, 하위 파일 수와 함께 낸다.
  const counts = new Map<string, number>();
  for (const b of a.result.values()) {
    for (const f of b.files) {
      const parts = f.path.split("/");
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join("/");
        counts.set(dir, (counts.get(dir) ?? 0) + 1);
      }
    }
  }
  const dirs = [...counts.keys()].sort();
  const lines = dirs.map((d) => {
    const depth = d.split("/").length - 1;
    return `${"  ".repeat(depth)}${d.split("/").pop()}/  (${counts.get(d)})`;
  });

  return `${[
    HEADER, "", "# 디렉토리 구조", "",
    "소스 파일을 담은 디렉터리만 나열한다. 괄호 안은 하위 소스 파일 수다.",
    "", "```", ...lines, "```", "",
  ].join("\n").trimEnd()}\n`;
}

function renderModule(a: any, name: string): string {
  const b = a.result.get(name);
  const out: string[] = [HEADER, "", `# ${name} 모듈 — 생성 인덱스`, ""];
  if (b.desc) out.push(b.desc, "");
  out.push(
    `- 경로 패턴: ${b.globs.map((g: string) => `\`${g}\``).join(", ")}`,
    `- 추출 커버리지: 대상 ${coverageBase(b)}개 중 ${b.withSymbols}개에서 심볼 추출`
    + `${coverageBase(b) ? ` (${pct(b.withSymbols, coverageBase(b))}%)` : " — 대상 없음"}`
    + (b.tests ? ` · 테스트 ${b.tests}개 제외` : "")
    + (b.sideEffect ? ` · 사이드이펙트 ${b.sideEffect}개 제외` : ""),
    "",
    `> 이 모듈의 **역할·모듈 패턴**은 \`../../modules/${name}.md\` 가 정본이다. 여기에는 적지 않는다.`,
    "",
    "## 파일과 심볼", "",
  );

  if (!b.files.length) {
    out.push("- 대상 파일 없음", "");
  } else {
    out.push("| 파일 | 심볼 |", "|------|------|");
    for (const f of b.files) {
      // 프레임워크 어댑터로 잡은 심볼은 종류를 함께 보인다. 일반 export 와 성격이 다르다.
      const label = (s: any) => (s.kind.startsWith("ng:") ? ` _(${s.kind.slice(3)})_`
        : s.kind === "route" ? " _(route)_" : "");
      const syms = f.symbols.length
        ? f.symbols.map((s: any) => `\`${s.name}\`${label(s)}`).join(", ")
        : (f.sideEffect ? "_사이드이펙트만_" : "_추출 없음_");
      out.push(`| \`${f.path}\` | ${syms} |`);
    }
    out.push("");
  }

  out.push("## 외부 의존성", "");
  const ext = [...b.externals.entries()].sort((x: any, y: any) => y[1] - x[1] || byCodePoint(x[0], y[0]));
  if (!ext.length) {
    out.push("- 없음", "");
  } else {
    out.push("| 패키지 | 참조 수 |", "|--------|---------|",
      ...ext.map(([p, n]: any) => `| \`${p}\` | ${n} |`), "");
  }

  // 해석되지 않은 상대 import. 외부 의존성과 섞지 않는다.
  const unres = [...b.unresolved.entries()].sort((x: any, y: any) => y[1] - x[1] || byCodePoint(x[0], y[0]));
  if (unres.length) {
    out.push("## 해석되지 않은 상대 import", "",
      "상대 경로인데 지원 확장자 파일로 해석되지 않았다. CSS·JSON·asset 이거나 배제된 파일이다.",
      "**외부 패키지가 아니므로 위 표에 넣지 않는다.**", "",
      "| 대상 | 참조 수 |", "|------|---------|",
      ...unres.slice(0, 30).map(([p, n]: any) => `| \`${p}\` | ${n} |`), "");
    if (unres.length > 30) out.push(`- ... 외 ${unres.length - 30}개`, "");
  }

  if (b.skipped.length) {
    out.push("## 분석에서 건너뛴 파일", "",
      "**이 모듈의 인덱스는 완전하지 않다.** 아래 파일은 심볼·의존 분석에 들어가지 않았으므로,",
      "관련 작업에서는 실제 코드를 직접 확인한다.", "",
      "| 파일 | 이유 |", "|------|------|",
      ...b.skipped.map((s: any) => `| \`${s.path}\` | ${s.why} |`), "");
  }
  return `${out.join("\n").trimEnd()}\n`;
}

// ── 기록 ────────────────────────────────────────────────────────────────
/**
 * 임시 파일에 쓴 뒤 rename 으로 교체한다. 목표 경로에 직접 쓰지 않는다.
 *
 * 규칙이 모든 트리거에 "읽기 직전 매번 재생성" 을 지시하므로(codebase-wiki-authoring 의
 * `모든 트리거 공통 — 인덱스 재생성`) 한 워크스페이스에서 두 세션이 이 도구를 동시에
 * 호출하는 상황이 드물지 않다. `writeFileSync` 는 truncate 후 write 이라 그 사이에 읽는 쪽이
 * **잘린 markdown** 을 본다. 표가 중간에서 끊긴 파일은 파싱 에러를 내지 않고 그대로 읽히므로
 * 에이전트가 "이 모듈에는 파일이 3개뿐" 같은 조용히 틀린 판단을 한다. rename 은 원자적이라
 * 읽는 쪽이 항상 이전 내용이나 새 내용 중 하나를 온전히 본다.
 *
 * **락은 두지 않는다.** 산출물이 결정적이라 동시 실행의 결과가 서로 같고, 위 보장이면
 * 충분하다. 락은 이 이득 없이 교착과 잔여 lockfile 만 추가한다.
 *
 * tmp 이름에 pid 를 넣어 동시 실행끼리 서로의 임시 파일을 덮지 않게 한다.
 * rename 이 실패하면(권한·다른 볼륨) tmp 를 지우고 예외를 올린다. 반쪽 산출물을 남기는 것보다
 * 도구가 실패하는 편이 안전하다 — 실패는 로그에 드러나고 폴백(직접 탐색)으로 이어진다.
 *
 * **남은 `*.tmp` 를 청소하는 코드를 넣지 않는다.** 하드 킬로 잔여물이 생길 수는 있지만,
 * 청소 스윕은 지금 돌고 있는 다른 프로세스의 tmp 를 지워 그쪽 rename 을 실패시킨다.
 * 이 함수가 지키려던 동시 실행을 스윕이 되살려 깨뜨리는 셈이다. pid 생존 확인도 pid 재사용
 * 때문에 여전히 racy 하다. 잔여 tmp 는 다음 정상 실행이 덮고, 그 사이에도 `.md` 산출물은 온전하다.
 */
function writeAtomic(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

function writeIfChanged(file: string, content: string, stats: any) {
  let prev: string | null = null;
  try { prev = fs.readFileSync(file, "utf8"); } catch { /* 없으면 신규 */ }
  if (prev === content) { stats.unchanged++; return; }
  if (OPT.dryRun) { stats.written++; return; }
  writeAtomic(file, content);
  stats.written++;
}

/**
 * 지원 확장자 소스가 0개일 때의 보고. 정식 실행과 정찰이 같은 문구·같은 `error` 값을 쓴다.
 * 갈라놓으면 호출하는 쪽(스킬·규칙의 폴백 절차)이 모드마다 다른 신호를 해석해야 한다.
 */
function reportUnsupportedOrEmpty(a) {
  const reason = '지원 확장자 소스 파일이 0개입니다'
    + ` (대상: ${[...SOURCE_EXT].join(' ')})`;
  if (OPT.json) {
    echo(JSON.stringify({
      ok: false, error: 'unsupported-or-empty', reason,
      files: 0, wrote: false, source: a.source,
      excluded: a.excluded, warnings: a.warnings,
      hint: 'generated/ 를 만들거나 고치지 않았습니다. 코드 위치는 직접 탐색으로 확인하세요.',
    }, null, 2));
    return;
  }
  for (const w of a.warnings) log(`⚠ ${w}`);
  log(`파일 목록: ${a.source}`);
  log(`⚠ ${reason}`);
  log('  지원 범위 밖 스택이거나 빈 프로젝트입니다. **generated/ 를 만들거나 고치지 않았습니다.**');
  log('  기존 인덱스가 있으면 그대로 보존됩니다. 코드 위치는 직접 탐색으로 확인하세요.');
  if (a.excluded.mapignore) log(`  참고: .mapignore 로 ${a.excluded.mapignore}개가 제외됐습니다. 규칙이 과도한지 확인하세요.`);
  if (a.excluded.hard) log(`  참고: 배제 디렉터리로 ${a.excluded.hard}개가 제외됐습니다.`);
}

/** `--survey` 결과를 stdout 으로 낸다. 파일을 쓰지 않는다. */
function reportSurvey(a, ms) {
  if (OPT.json) {
    echo(JSON.stringify({
      ok: true, mode: 'survey', wrote: false, ms,
      source: a.source, files: a.fileCount, hasWiki: a.hasWiki,
      maxDepth: a.maxDepth, rootFiles: a.rootFiles,
      excluded: a.excluded, mapignoreRules: a.mapignoreRules,
      dirs: a.dirs,
      candidates: a.candidates,
      warnings: a.warnings,
    }, null, 2));
    return;
  }

  for (const w of a.warnings) log(`⚠ ${w}`);
  log('정찰 모드 — 파일을 쓰지 않습니다. 모듈 경계와 `.mapignore` 는 이 결과를 보고 사람이 판정합니다.');
  log(`파일 목록: ${a.source}`);
  log(`소스 ${a.fileCount}개 · 디렉터리 ${a.dirs.length}개(깊이 ${a.maxDepth} 까지) · ${ms}ms`);
  log(`제외: 배제 디렉터리 ${a.excluded.hard}개 · 타입 선언 ${a.excluded.declaration}개 · 번들 ${a.excluded.minified}개`
    + (a.mapignoreRules ? ` · .mapignore(규칙 ${a.mapignoreRules}개) ${a.excluded.mapignore}개` : ' · .mapignore 없음'));
  if (a.hasWiki) {
    log('참고: 이 프로젝트에는 이미 `index.md` 가 있습니다. 모듈 맵은 확정된 판단이므로 사용자 확인 없이 바꾸지 않습니다.');
  }

  echo(`\n# 디렉터리별 소스 파일 수 (누적, 깊이 ${a.maxDepth})`);
  if (a.rootFiles) echo(`${String(a.rootFiles).padStart(6)}  (루트 직속 파일)`);
  for (const { dir, count, depth } of a.dirs) {
    echo(`${String(count).padStart(6)}  ${'  '.repeat(depth)}${dir.split('/').pop()}/`);
  }

  echo('\n# 서드파티·빌드 산출물 후보');
  if (!a.candidates.length) {
    echo('없음. 생성물 판정·번들·크기 초과 신호가 걸린 디렉터리가 없습니다.');
  } else {
    echo('생성물 판정·번들·크기 초과가 몰린 디렉터리다. `.mapignore` 후보로 검토한다.');
    echo('신호가 있어도 자체 제작 코드가 섞여 있을 수 있다. 통째로 빼기 전에 확인한다.');
    echo('');
    echo('신호  소스  생성물  번들  크기초과  디렉터리');
    const col = (n, w) => String(n).padStart(w);
    for (const c of a.candidates.slice(0, SURVEY_CANDIDATE_LIMIT)) {
      const row = col(c.signal, 4) + col(c.source, 6) + col(c.generated, 8)
        + col(c.minified, 6) + col(c.oversized, 10);
      echo(`${row}  ${c.dir}${c.kinds.length ? `  (${c.kinds.join(', ')})` : ''}`);
    }
    if (a.candidates.length > SURVEY_CANDIDATE_LIMIT) {
      echo(`... 외 ${a.candidates.length - SURVEY_CANDIDATE_LIMIT}개 — 전체는 \`--survey --json\` 으로 확인한다.`);
    }
  }
}

// ── 조회 (--where) ──────────────────────────────────────────────────────
//
// 이름·라우트·경로 하나로 **정의 위치(줄 범위) · 참조 위치 · 읽을 판단 문서**를 한 번에 낸다.
//
// 이 모드가 줄이는 비용. 조회가 없으면 R3 는 `index.md` → `generated/modules/<모듈>.md`(파일럿에서
// 5~28KB) → 대상 파일 전체 순으로 읽는다. 모듈 색인에는 export 만 있어 메서드는 다시 grep 하고,
// 줄 범위가 없어 파일을 통째로 읽는다. 여기서는 출력 몇십 줄과 그 줄 범위만 읽으면 된다.
//
// 파일을 쓰지 않는다. `generated/` 와 무관하게 매번 코드에서 계산하므로 재생성이 필요 없다.
// 판단은 하지 않는다 — 텍스트 일치는 호출 관계의 근거가 아니라 후보 목록이다.

// 텍스트·JSON 출력 모두에 싣는 주의. 규칙 문서(R3)는 spec 이 아닌 세션에 실리지 않을 수 있어 출력이 스스로 알린다.
const WHERE_NOTE = '줄 범위는 정규식·괄호 짝으로 낸 추정값이다. 그 범위를 읽어 확인하고, 함수 중간에서 끊기거나 [범위 의심] 이면 파일을 직접 본다. 참조는 텍스트 일치라 호출 관계의 근거가 아니다. 일치 없음은 코드에 없다는 뜻이 아니다(추출 한계일 수 있다).';
const WHERE_DEF_LIMIT = 15;
const WHERE_REF_FILES = 15;
const WHERE_REF_LINES = 8;
const WHERE_FILE_LIMIT = 15;
const RE_HTTP_QUERY = /^(GET|POST|PUT|PATCH|DELETE|ALL|OPTIONS|HEAD)\s+(\S+)$/i;
const RE_IDENT = /^[A-Za-z_$][\w$]*$/;

const normRoute = (p) => `/${p}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');

/**
 * 라우트 경로가 질의 경로와 맞는가.
 *
 * 기본은 **꼬리 일치**다. 앞쪽 접두어를 몰라도 `calendar/add` 로 찾을 수 있게 한다. 세그먼트 단위로 뒤에서부터
 * 비교하고 `:param` 세그먼트는 아무 값과 맞춘다. 로그에 찍히는 것은 `/extension/product/123` 처럼 값이 채워진
 * 경로라서, 문자열 꼬리 비교로는 `:olShopNo` 라우트를 못 찾았다.
 *
 * 돌려주는 값은 **점수**다. -1 이면 불일치, 0 이면 글자 그대로 일치, 그 밖은 파라미터·와일드카드로 맞춘 정도다.
 * `/app/inquiries/count-list` 를 물으면 `/:cs_no` 핸들러도 맞는데, Nest 는 선언 순서로 고르므로 실제로 받는 것은
 * 리터럴 쪽일 가능성이 크다. 점수로 정렬해 리터럴 일치를 앞에 두고 파라미터 일치는 표시한다.
 *
 * `*` 가 든 라우트(프록시 `/app/bo/api/*`)는 **전체 경로가 맞을 때만** 일치시킨다. 꼬리 비교에서 `*` 를
 * 허용하면 어떤 질의든 그 라우트가 함께 나와, 모든 조회 결과에 엉뚱한 핸들러가 섞였다.
 */
const WILDCARD_SCORE = 100;
function routeTailMatch(routePath, qPath) {
  if (routePath.includes('*')) {
    if (routePath === qPath) return 0;
    const re = new RegExp(`^${routePath.split('*').map((x) => escapeRe(x).replace(/:[A-Za-z_$][\\w$]*/g, '[^/]+')).join('.*')}$`);
    return re.test(qPath) ? WILDCARD_SCORE : -1;
  }
  const r = routePath.split('/').filter(Boolean);
  const q = qPath.split('/').filter(Boolean);
  if (!q.length || q.length > r.length) return -1;
  // 파라미터가 받은 세그먼트보다 글자 그대로 맞은 세그먼트가 적으면 버린다.
  // `calendar/add` 가 `/shop-account/:shop_cd/:shop_id` 의 두 파라미터에 그대로 들어맞던 오탐을 막는다.
  let literal = 0;
  let params = 0;
  for (let i = r.length - 1, j = q.length - 1; j >= 0; j--, i--) {
    if (r[i].startsWith(':')) { params++; continue; }
    if (r[i] !== q[j]) return -1;
    literal++;
  }
  if (!(literal > 0 && literal >= params)) return -1;
  // 전체 경로 일치가 꼬리 일치보다 앞선다. `/api/product/online/list` 를 물었는데 `/vhmall/api/...` 가 먼저 나오면 안 된다.
  return params + (q.length === r.length ? 0 : 0.5);
}

/** 정의가 조회어와 정확히 일치하는가. 이름 · `소속.이름` · 라우트(HTTP 는 경로 꼬리 일치)로 본다. */
/** 정의가 조회어와 일치하면 점수(0 이 가장 정확), 아니면 -1. */
function defMatches(d, q, http) {
  if (d.routes?.length > 1) {
    const scores = d.routes.map((r) => defMatches({ ...d, routes: null, route: r }, q, http)).filter((x) => x >= 0);
    return scores.length ? Math.min(...scores) : -1;
  }
  if (http) {
    if (!d.route || !RE_HTTP_QUERY.test(d.route)) return -1;
    const [method, p] = d.route.split(' ');
    return method === http.method || method === 'ALL' ? routeTailMatch(p, http.path) : -1;
  }
  if (d.name === q || (d.owner && `${d.owner}.${d.name}` === q) || d.route === q) return 0;
  // `calendar/add` 처럼 메서드 없이 경로로 물으면 HTTP 라우트의 경로 꼬리와 비교한다.
  if (q.includes('/') && d.route && RE_HTTP_QUERY.test(d.route)) {
    return routeTailMatch(d.route.split(' ')[1], normRoute(q));
  }
  return -1;
}

/**
 * Nest URI 버전 접두어. `enableVersioning({ type: VersioningType.URI, prefix: 'v' })` 를 찾는다.
 * 컨트롤러의 `version: '1.1'` 은 실제 URL 에서 `/v1.1/...` 이 된다. 버전 없이 합치면 로그의 URL 로
 * 찾지 못하고, 버전 없이 물었을 때 v1.0·v1.1·v1.2 핸들러가 구분 없이 섞여 나왔다.
 * URI 방식이 아니면(헤더·미디어 타입) 경로에 넣지 않고 `version` 표시만 남긴다.
 */
function uriVersionPrefix(corpus) {
  for (const e of corpus) {
    if (e.test || !e.src.includes('enableVersioning')) continue;
    const m = /enableVersioning\(\s*\{([^}]*)\}/.exec(e.src);
    if (!m) continue;
    if (/type\s*:\s*VersioningType\.(?!URI\b)/.test(m[1])) return null;
    const p = /prefix\s*:\s*(false|['"`]([^'"`]*)['"`])/.exec(m[1]);
    if (!p) return 'v'; // Nest 기본값
    return p[1] === 'false' ? '' : p[2];
  }
  return null;
}

function defLoose(d, ql) {
  return d.name.toLowerCase().includes(ql)
    || (d.owner && `${d.owner}.${d.name}`.toLowerCase().includes(ql))
    || (d.route && d.route.toLowerCase().includes(ql));
}

function runWhere(queries) {
  const t0 = performance.now();
  const { files, excluded, source, mapignoreRules, warnings } = collectFiles();
  const indexText = fs.readFileSync(INDEX_MD, 'utf8');
  const { modules, patterns } = parseModuleMap(indexText, (m) => warnings.push(m));
  if (!modules.size) return { error: 'no-module-map' };
  if (files.length === 0) return { error: 'unsupported-or-empty', excluded, source, mapignoreRules, warnings };

  // 정식 실행과 같은 대상만 본다. 크기 초과·생성물은 정식 실행에서도 색인되지 않는다.
  const corpus = [];
  let skipped = 0;
  for (const f of files) {
    const abs = path.join(PROJECT_ROOT, f);
    let src;
    try {
      if (fs.statSync(abs).size > MAX_FILE_BYTES) { skipped++; continue; }
      src = fs.readFileSync(abs, 'utf8');
    } catch { skipped++; continue; }
    if (looksGenerated(src)) { skipped++; continue; }
    const module = patterns.find((p) => p.re.test(f))?.name ?? null;
    const test = isTestFile(f);
    corpus.push({ path: f, module, src, test, defs: test ? [] : extractDefinitions(src, { jsx: /\.[jt]sx$/.test(f) }), lines: null });
  }
  const linesOf = (e) => (e.lines ??= lineStarts(e.src));

  const vPrefix = uriVersionPrefix(corpus);
  if (vPrefix !== null) {
    for (const e of corpus) {
      for (const d of e.defs) {
        if (!d.version || !d.route || !RE_HTTP_QUERY.test(d.route)) continue;
        d.routes = (d.routes ?? [d.route]).map((r) => {
          const [method, p] = r.split(' ');
          return `${method} ${normRoute(`${vPrefix}${d.version}/${p}`)}`;
        });
        d.route = d.routes[0];
      }
    }
  }

  const results = queries.map((q) => {
    const http = RE_HTTP_QUERY.exec(q.trim());
    const httpQ = http ? { method: http[1].toUpperCase(), path: normRoute(http[2]) } : null;

    // 1) 정의. 정확히 일치하는 것이 없을 때만 부분 일치로 넓힌다. 처음부터 섞으면 흔한 이름에서 목록이 넘친다.
    let match = 'exact';
    let defs = [];
    for (const e of corpus) {
      for (const d of e.defs) {
        const score = defMatches(d, q, httpQ);
        if (score >= 0) defs.push({ e, d, score });
      }
    }
    if (!defs.length && !httpQ && q.length >= 3) {
      match = 'partial';
      const ql = q.toLowerCase();
      for (const e of corpus) for (const d of e.defs) if (defLoose(d, ql)) defs.push({ e, d, score: 0 });
    }
    defs.sort((a, b) => a.score - b.score || byCodePoint(a.e.path, b.e.path) || a.d.line - b.d.line);

    // 2) 참조. 식별자면 단어 경계로, 아니면(큐 이름·경로) 문자열 그대로 찾는다.
    const needle = httpQ ? httpQ.path.replace(/^\//, '') : q;
    const re = RE_IDENT.test(needle)
      ? new RegExp(`(?<![\\w$])${escapeRe(needle)}(?![\\w$])`, 'g')
      : new RegExp(escapeRe(needle), 'g');
    const defLines = new Map(); // 정의 줄은 참조에서 뺀다
    for (const { e, d } of defs) {
      if (!defLines.has(e.path)) defLines.set(e.path, new Set());
      defLines.get(e.path).add(d.line);
    }
    const refFiles = [];
    let refTotal = 0;
    let refTests = 0;
    for (const e of corpus) {
      if (!e.src.includes(needle)) continue;
      const starts = linesOf(e);
      const own = defLines.get(e.path);
      const lines = new Set();
      for (const m of e.src.matchAll(re)) {
        const line = lineAt(starts, m.index);
        if (own?.has(line)) continue;
        lines.add(line);
      }
      if (!lines.size) continue;
      if (e.test) { refTests += lines.size; continue; }
      refTotal += lines.size;
      refFiles.push({ path: e.path, module: e.module, lines: [...lines].sort((a, b) => a - b) });
    }
    refFiles.sort((a, b) => b.lines.length - a.lines.length || byCodePoint(a.path, b.path));

    // 3) 경로 일치. 경로 모양일 때만(`/` 나 `.` 포함) 본다.
    const pathHits = [];
    if (!httpQ && /[/.]/.test(q)) {
      const ql = q.toLowerCase();
      for (const e of corpus) {
        if (!e.test && e.path.toLowerCase().includes(ql)) pathHits.push({ path: e.path, module: e.module, lines: linesOf(e).length });
      }
    }

    // 4) 읽을 판단 문서. 정의·경로가 걸린 모듈의 `modules/<모듈>.md` 가 있으면 알린다.
    const mods = new Set([...defs.map(({ e }) => e.module), ...pathHits.map((h) => h.module)].filter(Boolean));
    const docs = [...mods].sort(byCodePoint)
      .filter((m) => fs.existsSync(path.join(WIKI_DIR, 'modules', `${m}.md`)))
      .map((m) => toPosix(path.relative(PROJECT_ROOT, path.join(WIKI_DIR, 'modules', `${m}.md`))));

    return {
      query: q,
      match: defs.length ? match : 'none',
      defs: defs.map(({ e, d, score }) => ({
        paramMatch: score >= 1,
        path: e.path, line: d.line, end: d.end, kind: d.kind, name: d.name,
        owner: d.owner, route: d.route, routes: d.routes ?? (d.route ? [d.route] : []), version: d.version ?? null, from: d.from ?? d.line, suspect: !!d.suspect, module: e.module,
      })),
      refs: { total: refTotal, tests: refTests, files: refFiles },
      files: pathHits,
      docs,
    };
  });

  return { results, fileCount: corpus.length, skipped, source, warnings, ms: Math.round(performance.now() - t0) };
}

function reportWhere(a) {
  if (OPT.json) {
    echo(JSON.stringify({
      ok: true, mode: 'where', wrote: false, ms: a.ms, source: a.source,
      note: WHERE_NOTE,
      files: a.fileCount, skipped: a.skipped, warnings: a.warnings, results: a.results,
    }, null, 2));
    return;
  }
  for (const w of a.warnings) log(`⚠ ${w}`);
  log(`조회 모드 — 파일을 쓰지 않습니다. 소스 ${a.fileCount}개 · ${a.ms}ms`);
  log(WHERE_NOTE);
  const mod = (m) => (m ? `[${m}]` : '[미분류]');
  for (const r of a.results) {
    echo(`\n## ${r.query}`);
    if (r.defs.length) {
      echo(r.match === 'partial'
        ? `정의 — 정확히 일치하는 것이 없어 부분 일치 ${r.defs.length}개`
        : `정의 ${r.defs.length}개`);
      for (const d of r.defs.slice(0, WHERE_DEF_LIMIT)) {
        // 범위는 데코레이터부터(from) 끝까지다. 정의 머리 줄은 따로 밝힌다.
        const span = d.end && d.end !== d.from ? `${d.from}-${d.end}` : `${d.from}`;
        const size = d.end ? ` (${d.end - d.from + 1}줄${d.from !== d.line ? `, 데코레이터 포함 · 머리 ${d.line}행` : ''})` : ' (끝 줄 미확인)';
        const who = d.owner ? `${d.owner}.${d.name}` : d.name;
        const ver = d.version && !(d.route ?? '').includes(`/v${d.version}/`) ? ` (version ${d.version})` : '';
        echo(`- \`${d.path}:${span}\`${size}${d.suspect ? ' [범위 의심]' : ''}${d.paramMatch ? ' (파라미터 일치)' : ''} ${d.kind} \`${who}\`${d.route ? ` → ${(d.routes ?? [d.route]).join(', ')}` : ''}${ver} ${mod(d.module)}`);
      }
      if (r.defs.length > WHERE_DEF_LIMIT) echo(`- ... 외 ${r.defs.length - WHERE_DEF_LIMIT}개 — 조회어를 더 구체적으로(\`소속.이름\`) 준다`);
    } else {
      echo('정의 없음');
    }
    if (r.refs.files.length) {
      echo(`참조 ${r.refs.total}곳 · ${r.refs.files.length}파일 (정의 줄 제외${r.refs.tests ? ` · 테스트 ${r.refs.tests}곳 제외` : ''})`);
      for (const f of r.refs.files.slice(0, WHERE_REF_FILES)) {
        const ls = f.lines.slice(0, WHERE_REF_LINES).join(',') + (f.lines.length > WHERE_REF_LINES ? `,…(+${f.lines.length - WHERE_REF_LINES})` : '');
        echo(`- \`${f.path}:${ls}\` ${mod(f.module)}`);
      }
      if (r.refs.files.length > WHERE_REF_FILES) echo(`- ... 외 ${r.refs.files.length - WHERE_REF_FILES}파일`);
    } else if (r.refs.tests) {
      echo(`참조 — 테스트에만 ${r.refs.tests}곳`);
    }
    if (r.files.length) {
      echo(`파일 (경로 일치 ${r.files.length}개)`);
      for (const f of r.files.slice(0, WHERE_FILE_LIMIT)) echo(`- \`${f.path}\` (${f.lines}줄) ${mod(f.module)}`);
      if (r.files.length > WHERE_FILE_LIMIT) echo(`- ... 외 ${r.files.length - WHERE_FILE_LIMIT}개`);
    }
    if (!r.defs.length && !r.refs.files.length && !r.refs.tests && !r.files.length) {
      echo('일치 없음. 코드에 없다는 뜻이 아니다 — 화면 문구·SQL 같은 비식별자이거나 추출 한계(드문 문법)일 수 있다. grep 으로 찾는다.');
    }
    if (r.docs.length) echo(`판단 문서: ${r.docs.map((d) => `\`${d}\``).join(', ')}`);
  }
}

/**
 * `spec_codebase_map` MCP 도구의 실제 진입점.
 *
 * 원본 CLI(`main()`)의 `process.exit`·`console.log` 를 텍스트 반환으로 바꾼 것 외에는
 * 로직을 바꾸지 않았다. `root` 는 기본적으로 `process.cwd()`(= MCP 서버가 실행된 소비
 * 프로젝트 루트)를 쓴다.
 */
export function runCodebaseMap(opts: CodebaseMapOptions = {}): { ok: boolean; text: string } {
  OPT = {
    root: opts.root ?? process.cwd(),
    onlyModule: opts.module,
    unmappedOnly: !!opts.unmapped,
    json: !!opts.json,
    dryRun: !!opts.dryRun,
    useGit: !opts.noGit,
    survey: !!opts.survey,
    surveyDepth: opts.depth !== undefined ? String(opts.depth) : undefined,
    where: opts.where ?? null,
  };
  PROJECT_ROOT = path.resolve(OPT.root);
  WIKI_DIR = path.join(PROJECT_ROOT, SPEC_ROOT_DIR, "_codebase");
  INDEX_MD = path.join(WIKI_DIR, "index.md");
  OUT_DIR = path.join(WIKI_DIR, "generated");
  MAPIGNORE = path.join(WIKI_DIR, ".mapignore");
  OUTBUF = [];

  // 모드는 하나만 고른다. 함께 주면 한쪽이 조용히 이겨, 호출한 쪽은 원하던 결과를 받지 못한 줄 모른다.
  const modes = [OPT.survey && "survey", OPT.where && "where", OPT.onlyModule && "module", OPT.unmappedOnly && "unmapped"].filter(Boolean);
  if (modes.length > 1) {
    log(`모드 옵션은 하나만 줄 수 있습니다: ${modes.join(", ")}`);
    return { ok: false, text: OUTBUF.join("\n") };
  }
  // 조회어 없는 where 는 위키 유무와 관계없이 같은 결과를 낸다. 위키 가드보다 먼저 본다.
  if (OPT.where && !OPT.where.length) {
    log("where 에 조회어(심볼·`소속.이름`·라우트·경로)를 하나 이상 준다. 예: where: [\"sendMessage\", \"POST /app/home/calendar/add\"]");
    return { ok: false, text: OUTBUF.join("\n") };
  }
  // `survey` 만 `index.md` 없이 돌아간다. 모듈 맵을 만들기 직전에 쓰는 모드라 전제가 반대다.
  if (OPT.survey) {
    const t = performance.now();
    const a = survey();
    if (a.error === "unsupported-or-empty") reportUnsupportedOrEmpty(a);
    else reportSurvey(a, Math.round(performance.now() - t));
    return { ok: true, text: OUTBUF.join("\n") };
  }

  if (!fs.existsSync(INDEX_MD)) {
    log(`코드베이스 위키가 없습니다: ${toPosix(path.relative(PROJECT_ROOT, INDEX_MD))}`);
    log("위키를 만들 수 있는 스킬은 spec-init 하나입니다. 불완전한 위키를 남기지 않기 위해 여기서 생성하지 않습니다.");
    return { ok: true, text: OUTBUF.join("\n") };
  }

  // `where` 는 조회 전용이다. `generated/` 를 읽지도 쓰지도 않고 코드에서 바로 계산한다.
  if (OPT.where) {
    const w = runWhere(OPT.where);
    if (w.error === "no-module-map") {
      log('index.md 에서 "## 모듈 맵" 표를 찾지 못했습니다.');
      return { ok: false, text: OUTBUF.join("\n") };
    }
    if (w.error === "unsupported-or-empty") { reportUnsupportedOrEmpty(w); return { ok: true, text: OUTBUF.join("\n") }; }
    reportWhere(w);
    return { ok: true, text: OUTBUF.join("\n") };
  }

  const t0 = performance.now();
  const a = analyze();

  if (a.error === "no-module-map") {
    log('index.md 에서 "## 모듈 맵" 표를 찾지 못했습니다.');
    log("`| `경로 패턴` | 모듈 | 설명 |` 형식의 표가 필요합니다. (codebase-wiki-authoring 규칙의 index.md 포맷)");
    return { ok: false, text: OUTBUF.join("\n") };
  }
  if (a.error === "unknown-module") {
    log(`모듈 맵에 없는 모듈입니다: ${OPT.onlyModule}`);
    log(`사용 가능한 모듈: ${a.known.join(", ")}`);
    return { ok: false, text: OUTBUF.join("\n") };
  }
  if (a.error === "unsupported-or-empty") {
    reportUnsupportedOrEmpty(a);
    return { ok: true, text: OUTBUF.join("\n") };
  }

  // `module` 옵션은 **진단용이다. 정식 산출물을 건드리지 않고 텍스트로만 낸다.**
  //
  // 해당 모듈 파일만 덮어쓰면 `summary.md`·`dependencies.md`·`tree.md` 가 낡은 상태로
  // 남는데도 어느 것이 stale 인지 표시가 없다. 다음 세션이 그 전역 파일을 최신으로 믿고
  // 판단한다. 정식 절차(spec 스킬)는 전체 재생성만 쓴다.
  if (OPT.onlyModule) {
    const body = renderModule(a, OPT.onlyModule);
    if (OPT.json) {
      echo(JSON.stringify({
        ok: true, mode: "diagnose", module: OPT.onlyModule, wrote: false,
        ms: Math.round(performance.now() - t0), body,
      }, null, 2));
    } else {
      log("진단 모드 — 파일을 쓰지 않습니다. 정식 인덱스를 갱신하려면 module 없이 호출하세요.");
      echo(`\n${body}`);
    }
    return { ok: true, text: OUTBUF.join("\n") };
  }
  // `unmapped` 도 진단 전용이다. `summary.md` 는 목록을 100개에서 자르는데,
  // 판정하라고 알리면서 판정 대상 전체를 볼 수단이 없으면 사람이 별도로 목록을 재현해야 한다.
  if (OPT.unmappedOnly) {
    const dirs = groupByDir(a.unmapped);
    if (OPT.json) {
      echo(JSON.stringify({
        ok: true, mode: "diagnose", wrote: false,
        ms: Math.round(performance.now() - t0),
        unmapped: a.unmapped,
        byDir: dirs.map(([dir, count]) => ({ dir, count })),
      }, null, 2));
      return { ok: true, text: OUTBUF.join("\n") };
    }
    log("진단 모드 — 파일을 쓰지 않습니다.");
    if (!a.unmapped.length) {
      log("미분류 파일이 없습니다. 모든 소스 파일이 모듈 맵 패턴에 매칭됐습니다.");
      return { ok: true, text: OUTBUF.join("\n") };
    }
    log(`미분류 ${a.unmapped.length}개 · 디렉터리 ${dirs.length}개`);
    echo("\n# 디렉터리별");
    for (const [dir, n] of dirs) echo(`${String(n).padStart(4)}  ${dir}`);
    echo("\n# 파일");
    for (const f of a.unmapped) echo(f);
    return { ok: true, text: OUTBUF.join("\n") };
  }

  const stats = { written: 0, unchanged: 0, removed: 0 };

  writeIfChanged(path.join(OUT_DIR, "summary.md"), renderSummary(a), stats);
  writeIfChanged(path.join(OUT_DIR, "dependencies.md"), renderDependencies(a), stats);
  writeIfChanged(path.join(OUT_DIR, "tree.md"), renderTree(a), stats);

  const modulesDir = path.join(OUT_DIR, "modules");
  const written = new Set<string>();
  for (const name of a.targets) {
    const file = path.join(modulesDir, `${name}.md`);
    writeIfChanged(file, renderModule(a, name), stats);
    written.add(`${name}.md`);
  }

  // 모듈 맵에서 사라진 모듈의 생성 파일을 지운다.
  if (fs.existsSync(modulesDir)) {
    for (const e of fs.readdirSync(modulesDir)) {
      if (!e.endsWith(".md") || written.has(e)) continue;
      if (!OPT.dryRun) fs.rmSync(path.join(modulesDir, e), { force: true });
      stats.removed++;
    }
  }

  const ms = Math.round(performance.now() - t0);

  // 저커버리지 판정에 **파일 수 하한을 두지 않는다.** 하한을 두면 파일 1~4개인 모듈이
  // 0% 여도 경고가 안 나가고, 그 모듈은 인덱스를 신뢰할 수 없는데도 직접 탐색 신호를 못 받는다.
  // 표본이 작아 비율이 튀는 것은 `smallSample` 로 구분해 알리되, 경고 자체를 빠뜨리지 않는다.
  const buckets = a.targets.map((n: string) => a.result.get(n)).filter((b: any) => coverageBase(b) > 0);
  const lowCoverage = buckets
    .filter((b: any) => pct(b.withSymbols, coverageBase(b)) < COVERAGE_THRESHOLD)
    .map((b: any) => `${b.name}(${pct(b.withSymbols, coverageBase(b))}%${coverageBase(b) < SMALL_SAMPLE ? `, ${coverageBase(b)}개` : ""})`);
  const smallSample = buckets
    .filter((b: any) => coverageBase(b) < SMALL_SAMPLE)
    .map((b: any) => `${b.name}(${coverageBase(b)}개)`);

  if (OPT.json) {
    echo(JSON.stringify({
      ok: true, ms, dryRun: OPT.dryRun, source: a.source,
      files: a.fileCount, modules: a.targets.length,
      unmapped: a.unmapped.length, lowCoverage, smallSample,
      warnings: a.warnings, stats,
    }, null, 2));
    return { ok: true, text: OUTBUF.join("\n") };
  }

  for (const w of a.warnings) log(`⚠ ${w}`);
  log(`파일 목록: ${a.source}`);
  log(`소스 ${a.fileCount}개 · 모듈 ${a.targets.length}개 · ${ms}ms`);
  log(`산출물: 갱신 ${stats.written} · 변경 없음 ${stats.unchanged}${stats.removed ? ` · 삭제 ${stats.removed}` : ""}${OPT.dryRun ? " (dry-run)" : ""}`);
  if (a.unmapped.length) {
    log(`⚠ 미분류 파일 ${a.unmapped.length}개 — generated/summary.md 확인 후 모듈 맵 갱신 여부를 판정하세요.`);
  }
  if (lowCoverage.length) {
    log(`⚠ 심볼 추출 커버리지 낮음: ${lowCoverage.join(", ")} — 해당 모듈은 직접 탐색으로 보완하세요.`);
  }
  return { ok: true, text: OUTBUF.join("\n") };
}
