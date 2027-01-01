import 'dotenv/config';
import mongoose from 'mongoose';
import { Train, Metro } from './schemas.js';
import { calculateTrainFare } from './railEngine.js';

const ALL_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Verified real Indian Railways trains with authentic numbers, station codes, km distances, arrival/departure & day offsets.
const VERIFIED_INDIAN_TRAINS = [
    {
        trainName: 'Tamil Nadu Superfast Express',
        trainNumber: '12622',
        trainCategory: 'superfast',
        runningDays: ALL_DAYS,
        origin: 'New Delhi (NDLS)',
        destination: 'MGR Chennai Central (MAS)',
        departureTime: '21:05',
        arrivalTime: '06:35',
        totalSeats: 500,
        stops: [
            { station: 'New Delhi (NDLS)', stationCode: 'NDLS', distanceFromOrigin: 0, arrivalTime: '', departureTime: '21:05', day: 1 },
            { station: 'Agra Cantt (AGC)', stationCode: 'AGC', distanceFromOrigin: 195, arrivalTime: '23:25', departureTime: '23:27', day: 1 },
            { station: 'Gwalior Jn (GWL)', stationCode: 'GWL', distanceFromOrigin: 313, arrivalTime: '01:13', departureTime: '01:15', day: 2 },
            { station: 'Veerangana Laxmibai Jhansi (VGLJ)', stationCode: 'VGLJ', distanceFromOrigin: 410, arrivalTime: '02:30', departureTime: '02:38', day: 2 },
            { station: 'Bhopal Jn (BPL)', stationCode: 'BPL', distanceFromOrigin: 701, arrivalTime: '06:45', departureTime: '06:50', day: 2 },
            { station: 'Itarsi Jn (ET)', stationCode: 'ET', distanceFromOrigin: 793, arrivalTime: '08:35', departureTime: '08:40', day: 2 },
            { station: 'Nagpur Jn (NGP)', stationCode: 'NGP', distanceFromOrigin: 1090, arrivalTime: '13:00', departureTime: '13:05', day: 2 },
            { station: 'Balharshah (BPQ)', stationCode: 'BPQ', distanceFromOrigin: 1301, arrivalTime: '16:20', departureTime: '16:25', day: 2 },
            { station: 'Warangal (WL)', stationCode: 'WL', distanceFromOrigin: 1544, arrivalTime: '19:48', departureTime: '19:50', day: 2 },
            { station: 'Khammam (KMT)', stationCode: 'KMT', distanceFromOrigin: 1651, arrivalTime: '20:59', departureTime: '21:00', day: 2 },
            { station: 'Vijayawada Jn (BZA)', stationCode: 'BZA', distanceFromOrigin: 1751, arrivalTime: '23:00', departureTime: '23:10', day: 2 },
            { station: 'MGR Chennai Central (MAS)', stationCode: 'MAS', distanceFromOrigin: 2181, arrivalTime: '06:35', departureTime: '', day: 3 }
        ]
    },
    {
        trainName: 'Grand Trunk Superfast Express',
        trainNumber: '12615',
        trainCategory: 'superfast',
        runningDays: ALL_DAYS,
        origin: 'MGR Chennai Central (MAS)',
        destination: 'New Delhi (NDLS)',
        departureTime: '18:15',
        arrivalTime: '05:10',
        totalSeats: 520,
        stops: [
            { station: 'MGR Chennai Central (MAS)', stationCode: 'MAS', distanceFromOrigin: 0, arrivalTime: '', departureTime: '18:15', day: 1 },
            { station: 'Gudur Jn (GDR)', stationCode: 'GDR', distanceFromOrigin: 138, arrivalTime: '20:28', departureTime: '20:30', day: 1 },
            { station: 'Nellore (NLR)', stationCode: 'NLR', distanceFromOrigin: 176, arrivalTime: '20:58', departureTime: '21:00', day: 1 },
            { station: 'Ongole (OGL)', stationCode: 'OGL', distanceFromOrigin: 293, arrivalTime: '22:28', departureTime: '22:30', day: 1 },
            { station: 'Tenali Jn (TEL)', stationCode: 'TEL', distanceFromOrigin: 400, arrivalTime: '00:08', departureTime: '00:10', day: 2 },
            { station: 'Vijayawada Jn (BZA)', stationCode: 'BZA', distanceFromOrigin: 431, arrivalTime: '00:45', departureTime: '00:55', day: 2 },
            { station: 'Khammam (KMT)', stationCode: 'KMT', distanceFromOrigin: 530, arrivalTime: '02:29', departureTime: '02:30', day: 2 },
            { station: 'Warangal (WL)', stationCode: 'WL', distanceFromOrigin: 638, arrivalTime: '03:58', departureTime: '04:00', day: 2 },
            { station: 'Balharshah (BPQ)', stationCode: 'BPQ', distanceFromOrigin: 881, arrivalTime: '08:05', departureTime: '08:10', day: 2 },
            { station: 'Nagpur Jn (NGP)', stationCode: 'NGP', distanceFromOrigin: 1093, arrivalTime: '11:25', departureTime: '11:30', day: 2 },
            { station: 'Itarsi Jn (ET)', stationCode: 'ET', distanceFromOrigin: 1390, arrivalTime: '16:40', departureTime: '16:50', day: 2 },
            { station: 'Bhopal Jn (BPL)', stationCode: 'BPL', distanceFromOrigin: 1488, arrivalTime: '18:40', departureTime: '18:45', day: 2 },
            { station: 'Veerangana Laxmibai Jhansi (VGLJ)', stationCode: 'VGLJ', distanceFromOrigin: 1779, arrivalTime: '22:50', departureTime: '22:55', day: 2 },
            { station: 'Gwalior Jn (GWL)', stationCode: 'GWL', distanceFromOrigin: 1876, arrivalTime: '23:55', departureTime: '23:57', day: 2 },
            { station: 'Agra Cantt (AGC)', stationCode: 'AGC', distanceFromOrigin: 1995, arrivalTime: '01:48', departureTime: '01:53', day: 3 },
            { station: 'Mathura Jn (MTJ)', stationCode: 'MTJ', distanceFromOrigin: 2048, arrivalTime: '02:35', departureTime: '02:40', day: 3 },
            { station: 'Hazrat Nizamuddin (NZM)', stationCode: 'NZM', distanceFromOrigin: 2182, arrivalTime: '04:40', departureTime: '04:42', day: 3 },
            { station: 'New Delhi (NDLS)', stationCode: 'NDLS', distanceFromOrigin: 2192, arrivalTime: '05:10', departureTime: '', day: 3 }
        ]
    },
    {
        trainName: 'Godavari Superfast Express',
        trainNumber: '12727',
        trainCategory: 'superfast',
        runningDays: ALL_DAYS,
        origin: 'Visakhapatnam (VSKP)',
        destination: 'Hyderabad Deccan (HYB)',
        departureTime: '17:20',
        arrivalTime: '06:15',
        totalSeats: 600,
        stops: [
            { station: 'Visakhapatnam (VSKP)', stationCode: 'VSKP', distanceFromOrigin: 0, arrivalTime: '', departureTime: '17:20', day: 1 },
            { station: 'Anakapalle (AKP)', stationCode: 'AKP', distanceFromOrigin: 34, arrivalTime: '18:03', departureTime: '18:05', day: 1 },
            { station: 'Tuni (TUNI)', stationCode: 'TUNI', distanceFromOrigin: 97, arrivalTime: '18:48', departureTime: '18:50', day: 1 },
            { station: 'Samalkot Jn (SLO)', stationCode: 'SLO', distanceFromOrigin: 151, arrivalTime: '19:48', departureTime: '19:50', day: 1 },
            { station: 'Rajahmundry (RJY)', stationCode: 'RJY', distanceFromOrigin: 201, arrivalTime: '20:33', departureTime: '20:35', day: 1 },
            { station: 'Eluru (EE)', stationCode: 'EE', distanceFromOrigin: 291, arrivalTime: '21:58', departureTime: '22:00', day: 1 },
            { station: 'Vijayawada Jn (BZA)', stationCode: 'BZA', distanceFromOrigin: 350, arrivalTime: '23:15', departureTime: '23:30', day: 1 },
            { station: 'Khammam (KMT)', stationCode: 'KMT', distanceFromOrigin: 450, arrivalTime: '01:11', departureTime: '01:12', day: 2 },
            { station: 'Warangal (WL)', stationCode: 'WL', distanceFromOrigin: 557, arrivalTime: '02:38', departureTime: '02:40', day: 2 },
            { station: 'Kazipet Jn (KZJ)', stationCode: 'KZJ', distanceFromOrigin: 568, arrivalTime: '02:55', departureTime: '02:57', day: 2 },
            { station: 'Secunderabad Jn (SC)', stationCode: 'SC', distanceFromOrigin: 699, arrivalTime: '05:10', departureTime: '05:15', day: 2 },
            { station: 'Hyderabad Deccan (HYB)', stationCode: 'HYB', distanceFromOrigin: 709, arrivalTime: '06:15', departureTime: '', day: 2 }
        ]
    },
    {
        trainName: 'Telangana Superfast Express',
        trainNumber: '12723',
        trainCategory: 'superfast',
        runningDays: ALL_DAYS,
        origin: 'Hyderabad Deccan (HYB)',
        destination: 'New Delhi (NDLS)',
        departureTime: '06:00',
        arrivalTime: '08:00',
        totalSeats: 540,
        stops: [
            { station: 'Hyderabad Deccan (HYB)', stationCode: 'HYB', distanceFromOrigin: 0, arrivalTime: '', departureTime: '06:00', day: 1 },
            { station: 'Secunderabad Jn (SC)', stationCode: 'SC', distanceFromOrigin: 9, arrivalTime: '06:20', departureTime: '06:25', day: 1 },
            { station: 'Kazipet Jn (KZJ)', stationCode: 'KZJ', distanceFromOrigin: 141, arrivalTime: '07:53', departureTime: '07:55', day: 1 },
            { station: 'Ramagundam (RDM)', stationCode: 'RDM', distanceFromOrigin: 235, arrivalTime: '09:29', departureTime: '09:30', day: 1 },
            { station: 'Balharshah (BPQ)', stationCode: 'BPQ', distanceFromOrigin: 376, arrivalTime: '11:55', departureTime: '12:00', day: 1 },
            { station: 'Nagpur Jn (NGP)', stationCode: 'NGP', distanceFromOrigin: 587, arrivalTime: '15:20', departureTime: '15:25', day: 1 },
            { station: 'Bhopal Jn (BPL)', stationCode: 'BPL', distanceFromOrigin: 983, arrivalTime: '21:45', departureTime: '21:55', day: 1 },
            { station: 'Veerangana Laxmibai Jhansi (VGLJ)', stationCode: 'VGLJ', distanceFromOrigin: 1274, arrivalTime: '01:16', departureTime: '01:24', day: 2 },
            { station: 'Gwalior Jn (GWL)', stationCode: 'GWL', distanceFromOrigin: 1371, arrivalTime: '02:45', departureTime: '02:47', day: 2 },
            { station: 'Agra Cantt (AGC)', stationCode: 'AGC', distanceFromOrigin: 1489, arrivalTime: '04:32', departureTime: '04:37', day: 2 },
            { station: 'Mathura Jn (MTJ)', stationCode: 'MTJ', distanceFromOrigin: 1543, arrivalTime: '05:10', departureTime: '05:15', day: 2 },
            { station: 'Hazrat Nizamuddin (NZM)', stationCode: 'NZM', distanceFromOrigin: 1676, arrivalTime: '07:33', departureTime: '07:35', day: 2 },
            { station: 'New Delhi (NDLS)', stationCode: 'NDLS', distanceFromOrigin: 1683, arrivalTime: '08:00', departureTime: '', day: 2 }
        ]
    },
    {
        trainName: 'Mumbai Tejas Rajdhani Express',
        trainNumber: '12952',
        trainCategory: 'rajdhani',
        runningDays: ALL_DAYS,
        origin: 'New Delhi (NDLS)',
        destination: 'Mumbai Central (MMCT)',
        departureTime: '16:55',
        arrivalTime: '08:35',
        totalSeats: 420,
        stops: [
            { station: 'New Delhi (NDLS)', stationCode: 'NDLS', distanceFromOrigin: 0, arrivalTime: '', departureTime: '16:55', day: 1 },
            { station: 'Kota Jn (KOTA)', stationCode: 'KOTA', distanceFromOrigin: 465, arrivalTime: '21:30', departureTime: '21:40', day: 1 },
            { station: 'Nagda Jn (NAD)', stationCode: 'NAD', distanceFromOrigin: 690, arrivalTime: '23:57', departureTime: '23:59', day: 1 },
            { station: 'Ratlam Jn (RTM)', stationCode: 'RTM', distanceFromOrigin: 731, arrivalTime: '00:30', departureTime: '00:33', day: 2 },
            { station: 'Vadodara Jn (BRC)', stationCode: 'BRC', distanceFromOrigin: 993, arrivalTime: '03:40', departureTime: '03:50', day: 2 },
            { station: 'Surat (ST)', stationCode: 'ST', distanceFromOrigin: 1122, arrivalTime: '05:13', departureTime: '05:18', day: 2 },
            { station: 'Borivali (BVI)', stationCode: 'BVI', distanceFromOrigin: 1355, arrivalTime: '07:38', departureTime: '07:40', day: 2 },
            { station: 'Mumbai Central (MMCT)', stationCode: 'MMCT', distanceFromOrigin: 1384, arrivalTime: '08:35', departureTime: '', day: 2 }
        ]
    },
    {
        trainName: 'Howrah – New Delhi Rajdhani Express',
        trainNumber: '12301',
        trainCategory: 'rajdhani',
        runningDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        origin: 'Howrah Jn (HWH)',
        destination: 'New Delhi (NDLS)',
        departureTime: '16:50',
        arrivalTime: '10:05',
        totalSeats: 440,
        stops: [
            { station: 'Howrah Jn (HWH)', stationCode: 'HWH', distanceFromOrigin: 0, arrivalTime: '', departureTime: '16:50', day: 1 },
            { station: 'Asansol Jn (ASN)', stationCode: 'ASN', distanceFromOrigin: 200, arrivalTime: '18:47', departureTime: '18:49', day: 1 },
            { station: 'Dhanbad Jn (DHN)', stationCode: 'DHN', distanceFromOrigin: 259, arrivalTime: '19:55', departureTime: '20:00', day: 1 },
            { station: 'Parasnath (PNME)', stationCode: 'PNME', distanceFromOrigin: 306, arrivalTime: '20:35', departureTime: '20:37', day: 1 },
            { station: 'Gaya Jn (GAYA)', stationCode: 'GAYA', distanceFromOrigin: 458, arrivalTime: '22:34', departureTime: '22:37', day: 1 },
            { station: 'DD Upadhyaya Jn (DDU)', stationCode: 'DDU', distanceFromOrigin: 661, arrivalTime: '00:43', departureTime: '00:50', day: 2 },
            { station: 'Prayagraj Jn (PRYJ)', stationCode: 'PRYJ', distanceFromOrigin: 813, arrivalTime: '02:40', departureTime: '02:42', day: 2 },
            { station: 'Kanpur Central (CNB)', stationCode: 'CNB', distanceFromOrigin: 1008, arrivalTime: '04:47', departureTime: '04:52', day: 2 },
            { station: 'New Delhi (NDLS)', stationCode: 'NDLS', distanceFromOrigin: 1449, arrivalTime: '10:05', departureTime: '', day: 2 }
        ]
    },
    {
        trainName: 'Chennai – Mysuru Vande Bharat Express',
        trainNumber: '20607',
        trainCategory: 'vande_bharat',
        runningDays: ['Sun', 'Mon', 'Tue', 'Thu', 'Fri', 'Sat'], // Does not run on Wed
        origin: 'MGR Chennai Central (MAS)',
        destination: 'Mysuru Jn (MYS)',
        departureTime: '05:50',
        arrivalTime: '12:20',
        totalSeats: 480,
        stops: [
            { station: 'MGR Chennai Central (MAS)', stationCode: 'MAS', distanceFromOrigin: 0, arrivalTime: '', departureTime: '05:50', day: 1 },
            { station: 'Katpadi Jn (KPD)', stationCode: 'KPD', distanceFromOrigin: 130, arrivalTime: '07:08', departureTime: '07:10', day: 1 },
            { station: 'KSR Bengaluru (SBC)', stationCode: 'SBC', distanceFromOrigin: 362, arrivalTime: '10:00', departureTime: '10:05', day: 1 },
            { station: 'Mysuru Jn (MYS)', stationCode: 'MYS', distanceFromOrigin: 500, arrivalTime: '12:20', departureTime: '', day: 1 }
        ]
    }
];

