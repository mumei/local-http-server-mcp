# Local HTTP Server MCP

AIから手元のPCにあるフォルダをHTTPで配信し、ブラウザでプレビューするためのMCPサーバーです。複数のチャットが同じHTTPサーバーを使います。

## セットアップ

### 共通の準備

1. Node.js 22以上を用意します。フォルダの配信を許可するには、ログイン済みのデスクトップが必要です。

   | OS | 承認ダイアログに必要なもの |
   |---|---|
   | macOS | 標準のAppleScript |
   | Windows | 標準のWindows PowerShell 5.1とWindows Forms |
   | Linux | グラフィカルなデスクトップと `zenity` |

2. リポジトリを取得し、そのフォルダで依存関係をインストールします。

   ```sh
   npm ci
   ```

3. 下の方法A・Bから、使っているMCPクライアントに合う登録方法を一つ選びます。

### 方法A　JSON設定ファイルで登録

`mcpServers` に対応するクライアント（Claude DesktopやClaude Codeのプロジェクト設定 `.mcp.json` など）で使います。

1. クライアントのMCP設定ファイルを開きます。
2. `mcpServers` に `local-http-server` を追加します。既存のサーバー設定はそのまま残し、`args` を取得したリポジトリの `index.js` の絶対パスに変更します。Windowsのパスは `C:/path/to/local-http-server-mcp/index.js` のように書けます。

   ```json
   {
     "mcpServers": {
       "local-http-server": {
         "command": "node",
         "args": ["/path/to/local-http-server-mcp/index.js"],
         "env": { "LOCAL_HTTP_MCP_PORT": "5555" }
       }
     }
   }
   ```

3. 設定を保存し、クライアントを再起動または設定を再読み込みします。

### 方法B　CLIコマンドで登録

#### Claude Code

1. 次のコマンドのパスを、取得したリポジトリ内の `index.js` の絶対パスに置き換えて実行します。ユーザー設定に登録されます。

   ```sh
   claude mcp add --env LOCAL_HTTP_MCP_PORT=5555 --transport stdio --scope user local-http-server -- node "/path/to/local-http-server-mcp/index.js"
   ```

2. `claude mcp list` を実行し、`local-http-server` が表示されることを確認します。

#### Codex CLI

1. 次のコマンドのパスを、取得したリポジトリ内の `index.js` の絶対パスに置き換えて実行します。

   ```sh
   codex mcp add local-http-server --env LOCAL_HTTP_MCP_PORT=5555 -- node "/path/to/local-http-server-mcp/index.js"
   ```

2. `codex mcp list` を実行し、`local-http-server` が表示されることを確認します。

設定方法の詳細は、[Claude Codeのローカルstdioサーバー登録](https://code.claude.com/docs/en/mcp#option-3-add-a-local-stdio-server)と[Codex CLIのMCP設定](https://learn.chatgpt.com/docs/extend/mcp?surface=cli#configure-with-the-cli)を参照してください。

`LOCAL_HTTP_MCP_PORT` を省略した場合は `5555` を使います。希望ポートが使用中の場合は空いているポートで起動し、状態確認の結果とMCPクライアントのログに実際の番号を表示します。複数のチャットで使う場合は、同じ設定で起動してください。

## MCPツール

| ツール | 入力 | 内容 |
|---|---|---|
| `get_server_status` | なし | トップページのURL、希望ポートと実際のポート、競合時の通知を返す |
| `publish_folder` | `directory`、任意の `note` | 絶対パスを指定する。確認ダイアログで許可すると配信を始め、URLと設定済みの用途メモを返す |
| `list_previews` | なし | 配信中のフォルダ、URL、設定済みの用途メモを返す |
| `update_preview_note` | `id`、`note` | 登録済みで利用可能なフォルダの用途メモを更新する。メモだけの変更では確認ダイアログを表示しない |
| `unpublish_folder` | `id` | 配信を止め、登録を削除する |

`note` は用途を記す任意の短いメモです。前後の空白を除いて500文字まで指定でき、`null` または空白だけの文字列を明示すると削除します。`publish_folder` で省略した場合は既存のメモを保持し、指定した場合は配信中のフォルダでも更新します。

トップページの左側で配信中のフォルダを選ぶと、右側に絶対パス、用途メモ、ファイル一覧が表示されます。「新しいタブで開く」をクリックすると、`index.html` があればそのページを、なければファイル一覧を別タブで開きます。トップページとファイル一覧はブラウザの言語設定に合わせて日本語または英語で表示します。登録と用途メモはサーバーの再起動後も復元されます。最後のMCPが切断されると約1分後にサーバーが停止します。

HTTPはこのPCでのみ待ち受けます。同じPC上のブラウザやアプリからトップページと配信ファイルにアクセスできるため、共有したいファイルだけが入ったフォルダを登録してください。

ローカルテストは `npm test` で実行できます。
