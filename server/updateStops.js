import 'dotenv/config';
import mongoose from 'mongoose';
import { Train } from './schemas.js';

async function run() {
    await mongoose.connect(process.env.MONGO_URI);

    const updated = await Train.findOneAndUpdate(
        { trainNumber: '12622' },
        {
            $set: {
                trainName: 'Tamil Nadu Express',
                origin: 'New Delhi (NDLS)',
                destination: 'MGR Chennai Central (MAS)',
                departureTime: '21:05',
                arrivalTime: '06:35',
                basePrice: 1091,
                pricePerKm: 0.5,
                stops: [
                    { station: 'New Delhi (NDLS)', distanceFromOrigin: 0, arrivalTime: '', departureTime: '21:05' },
                    { station: 'Agra Cantt (AGC)', distanceFromOrigin: 195, arrivalTime: '23:25', departureTime: '23:27' },
                    { station: 'Gwalior Jn (GWL)', distanceFromOrigin: 313, arrivalTime: '01:13', departureTime: '01:15' },
                    { station: 'Veerangana Laxmibai Jhansi (VGLJ)', distanceFromOrigin: 410, arrivalTime: '02:30', departureTime: '02:38' },
                    { station: 'Bhopal Jn (BPL)', distanceFromOrigin: 701, arrivalTime: '06:45', departureTime: '06:50' },
                    { station: 'Itarsi Jn (ET)', distanceFromOrigin: 793, arrivalTime: '08:35', departureTime: '08:40' },
                    { station: 'Nagpur (NGP)', distanceFromOrigin: 1090, arrivalTime: '13:05', departureTime: '13:10' },
                    { station: 'Balharshah (BPQ)', distanceFromOrigin: 1301, arrivalTime: '16:20', departureTime: '16:25' },
                    { station: 'Warangal (WL)', distanceFromOrigin: 1544, arrivalTime: '19:48', departureTime: '19:50' },
                    { station: 'Khammam (KMT)', distanceFromOrigin: 1651, arrivalTime: '20:59', departureTime: '21:00' },
                    { station: 'Vijayawada Jn (BZA)', distanceFromOrigin: 1751, arrivalTime: '23:00', departureTime: '23:10' },
                    { station: 'MGR Chennai Central (MAS)', distanceFromOrigin: 2181, arrivalTime: '06:35', departureTime: '' }
                ]
            }
        },
        { new: true }
    );

    console.log('Updated train:', updated);
    await mongoose.disconnect();
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
