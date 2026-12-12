# ローカル認可試作

Supabase CLI 3.6.0 と Docker を使用する。クラウドへの接続や本番データは使わない。リポジトリのルートで次を実行する。

```sh
supabase start --exclude realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor,mailpit
supabase db test supabase/tests/authorization.test.sql
python3 scripts/test_invite_race.py
python3 scripts/test_local_api.py
```

`test_invite_race.py` と `test_local_api.py` はローカル DB にだけ仮データを作成し、終了時に削除する。認可を受ける API 呼び出しには匿名鍵と利用者の JWT を使用し、テストデータの準備にはローカル PostgreSQL の管理権限を使う。`supabase db reset` はローカル DB のデータを消去する。

DB、写真参照、限定したクライアント操作と招待参加を試作している。日記帳作成、招待発行・無効化、退出、ブロック、写真実体の削除と再試行、下書きの版管理や順番の更新は未実装。特に退出・ブロック等の将来の処理も招待参加と同じ日記帳ロックを取得する必要がある。検証範囲と残課題は [技術構成の提案](../docs/technology.md#2026-12-12-ローカル試作の結果) を参照。

`join_diary` は `status` を持つ JSON を返す。参加資格のある利用者には満員の場合のみ `diary_name` を追加し、他の日記帳情報は返さない。退出者・ブロック対象者には日記帳名を返さない。退出済みの人は、退出時の削除と招待失効を実装するまで `former_member` として再参加を拒否する。定員到達で一括失効したリンクは理由を `full` として保持し、有効期限内かつ発行者が在籍している間は満員として応答する。
