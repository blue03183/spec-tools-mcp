[한국어](README.ko.md) | [中文](README.zh.md) | [English](README.md) | **[日本語](README.ja.md)**

# Spec-Tools-MCP

プロジェクト全体にスペック駆動の AI エージェントスキル、ルール、プロンプトを提供する集中型 MCP サーバーです。

AI エージェントは会話が長くなるにつれてコンテキストを失いがちです。Spec-Tools-MCP は、すべての決定・要件・進捗をチャット履歴ではなく Markdown ファイルに保存することでこの問題を解決し、どのセッションでも中断した地点から正確に再開できるようにします。

## 前提条件

[Node.js](https://nodejs.org) v18 以降（LTS 推奨）。MCP サーバーは `npx` で起動され、`spec-init` がインストールするコードベースウィキのコンテキストフックも `node` で動作するため、Node.js が `PATH` に存在する必要があります。`node -v` で確認してください。

## 背景

ほとんどのスペック駆動開発 MCP は、作業ファイル（`plan.md`、`todo.md` など）をプロジェクトルートの固定された場所に保存します。一人の開発者が一度に一つの機能に取り組む場合は問題なく動作しますが、以下の状況では急速に限界に達します。

- **複数の開発者**が同じリポジトリで異なる機能を同時に開発している場合
- **複数のサブプロジェクト**が並行して進行中で、それらを切り替えたりチームメンバーに引き継いだりする必要がある場合

スペックファイルがルートレベルに存在すると、すべてが衝突します——ある開発者の `todo.md` が別の開発者のものを上書きし、どの計画がどの作業に属するのかわからなくなります。

Spec-Tools-MCP はまさにこのシナリオのために構築されました。各機能は `ai-spec/projects/<feature>/` 以下に独立したフォルダを持つため、複数の開発者やサブプロジェクトが同じリポジトリで互いに干渉することなく独立して進められます。適切な機能フォルダを指定するだけで、誰でも作業を引き継いだり再開したりできます。

## 使い方

MCP 経由で任意のプロジェクトからスキルを直接呼び出します——ファイルのコピーは不要です。

#### 1. IDE の設定

**Claude Code**

MCP サーバーと Skills をプラグインとして一括インストールします：

```sh
/plugin marketplace add blue03183/spec-tools-mcp
/plugin install spec-tools-mcp@spec-tools-mcp-marketplace
```

Claude Code を再起動すると有効になります。`/mcp` または `/skills` で確認してください。

---

**VS Code / GitHub Copilot**

> Copilot チャットでスキルを直接呼び出すには、**プラグインインストール**を使用してください。
> MCP サーバーのみをインストールすると、ツール名にプレフィックス（`blu_`）が付き、チャットパネルからスキルを直接呼び出すことができません。

**プラグインとしてインストール**（MCP サーバー + Skills を同時インストール）：

1. **Command Palette** を開く（`Cmd+Shift+P` / `Ctrl+Shift+P`）
2. **Chat: Install Plugin From Source** を実行
3. 次の URL を貼り付け：`https://github.com/blue03183/spec-tools-mcp`

<details>
<summary>.vscode/mcp.json を生成する</summary>

自動設定で `.vscode/mcp.json` を生成します：

```bash
npx spec-tools-mcp init
```

VS Code の MCP サーバーはターミナルではなく `VSCode Extension Host` 内で実行されるため、`npx` および `node` コマンドが認識されない場合があります。
`.vscode/mcp.json` に `command` と env `PATH` を明示的に指定してください：

```json
{
  "servers": {
    "spec-tools-mcp": {
      "type": "stdio",
      "command": "/Users/{ユーザー名}/.nvm/versions/node/v24.11.0/bin/npx",
      "args": ["-y", "spec-tools-mcp@latest"],
      "env": {
        "PATH": "/Users/{ユーザー名}/.nvm/versions/node/v24.11.0/bin:/usr/local/bin:/usr/bin:/bin"
      }
    }
  }
}
```

> `which npx` で npx のパスを、`echo $PATH` で PATH の値を確認してください。

IDE ウィンドウをリロードした後、**拡張機能** → **MCP サーバー - インストール済み** で `spec-tools-mcp` を右クリック → **サーバーを起動** を選択して手動で起動してください。

> **注意：** IDE ウィンドウをリロードした場合、サーバーを再起動する必要があります（自動では再起動されません）。

</details>

<details>
<summary>MCP サーバーのみインストール（ワンクリック、スキルの直接呼び出し不可）</summary>

[<img src="https://img.shields.io/badge/VS_Code-Install%20MCP%20Server-0098FF?style=flat-square&logo=visualstudiocode" alt="VS Code にインストール">](https://vscode.dev/redirect/mcp/install?name=io.github.blue03183%2Fspec-tools-mcp&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22spec-tools-mcp%40latest%22%5D%2C%22env%22%3A%7B%7D%7D)
[<img src="https://img.shields.io/badge/VS_Code_Insiders-Install%20MCP%20Server-24bfa5?style=flat-square&logo=visualstudiocode" alt="VS Code Insiders にインストール">](https://insiders.vscode.dev/redirect?url=vscode-insiders%253Amcp%252Finstall%253F%257B%2522name%2522%253A%2522io.github.blue03183%252Fspec-tools-mcp%2522%252C%2522config%2522%253A%257B%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522spec-tools-mcp%2540latest%2522%255D%252C%2522env%2522%253A%257B%257D%257D%257D)

</details>

---

**Codex CLI**

CLI でインストール：
（Codex CLI がインストールされていない場合は先にインストールしてください：`npm install -g @openai/codex`）

```bash
codex mcp add spec-tools-mcp -- npx -y spec-tools-mcp@latest
```

または手動設定（`.codex/config.toml`）：

```toml
[mcp_servers.spec-tools-mcp]
command = "npx"
args = ["-y", "spec-tools-mcp@latest"]
```

> プロジェクト設定が反映されない場合は、`vi ~/.codex/config.toml` でグローバル設定に追加してください。

---

**Kiro**

プロジェクトルートで自動設定（`.kiro` フォルダが既に存在する必要があります）：

```bash
npx spec-tools-mcp init
```

`.kiro` フォルダが存在しない場合は、先に Kiro でプロジェクトを開いてフォルダを作成してから `init` を実行してください。`.kiro/settings/mcp.json` が作成されます。

または `.kiro/settings/mcp.json` を手動で作成します：

```json
{
  "mcpServers": {
    "spec-tools-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "spec-tools-mcp"],
      "env": {}
    }
  }
}
```

保存後に Kiro を再起動するか、Kiro の機能パネル（**MCP サーバー → spec-tools-mcp → サーバーを起動**）からサーバーを手動で起動してください。「利用可能な MCP ツールは何ですか？」と質問して接続を確認できます。

---

**Cursor / その他の IDE**

プロジェクトルートで自動設定：

```bash
npx spec-tools-mcp init
```

Claude Code、Cursor、VS Code、Kiro を自動検出し、それぞれの設定ファイルを生成します。

または手動で MCP 設定ファイルに追加：

```json
{
  "servers": {
    "spec-tools-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "spec-tools-mcp@latest"]
    }
  }
}
```

<details>
<summary>ローカルインストールパスを使用する場合</summary>

まずパッケージをインストールします：

```bash
npm install spec-tools-mcp --save-dev
```

設定ファイルでローカルパスを指定します：

```json
{
  "servers": {
    "spec-tools-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["./node_modules/spec-tools-mcp/mcp-server/index.js"]
    }
  }
}
```

</details>

#### 2. カスタムスペックディレクトリ（オプション）

デフォルトでは、スペックファイルはプロジェクトルートの `ai-spec/` 以下に保存されます。別のパスを使用するには、`SPEC_ROOT_DIR` 環境変数を設定してください：

```json
{
  "mcpServers": {
    "spec-tools-mcp": {
      "command": "npx",
      "args": ["-y", "spec-tools-mcp@latest"],
      "env": { "SPEC_ROOT_DIR": "my-specs" }
    }
  }
}
```

#### 3. 再起動と確認

MCP 設定を追加したら、新しいサーバーが認識されるよう **AI エージェントを再起動**してください（IDE ウィンドウのリロードまたはチャットセッションの再起動）。

AI に次のように質問して**接続を確認**してください：

```
利用可能な MCP ツールは何ですか？
```

または `get_rules` を直接呼び出してください：

```
get_rules
```

サーバーが接続されていれば、AI が 10 個のツール（`spec_init`、`spec_todo`、`spec_work`、`get_rules`、`spec_status`、`spec_handoff`、`spec_archive`、`spec_search`、`spec_codebase_map`、`spec_baseline`）を列挙するか、開発ルールドキュメントを返します。

#### 4. スキルの使い方

MCP サーバーが接続されたら、AI チャットで自然言語でスキルをリクエストしてください。

**VS Code（GitHub Copilot — エージェントモード）**

Copilot Chat をエージェントモードに切り替えて自然にリクエストするか、`#` コマンドでスキルを直接呼び出してください：

```
#spec_init dashboard
#spec_todo dashboard
#spec_work T-01
```

**Claude Code（CLI）**

Claude Code チャットで直接リクエストしてください：

```
spec_init で dashboard を初期化して
spec_todo で要件を分析して
spec_work で T-01 を進めて
```

#### 5. 利用可能なツール

| ツール | 説明 | 例 |
|--------|------|-----|
| `spec_init` | 新しい機能スペックプロジェクトを初期化 | `spec_init で dashboard を初期化して` |
| `spec_todo` | 企画書を分析し要件インタビューを実施。複数モジュールにまたがる変更なら `todo.md` 生成前に `architecture.md` を設計 | `spec_todo で要件を分析して` |
| `spec_work` | 実行モードを選択 → todo 項目の計画作成 → 承認 → 実装 → 検証 | `spec_work で T-01 を進めて` |
| `get_rules` | `name` で規則・手順書・テンプレート文書を返す — `spec-development-rules`（デフォルト）・`spec-implementation-rules`（R5〜R9）・`codebase-wiki-authoring`・`codebase-wiki`・`change-rationale`・テンプレート 4 種。`section` を渡すと 1 節だけ返す | `開発ルールを見せて` |
| `spec_status` | 全 feature の todo 進捗と承認待ち項目を表示 | `現在のスペック状況を教えて` |
| `spec_handoff` | 別の開発者や新しいセッションがすぐに引き継げる引継ぎ文書を生成 | `dashboard の引継ぎ文書を作って` |
| `spec_archive` | 完了した feature を `projects/` から `archive/` へ移動 | `dashboard をアーカイブして` |
| `spec_search` | `_codebase/`（`generated/` インデックスを含む）からコード位置・シンボルを返す。`query` 指定時は該当セクションのみ、省略時は `index.md` + 見出し目次を返す | `コードベースで OrderService を検索して` |
| `spec_codebase_map` | ソースから `_codebase/generated/` を再生成（正規表現ベース、LLM 不使用、0 トークン）——ファイル一覧・エクスポートされたシンボル・モジュール依存グラフ・ディレクトリ構造 | `コードベースのインデックスを再構築して` |
| `spec_baseline` | 作業ツリー（untracked 含む）をクロスレビューの基準点としてスナップショットし、以降の変更を diff、または基準点を削除 — `spec_work` のクロスレビューが使用 | `T-01 のレビュー基準点を作って` |

**ツール別の役割と期待効果**

**`spec_init`**  
新機能の開発を始めるときに呼び出します。`ai-spec/projects/<feature>/` 以下に独立した作業スペースを作成し、複数の機能や開発者が同じリポジトリでファイル衝突なく作業できるようにします。また、プロジェクト共用のコードベース Wiki（`ai-spec/_codebase/`）のモジュールマップを提案し、承認されると `spec_codebase_map` を呼び出して機械的なインデックスを構築します。該当する設定ディレクトリが存在すれば、Claude Code・Codex・Copilot・Cursor 向けのコンテキストフックも設定し、ソースをスキャンする前に `_codebase/` を確認するよう促します。

**`spec_todo`**  
企画書や要件が揃ったら実行します。`docs/` のファイルを分析し、一度に一つずつ質問するインタビューを経て `requirement.md` を作成します——後続の文書が ID で参照する制約条件テーブルも含まれます。複数モジュールにまたがる構造変更（新しいデータアクセス層、ライブラリの置き換え、3 タスク以上で繰り返されるパターン）の場合は、タスクを分解する前に `architecture.md` を先に作成し承認を得ます——これによりタスクの境界は場当たり的ではなく、レビュー済みの構造に従うことになります。

**`spec_work`**  
実装を開始するとき、または前のセッションを引き継ぐときに使用します。まず実行モードの選択を求めます：**計画ごとにレビュー**（各 `plan.md` を個別に承認）または **一括実行**（モードの選択自体が残りのタスクへの一回限りの事前承認となる）。いずれのモードでも計画 → 承認 → 実装のゲートを強制し、まず `tasks/T-NN-plan.md` を作成して承認を得るまで実装をブロックします。承認時には `Approval Baseline`（承認時点の `requirement.md`/`architecture.md`/該当 todo 項目のスナップショット）も記録するため、これらのファイルが後で編集されると承認が正しく無効化されます。実装開始時、Agent はまず todo 項目を `[ ] IN PROGRESS` に変更します——セッションが途中で中断されても、次のセッションは計画に記載された変更内容と実際のコード状態を照合して残りの範囲を判断し、再開できます（別の進捗管理ファイルは不要）。完了したタスクはタスクごとのログではなく、feature 単位の `summary.md` 一つに蓄積されます。コードの場所はワークスペースを再スキャンする代わりに `_codebase/` を参照し、実装中に新たに発見した情報はすぐに `_codebase/` へ反映します。

**`get_rules`**  
AI が開発プロトコルを確認する必要があるときに呼び出します。既定の `spec-development-rules` は R1〜R4 と共通フォーマット契約、`spec-implementation-rules` は R5〜R9（計画・承認・実装・検証・報告）で `spec_work` だけが読み込みます。`codebase-wiki-authoring` は wiki のファイル形式と更新規則（`_codebase/` に書くときのみ）、`codebase-wiki` は wiki の読み方、`change-rationale` はコードを消す前にその理由を遡って確認する方法を扱います。テンプレート 4 種も同じ方法で取得できます。`section`（例: `R6 > 승인 범위와 구현 중 변경`）を渡すと文書全体の代わりに 1 節だけを返し、同梱のエージェントが必要な節だけを読むために使います。

**`spec_status`**  
複数の機能が並行して進行しているときに全体状況を把握したい場合に使用します。全 feature の todo 完了率、進行中（`IN PROGRESS`）と未着手（`TODO`）の項目を区別して表示し、承認が必要な plan も一目でわかるため、承認リクエストの見落としを防ぎます。

**`spec_handoff`**  
チームメンバーへ作業を引き継ぐ際や、長期間その機能を中断する必要があるときに使用します。機能目標・todo 状況・`summary.md` の最後に完了した項目・進行中タスクの計画済み変更を一つの文書にまとめ、次のセッションや別の開発者がコードベースを再調査せずにすぐ作業を引き継げるようにします。

**`spec_archive`**  
機能開発が完全に完了した後に呼び出します。feature フォルダを `ai-spec/archive/` に移動し、`projects/` をアクティブな作業のみの状態に保ちます。未完了の todo がある場合、または同名のアーカイブが既に存在する場合はブロックされます。

**`spec_search`**  
`_codebase/` を手動で開かずにファイル位置やシンボルをすばやく検索できます。`query` キーワードを指定すると、該当するセクションのみを返します。`query` なしで呼び出すと `index.md` と他の Wiki ファイルの見出し目次のみを返す（全文ダンプではない）ため、まず何があるかを把握してから詳細を query で調べられます。

**`spec_codebase_map`**  
Wiki のうち機械的に導出される半分（ファイル一覧、エクスポートされたシンボル、モジュール依存グラフ、ディレクトリ構造）である `_codebase/generated/` を再構築します。正規表現ベースで LLM は関与しないため呼び出しコストはほぼゼロで、鮮度チェックを行わず Wiki を読む直前に毎回再実行されます。Wiki のもう半分（モジュールマップ、モジュール固有のパターン、規約、注意事項）は判断が必要な領域であり、このツールではなく Agent が作成します。 全体再生成のほかに、ファイルを書かない参照モードが 3 つあります。`survey`（ディレクトリ別のソース数とサードパーティ・ビルド成果物の候補、`index.md` がなくても実行可）、`where`（名前・API ルート一覧の定義行範囲と参照位置）、`module`/`unmapped` の診断です。

**`spec_baseline`**  
`spec_work` のクロスレビューが使います。`create` は tracked・untracked ファイルをすべて含む作業ツリーのスナップショットを、index や作業ツリーに触れずに `refs/spec-baseline/<feature>/<label>` に固定し、`diff` は以降の変更（spec フォルダを除く）を一覧または内容で示し、`drop` は削除します。スナップショットはファイル内容を git オブジェクトとして残すため、秘密ファイルらしい新規ファイル（`.env`・`*.pem` など）や 5MB 超のファイルがあれば作成せず停止します（exit 4）。

#### 6. ワークフロー

> 図で見る: [全体フロー図](docs/workflow.md)（ラベルは韓国語）

1. `spec_init` でプロジェクトを**初期化**
   - `requirement.md` テンプレートとオプションの `docs/` フォルダを含む `ai-spec/projects/{project-name}/` フォルダを作成
   - `ai-spec/_codebase/` のモジュールマップを提案し、承認後に `spec_codebase_map` を呼び出して機械的なインデックス（ファイル一覧・シンボル・依存グラフ）を構築
   - 該当する設定ディレクトリが存在すれば IDE コンテキストフック（Claude Code / Codex / Copilot / Cursor）を設定

2. **企画書をアップロード**（オプション）
   - PDF、画像、その他の企画ファイルを `ai-spec/projects/{project-name}/docs/` にコピー

3. **`spec_todo` を実行**してドキュメントを分析しスペックファイルを生成
   - docs を読み込み、一度に一つずつ質問するインタビューを行った後 `requirement.md`（ID 付きの制約条件テーブルを含む）を作成——AI が続行前にレビューを求める
   - UI 変更が含まれる場合、`preview.html` プレビューを生成してブラウザで開き、レビューを求める
   - 複数モジュールにまたがる構造変更の場合、タスクを分解する**前に** `architecture.md`（構造決定・却下した代替案・移行戦略）を作成し承認を求める——これによりタスクの境界は場当たり的ではなく、レビュー済みの構造に従う。単一モジュールの変更ではこのステップを完全にスキップ
   - シンプルなタスク一覧 `todo.md` を生成（T-01、T-02、…）
   - 画面フローや API 統合の検証が必要な項目には E2E 項目（例: `T-01E`）が併せて生成され、対応する実装項目（`T-01`）の完了後にのみ進行する
   - `requirement.md` が既に存在する場合、分析内容は既存の要件の下に追記される

4. **`spec_work` を実行**して各タスクを実装
   - AI がまず実行モードの選択を求める——**計画ごとに個別レビュー**、または**一括実行**（モードの選択自体が残りのタスクへの一回限りの事前承認となる）
   - AI が選択したタスクの `tasks/T-NN-plan.md` を作成し、承認を求める（一括モードで既にカバーされている場合を除く）
   - 計画ファイルを直接レビュー——修正が必要な場合は `User Feedback` セクションに内容を記入し `修正` と返信
   - `承認` または `進めて` と入力する、あるいは `Approval Status` を直接 `[승인]` に変更すると実装開始。承認時にはサーバーが `Approval Baseline`（その時点の `requirement.md`/`architecture.md` の更新時刻と todo 項目のスナップショット）も記録するため、これらのファイルが後で編集されると承認が気づかぬうちに古くなるのではなく、正しく無効化される
   - 承認ゲートはサーバーレベルで強制 — 計画が `Approval Status = [승인]` を示していない限り、`spec_work` は実装手順の代わりにブロック通知を返すため、承認するまでコードは書かれない。todo 引数を省略した場合（サーバーがアクティブな todo を解決する）もゲートは適用され、**フェイルセーフ**に動作する——`Approval Status` の行が欠けているか形式が不正な場合は、許可ではなくブロックが行われる
   - 実装開始時の最初のアクションとして todo 項目を `[ ] IN PROGRESS` に変更——セッションが中断された場合（トークン制限など）、次のセッションは計画に記載された変更と実際のコード状態を照合して検出・再開できる
   - 計画からの逸脱は黙って上書きされるのではなく、タグ（`[失敗]`/`[確認]`/`[変更対象追加]`/…）付きで計画の「実装中の変更」ログに追記され、判断の根拠が残る

5. 新しいセッションを開始して `spec_work` を再度呼び出すと**いつでも再開**可能
   - AI が `todo.md` で `IN PROGRESS` 項目を最初に確認してそのタスクへ直接移動し、計画の変更ログを実際のコードベース（`git status`/`git diff`）と照合して残りの範囲を判断——古くなり得る別の進捗ファイルは存在しない
   - `_codebase/` が蓄積されたコード位置・パターンの知識を提供するため、セッションや機能をまたいでコードベースをゼロから再スキャンする必要がない

6. 以降のタスクについてはステップ 3～4 を繰り返す。タスクが完了するたびに feature 単位の `summary.md` に一節が追加され、レビュアーが何がなぜ変わったかを確認する唯一の文書となる

7. **作業を引き継ぐ**際は引継ぎ文書を依頼
   - `spec_handoff` が機能目標・todo 状況・`summary.md` の最後に完了した項目・進行中タスクの計画済み変更をまとめた文書を生成

8. **機能が完了**したらアーカイブして `projects/` を整理
   - `spec_archive` がフォルダを `ai-spec/archive/` へ移動——未完了の todo があるか同名アーカイブが既に存在する場合はブロック

#### 7. 生成されるフォルダ構造

```
ai-spec
├─ _codebase/                      # プロジェクト共用コードベース Wiki（全機能で共有）
│   ├─ index.md                    # モジュールマップ（人間/Agent 承認済み）、プロジェクト概要、主要フロー
│   ├─ modules/
│   │   └─ <domain>.md             # ドメイン別：役割 + モジュール固有パターン（判断に基づき作成）
│   ├─ conventions.md              # 共通規約、命名ルール、アーキテクチャパターン
│   ├─ gotchas.md                  # 暗黙的な制約・注意事項（人間が作成 / コードで検証）
│   ├─ .mapignore                  # （オプション）.gitignore では表現できない、インデックスから除外するパス
│   └─ generated/                  # spec_codebase_map が機械的に生成 —— 手動編集禁止
│       ├─ summary.md              # スキャン範囲、除外項目、モジュール別シンボル抽出カバレッジ
│       ├─ dependencies.md         # モジュール依存グラフ（import レベル、唯一の正）
│       ├─ tree.md                 # ディレクトリ構造
│       └─ modules/<domain>.md     # モジュール別ファイル一覧、エクスポートされたシンボル、外部依存
├─ templates/                      # （オプション）カスタムテンプレート
│   ├─ requirement.md              # カスタム要件テンプレート
│   └─ todo.md                     # カスタム todo テンプレート
└─ projects/
    └─ <feature>                   # 機能ごとのプロジェクトフォルダ
        ├─ requirement.md          # 要件ドキュメント（Single Source of Truth）、ID 付き制約条件テーブルを含む
        ├─ architecture.md         # （条件付き）feature 全体を貫く構造決定 + 却下した代替案 —— 複数モジュールにまたがる変更のみ
        ├─ preview.html            # UI プレビュー（UI 変更が含まれる場合に生成）
        ├─ todo.md                 # AI が生成したタスクリスト
        ├─ summary.md              # feature 単位の変更ログ —— タスク完了ごとに一節を追加
        ├─ docs/                   # 元の企画ファイル（PDF、画像など）
        └─ tasks/
            └─ T-NN-plan.md        # タスクごとの設計意図、実装方針、承認ステータス（E2E タスク: T-NNE-plan.md）
```

**エージェント**: プラグインは `agents/` にエージェント定義 3 つも同梱します。`spec-scaffolder`（承認済みモジュールマップから wiki をバックグラウンドで作成）、`spec-implementer`（todo 項目 1 つの plan・実装・検証・記録）、`spec-verifier`（分離したコンテキストでのクロスレビュー、コードは修正しない）です。`spec_work` は委任するか現在のセッションで進めるかを尋ねます。MCP のみのインストールではエージェントが使えず現在のセッションが直接実行します。承認ゲートは同じです。

**`_codebase/` の役割**：2 種類のファイルに分かれます。`generated/**` は `spec_codebase_map` を呼び出すたびにゼロから再構築されるため（正規表現ベース、LLM 不使用、事実上無料）、手動で編集してはいけません——内容に誤りがあれば、ファイルではなくモジュールマップを修正します。それ以外はすべて判断に基づいて Agent が作成し（`gotchas.md` のみ人間が作成）、根底の判断が変わったときだけ更新されます。この分離により、ファイル・シンボル・依存関係のデータはトークンコストなしで常に最新であり、導出が難しい知識（モジュールの境界がなぜそう定められたか、どんなパターンに従うか）はセッションをまたいで保持されます。

**カスタムテンプレート**：`ai-spec/templates/requirement.md` または `ai-spec/templates/todo.md` を配置すると、組み込みのデフォルトの代わりに独自のテンプレート形式を使用できます。

> **フォーマット契約**：`spec_status`・`spec_work`・`spec_handoff`・`spec_archive` ツールはこれらのファイルを解析するため、カスタムテンプレートも解析可能な構造を維持する必要があります。
> - `todo.md` — 各項目は `## [T-NN] タイトル` 見出しで始まり、`[ ] TODO`・`[ ] IN PROGRESS`・`[x]` のいずれかを含む `상태`（状態）行が必要
> - `tasks/T-NN-plan.md` — `Approval Status` 行の後に `[대기]`（保留）または `[승인]`（承認済み）が続く必要がある。欠けているか形式が不正な場合、`spec_work` は安全のため実装をブロックする。承認済みの計画には、承認時点の入力を記録した `Approval Baseline` も必要
> - `requirement.md` — `## 기능 목표`（目標）見出しを維持することで `spec_handoff` が機能目標を抽出できる
>
> この形式より前に作成されたスペック（タスクごとの `<T-NN>-<要約>/{plan.md,update.md}` フォルダ形式）も引き続き動作します——`tasks/T-NN-plan.md` が存在しない場合、`spec_work` は旧パスにフォールバックし、同梱のスキルが初めて触れたタイミングで移行します。完全な契約は `get_rules`（`name: "spec-development-rules"`）の「포맷 계약」を、移行ルールは「기존 spec 하위 호환」を参照してください。

#### 8. 注意事項

- `ai-spec/_codebase/` は継続的に蓄積されるコードベース知識ベースです。`spec_init` で一度構築すれば、以降のすべての機能・タスクでワークスペースを再スキャンすることなく参照でき、プロジェクトが大きくなるほどトークン節約の効果が高まります。
- `_codebase/` はすべての feature が共有するファイルです。複数の開発者が同じモジュールを同時に作業すると、`generated/**` で git のマージコンフリクトが発生することがあります — これらのファイルは手動でマージせず、マージ後にもう一度 `spec_codebase_map` を呼び出してマージ後のコードから再生成してください（ソースの純粋関数なので、再生成した結果だけが正しい状態です）。`index.md`/`modules/**`/`conventions.md`/`gotchas.md` は判断に基づく文書であり、通常どおりマージできます。
- コンテキストが長くなりすぎると AI の精度が低下することがあります。各 TODO 項目ごとに新しいセッションを開始することをお勧めします。タスク番号を直接渡すと（例：`spec_work T-02`）、そのタスクに直接ジャンプできます。
- `_codebase/generated/` は git による鮮度判定を行わず、`spec_codebase_map` を呼び出すたびに完全に再構築されます——スキャンは正規表現ベースで LLM が関与しないため、再実行のコストは数百ミリ秒・0 トークンで済み、内容が実際に変わった場合のみファイルを書き込みます（変更がなければアシスタントのプロンプトキャッシュを無効化しません）。git の有無にかかわらず同様に動作し、git がない場合はファイルシステムを直接走査するフォールバックになります（この場合 `.gitignore` は反映されないため、`.mapignore` で補ってください）。
- **トークン効率**：TODO 項目ごとに新しいセッションを開始し（長いコンテキストは精度を下げコストを増やします）、Wiki 全体をダンプする代わりに `query` を指定して `spec_search` を呼び出し、`_codebase/` のエントリを簡潔かつ表中心に保つことで、プロジェクトが大きくなっても検索・調査コストを低く保てます。
- **スキルコンテキストの再利用**：`get_rules` がセッションごとに一度だけ取得されるのと同様に、すでにコンテキストにあるスキルは再取得されません。`spec_work` は承認ゲートを確認するために再呼び出しが必要な点で例外ですが、その再呼び出し時に `skill_loaded=true` を渡すと、サーバーはゲート判定のみを返しスキル本文を省略します。同梱のスキルはこれを自動的に指示します。

---

## アップデート

新しいバージョンがリリースされた場合、インストール方法に応じてアップデートします。

**Claude Code**

インストールコマンドを再実行すると、最新バージョンに置き換えられます。

```sh
/plugin marketplace add blue03183/spec-tools-mcp
/plugin install spec-tools-mcp@spec-tools-mcp-marketplace
```

**VS Code / GitHub Copilot（プラグイン）**

初回インストールと同じ手順で進めてください。既存のプラグインが最新バージョンに置き換えられます。

1. **Command Palette** を開く（`Cmd+Shift+P` / `Ctrl+Shift+P`）
2. **Chat: Install Plugin From Source** を実行
3. 同じ URL を貼り付け：`https://github.com/blue03183/spec-tools-mcp`

**npx ベースの設定（Codex CLI、Cursor、その他の IDE）**

`npx -y` を使用した設定は、サーバー起動時に自動的に最新バージョンを取得します。手動での作業は不要です。

古いバージョンが引き続き使用される場合は、次のコマンドでキャッシュを更新してください。

```bash
npx --yes spec-tools-mcp@latest
```

**ローカルインストール（`npm install --save-dev`）**

```bash
npm update spec-tools-mcp
```

アップデート後は AI エージェントを再起動してください。

---

## コントリビューション

コントリビューションはいつでも大歓迎です！バグを見つけた場合や機能のご要望は、[issue を作成](https://github.com/blue03183/spec-tools-mcp/issues)してください。Pull Request もお待ちしています。

## ライセンス

MIT
