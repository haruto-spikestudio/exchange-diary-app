# ローカル認可試作

Supabase CLI 3.6.0 と Docker を使用する。クラウドへの接続や本番データは使わない。リポジトリのルートで次を実行する。

```sh
supabase start --exclude realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor,mailpit
supabase db test
python3 scripts/test_invite_race.py
python3 scripts/test_block_race.py
python3 scripts/test_exit_race.py
python3 scripts/test_draft_open_race.py
python3 scripts/test_local_api.py
python3 scripts/test_photo_deletion.py
```

`test_invite_race.py` と `test_local_api.py` はローカル DB にだけ仮データを作成し、終了時に削除する。認可を受ける API 呼び出しには匿名鍵と利用者の JWT を使用し、テストデータの準備にはローカル PostgreSQL の管理権限を使う。`supabase db reset` はローカル DB のデータを消去する。

退出・ブロック、写真削除キュー、版付き下書きと順番の RPC はローカル試作。日記帳作成、招待発行・無効化、ページ送信・スキップ、削除同意、通知配信は未実装。検証範囲と残課題は [技術構成の提案](../docs/technology.md#2026-12-12-フェーズ2追加検証) を参照。

写真実体の削除・再試行・遅延アップロードの再確認は `python3 scripts/drain_photo_deletions.py --watch` の実行中に行う。ローカル Supabase のサービス権限を使い、非ローカル URL は拒否する。停止中は処理されず、本番向けの常駐基盤・監視・削除履歴の保持期間は未決定。

`join_diary` は `status` を持つ JSON を返す。参加資格のある利用者には満員の場合のみ `diary_name` を追加し、他の日記帳情報は返さない。ブロック対象者や未清掃の旧退出者には日記帳名を返さない。新しい退出処理で清掃した人は、ブロックがすべて解除された後に有効な招待で再参加できる。旧実装で退出済みだった人は清掃済みと断定できないため `former_member` として拒否する。定員到達で一括失効したリンクは、発行者が退出するまで理由を `full` として保持する。
