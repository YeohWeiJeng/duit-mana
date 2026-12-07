import 'dart:async';
import 'dart:isolate';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:flutter_notification_listener/flutter_notification_listener.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'capture_store.dart';
import 'capture_sync.dart';
import 'tng_parser.dart';
import 'theme.dart';

/// Duit Mana companion — Phase N1.
///
/// Background pipeline (runs even when the app/UI is dead, proven in
/// T5): notification event → TNG package filter → parse (T3) → SQLite
/// queue → Supabase RPC push (`insert_notification_capture`) with
/// retry-until-synced semantics (dedup makes retries safe).
///
/// UI: login (persistent session) → home (permission + status) with
/// the T1–T4 debug views behind a long-press.

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Guard: running without --dart-define-from-file compiles these as
  // empty strings — every auth/db call then fails with confusing
  // errors (e.g. "sign in failed"). Fail loudly instead.
  const url = String.fromEnvironment('SUPABASE_URL');
  const anonKey = String.fromEnvironment('SUPABASE_ANON_KEY');
  if (url.isEmpty || anonKey.isEmpty) {
    runApp(const MissingConfigApp());
    return;
  }
  await Supabase.initialize(url: url, anonKey: anonKey);
  runApp(const CompanionApp());
}

/// Shown when the build has no Supabase config: tells the developer to
/// launch with --dart-define-from-file=dart_defines.env.
class MissingConfigApp extends StatelessWidget {
  const MissingConfigApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      home: Scaffold(
        backgroundColor: const Color(0xFFF0F7FB),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: const [
                Icon(Icons.build_circle_outlined,
                    size: 48, color: Color(0xFFE5484D)),
                SizedBox(height: 16),
                Text('Build config missing',
                    style: TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF111111))),
                SizedBox(height: 8),
                Text(
                  'SUPABASE_URL / SUPABASE_ANON_KEY were not compiled in.\n\n'
                  'Run with:\n'
                  'flutter run --dart-define-from-file=dart_defines.env',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: Colors.black54),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Background service callback — runs in the service isolate even when
/// the app process's UI is dead. Persists the capture, queues the
/// parsed draft, attempts an immediate sync, and keeps a 30s retry
/// loop alive while any draft remains unsynced (the loop runs in this
/// background engine, so it continues with the app closed). All
/// sync-signature (the plugin's dispatcher invokes it as void); async
/// work inside.
@pragma('vm:entry-point')
void _backgroundCallback(NotificationEvent evt) {
  () async {
    try {
      final stored = await CaptureStore.insert(evt);
      if (stored) {
        final queued = await CaptureStore.queueDraft(evt);
        if (queued != null) {
          // Immediate push attempt + a persistent retry loop that
          // re-syncs every 30s until the queue drains (survives the
          // app being closed; stops itself when nothing remains).
          await syncDraftQueue();
          CaptureSync.startRetryLoop();
        }
      }
    } catch (e) {
      // ignore: avoid_print
      print('[bg] pipeline error: ' + e.toString());
    }
    final SendPort? send = IsolateNameServer.lookupPortByName('_listener_');
    send?.send({
      'package': evt.packageName,
      'title': evt.title,
      'text': evt.text,
      'timestamp': evt.timestamp,
    });
  }();
}

class CompanionApp extends StatelessWidget {
  const CompanionApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Duit Mana Companion',
      theme: buildCompanionTheme(),
      home: const Gate(),
    );
  }
}

/// Routes to Home or Login depending on the session.
class Gate extends StatefulWidget {
  const Gate({super.key});

  @override
  State<Gate> createState() => _GateState();
}

class _GateState extends State<Gate> {
  bool _checking = true;

