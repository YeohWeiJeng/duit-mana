import 'dart:async';
import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'capture_store.dart';
import 'tng_parser.dart';

/// Phase N1: pushes parsed TNG drafts to Supabase via the
/// `insert_notification_capture` RPC (migration 031, jsonb result).
///
/// Identity is never sent — the RPC stamps user_id from the auth
/// session (SECURITY DEFINER). Duplicate pushes are no-ops server-side
/// (unique user_id+dedup_key).
///
/// Sync model:
/// - drafts queue in SQLite (synced=0)
/// - every push is VERIFIED by reading the row back — by row id for
///   inserts, by dedup key for duplicates — before the queue flag
///   clears (a lying RPC response can never clear the queue)
/// - failed/unverified pushes stay queued
/// - a retry loop (started after each queued draft) re-syncs every
///   30s while drafts remain, self-cancelling when drained — it runs
///   in the service's background engine, so it keeps working with the
///   app UI closed.

const String kCompanionDeviceId = 'companion-app';

class PushResult {
  final bool ok;
  final bool duplicate; // dedup conflict — the row already existed
  final String? id; // capture row id when the RPC inserted
  final String? dedupKey;
  final String? error;

  PushResult.ok({this.duplicate = false, this.id, this.dedupKey})
      : ok = true,
        error = null;
  PushResult.fail(this.error)
      : ok = false,
        duplicate = false,
        id = null,
        dedupKey = null;
}

class CaptureSync {
  /// Background callbacks run in a FRESH Flutter engine whose main()
  /// never executed — `Supabase.instance` throws (assert) there.
  /// Calling Supabase.initialize in that engine restores the SAME
  /// persisted session (platform storage is app-wide, not
  /// engine-wide), including auto-refresh. Idempotent per engine.
  static Future<SupabaseClient> get client async {
    try {
      return Supabase.instance.client;
    } catch (_) {
      // ignore: avoid_print
      print('[CaptureSync] initializing Supabase in background engine');
      WidgetsFlutterBinding.ensureInitialized();
      await Supabase.initialize(
        url: const String.fromEnvironment('SUPABASE_URL'),
        anonKey: const String.fromEnvironment('SUPABASE_ANON_KEY'),
      );
      return Supabase.instance.client;
    }
  }

  static Future<dynamic> get session async {
    final c = await client;
    var s = c.auth.currentSession;
    if (s == null) {
      try {
        s = await c.auth.getSession();
      } catch (_) {}
    }
    return s;
  }

  /// Push one parsed draft. Returns the result; never throws.
  static Future<PushResult> pushDraft(TngDraft d, String deviceId) async {
    final dedupKey = draftDedupKey(d, deviceId);
    if (await session == null) {
      // ignore: avoid_print
      print('[CaptureSync] push skipped — no session (will retry)');
      return PushResult.fail('not signed in');
    }
    try {
      final c = await client;
      final payload = {
        'p_source': 'tng',
        'p_direction': d.direction,
        'p_amount': d.amount,
        'p_counterparty': d.counterparty,
        'p_note': d.note,
        'p_captured_at': d.timestamp != null
            ? DateTime.fromMillisecondsSinceEpoch(d.timestamp!)
                .toUtc()
                .toIso8601String()
            : DateTime.now().toUtc().toIso8601String(),
        'p_dedup_key': dedupKey,
      };
      final result =
          await c.rpc('insert_notification_capture', params: payload);
      // ignore: avoid_print
      print('[CaptureSync] rpc result: $result');
      final map = result is Map ? result : const <String, dynamic>{};
      final inserted = map['inserted'] == true;
      final id = map['id']?.toString() ?? '';
      // inserted=false with null id = dedup duplicate (still success)
      return PushResult.ok(duplicate: !inserted, id: id, dedupKey: dedupKey);
    } catch (e) {
      // ignore: avoid_print
      print('[CaptureSync] push FAILED: $e');
      return PushResult.fail(e.toString());
    }
  }

