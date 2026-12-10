import 'package:flutter/foundation.dart';
import 'package:namma_core/namma_core.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// App-wide state: the API session and the chosen language (en / ta).
class AppState extends ChangeNotifier {
  final api = ApiClient(role: 'CUSTOMER');
  String lang = 'en';

  Future<void> init() async {
    await api.init();
    final prefs = await SharedPreferences.getInstance();
    lang = prefs.getString('na-lang') ?? (api.user?['language'] as String?) ?? 'en';
  }

  Future<void> setLang(String value) async {
    lang = value;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('na-lang', value);
    if (api.isLoggedIn) {
      try {
        await api.patch('/v1/me', {'language': value});
      } catch (_) {
        // the local choice still applies
      }
    }
  }

  Future<void> loggedIn() async => notifyListeners();

  Future<void> logout() async {
    await api.logout();
    notifyListeners();
  }
}

final appState = AppState();