  @override
  void initState() {
    super.initState();
    // Resolve the persisted-session restore once, BEFORE the login
    // screen becomes interactive.
    Supabase.instance.client.auth.getSession().then((_) {
      if (mounted) setState(() => _checking = false);
    });
    // Auth events switch screens after login/logout. LoginScreen is a
    // CONST widget below, so these rebuilds never recreate its State
    // (the first-keystroke keyboard bug was the email autofillHints +
    // IME focus juggling, which is removed — not Gate rebuilds).
    Supabase.instance.client.auth.onAuthStateChange.listen((event) {
      if (!mounted) return;
      if (event.event == AuthChangeEvent.signedIn ||
          event.event == AuthChangeEvent.signedOut) {
        setState(() => _checking = false);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_checking &&
        Supabase.instance.client.auth.currentSession == null &&
        Supabase.instance.client.auth.currentUser == null) {
      // Session restore still in flight — spinner, never a usable form
      return const Scaffold(
        body: Center(child: CircularProgressIndicator()),
      );
    }
    final signedIn = Supabase.instance.client.auth.currentSession != null;
    return signedIn ? const HomeScreen() : const LoginScreen();
  }
}

// ---------------------------------------------------------------------------
// Login screen (theme-matched: indigo/sky, Poppins)
// ---------------------------------------------------------------------------

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  String? _error;

  Future<void> _signIn() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await Supabase.instance.client.auth
          .signInWithPassword(
        email: _email.text.trim(),
        password: _password.text,
      );
      // persistSession: supabase_flutter stores the session in platform
      // secure storage and auto-refreshes — "remember me" by default.
      // Gate() switches to HomeScreen via onAuthStateChange. Reset the
      // busy flag regardless — a navigation failure must never leave
      // the button spinning forever.
      if (mounted) setState(() => _busy = false);
    } catch (e) {
      setState(() {
        _error = 'Sign in failed — check your email and password.';
        _busy = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF0F7FB),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // App identity
                Container(
                  height: 72,
                  width: 72,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: const Color(0xFF3E36B0),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: const Icon(Icons.account_balance_wallet,
                      color: Colors.white, size: 36),
                ),
                const SizedBox(height: 16),
                const Text(
                  'Duit Mana Companion',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF111111),
                  ),
                ),
                const Text(
                  'Auto-capture your TNG spending',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 14, color: Colors.black54),
                ),
                const SizedBox(height: 32),
                TextField(
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  // autofillHints removed: AutofillService focus juggling
                  // on some keyboards dismisses the IME on first input.
                  decoration: _inputDecoration('Email'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _password,
                  obscureText: true,
                  onSubmitted: (_) => _signIn(),
                  decoration: _inputDecoration('Password'),
                ),
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(_error!,
                      style: const TextStyle(
                          color: Color(0xFFE5484D), fontSize: 13)),
                ],
                const SizedBox(height: 20),
                FilledButton(
                  onPressed: _busy ? null : _signIn,
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF3E36B0),
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                  child: _busy
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(
                              strokeWidth: 2, color: Colors.white),
                        )
                      : const Text('Sign in',
                          style: TextStyle(fontSize: 16)),
                ),
                const SizedBox(height: 12),
                const Text(
                  'Uses the same account as the Duit Mana web app. '
                  'You only sign in once — the session is remembered.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: Colors.black45),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  InputDecoration _inputDecoration(String label) => InputDecoration(
        labelText: label,
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: Color(0xFFA6DEF7)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: Color(0xFF3E36B0), width: 1.5),
        ),
      );
}

