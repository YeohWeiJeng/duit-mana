/// TNG notification parser (Phase T3).
///
/// Routes a captured notification to a transaction draft using the
/// catalogue in FINDINGS.md: title first, amount second, counterparty
/// third. Everything that doesn't match a known transaction pattern is
/// returned as ignored (with reason) rather than dropped silently, so
/// the drafts tab can show what was filtered and why.
///
/// Pure functions — no state, no I/O. Unit-testable against the
/// verbatim samples recorded during T2.
library;

class TngDraft {
  final String direction; // 'expense' | 'income' (income = candidate)
  final double amount;
  final String counterparty; // as extracted, raw casing
  final String? note; // "for <note>" tail on incoming transfers
  final String title;
  final int? timestamp;
  final String rawText;

  TngDraft({
    required this.direction,
    required this.amount,
    required this.counterparty,
    this.note,
    required this.title,
    this.timestamp,
    required this.rawText,
  });

  @override
  String toString() =>
      '$direction RM${amount.toStringAsFixed(2)} · $counterparty'
      '${note != null ? ' ($note)' : ''}';
}

class ParseResult {
  final TngDraft? draft;
  final bool isTransaction; // true = matched a known money pattern
  final String ignoreReason; // empty when isTransaction

  ParseResult.draft(this.draft)
      : isTransaction = true,
        ignoreReason = '';
  ParseResult.ignored(this.ignoreReason)
      : draft = null,
        isTransaction = false;
}

/// Amounts appear as both `RM5.35` and `RM 0.01` (and with thousands
/// separators). One regex covers all.
final RegExp _amountRe = RegExp(r'RM\s?([\d,]+\.\d{2})');

/// Defence in depth: TNG TACs/OTPs arrive via SMS/WhatsApp, never as
/// TNG app notifications — but if one ever did, refuse to parse it.
final RegExp _otpRe = RegExp(
  r'\b(otp|tac|pin|password|verification code|verify)\b|(?<!\d)\d{4,8}(?!\d)',
  caseSensitive: false,
);

/// Parse one captured notification. Callers filter to the TNG package
/// and skip empty texts BEFORE calling this.
ParseResult parseTngNotification({
  required String? title,
  required String text,
  required int? timestamp,
}) {
  final t = (title ?? '').trim();

  // OTP guard runs before any parsing
  if (_otpRe.hasMatch(text) &&
      !_amountRe.hasMatch(text)) {
    // Bare 4-8 digit runs are common in reference numbers; only treat
    // as OTP if there's no transaction amount present at all
    return ParseResult.ignored('otp-pattern (safety guard)');
  }

  switch (t) {
    case 'DuitNow Payment':
      return _parsePayment(text, timestamp, t);

    case 'Transfer Successful.':
      return _parseTransferOut(text, timestamp, t);

    case 'Ka-ching! Incoming Money.':
      return _parseIncoming(text, timestamp, t,
          direction: 'income', source: 'TNG transfer');

    case "You've received money!":
      return _parseIncoming(text, timestamp, t,
          direction: 'income', source: 'DuitNow receive');

    case 'Reload Successful':
    case 'Cash In Successful':
      // Wallet-internal: self reload / GO+ cash-in — NOT income
      return ParseResult.ignored('wallet-internal ($t)');

    default:
      return _parseFallback(text, timestamp, t);
  }
}

/// "You have paid RM5.35 to CHAN DELIGHT RECIPE."
ParseResult _parsePayment(String text, int? ts, String title) {
  final amount = _amountRe.firstMatch(text);
  final to = RegExp(r'paid\s+RM\s?[\d,]+\.\d{2}\s+to\s+(.+?)\.?\s*$')
      .firstMatch(text);
  if (amount == null || to == null) {
    return ParseResult.ignored('unparsable DuitNow Payment text');
  }
  return ParseResult.draft(TngDraft(
    direction: 'expense',
    amount: double.parse(amount.group(1)!.replaceAll(',', '')),
    counterparty: to.group(1)!.trim(),
    title: title,
    timestamp: ts,
    rawText: text,
  ));
}

