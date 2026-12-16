// spec-work 교차 검토의 기준점(작업트리 스냅샷)을 만들고 그 이후의 변경을 보여주는 git 헬퍼
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

// `git stash create` 를 쓰지 않는 이유.
//   - untracked 파일이 스냅샷에 들어가지 않아 기준점 이전부터 있던 untracked 파일의 수정을 놓친다.
//   - 만든 커밋이 어디에도 연결되지 않아 `git gc` 가 지울 수 있다.
// 여기서는 임시 index 에 `git add -A` 로 tracked·untracked(ignore 제외)를 모두 담아 트리를 만들고,
// 커밋으로 감싸 `refs/spec-baseline/<feature>/<label>` 에 고정한다. 실제 index·작업트리는 바꾸지 않는다.
//
// 종료 코드. 0 성공 · 1 git 오류 · 2 사용법 오류 · 3 같은 기준점이 이미 있음(덮어쓰지 않는다)
//          · 4 스냅샷에 담으면 안 되는 새 파일이 있음(비밀 파일 이름·크기 상한. 객체를 만들지 않는다)

export interface BaselineOptions {
  action: "create" | "diff" | "drop";
  feature?: string;
  label?: string;
  commit?: string;
  nameOnly?: boolean;
  paths?: string[];
  specRootDir?: string;
  cwd?: string;
}

export interface BaselineResult { code: number; text: string; }

class Fail extends Error {
  constructor(public code: number, message: string) { super(message); }
}

const ID_ENV = {
  GIT_AUTHOR_NAME: "spec-baseline", GIT_AUTHOR_EMAIL: "spec-baseline@local",
  GIT_COMMITTER_NAME: "spec-baseline", GIT_COMMITTER_EMAIL: "spec-baseline@local",
};

// 비밀 파일로 보이는 이름. 경로가 아니라 파일 이름(basename)에 맞춘다. 예시 파일(.env.example 등)은 뺀다.
const SENSITIVE = [
  /^\.env(\..+)?$/i,
  /\.(pem|key|p12|pfx|jks|keystore|kdbx|tfstate|dump|sqlite3?)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)$/i,
  /^(credentials|secrets?)(\.[^.]+)?$/i,
];
const SAMPLE = /\.(example|sample|template|dist)$/i;
const MAX_BYTES = 5 * 1024 * 1024;

