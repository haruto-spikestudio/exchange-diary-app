#!/usr/bin/env python3
"""Run the Flutter prototype against the current local Supabase stack."""
import json
from pathlib import Path
import subprocess
import urllib.parse

root = Path(__file__).resolve().parent.parent
status = json.loads(subprocess.check_output(['supabase', 'status', '-o', 'json'], cwd=root, text=True))
url = status['API_URL']
parsed = urllib.parse.urlparse(url)
if parsed.scheme != 'http' or parsed.hostname not in ('localhost', '127.0.0.1', '::1'):
    raise SystemExit('Refusing a non-local Supabase URL.')
raise SystemExit(subprocess.call(['flutter', 'run', '-d', 'chrome',
    '--dart-define=SUPABASE_URL=' + url,
    '--dart-define=SUPABASE_ANON_KEY=' + status['ANON_KEY']], cwd=root / 'app'))