/// "RM 0.01 has been successfully transferred to YEOH WEI JENG."
ParseResult _parseTransferOut(String text, int? ts, String title) {
  final amount = _amountRe.firstMatch(text);
  final to = RegExp(r'transferred\s+to\s+(.+?)\.?\s*$').firstMatch(text);
  if (amount == null || to == null) {
    return ParseResult.ignored('unparsable Transfer Successful text');
  }
  return ParseResult.draft(TngDraft(
    direction: 'expense',
    amount: double.parse(amount.group(1)!.replaceAll(',', '')),
    counterparty: to.group(1)!.trim(),
    title: title,
    timestamp: ts,
    rawText: text,
  ));
}

/// Incoming: two shapes.
/// "RM 0.01 received from YEOH WEI JENG for 圣诞礼物."  (note optional)
/// "TAN SHOU XIAn has transferred RM 0.01 to you. Tap here…"
ParseResult _parseIncoming(
    String text, int? ts, String title,
    {required String direction, required String source}) {
  final amount = _amountRe.firstMatch(text);
  if (amount == null) {
    return ParseResult.ignored('unparsable incoming text');
  }

  // Shape 1: "received from X for NOTE." (note optional)
  final from = RegExp(r'received\s+from\s+(.+?)(?:\s+for\s+(.+?))?\.\s*$')
      .firstMatch(text);
  if (from != null) {
    return ParseResult.draft(TngDraft(
      direction: direction,
      amount: double.parse(amount.group(1)!.replaceAll(',', '')),
      counterparty: from.group(1)!.trim(),
      note: from.group(2)?.trim(),
      title: title,
      timestamp: ts,
      rawText: text,
    ));
  }

  // Shape 2: "X has transferred RM 0.01 to you."
  final hasTransferred =
      RegExp(r'^(.+?)\s+has\s+transferred').firstMatch(text);
  if (hasTransferred != null) {
    return ParseResult.draft(TngDraft(
      direction: direction,
      amount: double.parse(amount.group(1)!.replaceAll(',', '')),
      counterparty: hasTransferred.group(1)!.trim(),
      title: title,
      timestamp: ts,
      rawText: text,
    ));
  }

  return ParseResult.ignored('unparsable incoming text');
}

/// Unknown title: scan the text for known sentence patterns. This keeps
/// the parser resilient if TNG renames a notification title.
ParseResult _parseFallback(String text, int? ts, String title) {
  // Any known payment/incoming sentence?
  if (RegExp(r'You have paid\s+RM').hasMatch(text)) {
    return _parsePayment(text, ts, title);
  }
  if (RegExp(r'has been successfully transferred to').hasMatch(text)) {
    return _parseTransferOut(text, ts, title);
  }
  if (RegExp(r'received from\s+.+').hasMatch(text)) {
    return _parseIncoming(text, ts, title,
        direction: 'income', source: 'TNG transfer');
  }
  if (RegExp(r'has transferred\s+RM\s?[\d,]+\.\d{2}\s+to you').hasMatch(text)) {
    return _parseIncoming(text, ts, title,
        direction: 'income', source: 'DuitNow receive');
  }
  // Points/rewards/etc — no RM amount present
  if (!_amountRe.hasMatch(text)) {
    return ParseResult.ignored('non-transaction notification');
  }
  return ParseResult.ignored('unknown pattern with amount — needs review');
}

// ---- Package filter (step 0 of the pipeline) ----

/// TNG eWallet's Android package (confirmed from captured events).
const String kTngPackage = 'my.com.tngdigital.ewallet';

bool isTngNotification(String? packageName) =>
    packageName == kTngPackage || (packageName ?? '').startsWith('my.com.tngdigital');
