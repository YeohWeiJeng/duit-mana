import 'dart:async';
import 'dart:convert';
import 'dart:isolate';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter_notification_listener/flutter_notification_listener.dart';
import 'package:permission_handler/permission_handler.dart';
import 'capture_store.dart';
import 'tng_parser.dart';
import 'push_sim.dart';

/// Debug/developer screen kept from the T1-T4 test phase: raw log,
/// parsed drafts, webhook push simulation. Hidden in the real app
/// behind a long-press on the status card.
class DebugScreen extends StatefulWidget {
  const DebugScreen({super.key});

  @override
  State<DebugScreen> createState() => _DebugScreenState();
}

@pragma('vm:entry-point')
class _DebugScreenState extends State<DebugScreen> {
  bool started = false;
  bool showDrafts = false; // T3: raw log vs parsed drafts view
  bool showPush = false; // T4: push simulation view
  String webhookUrl = ''; // user-provided webhook.site endpoint
  String pushStatus = '';
  bool? hasPermission;
  int deduped = 0;
  int skippedEmpty = 0;
  final List<NotificationEvent> events = [];
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _refresh();
    // READ-ONLY refresh: this screen must NOT re-register callbacks or
    // ports — doing so overwrites the Home screen's pipeline callback
    // (which owns parse→queue→sync) with a legacy insert-only one.
    // Instead, poll the SQLite store, which the real pipeline writes.
    _refreshTimer = Timer.periodic(const Duration(seconds: 3), (_) {
      if (mounted) _refresh();
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _refresh() async {
    // Load history captured by the real pipeline (persisted store)
    final stored = await CaptureStore.all();
    if (!mounted) return;
    setState(() {
      events
        ..clear()
        ..addAll(stored.reversed); // stored oldest-first; UI shows newest
      skippedEmpty = CaptureStore.emptySkipped;
      deduped = CaptureStore.dupesBlocked;
    });
  }

  Future<void> startListening() async {
    var perm = await NotificationsListener.hasPermission ?? false;
    if (!perm) {
      // Opens the system "Notification access" settings page; the user
      // must toggle the app on manually (Android requirement).
      NotificationsListener.openPermissionSettings();
      return;
    }
    // Android 13+: the foreground service's persistent notification is
    // suppressed without the POST_NOTIFICATIONS runtime permission —
    // request it properly (the package does NOT do this itself).
    final notifStatus = await Permission.notification.status;
    if (!notifStatus.isGranted) {
      await Permission.notification.request();
    }
    if (!(await NotificationsListener.isRunning ?? false)) {
      await NotificationsListener.startService(
        // FOREGROUND: the whole point of T5 — persistent service with a
        // silent notification, survives swipe-away and (via the
        // package's boot receiver) reboots.
        foreground: true,
        title: 'Capture active',
        description: 'Recording TNG notifications for Duit Mana test',
      );
    } else {
      // A service started by a PREVIOUS app run (e.g. still in
      // background mode from the old build) is already alive but won't
      // survive swipe-away. Promote it so it does.
      await NotificationsListener.promoteToForeground(
        'Capture active',
        description: 'Recording TNG notifications for Duit Mana test',
      );
    }
    setState(() => started = true);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notification Listener Test'),
        backgroundColor: Theme.of(context).colorScheme.inversePrimary,
      ),
      body: Column(
        children: [
          // ---- status / control panel ----
          Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Permission: ${hasPermission == null
                      ? 'checking…'
                      : hasPermission!
                          ? 'granted'
                          : 'NOT granted'}   |   Listening: ${started ? 'YES' : 'no'}   |   Events: ${events.length}${deduped > 0 ? ' (+$deduped dupes blocked)' : ''}${skippedEmpty > 0 ? ' ($skippedEmpty empty skipped)' : ''}',
                  style: const TextStyle(fontSize: 13),
                ),
                const SizedBox(height: 8),
                FilledButton.icon(
                  onPressed: started ? null : startListening,
                  icon: const Icon(Icons.settings),
                  label: Text(started
                      ? 'Listening… (tap notifications in other apps)'
                      : 'Grant permission & start listening'),
                ),
                if (events.isNotEmpty)
                  TextButton(
                    onPressed: () async {
                      await CaptureStore.clear();
                      setState(() {
                        events.clear();
                        deduped = 0;
                        skippedEmpty = 0;
                      });
                    },
                    child: const Text('Clear log'),
                  ),
              ],
            ),
          ),
          const Divider(height: 1),
          // ---- view toggle: raw log | parsed drafts (T3) | push (T4) ----
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            child: SegmentedButton<String>(
              segments: const [
                ButtonSegment(
                    value: 'raw', label: Text('Raw log'), icon: Icon(Icons.list)),
                ButtonSegment(
                    value: 'drafts',
                    label: Text('Drafts'),
                    icon: Icon(Icons.receipt_long)),
                ButtonSegment(
                    value: 'push',
                    label: Text('Push'),
                    icon: Icon(Icons.cloud_upload)),
              ],
              selected: {showPush ? 'push' : showDrafts ? 'drafts' : 'raw'},
              onSelectionChanged: (sel) => setState(() {
                showPush = sel.first == 'push';
                showDrafts = sel.first == 'drafts';
              }),
            ),
          ),
          Expanded(child: showPush
              ? _buildPush()
              : showDrafts
                  ? _buildDrafts()
                  : _buildRawLog()),
        ],
      ),
    );
  }

  /// T4: push simulation — pick a webhook endpoint, send parsed drafts
  /// over HTTPS, inspect the exact payload that would hit
  /// `notification_captures` in the real feature.
  Widget _buildPush() {
    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        TextField(
          decoration: const InputDecoration(
            labelText: 'Webhook endpoint (webhook.site/…)',
            hintText: 'https://webhook.site/your-uuid',
            border: OutlineInputBorder(),
          ),
          onChanged: (v) => webhookUrl = v.trim(),
          controller: TextEditingController(text: webhookUrl),
        ),
        const SizedBox(height: 8),
        Text(
          'Each TNG draft below can be pushed. The payload shown is EXACTLY '
          'what leaves the device — verify it contains no raw notification '
          'text and no sensitive content.',
          style: TextStyle(fontSize: 12, color: Colors.grey.shade700),
        ),
        const SizedBox(height: 8),
        if (pushStatus.isNotEmpty)
          Container(
            padding: const EdgeInsets.all(8),
            color: pushStatus.startsWith('OK')
                ? Colors.teal.shade50
                : Colors.red.shade50,
            child: Text(pushStatus, style: const TextStyle(fontSize: 12)),
          ),
        ..._pushableDrafts(),
      ],
    );
  }

  List<Widget> _pushableDrafts() {
    final widgets = <Widget>[];
    for (final e in events.reversed) {
      if (!isTngNotification(e.packageName)) continue;
      final result = parseTngNotification(
        title: e.title,
        text: e.text ?? '',
        timestamp: e.timestamp,
      );
      if (!result.isTransaction) continue;
      final d = result.draft!;
      final payload = DraftPayload.fromDraft(
        direction: d.direction,
        amount: d.amount,
        counterparty: d.counterparty,
        note: d.note,
        timestamp: d.timestamp,
        title: d.title,
        rawText: d.rawText,
      );
      final payloadJson = const JsonEncoder.withIndent('  ').convert(payload);
      widgets.add(Card(
        margin: const EdgeInsets.symmetric(vertical: 6),
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${d.direction == 'income' ? '+' : '−'}RM ${d.amount.toStringAsFixed(2)} · ${d.counterparty}',
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 6),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(6),
                color: Colors.grey.shade100,
                child: Text(payloadJson,
                    style: const TextStyle(
                        fontFamily: 'monospace', fontSize: 10.5)),
              ),
              const SizedBox(height: 6),
              FilledButton.tonalIcon(
                onPressed: () => _pushOne(payload),
                icon: const Icon(Icons.cloud_upload, size: 18),
                label: const Text('Push this draft'),
              ),
            ],
          ),
        ),
      ));
    }
    if (widgets.isEmpty) {
      widgets.add(const Padding(
        padding: EdgeInsets.all(20),
        child: Text('No TNG drafts to push — capture one first (Drafts tab).',
            textAlign: TextAlign.center,
            style: TextStyle(color: Colors.black45)),
      ));
    }
    return widgets;
  }

  Future<void> _pushOne(Map<String, dynamic> payload) async {
    if (webhookUrl.isEmpty || !webhookUrl.startsWith('http')) {
      setState(() => pushStatus = 'Enter a webhook URL first (webhook.site).');
      return;
    }
    setState(() => pushStatus = 'Sending…');
    final result = await pushDraft(webhookUrl, payload);
    setState(() {
      pushStatus = result.ok
          ? 'OK (${result.statusCode}) — payload received. Check the webhook '
              'page and confirm it matches the preview above.'
          : 'FAILED: ${result.error}';
    });
  }

  /// T3: parse every stored capture and show the transaction drafts the
  /// real feature would create — grouped as drafts vs ignored.
  Widget _buildDrafts() {
    final drafts = <Widget>[];
    final ignored = <Widget>[];
    for (final e in events.reversed) {
      if (!isTngNotification(e.packageName)) continue;
      final result = parseTngNotification(
        title: e.title,
        text: e.text ?? '',
        timestamp: e.timestamp,
      );
      if (result.isTransaction) {
        final d = result.draft!;
        final isIn = d.direction == 'income';
        drafts.add(Card(
          margin: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          color: isIn ? Colors.teal.shade50 : Colors.pink.shade50,
          child: ListTile(
            leading: Icon(
              isIn ? Icons.south_west : Icons.north_east,
              color: isIn ? Colors.teal : Colors.pink,
            ),
            isThreeLine: true,
            title: Text(
              '${isIn ? '+' : '−'}RM ${d.amount.toStringAsFixed(2)}  ·  ${d.counterparty}',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            subtitle: Text(
              '${d.note != null ? 'note: ${d.note}\n' : ''}'
              'draft: $d.direction → ${isIn ? 'candidate income (confirm on web)' : 'expense'}\n'
              'from notification: ${d.title} · ${_fmtTime(d.timestamp)}',
              style: const TextStyle(fontSize: 12),
            ),
          ),
        ));
      } else {
        ignored.add(ListTile(
          dense: true,
          leading: const Icon(Icons.block, size: 18, color: Colors.grey),
          title: Text(
            e.title ?? '(no title)',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 12, color: Colors.black45),
          ),
          subtitle: Text('ignored: ${result.ignoreReason}',
              style: const TextStyle(fontSize: 11)),
        ));
      }
    }

    if (drafts.isEmpty && ignored.isEmpty) {
      return const Center(
        child: Text(
          'No TNG notifications captured yet.\n\n'
          'Do a TNG transfer/payment — drafts will appear here '
          'parsed into amount + counterparty + direction.',
          textAlign: TextAlign.center,
          style: TextStyle(color: Colors.black45),
        ),
      );
    }

    return ListView(
      children: [
        if (drafts.isNotEmpty) ...[
          const Padding(
            padding: EdgeInsets.fromLTRB(14, 8, 14, 2),
            child: Text('Transaction drafts',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
          ),
          ...drafts,
        ],
        if (ignored.isNotEmpty) ...[
          const Padding(
            padding: EdgeInsets.fromLTRB(14, 12, 14, 2),
            child: Text('Filtered out (with reasons)',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
          ),
          ...ignored,
        ],
      ],
    );
  }

  Widget _buildRawLog() {
    if (events.isEmpty) {
      return const Center(
        child: Text(
          'No notifications captured yet.\n\n'
          '1. Grant permission above\n'
          '2. Put this app in the background (do NOT swipe it away)\n'
          '3. Trigger any notification on the phone\n',
          textAlign: TextAlign.center,
          style: TextStyle(color: Colors.black45),
        ),
      );
    }
    return ListView.builder(
      itemCount: events.length,
      itemBuilder: (context, i) {
        final e = events[i];
        return Card(
          margin: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          child: ListTile(
            leading: Text(
              _appId(e.packageName ?? '?'),
              style: const TextStyle(
                  fontWeight: FontWeight.bold, fontSize: 11),
            ),
            isThreeLine: true,
            title: Text(
              e.title ?? '(no title)',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            subtitle: Text(
              '${e.text ?? '(no text)'}\n'
              'package: ${e.packageName ?? '?'}  ·  '
              '${_fmtTime(e.timestamp)}',
              style: const TextStyle(fontSize: 12),
            ),
          ),
        );
      },
    );
  }

  /// Millisecond timestamp → readable local time (HH:mm:ss).
  String _fmtTime(int? ms) {
    if (ms == null || ms <= 0) return 'no timestamp';
    String two(int n) => n.toString().padLeft(2, '0');
    final d = DateTime.fromMillisecondsSinceEpoch(ms);
    return '${two(d.hour)}:${two(d.minute)}:${two(d.second)}';
  }

  /// Short label for the notification's source app.
  String _appId(String package) {
    if (package.startsWith('com.tngdigital')) return 'TNG';
    if (package.startsWith('com.maybank')) return 'MAYBANK';
    if (package.startsWith('com.grab')) return 'GRAB';
    if (package.startsWith('com.shopee')) return 'SHOPEE';
    return package.split('.').last.toUpperCase();
  }
}
