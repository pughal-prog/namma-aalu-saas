import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:namma_core/namma_core.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Partner session, profile, language, and the location heartbeat that keeps
/// the partner findable by dispatch while they are online.
class PartnerState extends ChangeNotifier {
  final api = ApiClient(role: 'PARTNER');
  String lang = 'ta';
  Map<String, dynamic>? me;
  Timer? _heartbeat;

  bool get approved => me?['status'] == 'APPROVED';
  bool get online => me?['online'] == true;

  Future<void> init() async {
    await api.init();
    final prefs = await SharedPreferences.getInstance();
    lang = prefs.getString('na-lang') ?? 'ta';
    if (api.isLoggedIn) {
      try {
        await refreshMe();
      } catch (_) {
        // offline at start: screens retry
      }
    }
  }

  Future<void> refreshMe() async {
    me = await api.get('/v1/partner/me') as Map<String, dynamic>;
    if (online) _startHeartbeat();
    notifyListeners();
  }

  Future<void> setLang(String value) async {
    lang = value;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('na-lang', value);
  }

  Future<void> loggedIn() async {
    await refreshMe();
  }

  /// Going online sends a fresh location first, so dispatch can find you at once.
  Future<void> setOnline(bool value) async {
    if (value) await sendLocation(requestPermission: true);
    await api.patch('/v1/partner/status', {'online': value});
    if (value) {
      _startHeartbeat();
    } else {
      _heartbeat?.cancel();
    }
    await refreshMe();
  }

  Future<void> sendLocation({bool requestPermission = false}) async {
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied && requestPermission) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
      throw ApiException(0, 'Turn on location so customers nearby can find you.');
    }
    final pos = await Geolocator.getCurrentPosition();
    await api.post('/v1/partner/location', {'lat': pos.latitude, 'lng': pos.longitude});
  }

  void _startHeartbeat() {
    _heartbeat?.cancel();
    _heartbeat = Timer.periodic(const Duration(minutes: 1), (_) async {
      try {
        await sendLocation();
      } catch (_) {
        // try again next minute
      }
    });
  }

  Future<void> logout() async {
    _heartbeat?.cancel();
    try {
      if (online) await api.patch('/v1/partner/status', {'online': false});
    } catch (_) {}
    await api.logout();
    me = null;
    notifyListeners();
  }
}

final partnerState = PartnerState();
