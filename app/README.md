# ローカル接続用 Flutter 試作

Flutter 3.41.9 と Supabase CLI 3.6.0 で検証した。iOS 実機向けの構成・ビルドは含まない。

リポジトリのルートで `supabase start` を実行後、`python3 scripts/run_local_app.py` で Chrome 向けに起動する。スクリプトは CLI のローカル状態から URL と匿名鍵だけを取得し、クラウド URL は拒否する。Chrome は別途必要。鍵はソースコードや設定ファイルに記録しない。

サインインにはローカル Auth 上の仮アカウントと、そのユーザーが参加する仮の日記帳が必要。`python3 scripts/test_local_api.py` は仮アカウントと日記帳を作り、Flutter によるサインインと一覧取得まで実行した後、仮データを削除する。

`flutter analyze` と `flutter test` は `app/` で実行する。ローカル接続の結合テストは環境変数がない通常の `flutter test` ではスキップし、上記スクリプトから実行する。