const VERIFIED_METROS = [
    {
        metroName: 'Hyderabad Metro Red Line',
        metroNumber: 'HYD-R1',
        runningDays: ALL_DAYS,
        origin: 'Miyapur',
        destination: 'LB Nagar',
        departureTime: '06:00',
        arrivalTime: '06:58',
        basePrice: 60,
        pricePerKm: 2.0,
        totalSeats: 180,
        stops: [
            { station: 'Miyapur', distanceFromOrigin: 0, arrivalTime: '', departureTime: '06:00', day: 1 },
            { station: 'KPHB Colony', distanceFromOrigin: 4, arrivalTime: '06:07', departureTime: '06:08', day: 1 },
            { station: 'Ameerpet', distanceFromOrigin: 12, arrivalTime: '06:22', departureTime: '06:24', day: 1 },
            { station: 'Lakdi-ka-pul', distanceFromOrigin: 17, arrivalTime: '06:33', departureTime: '06:34', day: 1 },
            { station: 'MG Bus Station', distanceFromOrigin: 21, arrivalTime: '06:42', departureTime: '06:44', day: 1 },
            { station: 'Dilsukhnagar', distanceFromOrigin: 25, arrivalTime: '06:51', departureTime: '06:52', day: 1 },
            { station: 'LB Nagar', distanceFromOrigin: 29, arrivalTime: '06:58', departureTime: '', day: 1 }
        ]
    },
    {
        metroName: 'Hyderabad Metro Blue Line',
        metroNumber: 'HYD-B1',
        runningDays: ALL_DAYS,
        origin: 'Raidurg (HITEC City)',
        destination: 'Nagole',
        departureTime: '06:15',
        arrivalTime: '07:12',
        basePrice: 60,
        pricePerKm: 2.1,
        totalSeats: 180,
        stops: [
            { station: 'Raidurg (HITEC City)', distanceFromOrigin: 0, arrivalTime: '', departureTime: '06:15', day: 1 },
            { station: 'Madhapur', distanceFromOrigin: 3, arrivalTime: '06:21', departureTime: '06:22', day: 1 },
            { station: 'Jubilee Hills Check Post', distanceFromOrigin: 6, arrivalTime: '06:28', departureTime: '06:29', day: 1 },
            { station: 'Ameerpet', distanceFromOrigin: 11, arrivalTime: '06:38', departureTime: '06:40', day: 1 },
            { station: 'Secunderabad East', distanceFromOrigin: 18, arrivalTime: '06:52', departureTime: '06:54', day: 1 },
            { station: 'Uppal', distanceFromOrigin: 25, arrivalTime: '07:06', departureTime: '07:07', day: 1 },
            { station: 'Nagole', distanceFromOrigin: 27, arrivalTime: '07:12', departureTime: '', day: 1 }
        ]
    },
    {
        metroName: 'Namma Metro Purple Line',
        metroNumber: 'BLR-P1',
        runningDays: ALL_DAYS,
        origin: 'Challaghatta',
        destination: 'Whitefield (Kadugodi)',
        departureTime: '06:00',
        arrivalTime: '07:20',
        basePrice: 60,
        pricePerKm: 1.4,
        totalSeats: 200,
        stops: [
            { station: 'Challaghatta', distanceFromOrigin: 0, arrivalTime: '', departureTime: '06:00', day: 1 },
            { station: 'Kengeri', distanceFromOrigin: 2, arrivalTime: '06:05', departureTime: '06:06', day: 1 },
            { station: 'Majestic (Kempegowda)', distanceFromOrigin: 17, arrivalTime: '06:34', departureTime: '06:36', day: 1 },
            { station: 'MG Road', distanceFromOrigin: 22, arrivalTime: '06:44', departureTime: '06:45', day: 1 },
            { station: 'Indiranagar', distanceFromOrigin: 27, arrivalTime: '06:53', departureTime: '06:54', day: 1 },
            { station: 'KR Puram', distanceFromOrigin: 34, arrivalTime: '07:06', departureTime: '07:08', day: 1 },
            { station: 'Whitefield (Kadugodi)', distanceFromOrigin: 43, arrivalTime: '07:20', departureTime: '', day: 1 }
        ]
    },
    {
        metroName: 'Chennai Metro Blue Line',
        metroNumber: 'MAA-B1',
        runningDays: ALL_DAYS,
        origin: 'Wimco Nagar',
        destination: 'Chennai Airport',
        departureTime: '05:30',
        arrivalTime: '06:28',
        basePrice: 50,
        pricePerKm: 1.6,
        totalSeats: 160,
        stops: [
            { station: 'Wimco Nagar', distanceFromOrigin: 0, arrivalTime: '', departureTime: '05:30', day: 1 },
            { station: 'Washermanpet', distanceFromOrigin: 9, arrivalTime: '05:45', departureTime: '05:46', day: 1 },
            { station: 'Chennai Central', distanceFromOrigin: 13, arrivalTime: '05:53', departureTime: '05:55', day: 1 },
            { station: 'AG-DMS', distanceFromOrigin: 19, arrivalTime: '06:05', departureTime: '06:06', day: 1 },
            { station: 'Guindy', distanceFromOrigin: 25, arrivalTime: '06:16', departureTime: '06:17', day: 1 },
            { station: 'Chennai Airport', distanceFromOrigin: 32, arrivalTime: '06:28', departureTime: '', day: 1 }
        ]
    }
];

