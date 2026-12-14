# Chrome でローカル接続用 Flutter 試作を確認する

この試作で確認できるのは、仮アカウントでのサインインと、そのアカウントが参加する日記帳の一覧です。ブラウザー画面試作の編集画面や、日記帳の作成・招待・送信・保存はこの Flutter 試作では操作できません。[ブラウザー画面試作の開き方](../prototype/goodnotes-reference/README.md)は別にあります。

## 準備

Mac に Chrome、Python 3、Flutter 3.41.9、Supabase CLI 3.6.0、Docker が用意されていることを前提とします。インストール、クラウド接続、実データ、Xcode は不要です。以下はリポジトリのルートで実行します。既存の作業を切り替えずに main を試す場合は、空きディレクトリで次を実行します。

```sh
git clone --branch main --single-branch https://github.com/haruto-spikestudio/exchange-diary-app.git exchange-diary-chrome
cd exchange-diary-chrome
```

## 専用環境の準備

以下は**上で新しく作ったクローンのルート**で実行します。このクローンの Supabase 設定だけを、一時的に専用 ID `diary_chrome_preview` と専用ポート `57420〜57429`、`5783` に変更します。別の作業の checkout や共有 Docker / Colima の設定は変更せず、`supabase db reset` も実行しません。[Supabase のローカル開発ガイド](https://supabase.com/docs/guides/local-development)、[CLI の `--network-id`](https://supabase.com/docs/reference/cli/supabase-logs)、[Docker の bridge 設定](https://docs.docker.com/engine/network/port-publishing/#setting-the-default-bind-address-for-containers)を参照し、専用 bridge を指定します。

1. Docker が起動していることと、ローカルの Docker context を確認します。`docker info` が失敗する場合や、context がリモートの場合は進まないでください。

   ```sh
   docker info > /dev/null
   docker context show
   docker context inspect --format '{{.Endpoints.docker.Host}}'
   docker version --format '{{.Server.Version}}'
   ```

   接続先は `unix://` で始まるローカルソケット、Docker Engine は **28.0.0 以降**を使います。Docker の公式資料では、それより前のバージョンはループバック公開ポートに同一 L2 ネットワークから到達できる場合があるためです。`DOCKER_HOST` または `DOCKER_CONTEXT` が設定された環境では仮データ用スクリプトが拒否します。`env | grep '^DOCKER_\(HOST\|CONTEXT\)='` で表示された場合、この作業用シェルで `unset DOCKER_HOST DOCKER_CONTEXT` を実行し、上の確認を最初からやり直してください。共有設定は変更しません。

2. **衝突がないことを確認します。** 次の各一覧に `diary_chrome_preview` を含むコンテナ・ボリューム、または `diary_chrome_preview_loopback` ネットワークが既にあれば停止してください。Docker のポート一覧または macOS の `lsof` 出力に `57420〜57429`、`5783` のいずれかがあれば停止してください。`lsof` が何も表示せず終了コード 1 になるのは対象がない場合です。コマンド自体が失敗した場合も進みません。

   ```sh
   docker ps -a --format '{{.Names}} {{.Ports}}'
   docker volume ls --format '{{.Name}}'
   docker network ls --format '{{.Name}}'
   lsof -nP -iTCP:57420-57429 -iUDP:57420-57429 -iTCP:5783 -iUDP:5783
   ```

3. クローン内の設定が未変更であることを確認し、専用 ID とポートを設定します。最初のコマンドが差分を表示した場合や、Python がエラーを出した場合は進まないでください。

   ```sh
   git diff HEAD --exit-code -- supabase/config.jsonc && python3 -c 'from pathlib import Path; import re; p=Path("supabase/config.jsonc"); s=p.read_text(); assert s.count("\"project_id\": \"seabiscuit\"") == 1; assert "54321" in s and "54322" in s and "8083" in s; s=s.replace("\"project_id\": \"seabiscuit\"", "\"project_id\": \"diary_chrome_preview\""); s=re.sub(r"\b543(\d\d)\b", lambda m: "574"+m.group(1), s); p.write_text(s.replace("8083", "5783"))'
   ```

4. 新しい専用 bridge を作り、設定を確認します。既存のネットワークを再利用しません。表示された `com.docker.network.bridge.host_binding_ipv4` が `127.0.0.1` でなければ起動しないでください。

   ```sh
   docker network create --driver bridge --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 diary_chrome_preview_loopback
   docker network inspect --format '{{index .Options "com.docker.network.bridge.host_binding_ipv4"}}' diary_chrome_preview_loopback
   ```

## 起動して試す

1. 上記の専用 bridge でローカル Supabase を起動します。必要なサービスだけを起動します。起動時の出力にはローカル鍵が含まれるため、共有しないでください。

   ```sh
   supabase start --network-id diary_chrome_preview_loopback --exclude realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor,mailpit
   ```

2. **仮データを作る前に** Docker 側と Mac 側の両方の待受を確認します。

   ```sh
   docker ps --filter network=diary_chrome_preview_loopback --format '{{.Names}} {{.Ports}}'
   lsof -nP -iTCP:57420-57429 -iUDP:57420-57429 -iTCP:5783 -iUDP:5783
   ```

   Docker の一覧で、この試作用コンテナの公開先がすべて `127.0.0.1:ポート番号` であり、API `57421` と DB `57422` が含まれることを確認します。公開先のないコンテナ内部ポートの表示は対象外です。macOS 側でも Docker が公開した各ポートの待受が `127.0.0.1` に限られ、API と DB の待受が表示されることを確認します。`0.0.0.0`、`*`、`[::]`、それ以外のアドレスが一つでもある場合、または対応する待受を確認できない場合は試用を中止し、下記の停止・片付け手順で**この専用プロジェクトだけ**停止してください。

3. 同じルートで、画面共有・録画・ログ保存をしていない自分専用のターミナルから実行します。ランダムに生成された仮メール、仮パスワード、日記帳名がその場に表示されます。パスワードは再表示できないため、試す間だけ手元に控え、共有しないでください。出力のリダイレクトやパイプは拒否されます。

   ```sh
   python3 scripts/local_preview.py create
   ```

4. 別のターミナルを同じリポジトリのルートで開き、次を実行します。スクリプトはローカル Supabase の URL と匿名鍵を使って Chrome を起動します。

   ```sh
   python3 scripts/run_local_app.py
   ```

5. 表示されたメールとパスワードを入力し、「サインインして一覧を取得」を押します。手順 3 に表示された確認用の日記帳が一覧に現れることを確認します。

## 停止と後片付け

1. Flutter を起動したターミナルで `q` を押すか `Control + C` で停止します。
2. Supabase を動かしたまま、ルートで `python3 scripts/local_preview.py cleanup` を実行します。この操作は記録された仮アカウント・日記帳と参加関係を対象にし、別のデータとの関連が見つかれば削除を拒否します。既存データを一括削除する操作ではありません。
3. 専用プロジェクトのみを停止し、その試作用のデータボリュームと専用 bridge を片付けます。`--all` は使いません。ネットワークに別のコンテナが接続されている場合は削除を中止して確認してください。ネットワークが既に消えていれば削除は不要です。

   ```sh
   supabase stop --project-id diary_chrome_preview --no-backup
   docker network inspect diary_chrome_preview_loopback
   docker network rm diary_chrome_preview_loopback
   git restore -- supabase/config.jsonc
   ```

   接続されているコンテナが `Containers` に残っている場合は `docker network rm` を実行しないでください。`git restore` はこの手順で作ったクローンの設定変更を戻す操作です。手順途中で中止し Supabase が起動していない場合は、作成済みの専用 bridge とクローン内設定だけを片付けます。作成した仮データの `cleanup` が失敗した場合は状態を残して原因を確認し、`--no-backup` を実行しないでください。

仮データの識別情報はルートの `.local-preview.json` に保存され、Git の対象外です。パスワードは保存されません。同時実行と二重作成は拒否されるので、もう一度試す前に `cleanup` してください。作成や削除の途中で失敗した場合も状態ファイルを残します。同じローカル DB を起動してから再度 `cleanup` してください。別の DB やローカル以外の接続先では片付けを拒否します。

サインアップの応答が失われ、アカウントの作成有無を確認できない場合は、処理中の要求を取りこぼさないよう状態ファイルを残して削除を止めます。繰り返しても解消しない場合はファイルを消さずに技術担当へ相談してください。仮データに別の日記帳やデータを関連付けた場合も安全のため片付けを拒否します。

## 開発者向けの確認

`python3 -m unittest discover -s tests -v` は Docker を使わずに作成・失敗・再実行・片付け・接続先拒否の境界を模擬します。`flutter analyze` と `flutter test` は `app/` で実行します。既存の `python3 scripts/test_local_api.py` は別の仮データで Flutter の接続を検証し、終了時に通常どおり自動で片付けます。
