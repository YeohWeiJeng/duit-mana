import 'package:flutter_test/flutter_test.dart';
import 'package:listener_app/tng_parser.dart';

void main() {
  group('parseTngNotification — verbatim T2 samples', () {
    test('DuitNow Payment (merchant)', () {
      final r = parseTngNotification(
        title: 'DuitNow Payment',
        text: 'You have paid RM5.35 to CHAN DELIGHT RECIPE.',
        timestamp: 1,
      );
      expect(r.isTransaction, isTrue);
      expect(r.draft!.direction, 'expense');
      expect(r.draft!.amount, 5.35);
      expect(r.draft!.counterparty, 'CHAN DELIGHT RECIPE');
    });

    test('DuitNow Payment (person, RM6.00)', () {
      final r = parseTngNotification(
        title: 'DuitNow Payment',
        text: 'You have paid RM6.00 to ZAHARUDDIN BIN ZULKIFLI.',
        timestamp: 1,
      );
      expect(r.draft!.amount, 6.00);
      expect(r.draft!.counterparty, 'ZAHARUDDIN BIN ZULKIFLI');
    });

    test('Transfer Successful (TNG→TNG out)', () {
      final r = parseTngNotification(
        title: 'Transfer Successful.',
        text: 'RM 0.01 has been successfully transferred to YEOH WEI JENG.',
        timestamp: 1,
      );
      expect(r.isTransaction, isTrue);
      expect(r.draft!.direction, 'expense');
      expect(r.draft!.amount, 0.01);
      expect(r.draft!.counterparty, 'YEOH WEI JENG');
    });

    test('Ka-ching incoming with note', () {
      final r = parseTngNotification(
        title: 'Ka-ching! Incoming Money.',
        text: 'RM 0.01 received from YEOH WEI JENG for 圣诞礼物.',
        timestamp: 1,
      );
      expect(r.isTransaction, isTrue);
      expect(r.draft!.direction, 'income');
      expect(r.draft!.counterparty, 'YEOH WEI JENG');
      expect(r.draft!.note, '圣诞礼物');
    });

    test('Ka-ching incoming without note', () {
      final r = parseTngNotification(
        title: 'Ka-ching! Incoming Money.',
        text: 'RM 5.00 received from TAN SHOU SHENG.',
        timestamp: 1,
      );
      expect(r.draft!.note, isNull);
      expect(r.draft!.counterparty, 'TAN SHOU SHENG');
    });

    test("You've received money (DuitNow in, odd casing preserved)", () {
      final r = parseTngNotification(
        title: "You've received money!",
        text:
            'TAN SHOU XIAn has transferred RM 0.01 to you. Tap here to check the transaction details.',
        timestamp: 1,
      );
      expect(r.isTransaction, isTrue);
      expect(r.draft!.direction, 'income');
      expect(r.draft!.counterparty, 'TAN SHOU XIAn');
    });

    test('Reload Successful is ignored (self reload, not income)', () {
      final r = parseTngNotification(
        title: 'Reload Successful',
        text:
            "Your money is in! RM20.00 has been reloaded to your Touch 'n Go eWallet balance. Reference No. 2026120711121700010100171650584396395",
        timestamp: 1,
      );
      expect(r.isTransaction, isFalse);
      expect(r.ignoreReason, contains('wallet-internal'));
    });

    test('Cash In Successful is ignored (GO+ account)', () {
      final r = parseTngNotification(
        title: 'Cash In Successful',
        text: 'You have successfully cashed in RM20.90 into your GO+ account.',
        timestamp: 1,
      );
      expect(r.isTransaction, isFalse);
    });

    test('Reward/points notification ignored', () {
      final r = parseTngNotification(
        title: "You've just earned 6 points!",
        text: 'You have earned 6 points from your recent transaction.',
        timestamp: 1,
      );
      expect(r.isTransaction, isFalse);
      expect(r.ignoreReason, contains('non-transaction'));
    });

    test('Card added notification ignored', () {
      final r = parseTngNotification(
        title: 'CARD ADDED SUCCESSFUL',
        text: 'All set! You may reload with your favorite card or complete the auto-reload setup.',
        timestamp: 1,
      );
      expect(r.isTransaction, isFalse);
    });

    test('OTP-shaped notification refused by the safety guard', () {
      final r = parseTngNotification(
        title: 'Your TAC',
        text: 'Your TAC is 482913. Do not share this code.',
        timestamp: 1,
      );
      expect(r.isTransaction, isFalse);
      expect(r.ignoreReason, contains('otp'));
    });

    test('Reference numbers do NOT trigger the OTP guard on real payments', () {
      // Reload texts carry long digit runs — but they're ignored by
      // title anyway. A payment with digits in the name must parse.
      final r = parseTngNotification(
        title: 'DuitNow Payment',
        text: 'You have paid RM5.35 to 7E-1234 MART.',
        timestamp: 1,
      );
      expect(r.isTransaction, isTrue);
      expect(r.draft!.counterparty, '7E-1234 MART');
    });

    test('amount regex handles thousands separators', () {
      final r = parseTngNotification(
        title: 'DuitNow Payment',
        text: 'You have paid RM1,234.56 to SOMEONE.',
        timestamp: 1,
      );
      expect(r.draft!.amount, 1234.56);
    });

    test('fallback parses payment text under an unknown title', () {
      final r = parseTngNotification(
        title: 'Payment Done',
        text: 'You have paid RM3.00 to MAMAK.',
        timestamp: 1,
      );
      expect(r.isTransaction, isTrue);
      expect(r.draft!.amount, 3.00);
    });
  });

  group('package filter', () {
    test('accepts the TNG package', () {
      expect(isTngNotification('my.com.tngdigital.ewallet'), isTrue);
    });
    test('rejects everything else', () {
      expect(isTngNotification('com.facebook.orca'), isFalse);
      expect(isTngNotification('com.sx.duitmana.listener_app'), isFalse);
      expect(isTngNotification(null), isFalse);
    });
  });
}
