import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

const localUrl = String.fromEnvironment('SUPABASE_URL');
const localKey = String.fromEnvironment('SUPABASE_ANON_KEY');

bool isLocalUrl(String value, {bool allowPrivateLan = false}) {
  final url = Uri.tryParse(value);
  if (url == null || url.scheme != 'http' || url.userInfo.isNotEmpty) {
    return false;
  }
  if (const {'localhost', '127.0.0.1', '::1'}.contains(url.host)) {
    return true;
  }
  if (!allowPrivateLan ||
      url.hasQuery ||
      url.hasFragment ||
      (url.path.isNotEmpty && url.path != '/') ||
      !url.hasPort ||
      url.port < 1 ||
      url.port > 65535) {
    return false;
  }
  final parts = url.host.split('.');
  if (parts.length != 4 ||
      parts.any((part) => !RegExp(r'^(0|[1-9][0-9]{0,2})$').hasMatch(part))) {
    return false;
  }
  final octets = parts.map(int.parse).toList();
  if (octets.any((octet) => octet > 255)) return false;
  return octets[0] == 10 ||
      (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] == 192 && octets[1] == 168);
}

Future<List<String>> signInAndLoadDiaries(
  SupabaseClient client,
  String email,
  String password,
) async {
  await client.auth.signInWithPassword(email: email.trim(), password: password);
  final rows = await client.from('diaries').select('title').order('created_at');
  return rows.map((row) => row['title'] as String).toList();
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  const allowPrivateLan =
      kDebugMode &&
      bool.fromEnvironment('ALLOW_PRIVATE_LAN', defaultValue: false);
  if (!isLocalUrl(localUrl, allowPrivateLan: allowPrivateLan) ||
      localKey.isEmpty) {
    runApp(
      const MaterialApp(
        home: Scaffold(body: Center(child: Text('ローカル接続設定が必要です'))),
      ),
    );
    return;
  }
  await Supabase.initialize(url: localUrl, publishableKey: localKey);
  runApp(const MaterialApp(home: LocalPrototype()));
}

class LocalPrototype extends StatefulWidget {
  const LocalPrototype({super.key});
  @override
  State<LocalPrototype> createState() => _LocalPrototypeState();
}

class _LocalPrototypeState extends State<LocalPrototype> {
  final email = TextEditingController();
  final password = TextEditingController();
  List<String> diaries = [];
  String status = '';
  bool busy = false;

  @override
  void dispose() {
    email.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> signIn() async {
    setState(() {
      busy = true;
      status = '';
    });
    try {
      final titles = await signInAndLoadDiaries(
        Supabase.instance.client,
        email.text,
        password.text,
      );
      if (!mounted) return;
      setState(() {
        diaries = titles;
        status = '読み込みました';
      });
    } catch (_) {
      if (mounted) {
        setState(() {
          diaries = [];
          status = 'サインインまたは一覧の取得に失敗しました';
        });
      }
    } finally {
      if (mounted) {
        setState(() {
          busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('ローカル接続テスト')),
    body: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            controller: email,
            decoration: const InputDecoration(labelText: 'メール'),
          ),
          TextField(
            controller: password,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'パスワード'),
          ),
          TextButton(
            onPressed: busy ? null : signIn,
            child: const Text('サインインして一覧を取得'),
          ),
          Text(status),
          for (final diary in diaries) Text(diary),
        ],
      ),
    ),
  );
}
