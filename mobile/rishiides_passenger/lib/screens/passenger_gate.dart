import 'dart:async';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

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
                  const Icon(Icons.local_taxi, size: 64, color: Color(0xFF135D55)),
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
  Map<String, dynamic>? activeRide;
  Map<String, dynamic>? rideLocation;
  Map<String, dynamic>? rideDriver;
  Timer? pollTimer;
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
    setState(() => booking = true);
    try {
      final ride = await widget.service.requestRide(
        pickup: pickup.text.trim(),
        pickupLatitude: currentPosition!.latitude,
        pickupLongitude: currentPosition!.longitude,
        destination: destination.text.trim(),
        passengerCount: passengerCount,
        luggageCount: luggageCount,
      );
      if (!mounted) return;
      setState(() => activeRide = ride);
      _startPolling();
      _toast('Searching for a nearby driver');
    } catch (error) {
      _toast(error.toString());
    } finally {
      if (mounted) setState(() => booking = false);
    }
  }

  void _startPolling() {
    pollTimer?.cancel();
    pollTimer = Timer.periodic(const Duration(seconds: 4), (_) => _refreshRide());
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
        rideLocation = location;
        rideDriver = driver;
      });
      if (updated['ride_status'] == 'completed' ||
          updated['ride_status'] == 'cancelled') {
        pollTimer?.cancel();
      }
    } catch (_) {}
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

  @override
  void dispose() {
    pollTimer?.cancel();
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
              onMapCreated: (controller) => mapController = controller,
            ),
          ),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(16),
            decoration: const BoxDecoration(
              color: Colors.white,
              boxShadow: [
                BoxShadow(color: Colors.black12, blurRadius: 12, offset: Offset(0, -3)),
              ],
            ),
            child: ride == null
                ? _bookingForm()
                : _activeRideCard(status),
          ),
        ],
      ),
    );
  }

  Widget _bookingForm() {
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
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: DropdownButtonFormField<int>(
                value: passengerCount,
                decoration: const InputDecoration(labelText: 'Passengers'),
                items: List.generate(8, (index) => index + 1)
                    .map((count) => DropdownMenuItem(value: count, child: Text('$count')))
                    .toList(),
                onChanged: (value) => setState(() => passengerCount = value ?? 1),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: DropdownButtonFormField<int>(
                value: luggageCount,
                decoration: const InputDecoration(labelText: 'Luggage'),
                items: List.generate(11, (index) => index)
                    .map((count) => DropdownMenuItem(value: count, child: Text('$count')))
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
            onPressed: booking ? null : _requestRide,
            child: Text(booking ? 'Booking...' : 'Book ride'),
          ),
        ),
      ],
    );
  }

  Widget _activeRideCard(String? status) {
    final ride = activeRide!;
    final driver = rideDriver?['driver'] as Map<String, dynamic>? ?? rideDriver?['driver'];
    final title = switch (status) {
      'requested' => 'Searching for a driver',
      'accepted' => 'Driver accepted your ride',
      'driver_arriving' => 'Driver is arriving',
      'in_progress' => 'Your ride is in progress',
      'completed' => 'Ride completed',
      'cancelled' => 'Ride cancelled',
      _ => 'Ride status: ${status ?? 'unknown'}',
    };
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
        const SizedBox(height: 6),
        Text('${ride['pickup_location']} → ${ride['destination']}'),
        if (driver is Map && status != 'requested') ...[
          const SizedBox(height: 8),
          Text('Driver: ${driver['full_name']}'),
          Text('Vehicle: ${driver['vehicle_type']} • ${driver['vehicle_number']}'),
          Text('Phone: ${driver['phone']}'),
        ],
        if (status == 'requested' || status == 'accepted' || status == 'driver_arriving')
          TextButton(onPressed: _cancelRide, child: const Text('Cancel ride')),
        if (status == 'completed' || status == 'cancelled')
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