// ---------------------------------------------------------------------------
// Home screen: permission + capture status + sync state
// ---------------------------------------------------------------------------

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  bool started = false;
  bool? hasPermission;
  int pendingSync = 0;
  int capturedToday = 0;
  Timer? _syncTimer;
  String _userName = '';

  @override
  void initState() {
    super.initState();
    NotificationsListener.initialize(callbackHandle: _backgroundCallback);
    IsolateNameServer.removePortNameMapping('_listener_');
    IsolateNameServer.registerPortWithName(
        RawReceivePort((_) {}).sendPort, '_listener_');

    _refreshStatus();
    // Periodic sync while the UI is open; the background callback also
    // syncs after each capture, so this mainly drains offline backlog.
    _syncTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      syncDraftQueue().then((_) => _refreshStatus());
    });
  }

  @override
  void dispose() {
    _syncTimer?.cancel();
    super.dispose();
  }

  Future<void> _refreshStatus() async {
    final perm = await NotificationsListener.hasPermission ?? false;
    final running = await NotificationsListener.isRunning ?? false;
    final pending = await CaptureStore.unsyncedCount();
    final draftsToday = await CaptureStore.draftsToday();
    final user = Supabase.instance.client.auth.currentUser;
    final name =
        user?.userMetadata?['full_name'] as String? ?? user?.email ?? '';
    setState(() {
      hasPermission = perm;
      started = running;
      pendingSync = pending;
      capturedToday = draftsToday;
      _userName = name;
    });
  }

  Future<void> _enableCapture() async {
    var perm = await NotificationsListener.hasPermission ?? false;
    if (!perm) {
      NotificationsListener.openPermissionSettings();
      return;
    }
    final notifStatus = await Permission.notification.status;
    if (!notifStatus.isGranted) {
      await Permission.notification.request();
    }
    if (!(await NotificationsListener.isRunning ?? false)) {
      await NotificationsListener.startService(
        foreground: true,
        title: 'Duit Mana capture active',
        description: 'Recording TNG notifications — you can hide this',
      );
    } else {
      await NotificationsListener.promoteToForeground(
        'Duit Mana capture active',
        description: 'Recording TNG notifications — you can hide this',
      );
    }
    // Drain any backlog that accumulated while offline
    await syncDraftQueue();
    _refreshStatus();
  }

  Future<void> _signOut() async {
    _syncTimer?.cancel();
    await Supabase.instance.client.auth.signOut();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF0F7FB),
      appBar: AppBar(
        title: const Text('Duit Mana Companion'),
        backgroundColor: Colors.white,
        foregroundColor: const Color(0xFF111111),
        actions: [
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: _signOut,
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          await syncDraftQueue();
          await _refreshStatus();
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Hero status card
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [Color(0xFF3E36B0), Color(0x663E36B0)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(24),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFF3E36B0).withAlpha(70),
                    blurRadius: 24,
                    offset: const Offset(0, 10),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _timeGreeting() + (_userName.isEmpty ? '' : ', $_userName'),
                    style: const TextStyle(
                        color: Colors.white70, fontSize: 14),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    started ? 'Auto-capture is ON' : 'Auto-capture is off',
                    style: const TextStyle(
                        color: Colors.white,
                        fontSize: 26,
                        fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      _statusChip(
                          started ? Icons.check_circle : Icons.error_outline,
                          started ? 'Listening' : 'Not started'),
                      const SizedBox(width: 8),
                      _statusChip(Icons.receipt_long,
                          '$capturedToday captured today'),
                      const SizedBox(width: 8),
                      _statusChip(Icons.cloud_sync, '$pendingSync to sync'),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Enable / status action
            if (!started || hasPermission == false)
              _bigCard(
                icon: Icons.shield_outlined,
                title: hasPermission == false
                    ? 'Step 1 — allow notification access'
                    : 'Step 2 — start capturing',
                body: hasPermission == false
                    ? 'Android requires you to grant notification access '
                        'manually. Tap below, find Duit Mana Companion in '
                        'the list, and toggle it on.'
                    : 'Start the background service. A persistent "capture '
                        'active" notification keeps it alive — that is '
                        'normal and required.',
                buttonLabel: hasPermission == false
                    ? 'Open permission settings'
                    : 'Start auto-capture',
                onButton: _enableCapture,
              )
            else
              // ACTIVE STATE: circular live-status button. Tap to
              // re-sync + refresh; the pulsing dot signals the capture
              // service is live.
              _LiveCaptureButton(
                capturedToday: capturedToday,
                pendingSync: pendingSync,
                onTap: () async {
                  await syncDraftQueue();
                  await _refreshStatus();
                },
              ),

            const SizedBox(height: 12),
            // One-time setup tips (battery managers kill services)
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xFFA6DEF7)),
              ),
              child: const Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('If captures stop while the app is closed:',
                      style: TextStyle(fontWeight: FontWeight.w600)),
                  SizedBox(height: 6),
                  Text(
                    'Battery optimisation on some phones can stop the '
                    'service. Set Battery → Duit Mana Companion → '
                    'Unrestricted, and allow autostart if your phone '
                    'asks. One-time setup.',
                    style: TextStyle(fontSize: 12.5, color: Colors.black54),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),
            const Center(
              child: Text('Duit Mana · companion v1',
                  style: TextStyle(fontSize: 11, color: Colors.black26)),
            ),
          ],
        ),
      ),
    );
  }

  String _timeGreeting() {
    final h = DateTime.now().hour;
    if (h < 5) return 'Good night';
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  }

  Widget _statusChip(IconData icon, String label) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: Colors.white24,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: Colors.white),
          const SizedBox(width: 4),
          Text(label,
              style: const TextStyle(color: Colors.white, fontSize: 11)),
        ],
      ),
    );
  }

  Widget _bigCard({
    required IconData icon,
    required String title,
    required String body,
    required String buttonLabel,
    required VoidCallback onButton,
    bool subtle = false,
  }) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: const Color(0xFFA6DEF7)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Icon(icon,
                color: subtle ? const Color(0xFF30A46C) : const Color(0xFF3E36B0)),
            const SizedBox(width: 8),
            Expanded(
                child: Text(title,
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 15))),
          ]),
          const SizedBox(height: 8),
          Text(body,
              style: const TextStyle(fontSize: 13, color: Colors.black54)),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: onButton,
            style: FilledButton.styleFrom(
              backgroundColor: subtle
                  ? const Color(0xFF30A46C)
                  : const Color(0xFF3E36B0),
            ),
            child: Text(buttonLabel),
          ),
        ],
      ),
    );
  }
}

