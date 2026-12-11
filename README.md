# Local HTTP Server MCP

AIからMac上の指定フォルダをHTTPで配信し、ブラウザでプレビューするためのMCPサーバーです。複数のチャットが同じHTTPサーバーを使います。

## セットアップ

macOSのデスクトップ環境とNode.js 22以上が必要です。リポジトリを取得したら `npm ci` を実行し、MCPクライアントに標準入出力のサーバーとして登録します。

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

Claude Codeでは、次のコマンドでユーザー単位の設定に登録できます。`/path/to/local-http-server-mcp/index.js` は、取得したリポジトリ内の `index.js` の絶対パスに置き換えてください。

```sh
claude mcp add --env LOCAL_HTTP_MCP_PORT=5555 --transport stdio --scope user local-http-server -- node "/path/to/local-http-server-mcp/index.js"
claude mcp list
```

Codex CLIでは、次のコマンドで登録・確認できます。同様に `index.js` のパスを置き換えてください。

```sh
codex mcp add local-http-server --env LOCAL_HTTP_MCP_PORT=5555 -- node "/path/to/local-http-server-mcp/index.js"
codex mcp list
```

設定方法の詳細は、[Claude Codeのローカルstdioサーバー登録](https://code.claude.com/docs/en/mcp#option-3-add-a-local-stdio-server)と[Codex CLIのMCP設定](https://learn.chatgpt.com/docs/extend/mcp?surface=cli#configure-with-the-cli)を参照してください。

`LOCAL_HTTP_MCP_PORT` を省略した場合は `5555` を使います。希望ポートが使用中の場合は空いているポートで起動し、状態確認の結果とMCPクライアントのログに実際の番号を表示します。複数のチャットで使う場合は、同じ設定で起動してください。

## MCPツール

| ツール | 入力 | 内容 |
|---|---|---|
| `get_server_status` | なし | トップページのURL、希望ポートと実際のポート、競合時の通知を返す |
| `publish_folder` | `directory`、任意の `note` | 絶対パスを指定する。Macの確認ダイアログで許可すると配信を始め、URLと設定済みの用途メモを返す |
| `list_previews` | なし | 配信中のフォルダ、URL、設定済みの用途メモを返す |
| `update_preview_note` | `id`、`note` | 登録済みで利用可能なフォルダの用途メモを更新する。メモだけの変更では確認ダイアログを表示しない |
| `unpublish_folder` | `id` | 配信を止め、登録を削除する |

`note` は用途を記す任意の短いメモです。前後の空白を除いて500文字まで指定でき、`null` または空白だけの文字列を明示すると削除します。`publish_folder` で省略した場合は既存のメモを保持し、指定した場合は配信中のフォルダでも更新します。

トップページの左側で配信中のフォルダを選ぶと、右側に絶対パス、用途メモ、ファイル一覧が表示されます。「Open in new tab」をクリックすると、`index.html` があればそのページを、なければファイル一覧を別タブで開きます。登録と用途メモはサーバーの再起動後も復元されます。最後のMCPが切断されると約1分後にサーバーが停止します。

HTTPはこのMacでのみ待ち受けます。同じMac上のブラウザやアプリからトップページと配信ファイルにアクセスできるため、共有したいファイルだけが入ったフォルダを登録してください。

ローカルテストは `npm test` で実行できます。
