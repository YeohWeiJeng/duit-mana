/// T4: push simulation — sends parsed TNG drafts over HTTPS to a
/// throwaway webhook, proving the exact payload contract the real APK
/// will use against `notification_captures`.
///
/// SECURITY RULES enforced here (mirrors the real implementation):
/// - Only the parsed draft fields leave the device. Never the raw
///   notification text, never the package name, never anything
///   OTP-adjacent (the parser already refused those).
/// - user_id comes from the signed-in session (Supabase auth) in the
///   real app; in the test we simulate it with a fixed test identity.
/// - dedup_key lets the server reject re-sends idempotently.

import 'dart:convert';
import 'package:http/http.dart' as http;

class DraftPayload {
  /// The exact JSON contract for `notification_captures` inserts:
  /// {
  ///   "p_source":      "tng",
  ///   "p_direction":   "expense" | "income",
  ///   "p_amount":      5.35,
  ///   "p_counterparty":"CHAN DELIGHT RECIPE",
  ///   "p_note":        "圣诞礼物" | null,
  ///   "p_captured_at": "2026-12-08T21:45:04Z",   (notification time)
  ///   "p_dedup_key":   "tng|Transfer Successful.|RM 0.01...|1796664768980"
  /// }
  /// (p_ names = Postgres function args for the real RPC insert; the
  /// server-side function stamps user_id from the auth session, so the
  /// client never sends identity.)
  static Map<String, dynamic> fromDraft({
    required String direction,
    required double amount,
    required String counterparty,
    String? note,
    required int? timestamp,
    required String title,
    required String rawText,
    String deviceId = 'test-device',
  }) {
    return {
      'p_source': 'tng',
      'p_direction': direction,
      'p_amount': amount,
      'p_counterparty': counterparty,
      'p_note': note,
      'p_captured_at': timestamp != null
          ? DateTime.fromMillisecondsSinceEpoch(timestamp)
              .toUtc()
              .toIso8601String()
          : DateTime.now().toUtc().toIso8601String(),
      'p_dedup_key': 'tng|$title|${rawText.length}|$timestamp|$deviceId',
    };
  }
}

/// Push result for the UI.
class PushResult {
  final bool ok;
  final int? statusCode;
  final String payloadJson; // exactly what was sent
  final String? error;

  PushResult.ok(this.statusCode, this.payloadJson)
      : ok = true,
        error = null;
  PushResult.fail(this.payloadJson, this.error)
      : ok = false,
        statusCode = null;
}

/// POSTs the payload to [endpoint]. Endpoint is user-configurable in the
/// test app (a fresh webhook.site URL per test session).
Future<PushResult> pushDraft(String endpoint, Map<String, dynamic> payload) async {
  final body = jsonEncode(payload);
  try {
    final resp = await http.post(
      Uri.parse(endpoint),
      headers: {'Content-Type': 'application/json'},
      body: body,
    ).timeout(const Duration(seconds: 15));
    if (resp.statusCode >= 200 && resp.statusCode < 300) {
      return PushResult.ok(resp.statusCode, body);
    }
    return PushResult.fail(body, 'HTTP ${resp.statusCode}');
  } catch (e) {
    return PushResult.fail(body, e.toString());
  }
}
