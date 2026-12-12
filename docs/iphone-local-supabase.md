# iPhone からローカル Supabase へ接続する準備案

Issue #5 の Xcode 不要な準備。これは製品仕様の決定や実機での成功記録ではない。iOS プロジェクト作成と実機接続は未実施。中継はループバック上の模擬 API でのみ検証した。Issue #10 の操作体験や #11 の写真削除の確認は対象外。

## 選択する経路と停止条件

信頼できる同一のプライベート Wi-Fi 上で、iPhone → Mac の Wi-Fi IPv4 アドレスの一時的なポート → Mac の `127.0.0.1` に転送された **専用環境の API ポート**という経路を想定する。Mac 側には **Wi-Fi の特定 IPv4 アドレスだけ**に待ち受け、指定した iPhone の IPv4 からだけ受け付ける一時的な TCP 中継を設ける。中継先のアドレスはループバック固定で、ポートは実行時に必ず明示する。これは選んだポートを中継するだけであり、転送先が専用 API かどうかは検証しない。アドレス制限は認証ではなく、同一 LAN の盗聴やなりすましを防げない。HTTP なので仮データ・専用の仮パスワードだけを使い、共有 Wi-Fi では実行しない。

この経路を使う前に、Mac の全インターフェースの待受と Colima の転送を確認し、API 自体や DB などが LAN から直接到達しないことを確認する。`supabase status` の `127.0.0.1` 表示や Docker の表示だけで安全とは判断しない。共有環境では管理ポートの待受範囲を限定できていないため、実環境での中継検証を保留した。既存環境の設定やコンテナは変更していない。Colima/Lima はゲストのワイルドカード待受をホストのワイルドカードへ転送し得る（[Colima の転送設定](https://github.com/abiosoft/colima/blob/main/environment/vm/lima/yaml.go)）。このリンクは現行 main の実装であり、導入済み版の動作保証ではない。

まず `docker ps --format 'table {{.Names}}\t{{.Ports}}'` と `lsof -nP -iTCP -sTCP:LISTEN` で稼働中のポートとバインド先を調べる。IPv4・IPv6 のワイルドカード、別インターフェース、既存サービスとの衝突を含めて確認する。Supabase の API がループバックだけに見え、かつ DB 等が外部向けでないことを確認できない場合は **中継を起動せず停止**する。必要な転送制限がこの構成で実現できなければ、既存 Colima の設定変更や削除をせず、別の隔離方法を設計する。ポート転送後にも Mac の待受と、別の許可されていない LAN 端末からの到達拒否を確認する。

安全条件を満たした場合のみ、リポジトリのルートで `python3 scripts/iphone_api_relay.py --bind <MacのWi-Fi IPv4> --peer <iPhoneのWi-Fi IPv4> --port <中継用の未使用ポート> --upstream-port <確認済み専用APIポート>` を実行し、そのターミナルで Ctrl-C を押すと停止する。両アドレスは RFC 1918 IPv4 に限定し、`0.0.0.0` は指定できない。ポートは 1024〜65535 の異なる番号とする。待受前に専用プロファイルの Docker socket と project ID を明示し、専用スタックの API URL と SSH ローカル転送の対応を確認する。Mac 側 `lsof` でポートの所有プロセスと待受先を確認し、専用環境の API が返す応答をループバック上で検証する。既存の共有ポート、DB、他サービス、正体不明の待受と衝突していれば開始しない。これらの確認はスクリプト自身では行わない。`python3 scripts/test_iphone_api_relay.py` は複数の模擬 API から指定したポートだけに転送することと送信元の許可・拒否をループバックだけで検証する。

### API ポートと API 経路の範囲

このスクリプトは TCP のバイト列を転送するだけで、HTTP メソッドやパスを検査しない。同じ API ポートで提供される Auth、REST、Storage、その他の経路は、専用スタック側の設定や認可が許せば中継を通る。DB 等の別ポートを直接中継しないことと、API 内の不要な機能を拒否することは別の条件である。

実機接続前に専用ゲートウェイの設定を点検し、今回の仮ログインに必要な Auth のトークン取得・更新と、参加日記帳の読み取りに必要な REST 経路だけが利用可能であることを確認する。必要なメソッド、パス、問い合わせや認証ヘッダーを実際のクライアントと照合し、Storage や他の未使用経路への要求が拒否されることも試す。これを確認できなければ中継を開始しない。専用ゲートウェイで制限できない場合は、HTTP のメソッドと正規化済みパスを許可リストで厳格に検証し、迂回表記や予期しない転送先を拒否する別のプロキシを設計・テストする。現行の TCP 中継にはこの制限はなく、そのプロキシも未実装。

### 隔離構成の候補（未検証）

既存のプロファイルやその Docker context、データを共有せず、専用 Colima プロファイルと専用 Supabase project ID・ポート・データを用意する。既存 context を切り替えず専用 socket を明示して操作し、VM に到達可能なアドレスや bridged ネットワークを付与しない案である。これらは設計候補であり、VM の作成・起動は行っていない。

`port-forwarder=none` の指定だけで全転送が止まるとは断定できない（[Colima の未解決報告](https://github.com/abiosoft/colima/issues/1653)）。専用 VM 内の API は VM 側に留め、Mac には明示的な SSH のループバックへのローカル転送だけを用いる案を、対象バージョンで先に検証する。SSH 接続方法やポートの競合解消は未確定で、いまは具体的な起動コマンドとして実行しない。DB を含む他のポートを転送せず、Mac と VM 両方の待受・ルーティングを確認し、別端末から API・DB 等に直接到達できないことを実測できた場合に限り中継を検討する。検証不能なら開始しない。専用環境の後片付けも対象を特定して別途判断し、既存環境を消去しない。

## iOS 側の準備

- `app/ios` はまだ存在しない。Xcode 導入・初回設定後、iOS プロジェクト生成、署名、ビルドの確認が必要。Apple ID のサインイン、Mac と iPhone の信頼設定、Developer Mode 等は本人が画面の指示に従って行う。
- 開発用ビルドの Info.plist に `NSLocalNetworkUsageDescription`（例：「Mac 上の開発用データに接続するため」）を追加する。直接 IP に接続する場合もローカルネットワーク許可の対象である。初回はアプリを前面に置いて許可し、拒否時は iOS の設定から変更する。Bonjour を使わないためサービス探索の宣言は不要。[Apple: ローカルネットワークのプライバシー](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) と [説明文](https://developer.apple.com/documentation/BundleResources/Information-Property-List/NSLocalNetworkUsageDescription) を参照。
- ATS は別の制御。iOS 17 以降の IP 宛 HTTP の扱いを含め、[Apple の ATS 資料](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking) に沿って開発用設定で `NSAllowsLocalNetworking` または対象 IP の例外を検証する。`NSAllowsArbitraryLoads` による全面緩和はしない。実際にどの例外が対象 iOS で必要か、開発設定だけに閉じ込められるかは未確認。配布ビルドに開発用例外を残さない。
- Flutter は `--dart-define=ALLOW_PRIVATE_LAN=true` を明示した debug 実行時のみ、ポート付き RFC 1918 IPv4 の HTTP URL を受け付ける。release/profile ではフラグを指定しても無効。`SUPABASE_URL` は中継先の Mac Wi-Fi アドレスとポートを指定する。IP の許可は接続先を認証しない。

## 仮データと鍵

ローカル Supabase だけで専用の仮アカウントと日記帳・参加行を準備し、実在の個人情報・再利用パスワード・本番データを使わない。既存の `scripts/test_local_api.py` は終了時にテストユーザー等を削除するため、実機用の継続する fixture には使えない。実機用の作成・対象 ID を特定した削除手順は未実装。`supabase db reset` や既存データの一括削除はしない。

アプリにはローカル CLI の状態から得た `ANON_KEY`（公開可能なクライアント用鍵）だけを開発時に渡す。鍵をリポジトリやログに書かない。公開鍵はアクセス制御ではなく、RLS とユーザー認証が必要。`service_role`、DB パスワード、署名秘密鍵をアプリや LAN 上の中継に渡さない。仮のメール・パスワード・JWT をスクリーンショットや PR に載せない。

## 実機確認と切り戻し

安全条件を確認し、fixture を用意した後に、次を行う。

1. 本人が Xcode の導入と初回設定を完了し、iPhone を信頼済みにする。`flutter doctor` と `flutter devices` で不足を確認する。
2. 信頼できる同一 Wi-Fi の Mac と iPhone の IPv4 を確認し、VPN、クライアント分離、IP 変更やポート競合に注意する。Mac の全待受と既存転送が上記の停止条件を満たすことを確認する。
3. ローカル Supabase に仮ユーザーと参加日記帳を用意し、中継を限定起動する。許可された端末から API に到達し、別端末から中継・DB 等に到達できないことを確認する。
4. 開発用の iOS 設定と URL・公開鍵を与えた debug ビルドを実機で起動し、ローカルネットワークを許可する。仮アカウントでログインし、参加日記帳の一覧表示を確認する。拒否時の表示と権限設定も確認する。端末での結果は未確認。
5. 中継を停止し、該当待受が消えたことと LAN から到達できないことを再確認する。対象を特定した仮データを削除し、開発用アプリを削除またはサインアウトする。既存環境の停止・削除や Colima 設定の変更はしない。次回は IP と待受の確認からやり直す。

現段階では Colima/Supabase の安全な待受制限と実ネットワークでの中継、fixture の作成と削除、iOS 設定と実機での通信・ログインが残る。接続条件を満たせない場合は作業を止め、原因を切り分ける。