function makeGit(cwd: string) {
  return function git(args: string[], opts: { env?: Record<string, string>; allowFail?: boolean } = {}): string | null {
    try {
      return execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        env: { ...process.env, ...opts.env },
        maxBuffer: 256 * 1024 * 1024,
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (e: any) {
      if (opts.allowFail) return null;
      throw new Fail(1, `git ${args[0]} 실패: ${(e.stderr || e.message).toString().trim()}`);
    }
  };
}

export function runSpecBaseline(opts: BaselineOptions): BaselineResult {
  try {
    return { code: 0, text: execute(opts) };
  } catch (e: any) {
    if (e instanceof Fail) return { code: e.code, text: e.message };
    throw e;
  }
}

function execute(opts: BaselineOptions): string {
  const probe = makeGit(opts.cwd ?? process.cwd());
  if (probe(["rev-parse", "--is-inside-work-tree"], { allowFail: true })?.trim() !== "true") {
    throw new Fail(1, "git 작업트리가 아니다. 기준점 없이 진행한다(plan 의 변경 대상으로만 판정).");
  }
  // 저장소 루트에서 실행해야 `add -A -- .` 가 전체를 담는다.
  const root = probe(["rev-parse", "--show-toplevel"])!.trim();
  const git = makeGit(root);

  const guardNewFiles = () => {
    const list = (args: string[]) => git(args)!.split("\0").filter(Boolean);
    const fresh = new Set([
      ...list(["ls-files", "--others", "--exclude-standard", "-z"]),
      ...list(["diff", "--cached", "--name-only", "--diff-filter=A", "-z"]),
    ]);
    const blocked: string[] = [];
    for (const f of [...fresh].sort()) {
      const base = path.basename(f);
      if (!SAMPLE.test(base) && SENSITIVE.some((re) => re.test(base))) { blocked.push(`${f} (비밀 파일로 보이는 이름)`); continue; }
      const st = fs.lstatSync(path.join(root, f), { throwIfNoEntry: false });
      if (st?.isFile() && st.size > MAX_BYTES) blocked.push(`${f} (${(st.size / 1024 / 1024).toFixed(1)}MB > ${MAX_BYTES / 1024 / 1024}MB)`);
    }
    if (blocked.length) {
      throw new Fail(4, `스냅샷에 담지 않는다. 아래 파일은 Git 객체로 남으면 안 된다.\n  ${blocked.join("\n  ")}\n`
        + "`.gitignore` 나 `.git/info/exclude` 에 넣어 스냅샷에서 빼고 다시 실행하거나, 기준점 없이 진행한다(plan 의 변경 대상으로만 판정).");
    }
  };

  // 현재 작업트리(tracked + ignore 되지 않은 untracked)를 트리 객체로 만든다.
  const snapshotTree = (): string => {
    guardNewFiles();
    const realIndex = path.resolve(root, git(["rev-parse", "--git-path", "index"])!.trim());
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "spec-baseline-")), "index");
    try {
      // 실제 index 를 복사해 시작한다. 빈 index 에서 시작하면 ignore 패턴에 걸린 tracked 파일이 빠진다.
      if (fs.existsSync(realIndex)) fs.copyFileSync(realIndex, tmp);
      const env = { GIT_INDEX_FILE: tmp };
      git(["add", "-A", "--", "."], { env });
      return git(["write-tree"], { env })!.trim();
    } finally {
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
    }
  };

  const refName = (feature: string, label?: string): string => {
    const ref = label ? `refs/spec-baseline/${feature}/${label}` : `refs/spec-baseline/${feature}`;
    if (git(["check-ref-format", ref], { allowFail: true }) === null) throw new Fail(2, `ref 이름으로 쓸 수 없는 값: ${ref}`);
    return ref;
  };

  switch (opts.action) {
    case "create": {
      const { feature, label } = opts;
      if (!feature || !label) throw new Fail(2, "create 는 feature 와 label 이 필요하다.");
      const ref = refName(feature, label);
      const existing = git(["rev-parse", "--verify", "--quiet", ref], { allowFail: true });
      if (existing) throw new Fail(3, `이미 있다: ${ref} = ${existing.trim().slice(0, 12)}. 기록된 기준점을 그대로 쓴다.`);
      const tree = snapshotTree();
      const head = git(["rev-parse", "--verify", "--quiet", "HEAD"], { allowFail: true })?.trim();
      const commit = git(["commit-tree", tree, ...(head ? ["-p", head] : []), "-m", `spec-baseline ${feature}/${label}`], { env: ID_ENV })!.trim();
      git(["update-ref", ref, commit]);
      return commit.slice(0, 12);
    }
    case "diff": {
      const base = opts.commit;
      if (!base) throw new Fail(2, "diff 는 commit 이 필요하다.");
      if (git(["cat-file", "-e", `${base}^{commit}`], { allowFail: true }) === null) {
        throw new Fail(1, `기준점 커밋을 찾을 수 없다: ${base}. 기준점 없이 plan 의 변경 대상으로만 판정한다.`);
      }
      const tree = snapshotTree();
      // 경로를 주지 않으면 spec 폴더를 뺀 전체를 비교한다. 승인 문서 변경은 검토 대상이 아니다.
      const specDir = opts.specRootDir ?? "ai-spec";
      const paths = opts.paths && opts.paths.length > 0 ? opts.paths : [".", `:!${specDir}`];
      return git(["diff", ...(opts.nameOnly ? ["--name-only"] : []), base, tree, "--", ...paths])!;
    }
    case "drop": {
      const { feature, label } = opts;
      if (!feature) throw new Fail(2, "drop 은 feature 가 필요하다.");
      const ref = refName(feature, label);
      const refs = git(["for-each-ref", "--format=%(refname)", ref])!.split("\n").filter(Boolean);
      // label 을 주면 정확히 그 ref 만, 생략하면 feature 하위 전체를 지운다.
      for (const r of refs) git(["update-ref", "-d", r]);
      return `삭제 ${refs.length}개`;
    }
  }
}
