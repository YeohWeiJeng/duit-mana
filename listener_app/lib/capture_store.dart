import 'package:sqflite/sqflite.dart';
import 'package:path/path.dart' as p;
import 'package:flutter_notification_listener/flutter_notification_listener.dart';
import 'tng_parser.dart';

/// On-device capture store (Phase T5).
///
/// Written from the BACKGROUND service isolate via CaptureStore.insert —
/// the UI may be dead when events arrive, so persistence happens at the
/// source. The UI reads back with all() on open.
///
/// Also owns the two filter counters (empty skipped / dupes blocked) so
/// they survive restarts, and dedup against PERSISTED rows (same key,
/// 1s window) so a re-post after an app restart still doesn't double-count.
class CaptureStore {
  static Database? _db;
  static int emptySkipped = 0;
  static int dupesBlocked = 0;

  static const _emptySkippedKey = 'empty_skipped';
  static const _dupesBlockedKey = 'dupes_blocked';

  static Future<Database> _open() async {
    if (_db != null) return _db!;
    final dbPath = p.join(await getDatabasesPath(), 'captures.db');
    _db = await openDatabase(
      dbPath,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          create table captures (
            id integer primary key autoincrement,
            package_name text,
            title text,
            body text,
            timestamp integer,
            captured_at integer
          )
        ''');
        await db.execute('''
          create table meta (
            key text primary key,
            value integer
          )
        ''');
        // N1: parsed-draft sync queue — captures parsed into drafts are
        // queued here and pushed to Supabase; `synced` flags retry need
        await db.execute('''
          create table draft_queue (
            id integer primary key autoincrement,
            direction text not null,
            amount real not null,
            counterparty text,
            note text,
            title text not null,
            raw_text text not null,
            ts integer,
            synced integer not null default 0,
            created_at integer not null
          )
        ''');
      },
    );
    // Load counters once per process
    final rows = await _db!.query('meta');
    for (final row in rows) {
      if (row['key'] == _emptySkippedKey) emptySkipped = row['value'] as int;
      if (row['key'] == _dupesBlockedKey) dupesBlocked = row['value'] as int;
    }
    return _db!;
  }

  static Future<void> _setCounter(String key, int value) async {
    final db = await _open();
    await db.insert(
      'meta',
      {'key': key, 'value': value},
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  /// Pipeline entry from the background callback. Returns true if the
  /// event was stored, false if filtered (empty / duplicate).
  static Future<bool> insert(NotificationEvent evt) async {
    final db = await _open();

    // Empty-text filter (update envelopes / removals)
    final text = (evt.text ?? '').trim();
    if (text.isEmpty) {
      emptySkipped++;
      await _setCounter(_emptySkippedKey, emptySkipped);
      return false;
    }

    // Dedup against PERSISTED rows: same package+title+text within 1s
    final ts = evt.timestamp ?? 0;
    final dup = await db.rawQuery(
      '''select 1 from captures
         where package_name = ? and title is ? and body = ?
           and abs(coalesce(timestamp, 0) - ?) <= 1000
         limit 1''',
      [evt.packageName, evt.title, text, ts],
    );
    if (dup.isNotEmpty) {
      dupesBlocked++;
      await _setCounter(_dupesBlockedKey, dupesBlocked);
      return false;
    }

    await db.insert('captures', {
      'package_name': evt.packageName,
      'title': evt.title,
      'body': text,
      'timestamp': evt.timestamp,
      'captured_at': DateTime.now().millisecondsSinceEpoch,
    });
    // Visible proof of background capture (flutter logs from the bg
    // isolate appear in adb/IDE output even when the UI is dead)
    // ignore: avoid_print
    print('[CaptureStore] stored: ${evt.packageName} | ${evt.title} | $text');
    return true;
  }

  // ---------- N1: draft queue (parse → queue → sync) ----------

  /// Parse a TNG notification and queue the draft for sync. Called from
  /// the background callback for every stored capture. Returns the
  /// queued draft, or null when the capture wasn't a transaction.
  static Future<TngDraft?> queueDraft(NotificationEvent evt) async {
    if (!isTngNotification(evt.packageName)) return null;
    final result = parseTngNotification(
      title: evt.title,
      text: evt.text ?? '',
      timestamp: evt.timestamp,
    );
    if (!result.isTransaction) return null;
    final d = result.draft!;
    final db = await _open();
    await db.insert('draft_queue', {
      'direction': d.direction,
      'amount': d.amount,
      'counterparty': d.counterparty,
      'note': d.note,
      'title': d.title,
      'raw_text': d.rawText,
      'ts': d.timestamp,
      'synced': 0,
      'created_at': DateTime.now().millisecondsSinceEpoch,
    });
    // ignore: avoid_print
    print('[CaptureStore] draft queued: $d');
    return d;
  }

  /// Unsynced drafts (oldest first) for the sync loop.
  static Future<List<Map<String, Object?>>> unsyncedDrafts() async {
    final db = await _open();
    return db.query(
      'draft_queue',
      where: 'synced = 0',
      orderBy: 'id asc',
      limit: 50,
    );
  }

  static Future<void> markSynced(int id) async {
    final db = await _open();
    await db.update('draft_queue', {'synced': 1},
        where: 'id = ?', whereArgs: [id]);
  }

  /// Count of transaction DRAFTS captured today (not raw notifications —
  /// non-transaction TNG noise like the service's own notification
  /// doesn't count).
  static Future<int> draftsToday() async {
    final db = await _open();
    final now = DateTime.now();
    final dayStart = DateTime(now.year, now.month, now.day)
        .millisecondsSinceEpoch;
    final rows = await db.rawQuery(
      'select count(*) c from draft_queue where coalesce(ts, created_at) >= ?',
      [dayStart],
    );
    return (rows.first['c'] as int?) ?? 0;
  }

  static Future<int> unsyncedCount() async {
    final db = await _open();
    final rows = await db.rawQuery('select count(*) c from draft_queue where synced = 0');
    return (rows.first['c'] as int?) ?? 0;
  }

  /// All stored captures, oldest first (UI reverses for display).
  static Future<List<NotificationEvent>> all() async {
    final db = await _open();
    final rows = await db.query(
      'captures',
      orderBy: 'timestamp asc',
      limit: 200,
    );
    return rows
        .map((r) => NotificationEvent(
              packageName: r['package_name'] as String?,
              title: r['title'] as String?,
              text: r['body'] as String?,
              timestamp: r['timestamp'] as int?,
            ))
        .toList();
  }

  static Future<void> clear() async {
    final db = await _open();
    await db.delete('captures');
    emptySkipped = 0;
    dupesBlocked = 0;
    await _setCounter(_emptySkippedKey, 0);
    await _setCounter(_dupesBlockedKey, 0);
  }
}
