import 'package:flutter/material.dart';

/// Companion app theme — mirrors the Duit Mana web theme
/// (Poppins, #3E36B0 indigo, #A6DEF7 sky, #111111 ink, #F0F7FB sky-bg).
ThemeData buildCompanionTheme() {
  return ThemeData(
    useMaterial3: true,
    fontFamily: 'Poppins',
    colorScheme: ColorScheme.fromSeed(
      seedColor: const Color(0xFF3E36B0),
      primary: const Color(0xFF3E36B0),
      secondary: const Color(0xFFA6DEF7),
      surface: Colors.white,
      error: const Color(0xFFE5484D),
    ),
    scaffoldBackgroundColor: const Color(0xFFF0F7FB),
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.white,
      foregroundColor: Color(0xFF111111),
      elevation: 0,
      centerTitle: false,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: const Color(0xFF3E36B0),
        foregroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: Color(0xFFA6DEF7)),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: Color(0xFFA6DEF7)),
      ),
    ),
  );
}
