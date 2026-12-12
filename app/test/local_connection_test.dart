import 'dart:io';

import 'package:exchange_diary/main.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

void main() {
  final vars = Platform.environment;
  final url = vars['TEST_LOCAL_URL'] ?? '';
  final key = vars['TEST_LOCAL_ANON_KEY'] ?? '';
  final email = vars['TEST_LOCAL_EMAIL'] ?? '';
  final password = vars['TEST_LOCAL_PASSWORD'] ?? '';
  final title = vars['TEST_LOCAL_TITLE'] ?? '';

  test(
    'local sign-in reads the member diary list',
    () async {
      expect(isLocalUrl(url), isTrue);
      final client = SupabaseClient(url, key);
      try {
        final titles = await signInAndLoadDiaries(client, email, password);
        expect(titles, contains(title));
      } finally {
        await client.dispose();
      }
    },
    skip: url.isEmpty
        ? 'Run scripts/test_local_api.py with the local stack'
        : null,
  );
}
