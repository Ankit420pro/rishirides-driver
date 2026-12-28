import 'package:flutter/material.dart';
import 'screens/passenger_gate.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const RishiidesPassengerApp());
}

class RishiidesPassengerApp extends StatelessWidget {
  const RishiidesPassengerApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Rishiides Passenger', debugShowCheckedModeBanner: false,
    theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF135D55)), useMaterial3: true, scaffoldBackgroundColor: const Color(0xFFF5F7F6)),
    home: const PassengerGate(),
  );
}
