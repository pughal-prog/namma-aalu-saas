import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// API base URL. Pass `--dart-define=API_URL=https://api.example.com` in builds.
/// The default reaches a local API from the Android emulator.
const String apiBaseUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:4000');

class ApiException implements Exception {
  ApiException(this.status, this.message);
  final int status;
  final String message;

  @override
  String toString() => message;
}

/// Thin JSON client with OTP login, token storage and one automatic
/// refresh on 401. One instance per app, created with the app's role.
class ApiClient {
  ApiClient({required this.role, String? baseUrl, http.Client? httpClient})
      : baseUrl = baseUrl ?? apiBaseUrl,
        _http = httpClient ?? http.Client();

  final String role; // CUSTOMER | PARTNER
  final String baseUrl;
  final http.Client _http;

  String? _access;
  String? _refresh;
  Map<String, dynamic>? user;

  String get _key => 'na-session-$role';
  bool get isLoggedIn => _access != null;

  /// Restores a saved session. Call once at startup.
  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_key);
    if (raw == null) return;
    try {
      final m = jsonDecode(raw) as Map<String, dynamic>;
      _access = m['accessToken'] as String?;
      _refresh = m['refreshToken'] as String?;
      user = m['user'] as Map<String, dynamic>?;
    } catch (_) {
      await prefs.remove(_key);
    }
  }

  Future<void> _save() async {
    final prefs = await SharedPreferences.getInstance();
    if (_access == null) {
      await prefs.remove(_key);
    } else {
      await prefs.setString(_key, jsonEncode({'accessToken': _access, 'refreshToken': _refresh, 'user': user}));
    }
  }

  /// Returns the dev OTP when the API runs in development mode, else null.
  Future<String?> requestOtp(String phone) async {
    final r = await postPublic('/v1/auth/otp/request', {'phone': phone, 'role': role});
    return (r as Map<String, dynamic>)['devOtp'] as String?;
  }

  Future<void> verifyOtp(String phone, String code) async {
    final r = await postPublic('/v1/auth/otp/verify', {'phone': phone, 'role': role, 'code': code}) as Map<String, dynamic>;
    _access = r['accessToken'] as String;
    _refresh = r['refreshToken'] as String;
    user = r['user'] as Map<String, dynamic>;
    await _save();
  }

  Future<void> logout() async {
    final token = _refresh;
    _access = null;
    _refresh = null;
    user = null;
    await _save();
    if (token != null) {
      try {
        await postPublic('/v1/auth/logout', {'refreshToken': token});
      } catch (_) {
        // already logged out locally; the server token expires on its own
      }
    }
  }

  Future<bool> _tryRefresh() async {
    final token = _refresh;
    if (token == null) return false;
    try {
      final res = await _http.post(
        Uri.parse('$baseUrl/v1/auth/refresh'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'refreshToken': token}),
      );
      if (res.statusCode != 200) return false;
      final m = jsonDecode(res.body) as Map<String, dynamic>;
      _access = m['accessToken'] as String;
      _refresh = m['refreshToken'] as String;
      user = m['user'] as Map<String, dynamic>?;
      await _save();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<dynamic> get(String path) => _send('GET', path, null, true);
  Future<dynamic> post(String path, [Object? body]) => _send('POST', path, body ?? const {}, true);
  Future<dynamic> postPublic(String path, Object body) => _send('POST', path, body, false);
  Future<dynamic> patch(String path, Object body) => _send('PATCH', path, body, true);
  Future<dynamic> delete(String path) => _send('DELETE', path, null, true);

  Future<dynamic> _send(String method, String path, Object? body, bool auth, {bool retried = false}) async {
    final req = http.Request(method, Uri.parse('$baseUrl$path'));
    req.headers['Content-Type'] = 'application/json';
    if (auth && _access != null) req.headers['Authorization'] = 'Bearer $_access';
    if (body != null) req.body = jsonEncode(body);

    final http.Response res;
    try {
      res = await http.Response.fromStream(await _http.send(req).timeout(const Duration(seconds: 20)));
    } on TimeoutException {
      throw ApiException(0, 'The server is taking too long. Check your internet and try again.');
    } catch (_) {
      throw ApiException(0, 'Cannot reach Namma Aalu. Check your internet and try again.');
    }

    if (res.statusCode == 401 && auth && !retried && await _tryRefresh()) {
      return _send(method, path, body, auth, retried: true);
    }
    final dynamic data = res.body.isEmpty ? null : jsonDecode(utf8.decode(res.bodyBytes));
    if (res.statusCode >= 400) {
      if (res.statusCode == 401 && auth) {
        _access = null;
        await _save();
      }
      final msg = data is Map && data['message'] != null
          ? (data['message'] is List ? (data['message'] as List).join(', ') : data['message'].toString())
          : 'Something went wrong (${res.statusCode})';
      throw ApiException(res.statusCode, msg);
    }
    return data;
  }
}
