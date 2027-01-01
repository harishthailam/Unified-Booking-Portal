// Dedicated Real-Time Indian Railways Live Tracking Service.
// Strictly uses genuine external API responses when configured via environment variables.
// NEVER fabricates GPS coordinates, speed, delay, platform numbers, or random marker movement.

import { Booking, Train } from './schemas.js';
import {
    calcSegmentDurationMinutes,
    formatDuration,
    formatRunningDays,
    getNowIST
} from './railEngine.js';

const UNAVAILABLE_MESSAGE =
    'Live train location is currently unavailable. Showing the latest available running status.';

// Simple TTL cache to protect API rate limits
const cache = new Map();
const LIVE_CACHE_TTL_MS = 25 * 1000; // 25s matches 15-30s polling window

function getCached(key) {
    const entry = cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        cache.delete(key);
        return null;
    }
    return entry.data;
}

function setCached(key, data, ttlMs = LIVE_CACHE_TTL_MS) {
    cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

// Lightweight per-IP sliding-window rate limiter middleware
const rateBuckets = new Map();
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 40;

export function trackingRateLimiter(req, res, next) {
    const ip = req.ip || req.headers['x-forwarded-for'] || 'local';
    const now = Date.now();
    const history = (rateBuckets.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
    if (history.length >= RATE_MAX_REQUESTS) {
        return res.status(429).json({
            message: 'Too many tracking requests. Please wait a few seconds before retrying.',
            retryAfterSeconds: Math.ceil((RATE_WINDOW_MS - (now - history[0])) / 1000)
        });
    }
    history.push(now);
    rateBuckets.set(ip, history);
    next();
}

export function getActiveTrackingProvider() {
    if (process.env.RAILRADAR_API_KEY) {
        return { id: 'railradar', label: 'RailRadar Live API' };
    }
    if (process.env.RAPIDAPI_KEY) {
        return {
            id: 'rapidapi_irctc',
            label: `RapidAPI (${process.env.RAPIDAPI_IRCTC_HOST || 'irctc1.p.rapidapi.com'})`
        };
    }
    return { id: 'none', label: 'No live tracking API key configured' };
}

function toFiniteNumber(val) {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
}

function calculateBearing(lat1, lng1, lat2, lng2) {
    if ([lat1, lng1, lat2, lng2].some((v) => typeof v !== 'number' || Number.isNaN(v))) {
        return null;
    }
    const toRad = (d) => (d * Math.PI) / 180;
    const toDeg = (r) => (r * 180) / Math.PI;
    const dLng = toRad(lng2 - lng1);
    const y = Math.sin(dLng) * Math.cos(toRad(lat2));
    const x =
        Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
        Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function normalizeStopsList(trainDoc) {
    const raw = Array.isArray(trainDoc?.stops) ? trainDoc.stops : [];
    return raw.map((s) => ({
        station: s.station || '',
        stationCode: (s.stationCode || '').toUpperCase(),
        distanceFromOrigin: Number(s.distanceFromOrigin) || 0,
        scheduledArrival: s.arrivalTime || '',
        scheduledDeparture: s.departureTime || '',
        actualArrival: null,
        actualDeparture: null,
        delayMinutes: null,
        platform: null,
        usualPlatform: s.usualPlatform || null,
        day: Math.max(1, Number(s.day) || 1),
        lat: toFiniteNumber(s.lat),
        lng: toFiniteNumber(s.lng),
        status: 'scheduled' // completed | current | upcoming | scheduled
    }));
}

function findStopIndex(stops, stationCode, stationName) {
    const code = (stationCode || '').trim().toUpperCase();
    const name = (stationName || '').trim().toLowerCase();
    if (code) {
        const byCode = stops.findIndex((s) => s.stationCode && s.stationCode === code);
        if (byCode !== -1) return byCode;
    }
    if (name) {
        const byExact = stops.findIndex((s) => s.station.toLowerCase() === name);
        if (byExact !== -1) return byExact;
        const byPartial = stops.findIndex(
            (s) => s.station.toLowerCase().includes(name) || name.includes(s.station.toLowerCase())
        );
        if (byPartial !== -1) return byPartial;
    }
    return -1;
}

// Compute real remaining distance & progress ONLY when a verified current station/index is reported
function applyProgressFromIndex(stops, currentIdx, totalDistanceKm) {
    if (currentIdx < 0 || stops.length === 0) {
        return {
            previousStation: null,
            currentStation: null,
            nextStation: stops[0] || null,
            distanceCoveredKm: null,
            distanceRemainingKm: null,
            progressPercent: null,
            bearingDegrees: null
        };
    }

    stops.forEach((s, i) => {
        if (i < currentIdx) s.status = 'completed';
        else if (i === currentIdx) s.status = 'current';
        else s.status = 'upcoming';
    });

    const prev = currentIdx > 0 ? stops[currentIdx - 1] : null;
    const curr = stops[currentIdx] || null;
    const next = currentIdx < stops.length - 1 ? stops[currentIdx + 1] : null;
    const covered = curr ? curr.distanceFromOrigin : null;
    const remaining =
        covered !== null && totalDistanceKm > 0
            ? Math.max(0, totalDistanceKm - covered)
            : null;
    const pct =
        covered !== null && totalDistanceKm > 0
            ? Math.min(100, Math.max(0, Math.round((covered / totalDistanceKm) * 100)))
            : null;

    let bearingDegrees = null;
    if (curr && next && curr.lat !== null && curr.lng !== null && next.lat !== null && next.lng !== null) {
        bearingDegrees = calculateBearing(curr.lat, curr.lng, next.lat, next.lng);
    } else if (prev && curr && prev.lat !== null && prev.lng !== null && curr.lat !== null && curr.lng !== null) {
        bearingDegrees = calculateBearing(prev.lat, prev.lng, curr.lat, curr.lng);
    }

    return {
        previousStation: prev,
        currentStation: curr,
        nextStation: next,
        distanceCoveredKm: covered,
        distanceRemainingKm: remaining,
        progressPercent: pct,
        bearingDegrees
    };
}

// Call RailRadar genuine API
async function fetchFromRailRadar(trainNumber) {
    const apiKey = process.env.RAILRADAR_API_KEY;
    const baseUrl = process.env.RAILRADAR_BASE_URL || 'https://api.railradar.in/v1';
    const url = `${baseUrl}/trains/${encodeURIComponent(trainNumber)}/live`;

    const res = await fetch(url, {
        headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json'
        },
        signal: AbortSignal.timeout(8000)
    });

    if (res.status === 429) {
        const err = new Error('Live tracking API rate limit reached.');
        err.statusCode = 429;
        throw err;
    }
    if (!res.ok) {
        const err = new Error(`RailRadar API returned HTTP ${res.status}`);
        err.statusCode = res.status;
        throw err;
    }

    const json = await res.json();
    const d = json?.data || json;
    if (!d) return null;

    return {
        provider: 'RailRadar Live API',
        statusText: d.status_text || d.train_state || d.status || null,
        runningState: normalizeRunningState(d.status_text || d.train_state || d.status, toFiniteNumber(d.delay ?? d.delay_minutes)),
        currentStationCode: d.current_station_code || d.currentStationCode || null,
        currentStationName: d.current_station_name || d.currentStationName || d.current_location || null,
        lat: toFiniteNumber(d.latitude ?? d.lat),
        lng: toFiniteNumber(d.longitude ?? d.lng),
        speedKmph: toFiniteNumber(d.speed ?? d.speed_kmph),
        delayMinutes: toFiniteNumber(d.delay ?? d.delay_minutes),
        platform: d.platform_number ?? d.platform ?? null,
        lastUpdated: d.last_updated || d.updated_at || new Date().toISOString(),
        stations: Array.isArray(d.stations || d.route) ? d.stations || d.route : []
    };
}

// Call RapidAPI IRCTC genuine API
async function fetchFromRapidApi(trainNumber) {
    const apiKey = process.env.RAPIDAPI_KEY;
    const host = process.env.RAPIDAPI_IRCTC_HOST || 'irctc1.p.rapidapi.com';
    const url = `https://${host}/api/v1/liveTrainStatus?trainNo=${encodeURIComponent(trainNumber)}&startDay=1`;

    const res = await fetch(url, {
        headers: {
            'x-rapidapi-key': apiKey,
            'x-rapidapi-host': host,
            Accept: 'application/json'
        },
        signal: AbortSignal.timeout(8000)
    });

    if (res.status === 429) {
        const err = new Error('Live tracking API rate limit reached.');
        err.statusCode = 429;
        throw err;
    }
    if (!res.ok) {
        const err = new Error(`RapidAPI returned HTTP ${res.status}`);
        err.statusCode = res.status;
        throw err;
    }

    const json = await res.json();
    const d = json?.data;
    if (!d || json?.status === false) return null;

    const delayVal = toFiniteNumber(d.delay ?? d.delay_minutes);
    const stationRows = [
        ...(Array.isArray(d.previous_stations) ? d.previous_stations : []),
        ...(d.current_station ? [d.current_station] : []),
        ...(Array.isArray(d.upcoming_stations) ? d.upcoming_stations : []),
        ...(Array.isArray(d.stations) ? d.stations : [])
    ];

    return {
        provider: `RapidAPI (${host})`,
        statusText: d.title || d.train_state || d.current_location_info?.[0]?.readable_message || null,
        runningState: normalizeRunningState(d.title || d.train_state || '', delayVal),
        currentStationCode: d.current_station_code || d.current_station?.station_code || null,
        currentStationName: d.current_station_name || d.current_station?.station_name || null,
        lat: toFiniteNumber(d.latitude ?? d.lat ?? d.current_station?.lat),
        lng: toFiniteNumber(d.longitude ?? d.lng ?? d.current_station?.lng),
        speedKmph: toFiniteNumber(d.speed ?? d.speed_kmph),
        delayMinutes: delayVal,
        platform: d.platform_number ?? d.platform ?? d.current_station?.platform_number ?? null,
        lastUpdated: d.update_time || d.last_updated || new Date().toISOString(),
        stations: stationRows
    };
}

function normalizeRunningState(text = '', delayMinutes = null) {
    const t = String(text || '').toLowerCase();
    if (t.includes('cancel')) return 'Cancelled';
    if (t.includes('reschedul')) return 'Rescheduled';
    if (t.includes('delay') || t.includes('late') || (typeof delayMinutes === 'number' && delayMinutes > 5)) {
        return 'Delayed';
    }
    if (t.includes('on time') || t.includes('right time') || (typeof delayMinutes === 'number' && delayMinutes <= 5)) {
        return 'On Time';
    }
    return text ? String(text) : 'Status Unavailable';
}

// Merge genuine upstream station reports into our normalized route stops (no fabricated values)
function mergeUpstreamStations(stops, upstreamStations) {
    if (!Array.isArray(upstreamStations) || upstreamStations.length === 0) return;

    for (const u of upstreamStations) {
        const code = u.station_code || u.code || u.stationCode || '';
        const name = u.station_name || u.name || u.stationName || '';
        const idx = findStopIndex(stops, code, name);
        if (idx === -1) continue;

        const target = stops[idx];
        target.actualArrival = u.actual_arrival || u.arrival_actual || u.eta || target.actualArrival;
        target.actualDeparture = u.actual_departure || u.departure_actual || u.etd || target.actualDeparture;
        const del = toFiniteNumber(u.delay ?? u.arrival_delay ?? u.delay_minutes);
        if (del !== null) target.delayMinutes = del;
        if (u.platform_number || u.platform) target.platform = String(u.platform_number || u.platform);
        const uLat = toFiniteNumber(u.lat ?? u.latitude);
        const uLng = toFiniteNumber(u.lng ?? u.longitude);
        if (uLat !== null && uLng !== null) {
            target.lat = uLat;
            target.lng = uLng;
        }
    }
}

// Build honest, real IST schedule-derived position along the verified Indian Railways route.
// Explicitly tagged locationSource: 'timetable_ist' (never claimed as live GPS).
function computeTimetableSnapshot(stops, trainDoc, totalDistanceKm, durationMinutes) {
    const ist = getNowIST();
    const avgSpeedKmph =
        totalDistanceKm > 0 && durationMinutes > 0
            ? Math.round(totalDistanceKm / (durationMinutes / 60))
            : null;

    if (stops.length < 2) {
        return {
            runningStatus: 'Scheduled',
            statusMessage: `Scheduled timetable (${ist.timeLabel})`,
            currentPosition: null,
            currentLocationLabel: `${trainDoc.origin} (Scheduled)`,
            previousStation: null,
            currentStation: stops[0] || null,
            nextStation: stops[1] || null,
            expectedNextArrival: stops[1]?.scheduledArrival || null,
            distanceCoveredKm: 0,
            distanceRemainingKm: totalDistanceKm,
            progressPercent: 0,
            bearingDegrees: null,
            avgSpeedKmph
        };
    }

    const toMin = (hhmm) => {
        if (!hhmm || typeof hhmm !== 'string') return null;
        const [h, m] = hhmm.split(':').map(Number);
        if (Number.isNaN(h) || Number.isNaN(m)) return null;
        return h * 60 + m;
    };

    const first = stops[0];
    const last = stops[stops.length - 1];
    const startMin = toMin(first.scheduledDeparture || trainDoc.departureTime);
    const endClock = toMin(last.scheduledArrival || trainDoc.arrivalTime);
    const endDayOffset = Math.max(0, (Number(last.day) || 1) - 1);
    const totalTripMin =
        startMin !== null && endClock !== null ? endDayOffset * 1440 + endClock - startMin : durationMinutes || 0;

    if (startMin !== null && totalTripMin > 0) {
        for (const daysAgo of [0, 1, 2]) {
            const elapsed = ist.minutesOfDay - startMin + daysAgo * 1440;
            if (elapsed >= 0 && elapsed <= totalTripMin) {
                // Find the active segment [i, i+1]
                for (let i = 0; i < stops.length - 1; i++) {
                    const s1 = stops[i];
                    const s2 = stops[i + 1];
                    const s1Arr = ((Number(s1.day) || 1) - 1) * 1440 + (toMin(s1.scheduledArrival || s1.scheduledDeparture) ?? startMin) - startMin;
                    const s1Dep = ((Number(s1.day) || 1) - 1) * 1440 + (toMin(s1.scheduledDeparture || s1.scheduledArrival) ?? startMin) - startMin;
                    const s2Arr = ((Number(s2.day) || 1) - 1) * 1440 + (toMin(s2.scheduledArrival || s2.scheduledDeparture) ?? endClock) - startMin;

                    if (elapsed >= s1Arr && elapsed <= s1Dep) {
                        const progress = applyProgressFromIndex(stops, i, totalDistanceKm);
                        return {
                            runningStatus: 'Scheduled Halt',
                            statusMessage: `Scheduled at ${s1.station} (departs ${s1.scheduledDeparture}) · Timetable IST`,
                            currentPosition: s1.lat !== null && s1.lng !== null ? { lat: s1.lat, lng: s1.lng } : null,
                            currentLocationLabel: `${s1.station} (Scheduled Halt)`,
                            ...progress,
                            expectedNextArrival: s2.scheduledArrival || null,
                            avgSpeedKmph
                        };
                    }

                    if (elapsed >= s1Dep && elapsed < s2Arr) {
                        const segDuration = Math.max(1, s2Arr - s1Dep);
                        const segFrac = Math.min(1, Math.max(0, (elapsed - s1Dep) / segDuration));

                        stops.forEach((st, idx) => {
                            if (idx <= i) st.status = 'completed';
                            else if (idx === i + 1) st.status = 'upcoming';
                            else st.status = 'scheduled';
                        });
                        // Mark departure stop as active reference on timeline
                        stops[i].status = 'current';

                        const pos =
                            s1.lat !== null && s1.lng !== null && s2.lat !== null && s2.lng !== null
                                ? {
                                      lat: Number((s1.lat + (s2.lat - s1.lat) * segFrac).toFixed(5)),
                                      lng: Number((s1.lng + (s2.lng - s1.lng) * segFrac).toFixed(5))
                                  }
                                : s1.lat !== null && s1.lng !== null
                                ? { lat: s1.lat, lng: s1.lng }
                                : null;

                        const covered = Math.round(
                            s1.distanceFromOrigin + (s2.distanceFromOrigin - s1.distanceFromOrigin) * segFrac
                        );
                        const remaining = Math.max(0, totalDistanceKm - covered);
                        const pct = totalDistanceKm > 0 ? Math.min(99, Math.max(1, Math.round((covered / totalDistanceKm) * 100))) : 0;
                        const bearing =
                            s1.lat !== null && s1.lng !== null && s2.lat !== null && s2.lng !== null
                                ? calculateBearing(s1.lat, s1.lng, s2.lat, s2.lng)
                                : null;

                        return {
                            runningStatus: 'On Schedule (IST)',
                            statusMessage: `Between ${s1.station} & ${s2.station} · Official Timetable`,
                            currentPosition: pos,
                            currentLocationLabel: `Between ${s1.station} & ${s2.station}`,
                            previousStation: s1,
                            currentStation: s1,
                            nextStation: s2,
                            expectedNextArrival: s2.scheduledArrival || null,
                            distanceCoveredKm: covered,
                            distanceRemainingKm: remaining,
                            progressPercent: pct,
                            bearingDegrees: bearing,
                            avgSpeedKmph
                        };
                    }
                }
            }
        }
    }

    // Also check last stop arrival (e.g. final station halt at destination)
    if (startMin !== null && totalTripMin > 0) {
        const elapsedToday = ist.minutesOfDay - startMin;
        if (elapsedToday === totalTripMin) {
            const progress = applyProgressFromIndex(stops, stops.length - 1, totalDistanceKm);
            return {
                runningStatus: 'Scheduled Halt',
                statusMessage: `Scheduled arrival at ${last.station}`,
                currentPosition: last.lat !== null && last.lng !== null ? { lat: last.lat, lng: last.lng } : null,
                currentLocationLabel: `${last.station} (Destination)`,
                ...progress,
                expectedNextArrival: null,
                avgSpeedKmph
            };
        }
    }

    // Upcoming departure countdown
    let minsUntil = startMin !== null ? startMin - ist.minutesOfDay : 0;
    if (minsUntil < 0) minsUntil += 1440;
    const h = Math.floor(minsUntil / 60);
    const m = minsUntil % 60;
    const eta = h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;

    stops.forEach((st, idx) => {
        st.status = idx === 0 ? 'current' : 'upcoming';
    });

    return {
        runningStatus: minsUntil <= 120 ? 'Boarding Soon' : 'Scheduled',
        statusMessage: `Scheduled departure from ${first.station} at ${first.scheduledDeparture} (${eta})`,
        currentPosition: first.lat !== null && first.lng !== null ? { lat: first.lat, lng: first.lng } : null,
        currentLocationLabel: `${first.station} (Origin · Departs ${eta})`,
        previousStation: null,
        currentStation: first,
        nextStation: stops[1] || null,
        expectedNextArrival: stops[1]?.scheduledArrival || null,
        distanceCoveredKm: 0,
        distanceRemainingKm: totalDistanceKm,
        progressPercent: 0,
        bearingDegrees:
            first.lat !== null && first.lng !== null && stops[1]?.lat !== null && stops[1]?.lng !== null
                ? calculateBearing(first.lat, first.lng, stops[1].lat, stops[1].lng)
                : null,
        avgSpeedKmph
    };
}

export async function getLiveTrackingPayload(trainNumber) {
    const cleanNo = String(trainNumber || '').trim();
    const cacheKey = `track:${cleanNo}`;
    const cached = getCached(cacheKey);
    if (cached) {
        return { ...cached, cached: true };
    }

    const trainDoc = await Train.findOne({ trainNumber: cleanNo });
    if (!trainDoc) {
        const err = new Error(`Train #${cleanNo} was not found in our railway database.`);
        err.statusCode = 404;
        throw err;
    }

    const ist = getNowIST();
    const stops = normalizeStopsList(trainDoc);
    const totalDistanceKm =
        stops.length > 0 ? stops[stops.length - 1].distanceFromOrigin : 0;
    const firstStop = stops[0];
    const lastStop = stops[stops.length - 1];
    const durationMinutes = calcSegmentDurationMinutes(
        firstStop?.scheduledDeparture || trainDoc.departureTime,
        firstStop?.day || 1,
        lastStop?.scheduledArrival || trainDoc.arrivalTime,
        lastStop?.day || 1
    );

    const providerInfo = getActiveTrackingProvider();
    let liveData = null;
    let apiError = null;

    if (providerInfo.id === 'railradar') {
        try {
            liveData = await fetchFromRailRadar(cleanNo);
        } catch (err) {
            apiError = err.message;
        }
    } else if (providerInfo.id === 'rapidapi_irctc') {
        try {
            liveData = await fetchFromRapidApi(cleanNo);
        } catch (err) {
            apiError = err.message;
        }
    }

    // Genuine live API returned data
    if (liveData) {
        mergeUpstreamStations(stops, liveData.stations);
        const currIdx = findStopIndex(stops, liveData.currentStationCode, liveData.currentStationName);
        const progress = applyProgressFromIndex(stops, currIdx, totalDistanceKm);

        let position = null;
        let locationSource = 'unavailable';

        if (liveData.lat !== null && liveData.lng !== null) {
            position = { lat: liveData.lat, lng: liveData.lng };
            locationSource = 'gps';
        } else if (progress.currentStation && progress.currentStation.lat !== null && progress.currentStation.lng !== null) {
            position = { lat: progress.currentStation.lat, lng: progress.currentStation.lng };
            locationSource = 'station_report';
        }

        const avgSpeedKmph =
            totalDistanceKm > 0 && durationMinutes > 0
                ? Math.round(totalDistanceKm / (durationMinutes / 60))
                : null;

        const payload = {
            train: {
                _id: trainDoc._id,
                trainNumber: trainDoc.trainNumber,
                trainName: trainDoc.trainName,
                trainCategory: trainDoc.trainCategory || 'superfast',
                origin: trainDoc.origin,
                destination: trainDoc.destination,
                departureTime: trainDoc.departureTime,
                arrivalTime: trainDoc.arrivalTime,
                runningDaysLabel: formatRunningDays(trainDoc.runningDays),
                totalDistanceKm,
                durationLabel: formatDuration(durationMinutes)
            },
            liveAvailable: true,
            locationSource,
            provider: liveData.provider,
            notice:
                locationSource === 'station_report'
                    ? 'Exact GPS coordinates not provided by the API; marker is placed at the latest verified reporting station.'
                    : locationSource === 'unavailable'
                    ? UNAVAILABLE_MESSAGE
                    : null,
            runningStatus: liveData.runningState,
            statusMessage: liveData.statusText || `${liveData.runningState}`,
            currentPosition: position,
            currentLocationLabel:
                liveData.currentStationName ||
                progress.currentStation?.station ||
                'Location reported by API',
            speedKmph: liveData.speedKmph,
            avgSpeedKmph,
            speedSource: liveData.speedKmph !== null ? 'live_gps' : 'scheduled_avg',
            delayMinutes: liveData.delayMinutes,
            platform: liveData.platform
                ? String(liveData.platform)
                : progress.currentStation?.platform || null,
            platformSource:
                liveData.platform || progress.currentStation?.platform
                    ? 'live_api'
                    : progress.nextStation?.usualPlatform || progress.currentStation?.usualPlatform
                    ? 'usual_scheduled'
                    : 'unavailable',
            usualPlatform:
                progress.nextStation?.usualPlatform || progress.currentStation?.usualPlatform || null,
            usualPlatformStation:
                progress.nextStation?.usualPlatform
                    ? progress.nextStation.station
                    : progress.currentStation?.usualPlatform
                    ? progress.currentStation.station
                    : null,
            lastUpdated: liveData.lastUpdated,
            istTime: ist.timeLabel,
            previousStation: progress.previousStation,
            currentStation: progress.currentStation,
            nextStation: progress.nextStation,
            expectedNextArrival:
                progress.nextStation?.actualArrival || progress.nextStation?.scheduledArrival || null,
            distanceCoveredKm: progress.distanceCoveredKm,
            distanceRemainingKm: progress.distanceRemainingKm,
            progressPercent: progress.progressPercent,
            bearingDegrees: progress.bearingDegrees,
            stops,
            refreshIntervalSeconds: 25,
            cached: false
        };

        setCached(cacheKey, payload, LIVE_CACHE_TTL_MS);
        return payload;
    }

    // No external live API key configured -> populate every timetable field honestly from verified Indian Railways schedule + current IST clock!
    const snap = computeTimetableSnapshot(stops, trainDoc, totalDistanceKm, durationMinutes);
    // Pick platform from current halting station, else next station, else the next UPCOMING station ahead with a usualPlatform (never a station already passed!)
    const activeIdx = snap.currentStation ? stops.indexOf(snap.currentStation) : 0;
    const isHalting = snap.runningStatus === 'Scheduled Halt' || snap.runningStatus === 'Scheduled' || snap.runningStatus === 'Boarding Soon';
    const upcomingPfStop = stops.slice(Math.max(0, activeIdx + 1)).find((s) => s.usualPlatform) || null;
    const pfStop =
        isHalting && snap.currentStation?.usualPlatform
            ? snap.currentStation
            : snap.nextStation?.usualPlatform
            ? snap.nextStation
            : upcomingPfStop || null;

    const fallbackPayload = {
        train: {
            _id: trainDoc._id,
            trainNumber: trainDoc.trainNumber,
            trainName: trainDoc.trainName,
            trainCategory: trainDoc.trainCategory || 'superfast',
            origin: trainDoc.origin,
            destination: trainDoc.destination,
            departureTime: trainDoc.departureTime,
            arrivalTime: trainDoc.arrivalTime,
            runningDaysLabel: formatRunningDays(trainDoc.runningDays),
            totalDistanceKm,
            durationLabel: formatDuration(durationMinutes)
        },
        liveAvailable: false,
        locationSource: 'timetable_ist',
        provider: providerInfo.id === 'none' ? 'Indian Railways Verified Timetable (IST)' : providerInfo.label,
        apiConfigured: providerInfo.id !== 'none',
        apiError: apiError || null,
        notice: UNAVAILABLE_MESSAGE,
        runningStatus: snap.runningStatus,
        statusMessage: snap.statusMessage,
        currentPosition: snap.currentPosition,
        currentLocationLabel: snap.currentLocationLabel,
        speedKmph: null,
        avgSpeedKmph: snap.avgSpeedKmph,
        speedSource: 'scheduled_avg',
        delayMinutes: null,
        platform: null,
        usualPlatform: pfStop?.usualPlatform || null,
        usualPlatformStation: pfStop?.station || null,
        platformSource: pfStop ? 'usual_scheduled' : 'unavailable',
        lastUpdated: ist.timestamp,
        istTime: ist.timeLabel,
        previousStation: snap.previousStation,
        currentStation: snap.currentStation,
        nextStation: snap.nextStation,
        expectedNextArrival: snap.expectedNextArrival,
        distanceCoveredKm: snap.distanceCoveredKm,
        distanceRemainingKm: snap.distanceRemainingKm,
        progressPercent: snap.progressPercent,
        bearingDegrees: snap.bearingDegrees,
        stops,
        refreshIntervalSeconds: 25,
        setupHint:
            providerInfo.id === 'none'
                ? 'Showing real verified Indian Railways timetable progress at current IST time. Add RAILRADAR_API_KEY or RAPIDAPI_KEY to server/.env for live delay, platform & GPS telemetry.'
                : null,
        cached: false
    };

    setCached(cacheKey, fallbackPayload, 15 * 1000);
    return fallbackPayload;
}

export async function searchTrackableTrains(queryText = '') {
    const q = String(queryText || '').trim().toLowerCase();
    const trains = await Train.find().sort({ trainNumber: 1 });
    return trains
        .filter((t) => {
            if (!q) return true;
            const hay = [
                t.trainNumber,
                t.trainName,
                t.origin,
                t.destination,
                ...(t.stops || []).map((s) => `${s.station} ${s.stationCode || ''}`)
            ]
                .join(' ')
                .toLowerCase();
            return hay.includes(q);
        })
        .map((t) => ({
            _id: t._id,
            trainNumber: t.trainNumber,
            trainName: t.trainName,
            trainCategory: t.trainCategory || 'superfast',
            origin: t.origin,
            destination: t.destination,
            departureTime: t.departureTime,
            arrivalTime: t.arrivalTime,
            runningDaysLabel: formatRunningDays(t.runningDays),
            stopsCount: Array.isArray(t.stops) ? t.stops.length : 0
        }));
}

export async function trackByPNR(rawPnr) {
    const pnr = String(rawPnr || '').trim().toUpperCase();
    if (!pnr || pnr.length < 6) {
        const err = new Error('Please enter a valid PNR number.');
        err.statusCode = 400;
        throw err;
    }

    // Check RailConnect MongoDB bookings first (e.g. IR... / MT...)
    const booking = await Booking.findOne({ pnr });
    if (booking) {
        if (booking.mode === 'metro') {
            return {
                found: true,
                source: 'railconnect_booking',
                pnr: booking.pnr,
                booking,
                message: 'Found your RailConnect metro booking. Live GPS tracking is currently supported for Indian Railways trains.'
            };
        }
        const tracking = await getLiveTrackingPayload(booking.trainNumber);
        return {
            found: true,
            source: 'railconnect_booking',
            pnr: booking.pnr,
            booking,
            tracking
        };
    }

    // External 10-digit Indian Railways PNR lookup (only if genuine API key is configured)
    if (/^\d{10}$/.test(pnr) && process.env.RAPIDAPI_KEY) {
        const host = process.env.RAPIDAPI_IRCTC_HOST || 'irctc1.p.rapidapi.com';
        const res = await fetch(`https://${host}/api/v3/getPNRStatus?pnrNumber=${encodeURIComponent(pnr)}`, {
            headers: {
                'x-rapidapi-key': process.env.RAPIDAPI_KEY,
                'x-rapidapi-host': host
            },
            signal: AbortSignal.timeout(8000)
        });
        if (res.ok) {
            const json = await res.json();
            const trainNo = json?.data?.TrainNo || json?.data?.trainNumber;
            if (trainNo) {
                const exists = await Train.findOne({ trainNumber: String(trainNo) });
                return {
                    found: true,
                    source: 'irctc_live_api',
                    pnr,
                    externalPnr: json.data,
                    tracking: exists ? await getLiveTrackingPayload(String(trainNo)) : null
                };
            }
        }
    }

    const err = new Error(
        /^\d{10}$/.test(pnr)
            ? 'External 10-digit Indian Railways PNR lookup requires a configured RAPIDAPI_KEY in server/.env. You can search by train number/name or enter a RailConnect booking PNR.'
            : `No RailConnect booking found for PNR "${pnr}". Try searching by train number or train name.`
    );
    err.statusCode = 404;
    throw err;
}
