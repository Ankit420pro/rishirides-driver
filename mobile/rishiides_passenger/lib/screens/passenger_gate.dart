import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:intl/intl.dart';

import '../services/passenger_service.dart';

class PassengerGate extends StatefulWidget {
  const PassengerGate({super.key});

  @override
  State<PassengerGate> createState() => _PassengerGateState();
}

class _PassengerGateState extends State<PassengerGate> {
  final service = PassengerService();
  final phone = TextEditingController();
  final password = TextEditingController();
  bool loading = true;
  bool busy = false;
  String? profileName;

  @override
  void initState() {
    super.initState();
    _restoreSession();
  }

  Future<void> _restoreSession() async {
    if (await service.getToken() == null) {
      if (mounted) setState(() => loading = false);
      return;
    }
    try {
      final me = await service.me();
      if (!mounted) return;
      setState(() {
        profileName = me['full_name'] as String?;
        loading = false;
      });
    } catch (_) {
      await service.logout();
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _login() async {
    setState(() => busy = true);
    try {
      await service.login(phone.text.trim(), password.text);
      final me = await service.me();
      if (!mounted) return;
      setState(() => profileName = me['full_name'] as String?);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void dispose() {
    phone.dispose();
    password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (profileName != null) {
      return PassengerBookingScreen(
        name: profileName!,
        service: service,
        onLogout: () async {
          await service.logout();
          if (mounted) setState(() => profileName = null);
        },
      );
    }
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Icon(Icons.local_taxi,
                      size: 64, color: Color(0xFF135D55)),
                  const SizedBox(height: 10),
                  const Text(
                    'Rishiides Passenger',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 25, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 28),
                  TextField(
                    controller: phone,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Phone number',
                      hintText: '9410735129',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: password,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'Password',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 18),
                  FilledButton(
                    onPressed: busy ? null : _login,
                    child: Text(busy ? 'Signing in...' : 'Login'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class PassengerBookingScreen extends StatefulWidget {
  const PassengerBookingScreen({
    super.key,
    required this.name,
    required this.service,
    required this.onLogout,
  });

  final String name;
  final PassengerService service;
  final Future<void> Function() onLogout;

  @override
  State<PassengerBookingScreen> createState() => _PassengerBookingScreenState();
}

class _PassengerBookingScreenState extends State<PassengerBookingScreen> {
  final pickup = TextEditingController();
  final destination = TextEditingController();
  Position? currentPosition;
  LatLng? destinationPosition;
  Map<String, dynamic>? activeRide;
  Map<String, dynamic>? rideLocation;
  Map<String, dynamic>? rideDriver;
  Timer? pollTimer;
  WebSocket? rideSocket;
  StreamSubscription<Position>? passengerPositionSubscription;
  bool connectingRideSocket = false;
  bool selectingDestination = false;
  GoogleMapController? mapController;
  bool booking = false;
  int passengerCount = 1;
  int luggageCount = 0;

  @override
  void initState() {
    super.initState();
    _loadCurrentLocation();
  }

  Future<void> _loadCurrentLocation() async {
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever ||
        !await Geolocator.isLocationServiceEnabled()) {
      return;
    }
    final position = await Geolocator.getCurrentPosition();
    if (!mounted) return;
    setState(() {
      currentPosition = position;
      pickup.text = 'Current location';
    });
  }

  Future<void> _requestRide() async {
    if (currentPosition == null ||
        pickup.text.trim().isEmpty ||
        destination.text.trim().isEmpty) {
      _toast('Add pickup, destination and location permission.');
      return;
    }
    if (destinationPosition == null) {
      _toast(
          'Choose the destination point on the map to verify the service area.');
      return;
    }
    setState(() => booking = true);
    try {
      final ride = await widget.service.requestRide(
        pickup: pickup.text.trim(),
        pickupLatitude: currentPosition!.latitude,
        pickupLongitude: currentPosition!.longitude,
        destination: destination.text.trim(),
        destinationLatitude: destinationPosition!.latitude,
        destinationLongitude: destinationPosition!.longitude,
        passengerCount: passengerCount,
        luggageCount: luggageCount,
      );
      if (!mounted) return;
      setState(() => activeRide = ride);
      _startPolling();
      unawaited(_connectRideUpdates(ride['id'] as String));
      _toast('Searching for a nearby driver');
    } catch (error) {
      _toast(error.toString());
    } finally {
      if (mounted) setState(() => booking = false);
    }
  }

  void _startPolling() {
    pollTimer?.cancel();
    pollTimer =
        Timer.periodic(const Duration(seconds: 4), (_) => _refreshRide());
  }

  Future<void> _refreshRide() async {
    final ride = activeRide;
    if (ride == null) return;
    final rideId = ride['id'] as String;
    try {
      final updated = await widget.service.ride(rideId);
      Map<String, dynamic>? location;
      Map<String, dynamic>? driver;
      if (updated['driver_id'] != null) {
        location = await widget.service.rideLocation(rideId);
        driver = await widget.service.rideDriver(rideId);
      }
      if (!mounted) return;
      setState(() {
        activeRide = updated;
        rideLocation = location?['driver_location'] is Map<String, dynamic>
            ? location!['driver_location'] as Map<String, dynamic>
            : null;
        rideDriver = driver;
      });
      final status = updated['ride_status'];
      if (status == 'accepted' || status == 'in_progress') {
        unawaited(_connectRideUpdates(rideId));
        _startPassengerLocationStream();
      }
      if (status == 'completed' ||
          status == 'cancelled' ||
          status == 'no_driver_found') {
        pollTimer?.cancel();
        passengerPositionSubscription?.cancel();
        passengerPositionSubscription = null;
        await rideSocket?.close();
        rideSocket = null;
      }
    } catch (_) {}
  }

  Future<void> _connectRideUpdates(String rideId) async {
    if (rideSocket != null || connectingRideSocket) return;
    connectingRideSocket = true;
    try {
      final token = await widget.service.getToken();
      if (token == null) throw Exception('Please log in again');
      final socket = await widget.service.connectRideUpdates(rideId);
      if (!mounted || activeRide?['id'] != rideId) {
        await socket.close();
        return;
      }
      rideSocket = socket;
      socket.listen(_handleRideSocketMessage);
      socket.add(jsonEncode({'type': 'authenticate', 'token': token}));
    } catch (error) {
      if (mounted) _toast('Live ride updates unavailable: $error');
    } finally {
      connectingRideSocket = false;
    }
  }

  void _handleRideSocketMessage(dynamic rawMessage) {
    if (rawMessage is! String) return;
    try {
      final message = jsonDecode(rawMessage);
      if (message is! Map<String, dynamic>) return;
      final type = message['type'];
      if (type == 'authenticated') {
        rideSocket?.add(jsonEncode({'type': 'ride:location:subscribe'}));
        if (activeRide?['ride_status'] == 'accepted' ||
            activeRide?['ride_status'] == 'in_progress') {
          _startPassengerLocationStream();
        }
      }
      if (type == 'ride:accepted') {
        unawaited(_refreshRide());
      }
      if (type == 'ride:location:updated' &&
          message['location'] is Map<String, dynamic>) {
        final location = Map<String, dynamic>.from(message['location'] as Map);
        if (!mounted) return;
        setState(() {
          if (message['role'] == 'driver') rideLocation = location;
        });
      }
      if (type == 'ride:completed' && message['finalFare'] is num) {
        if (!mounted) return;
        setState(() {
          activeRide = {
            ...?activeRide,
            'ride_status': 'completed',
            'finalFare': (message['finalFare'] as num).toDouble(),
          };
        });
        unawaited(_refreshRide());
      }
      if (type == 'ride:no_driver_found' || type == 'ride:cancelled') {
        unawaited(_refreshRide());
      }
    } on FormatException {
      _toast('The ride service sent an invalid live update.');
    }
  }

  void _startPassengerLocationStream() {
    if (passengerPositionSubscription != null) return;
    final activeSocket = rideSocket;
    if (activeSocket == null || activeSocket.readyState != WebSocket.open)
      return;
    void publish(Position position) {
      if (activeSocket.readyState != WebSocket.open) return;
      activeSocket.add(jsonEncode({
        'type': 'passenger:location:update',
        'location': {
          'latitude': position.latitude,
          'longitude': position.longitude,
        },
      }));
    }

    final position = currentPosition;
    if (position != null) publish(position);
    passengerPositionSubscription = Geolocator.getPositionStream(
      locationSettings: const LocationSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 10,
      ),
    ).listen(publish, onError: (Object error) {
      if (mounted) _toast('Passenger location sharing stopped: $error');
    });
  }

  Future<void> _cancelRide() async {
    final ride = activeRide;
    if (ride == null) return;
    try {
      await widget.service.cancelRide(ride['id'] as String);
      await _refreshRide();
      _toast('Ride cancelled');
    } catch (error) {
      _toast(error.toString());
    }
  }

  void _toast(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  void _selectDestination(LatLng position) {
    setState(() {
      destinationPosition = position;
      selectingDestination = false;
      if (destination.text.trim().isEmpty) {
        destination.text = 'Map destination';
      }
    });
  }

  @override
  void dispose() {
    pollTimer?.cancel();
    passengerPositionSubscription?.cancel();
    rideSocket?.close();
    pickup.dispose();
    destination.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final position = currentPosition;
    final camera = position == null
        ? const CameraPosition(target: LatLng(30.0869, 78.2676), zoom: 12)
        : CameraPosition(
            target: LatLng(position.latitude, position.longitude),
            zoom: 15,
          );
    final markers = <Marker>{};
    if (position != null) {
      markers.add(Marker(
        markerId: const MarkerId('pickup'),
        position: LatLng(position.latitude, position.longitude),
        infoWindow: const InfoWindow(title: 'Pickup'),
      ));
    }
    if (destinationPosition != null) {
      markers.add(Marker(
        markerId: const MarkerId('destination'),
        position: destinationPosition!,
        icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueAzure),
        infoWindow: const InfoWindow(title: 'Destination'),
      ));
    }
    final location = rideLocation;
    if (location?['latitude'] != null && location?['longitude'] != null) {
      markers.add(Marker(
        markerId: const MarkerId('driver'),
        position: LatLng(
          (location!['latitude'] as num).toDouble(),
          (location['longitude'] as num).toDouble(),
        ),
        icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueGreen),
        infoWindow: const InfoWindow(title: 'Driver'),
      ));
    }

    final ride = activeRide;
    final status = ride?['ride_status'] as String?;
    return Scaffold(
      appBar: AppBar(
        title: Text('Hello, ${widget.name}'),
        actions: [
          IconButton(
            onPressed: widget.onLogout,
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: GoogleMap(
              initialCameraPosition: camera,
              markers: markers,
              myLocationEnabled: true,
              myLocationButtonEnabled: true,
              onTap: selectingDestination ? _selectDestination : null,
              onMapCreated: (controller) => mapController = controller,
            ),
          ),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(16),
            decoration: const BoxDecoration(
              color: Colors.white,
              boxShadow: [
                BoxShadow(
                    color: Colors.black12,
                    blurRadius: 12,
                    offset: Offset(0, -3)),
              ],
            ),
            child: ride == null ? _bookingForm() : _activeRideCard(status),
          ),
        ],
      ),
    );
  }

  Widget _bookingForm() {
    final canBook = !booking &&
        currentPosition != null &&
        destinationPosition != null &&
        pickup.text.trim().isNotEmpty &&
        destination.text.trim().isNotEmpty;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        TextField(
          controller: pickup,
          decoration: const InputDecoration(
            labelText: 'Pickup',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: destination,
          decoration: const InputDecoration(
            labelText: 'Destination',
            border: OutlineInputBorder(),
          ),
          onChanged: (_) {
            if (destinationPosition != null) {
              setState(() => destinationPosition = null);
            }
          },
        ),
        Align(
          alignment: Alignment.centerRight,
          child: TextButton.icon(
            onPressed: booking
                ? null
                : () => setState(
                      () => selectingDestination = !selectingDestination,
                    ),
            icon: Icon(
              selectingDestination ? Icons.close : Icons.place_outlined,
            ),
            label: Text(
              destinationPosition == null
                  ? 'Choose destination on map'
                  : 'Change destination pin',
            ),
          ),
        ),
        if (destinationPosition == null)
          Align(
            alignment: Alignment.centerLeft,
            child: Text(
              selectingDestination
                  ? 'Tap the map above to set a destination within Rishikesh.'
                  : 'A destination pin inside Rishikesh is required to book.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: DropdownButtonFormField<int>(
                value: passengerCount,
                decoration: const InputDecoration(labelText: 'Passengers'),
                items: List.generate(8, (index) => index + 1)
                    .map((count) =>
                        DropdownMenuItem(value: count, child: Text('$count')))
                    .toList(),
                onChanged: (value) =>
                    setState(() => passengerCount = value ?? 1),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: DropdownButtonFormField<int>(
                value: luggageCount,
                decoration: const InputDecoration(labelText: 'Luggage'),
                items: List.generate(11, (index) => index)
                    .map((count) =>
                        DropdownMenuItem(value: count, child: Text('$count')))
                    .toList(),
                onChanged: (value) => setState(() => luggageCount = value ?? 0),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        SizedBox(
          width: double.infinity,
          child: FilledButton(
            onPressed: canBook ? _requestRide : null,
            child: Text(booking ? 'Booking...' : 'Book ride'),
          ),
        ),
      ],
    );
  }

  Widget _activeRideCard(String? status) {
    final ride = activeRide!;
    final title = switch (status) {
      'searching' || 'requested' => 'Searching for a driver',
      'accepted' => 'Driver accepted your ride',
      'driver_arriving' => 'Driver is arriving',
      'in_progress' => 'Your ride is in progress',
      'completed' => 'Ride completed',
      'cancelled' => 'Ride cancelled',
      'no_driver_found' => 'No driver found',
      _ => 'Ride status: ${status ?? 'unknown'}',
    };
    final driverValue = rideDriver?['driver'] is Map
        ? rideDriver!['driver'] as Map
        : rideDriver;
    final estimatedFare = ride['estimatedFare'] ??
        ride['estimated_fare'] ??
        ride['fare_estimate'];
    final finalFare = ride['finalFare'] ?? ride['final_fare'];
    final formatter = NumberFormat.currency(locale: 'en_IN', symbol: '₹');
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title,
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
        const SizedBox(height: 6),
        Text('${ride['pickup_location']} → ${ride['destination']}'),
        if (estimatedFare is num && status != 'completed')
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              'Estimated fare: ${formatter.format(estimatedFare)}'
              '${ride['distanceKm'] is num ? ' · ${(ride['distanceKm'] as num).toStringAsFixed(1)} km' : ''}',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
        if (status == 'completed' && finalFare is num)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              'Pay ${formatter.format(finalFare)} directly to driver (Cash / UPI).',
              style: const TextStyle(
                  fontWeight: FontWeight.bold, color: Color(0xFF135D55)),
            ),
          ),
        if (status == 'no_driver_found')
          const Padding(
            padding: EdgeInsets.only(top: 8),
            child: Text(
                'No driver accepted within five minutes. Please try again.'),
          ),
        if (driverValue is Map &&
            status != 'searching' &&
            status != 'requested') ...[
          const SizedBox(height: 8),
          Text('Driver: ${driverValue['name'] ?? driverValue['full_name']}'),
          Text(
              'Vehicle: ${driverValue['vehicle_type']} • ${driverValue['vehicle_number']}'),
          Text('Phone: ${driverValue['phone']}'),
        ],
        if (status == 'searching' ||
            status == 'requested' ||
            status == 'accepted' ||
            status == 'driver_arriving')
          TextButton(onPressed: _cancelRide, child: const Text('Cancel ride')),
        if (status == 'completed' ||
            status == 'cancelled' ||
            status == 'no_driver_found')
          FilledButton(
            onPressed: () => setState(() {
              activeRide = null;
              rideLocation = null;
              rideDriver = null;
            }),
            child: const Text('Book another ride'),
          ),
      ],
    );
  }
}
