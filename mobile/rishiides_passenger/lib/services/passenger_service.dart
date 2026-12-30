import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class PassengerService {
  PassengerService(
      {this.baseUrl = const String.fromEnvironment(
        'API_BASE_URL',
        defaultValue: 'http://10.0.2.2:8000/api',
      )});

  final String baseUrl;
  static const _tokenKey = 'rishiides.passenger.access-token';

  Future<String?> getToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_tokenKey);
  }

  Future<void> saveToken(String token) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_tokenKey, token);
  }

  Future<void> logout() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_tokenKey);
  }

  Future<Map<String, dynamic>> login(String phone, String password) async {
    final response = await http.post(
      Uri.parse('$baseUrl/auth/passenger/login'),
      headers: const {'Content-Type': 'application/json'},
      body: jsonEncode({'phone': phone, 'password': password}),
    );
    final data = _decode(response);
    if (response.statusCode != 200)
      throw Exception(data['detail'] ?? 'Login failed');
    await saveToken(data['access_token'] as String);
    return data;
  }

  Future<Map<String, dynamic>> me() async => _request('GET', '/auth/me');

  Future<Map<String, dynamic>> requestRide({
    required String pickup,
    required double pickupLatitude,
    required double pickupLongitude,
    required String destination,
    double? destinationLatitude,
    double? destinationLongitude,
    int passengerCount = 1,
    int luggageCount = 0,
  }) async {
    final body = <String, dynamic>{
      'pickup': {
        'label': pickup,
        'coordinates': {
          'latitude': pickupLatitude,
          'longitude': pickupLongitude,
        },
      },
      'destination': {
        'label': destination,
      },
      'passenger_count': passengerCount,
      'luggage_count': luggageCount,
      'payment_method': 'external',
    };
    if (destinationLatitude != null && destinationLongitude != null) {
      (body['destination'] as Map<String, dynamic>)['coordinates'] = {
        'latitude': destinationLatitude,
        'longitude': destinationLongitude,
      };
    }
    final response = await _request('POST', '/rides/request', body: body);
    final ride = response['ride'];
    return ride is Map<String, dynamic> ? ride : response;
  }

  Future<Map<String, dynamic>> ride(String rideId) async {
    final response = await _request('GET', '/rides/$rideId');
    final ride = response['ride'];
    return ride is Map<String, dynamic> ? ride : response;
  }

  Future<Map<String, dynamic>> rideLocation(String rideId) async =>
      _request('GET', '/rides/$rideId/location');

  Future<Map<String, dynamic>> rideDriver(String rideId) async =>
      _request('GET', '/rides/$rideId/driver');

  Future<Map<String, dynamic>> rideRoute(String rideId) async =>
      _request('GET', '/rides/$rideId/route');

  Future<Map<String, dynamic>> cancelRide(String rideId) async {
    final response = await _request('POST', '/rides/$rideId/cancel');
    final ride = response['ride'];
    return ride is Map<String, dynamic> ? ride : response;
  }

  Future<WebSocket> connectRideUpdates(
    String rideId,
  ) async {
    final token = await getToken();
    if (token == null) throw Exception('Please log in again');
    final origin = baseUrl
        .replaceFirst(RegExp(r'/api/?$'), '')
        .replaceFirst(RegExp(r'^http'), 'ws');
    final socket = await WebSocket.connect(
      '$origin/api/ws/rides/${Uri.encodeComponent(rideId)}',
    );
    return socket;
  }

  Future<Map<String, dynamic>> _request(
    String method,
    String path, {
    Map<String, dynamic>? body,
  }) async {
    final token = await getToken();
    if (token == null) throw Exception('Please log in again');
    final uri = Uri.parse('$baseUrl$path');
    final headers = {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer $token',
    };
    late http.Response response;
    if (method == 'POST') {
      response = await http.post(uri, headers: headers, body: jsonEncode(body));
    } else {
      response = await http.get(uri, headers: headers);
    }
    final data = _decode(response);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw Exception(data['detail'] ?? 'Request failed');
    }
    return data;
  }

  Map<String, dynamic> _decode(http.Response response) {
    if (response.body.isEmpty) return {};
    return jsonDecode(response.body) as Map<String, dynamic>;
  }
}
