import 'dotenv/config';
import mongoose from 'mongoose';
import { Train, Metro } from './schemas.js';

// Fetches REAL geographic coordinates (lat/lng) for railway & metro stations from OpenStreetMap Nominatim.
// Respects Nominatim usage policy: custom User-Agent + 1.1s delay between unique lookups.

const geoCache = new Map();

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanQueryName(rawStation, isMetro) {
    // Strip "(NDLS)" code suffix for cleaner Nominatim railway station search
    const withoutCode = String(rawStation || '')
        .replace(/\s*\([^)]*\)\s*/g, ' ')
        .replace(/\bJn\b/gi, 'Junction')
        .replace(/\s+/g, ' ')
        .trim();
    return isMetro
        ? `${withoutCode} metro station India`
        : `${withoutCode} railway station India`;
}

async function fetchNominatim(query) {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
        headers: {
            'User-Agent': 'RailConnect-UnifiedBookingPortal/1.0 (student-project)'
        },
        signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;
    const lat = Number(data[0].lat);
    const lng = Number(data[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)), display: data[0].display_name };
}

async function geocodeStation(rawStation, isMetro) {
    const key = `${isMetro ? 'M' : 'T'}:${rawStation.trim().toLowerCase()}`;
    if (geoCache.has(key)) return geoCache.get(key);

    let coords = await fetchNominatim(cleanQueryName(rawStation, isMetro));
    await sleep(1100);

    // Fallback query without "railway station" if specific station wording didn't hit
    if (!coords) {
        const plain = String(rawStation || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\bJn\b/gi, '').trim();
        coords = await fetchNominatim(`${plain} India`);
        await sleep(1100);
    }

    geoCache.set(key, coords);
    return coords;
}

async function run() {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB. Geocoding real railway station coordinates via OpenStreetMap...');

    const trains = await Train.find();
    for (const train of trains) {
        let updated = false;
        for (const stop of train.stops || []) {
            if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
                continue;
            }
            const coords = await geocodeStation(stop.station, false);
            if (coords) {
                stop.lat = coords.lat;
                stop.lng = coords.lng;
                updated = true;
                console.log(`  [Train ${train.trainNumber}] ${stop.station} -> ${coords.lat}, ${coords.lng}`);
            } else {
                console.warn(`  [MISS] ${stop.station}`);
            }
        }
        if (updated) {
            train.markModified('stops');
            await train.save();
        }
    }

    const metros = await Metro.find();
    for (const metro of metros) {
        let updated = false;
        for (const stop of metro.stops || []) {
            if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
                continue;
            }
            const coords = await geocodeStation(stop.station, true);
            if (coords) {
                stop.lat = coords.lat;
                stop.lng = coords.lng;
                updated = true;
                console.log(`  [Metro ${metro.metroNumber}] ${stop.station} -> ${coords.lat}, ${coords.lng}`);
            } else {
                console.warn(`  [MISS] ${stop.station}`);
            }
        }
        if (updated) {
            metro.markModified('stops');
            await metro.save();
        }
    }

    console.log('Finished geocoding real station coordinates!');
    await mongoose.disconnect();
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
