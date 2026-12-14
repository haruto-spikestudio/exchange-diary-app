# Chrome でローカル接続用 Flutter 試作を確認する

この試作で確認できるのは、仮アカウントでのサインインと、そのアカウントが参加する日記帳の一覧です。ブラウザー画面試作の編集画面や、日記帳の作成・招待・送信・保存はこの Flutter 試作では操作できません。[ブラウザー画面試作の開き方](../prototype/goodnotes-reference/README.md)は別にあります。

## 準備

Mac に Chrome、Python 3、Flutter 3.41.9、Supabase CLI 3.6.0、Docker が用意されていることを前提とします。インストール、クラウド接続、実データ、Xcode は不要です。以下はリポジトリのルートで実行します。既存の作業を切り替えずに main を試す場合は、空きディレクトリで次を実行します。

```sh
git clone --branch main --single-branch https://github.com/haruto-spikestudio/exchange-diary-app.git exchange-diary-chrome
cd exchange-diary-chrome
```

**Supabase を起動する前に**、ほかの作業に影響しない専用ローカル Docker 環境であり、公開されるすべてのポート（API、DB を含む）が起動時からループバックに限定されることを確認してください。既存の同じ Supabase プロジェクトやポートと競合する環境では実行しません。確認できない場合はここで止めてください。共有 Docker / Colima の設定変更や `supabase db reset` は行いません。

## 起動して試す

1. 上記の隔離を確認した環境で、リポジトリのルートからローカル Supabase を起動します。必要なサービスだけを起動します。

   ```sh
   supabase start --exclude realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor,mailpit
   ```

2. 同じルートで、画面共有・録画・ログ保存をしていない自分専用のターミナルから実行します。ランダムに生成された仮メール、仮パスワード、日記帳名がその場に表示されます。パスワードは再表示できないため、試す間だけ手元に控え、共有しないでください。出力のリダイレクトやパイプは拒否されます。

   ```sh
   python3 scripts/local_preview.py create
   ```

3. 別のターミナルを同じリポジトリのルートで開き、次を実行します。スクリプトはローカル Supabase の URL と匿名鍵を使って Chrome を起動します。

   ```sh
   python3 scripts/run_local_app.py
   ```

4. 表示されたメールとパスワードを入力し、「サインインして一覧を取得」を押します。手順 2 に表示された確認用の日記帳が一覧に現れることを確認します。

## 停止と後片付け

1. Flutter を起動したターミナルで `q` を押すか `Control + C` で停止します。
2. Supabase を動かしたまま、ルートで `python3 scripts/local_preview.py cleanup` を実行します。この操作は記録された仮アカウント・日記帳と参加関係を対象にし、別のデータとの関連が見つかれば削除を拒否します。既存データを一括削除する操作ではありません。
3. 自分がこの確認のために起動した専用環境なら、ルートで `supabase stop` を実行します。共有環境や他の人が使っているスタックは停止しないでください。

仮データの識別情報はルートの `.local-preview.json` に保存され、Git の対象外です。パスワードは保存されません。同時実行と二重作成は拒否されるので、もう一度試す前に `cleanup` してください。作成や削除の途中で失敗した場合も状態ファイルを残します。同じローカル DB を起動してから再度 `cleanup` してください。別の DB やローカル以外の接続先では片付けを拒否します。

サインアップの応答が失われ、アカウントの作成有無を確認できない場合は、処理中の要求を取りこぼさないよう状態ファイルを残して削除を止めます。繰り返しても解消しない場合はファイルを消さずに技術担当へ相談してください。仮データに別の日記帳やデータを関連付けた場合も安全のため片付けを拒否します。

## 開発者向けの確認

`python3 -m unittest discover -s tests -v` は Docker を使わずに作成・失敗・再実行・片付け・接続先拒否の境界を模擬します。`flutter analyze` と `flutter test` は `app/` で実行します。既存の `python3 scripts/test_local_api.py` は別の仮データで Flutter の接続を検証し、終了時に通常どおり自動で片付けます。