async function run() {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB. Updating with verified Indian Railways timetables...');

    // Remove the old inaccurate Godavari train number (12633) and old placeholder metro number (12345)
    await Train.deleteOne({ trainNumber: '12633' });
    await Metro.deleteOne({ metroNumber: '12345' });

    for (const train of VERIFIED_INDIAN_TRAINS) {
        const totalKm = train.stops[train.stops.length - 1].distanceFromOrigin;
        const slFare = calculateTrainFare({
            distanceKm: totalKm,
            coachClass: train.trainCategory === 'rajdhani' || train.trainCategory === 'vande_bharat' ? '3ac' : 'sleeper',
            trainCategory: train.trainCategory
        }).total;

        await Train.findOneAndUpdate(
            { trainNumber: train.trainNumber },
            { $set: { ...train, basePrice: slFare, pricePerKm: 0 } },
            { upsert: true, new: true }
        );
        console.log(`  Train synced: ${train.trainNumber} - ${train.trainName} (${totalKm} km, ${train.stops.length} stops, ₹${slFare})`);
    }

    for (const metro of VERIFIED_METROS) {
        await Metro.findOneAndUpdate(
            { metroNumber: metro.metroNumber },
            { $set: metro },
            { upsert: true, new: true }
        );
        console.log(`  Metro synced: ${metro.metroNumber} - ${metro.metroName} (${metro.stops.length} stops)`);
    }

    console.log('Done! Trains:', await Train.countDocuments(), 'Metros:', await Metro.countDocuments());
    await mongoose.disconnect();
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
