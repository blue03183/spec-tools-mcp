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
}

let OPT: {
  root: string;
  onlyModule?: string;
  unmappedOnly: boolean;
  json: boolean;
  dryRun: boolean;
  useGit: boolean;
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

// 경로에 섞여 들어오는 보이지 않는 문자(제로폭 공백·BOM·워드 조이너·NBSP).
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00A0]/g;

// ── 유틸 ────────────────────────────────────────────────────────────────
const toPosix = (p: string) => p.split(path.sep).join("/");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 코드포인트 기반 고정 비교자. **`localeCompare` 를 쓰지 않는다.**
// 그쪽은 실행 환경의 locale 에 따라 순서가 달라져 산출물이 비결정적이 된다.
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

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
function collectFiles() {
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
  const kept: string[] = [];
  for (const f of files) {
    if (!SOURCE_EXT.has(path.extname(f))) continue;
    if (isHardExcluded(f)) { excluded.hard++; continue; }
    if (isDeclarationFile(f)) { excluded.declaration++; continue; }
    if (isMinified(f)) { excluded.minified++; continue; }
    if (ignoreMatch?.(f)) { excluded.mapignore++; continue; }
    kept.push(f);
  }
  kept.sort();
  return { files: kept, excluded, source, mapignoreRules: ruleCount, warnings };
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
  for (const f of files) {
    const dir = f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "(루트)";
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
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
  };
  PROJECT_ROOT = path.resolve(OPT.root);
  WIKI_DIR = path.join(PROJECT_ROOT, SPEC_ROOT_DIR, "_codebase");
  INDEX_MD = path.join(WIKI_DIR, "index.md");
  OUT_DIR = path.join(WIKI_DIR, "generated");
  MAPIGNORE = path.join(WIKI_DIR, ".mapignore");
  OUTBUF = [];

  if (!fs.existsSync(INDEX_MD)) {
    log(`코드베이스 위키가 없습니다: ${toPosix(path.relative(PROJECT_ROOT, INDEX_MD))}`);
    log("위키를 만들 수 있는 스킬은 spec-init 하나입니다. 불완전한 위키를 남기지 않기 위해 여기서 생성하지 않습니다.");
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
    const reason = "지원 확장자 소스 파일이 0개입니다"
      + ` (대상: ${[...SOURCE_EXT].join(" ")})`;
    if (OPT.json) {
      echo(JSON.stringify({
        ok: false, error: "unsupported-or-empty", reason,
        files: 0, wrote: false, source: a.source,
        excluded: a.excluded, warnings: a.warnings,
        hint: "generated/ 를 만들거나 고치지 않았습니다. 코드 위치는 직접 탐색으로 확인하세요.",
      }, null, 2));
      return { ok: true, text: OUTBUF.join("\n") };
    }
    for (const w of a.warnings) log(`⚠ ${w}`);
    log(`파일 목록: ${a.source}`);
    log(`⚠ ${reason}`);
    log("  지원 범위 밖 스택이거나 빈 프로젝트입니다. **generated/ 를 만들거나 고치지 않았습니다.**");
    log("  기존 인덱스가 있으면 그대로 보존됩니다. 코드 위치는 직접 탐색으로 확인하세요.");
    if (a.excluded.mapignore) log(`  참고: .mapignore 로 ${a.excluded.mapignore}개가 제외됐습니다. 규칙이 과도한지 확인하세요.`);
    if (a.excluded.hard) log(`  참고: 배제 디렉터리로 ${a.excluded.hard}개가 제외됐습니다.`);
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
