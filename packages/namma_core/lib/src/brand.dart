import 'package:flutter/material.dart';

/// Brand colours from the Namma Aalu logo work.
class NammaColors {
  static const teal = Color(0xFF0E6E6B);
  static const tealDark = Color(0xFF0A4F4D);
  static const tealSoft = Color(0xFFE3F1F0);
  static const marigold = Color(0xFFF5A524);
  static const ink = Color(0xFF13232F);
  static const jasmine = Color(0xFFFFF8EC);
  static const muted = Color(0xFF4A5560);
  static const line = Color(0xFFE4DED2);
}

ThemeData nammaTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: NammaColors.teal,
    primary: NammaColors.teal,
    secondary: NammaColors.marigold,
    surface: Colors.white,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: NammaColors.jasmine,
    appBarTheme: const AppBarTheme(
      backgroundColor: NammaColors.jasmine,
      foregroundColor: NammaColors.ink,
      elevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: NammaColors.line),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        backgroundColor: NammaColors.teal,
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(48),
        foregroundColor: NammaColors.ink,
        side: const BorderSide(color: NammaColors.line),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: NammaColors.line)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: NammaColors.line)),
    ),
  );
}

/// The "Roof A" mark, drawn in code so it stays sharp at any size.
class BrandMark extends StatelessWidget {
  const BrandMark({super.key, this.size = 40});
  final double size;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Namma Aalu',
      child: CustomPaint(size: Size.square(size), painter: _MarkPainter()),
    );
  }
}

class _MarkPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width / 120;
    canvas.scale(s);
    canvas.drawRRect(
      RRect.fromRectAndRadius(const Rect.fromLTWH(0, 0, 120, 120), const Radius.circular(28)),
      Paint()..color = NammaColors.teal,
    );
    final roof = Paint()
      ..color = NammaColors.jasmine
      ..style = PaintingStyle.stroke
      ..strokeWidth = 10
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(
      Path()
        ..moveTo(30, 64)
        ..lineTo(60, 32)
        ..lineTo(90, 64),
      roof,
    );
    canvas.drawLine(const Offset(45, 56), const Offset(75, 56), roof..strokeWidth = 7);
    final smile = Paint()
      ..color = NammaColors.marigold
      ..style = PaintingStyle.stroke
      ..strokeWidth = 9
      ..strokeCap = StrokeCap.round;
    canvas.drawPath(
      Path()
        ..moveTo(38, 80)
        ..quadraticBezierTo(60, 98, 82, 80),
      smile,
    );
    final dot = Paint()..color = NammaColors.marigold;
    canvas.drawCircle(const Offset(36, 78), 8, dot);
    canvas.drawCircle(const Offset(84, 78), 8, dot);
    final notch = Paint()..color = NammaColors.teal;
    canvas.drawCircle(const Offset(31, 73), 4.5, notch);
    canvas.drawCircle(const Offset(89, 73), 4.5, notch);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class Wordmark extends StatelessWidget {
  const Wordmark({super.key, this.fontSize = 28, this.subtitle});
  final double fontSize;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        BrandMark(size: fontSize * 1.6),
        SizedBox(width: fontSize * 0.45),
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text.rich(
              TextSpan(
                children: [
                  const TextSpan(text: 'namma '),
                  TextSpan(text: 'aalu', style: TextStyle(fontWeight: FontWeight.w800, color: NammaColors.teal, fontSize: fontSize)),
                ],
              ),
              style: TextStyle(fontSize: fontSize, fontWeight: FontWeight.w500, color: NammaColors.ink),
            ),
            if (subtitle != null)
              Text(subtitle!, style: const TextStyle(color: NammaColors.muted, fontSize: 14)),
          ],
        ),
      ],
    );
  }
}