  /// Read-back verification. Insert → check by the row id the RPC
  /// returned; duplicate → check the dedup-keyed row exists. Only a
  /// row that is actually found counts as synced.
  static Future<bool> verifyCapture(PushResult r) async {
    if (!r.ok) return false;
    try {
      final c = await client;
      final id = r.id;
      dynamic rows;
      if (id != null && id.isNotEmpty) {
        rows = await c
            .from('notification_captures')
            .select('id')
            .eq('id', id)
            .limit(1);
      } else {
        rows = await c
            .from('notification_captures')
            .select('id')
            .eq('dedup_key', r.dedupKey ?? '')
            .limit(1);
      }
      return (rows as List).isNotEmpty;
    } catch (e) {
      // Verification query failed (network?) — treat as unverified;
      // the draft stays queued and the next loop retries.
      // ignore: avoid_print
      print('[CaptureSync] verify query failed: $e');
      return false;
    }
  }

  /// Retries unsynced drafts every 30s while any remain, then stops.
  /// Started after each queued draft; runs in whatever engine queued
  /// it — including the service's background engine (app UI closed).
  static Timer? _retryTimer;

  static void startRetryLoop() {
    _retryTimer ??= Timer.periodic(const Duration(seconds: 30), (_) async {
      try {
        final remaining = await CaptureStore.unsyncedCount();
        if (remaining == 0) {
          _retryTimer?.cancel();
          _retryTimer = null;
          return;
        }
        // ignore: avoid_print
        print('[CaptureSync] retry loop: $remaining draft(s) pending');
        await syncDraftQueue();
      } catch (e) {
        // ignore: avoid_print
        print('[CaptureSync] retry loop error: $e');
      }
    });
  }
}

/// Dedup key — single source of truth for push AND verify.
String draftDedupKey(TngDraft d, String deviceId) =>
    'tng|${d.title}|${d.rawText.length}|${d.timestamp}|$deviceId';

/// JSON round-trip for TngDraft (legacy simple-map serialization).
Map<String, dynamic> draftToRow(TngDraft d, {bool synced = false}) => {
      'direction': d.direction,
      'amount': d.amount,
      'counterparty': d.counterparty,
      'note': d.note,
      'title': d.title,
      'timestamp': d.timestamp,
      'rawText': d.rawText,
      'synced': synced ? 1 : 0,
    };

TngDraft draftFromRow(Map<String, Object?> row) => TngDraft(
      direction: row['direction'] as String,
      amount: (row['amount'] as num).toDouble(),
      counterparty: (row['counterparty'] ?? '') as String,
      note: row['note'] as String?,
      title: row['title'] as String,
      // draft_queue stores the notification timestamp in `ts`. (Reading
      // a non-existent 'timestamp' column once made every dedup key
      // identical — null timestamps — so only the first push ever
      // inserted; keep the legacy-key fallback for old serialized maps.)
      timestamp: row['ts'] as int? ?? row['timestamp'] as int?,
      rawText: row['raw_text'] as String? ?? row['rawText'] as String? ?? '',
    );

/// Encode a draft for the legacy simple-map port path (isolate-safe).
String draftToJson(TngDraft d) => jsonEncode(draftToRow(d));

/// Sync loop: push every unsynced queued draft, VERIFY each push by
/// reading the row back, and only then mark it synced. Failures and
/// unverified pushes stay queued for the retry loop. Never throws.
Future<int> syncDraftQueue() async {
  if (await CaptureSync.session == null) return 0;
  var pushed = 0;
  try {
    final rows = await CaptureStore.unsyncedDrafts();
    for (final row in rows) {
      final draft = draftFromRow(row);
      final result = await CaptureSync.pushDraft(draft, kCompanionDeviceId);
      if (!result.ok) {
        // Keep unsynced; the retry loop re-attempts
        // ignore: avoid_print
        print('[CaptureSync] draft #${row['id']} push failed: ${result.error}');
        break; // stop on first failure — likely offline
      }

      final verified = await CaptureSync.verifyCapture(result);
      if (verified) {
        await CaptureStore.markSynced(row['id'] as int);
        pushed++;
        // ignore: avoid_print
        print('[CaptureSync] draft #${row['id']} pushed & VERIFIED in db '
            '(duplicate: ${result.duplicate}, id: ${result.id})');
      } else {
        // RPC claimed success but the row is not there — stays queued;
        // next loop re-pushes (dedup key makes the retry harmless).
        // ignore: avoid_print
        print('[CaptureSync] draft #${row['id']} NOT verified after push — '
            'staying queued for retry');
      }
    }
  } catch (e) {
    // ignore: avoid_print
    print('[CaptureSync] sync loop error: $e');
  }
  return pushed;
}