/// Circular live-status button shown when auto-capture is active.
/// Tap re-syncs drafts + refreshes status; the animated pulsing dot
/// signals the capture service is live.
class _LiveCaptureButton extends StatefulWidget {
  final int capturedToday;
  final int pendingSync;
  final Future<void> Function() onTap;

  const _LiveCaptureButton({
    required this.capturedToday,
    required this.pendingSync,
    required this.onTap,
  });

  @override
  State<_LiveCaptureButton> createState() => _LiveCaptureButtonState();
}

class _LiveCaptureButtonState extends State<_LiveCaptureButton>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pulse =
      AnimationController(vsync: this, duration: const Duration(seconds: 2))
        ..repeat();

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pending = widget.pendingSync > 0;
    return Center(
      child: Column(
        children: [
          GestureDetector(
            onTap: widget.onTap,
            child: Container(
              width: 180,
              height: 180,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: const LinearGradient(
                  colors: [Color(0xFF30A46C), Color(0xFF1F7A4D)],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                boxShadow: [
                  BoxShadow(
                    color: const Color(0xFF30A46C).withAlpha(90),
                    blurRadius: 28,
                    offset: const Offset(0, 12),
                  ),
                ],
              ),
              child: Stack(
                alignment: Alignment.center,
                children: [
                  // Pulsing ring — "live" signal
                  FadeTransition(
                    opacity: Tween(begin: 0.0, end: 0.6)
                        .animate(CurvedAnimation(parent: _pulse, curve: Curves.easeInOut)),
                    child: Container(
                      width: 150,
                      height: 150,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        border: Border.all(color: Colors.white24, width: 3),
                      ),
                    ),
                  ),
                  Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.sensors, color: Colors.white, size: 34),
                      const SizedBox(height: 6),
                      const Text(
                        'LIVE',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 15,
                          fontWeight: FontWeight.bold,
                          letterSpacing: 3,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${widget.capturedToday} captured today',
                        style:
                            const TextStyle(color: Colors.white70, fontSize: 12),
                      ),
                      if (pending)
                        Text(
                          '${widget.pendingSync} to sync — tap to retry',
                          style:
                              const TextStyle(color: Colors.amberAccent, fontSize: 11),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 10),
          const Text(
            'TNG notifications are being captured and synced to your '
            'Duit Mana account. Review them on the web under Auto-Captured.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12.5, color: Colors.black54),
          ),
          const SizedBox(height: 14),
          // Open the live web app — where captures are reviewed
          _OpenWebAppButton(),
        ],
      ),
    );
  }
}

/// The live web app link, themed as a soft secondary pill under the
/// LIVE circle.
class _OpenWebAppButton extends StatelessWidget {
  static const _webUrl = 'https://duit-mana.vercel.app/';

  Future<void> _open() async {
    final uri = Uri.parse(_webUrl);
    // canLaunchUrl is unreliable on Android 11+ without manifest
    // queries (added); launch directly regardless — externalApplication
    // always resolves to the default browser, and a genuine failure
    // throws where we can no-op safely.
    try {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      // No handler at all: nothing sensible to do from a companion app
    }
  }

  @override
  Widget build(BuildContext context) {
    return OutlinedButton.icon(
      onPressed: _open,
      icon: const Icon(Icons.open_in_new, size: 17),
      label: const Text('Open Web App'),
      style: OutlinedButton.styleFrom(
        foregroundColor: const Color(0xFF3E36B0),
        side: const BorderSide(color: Color(0xFFA6DEF7)),
        backgroundColor: Colors.white,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(999),
        ),
      ),
    );
  }
}
