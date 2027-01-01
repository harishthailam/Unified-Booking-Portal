// Indian Railways fare calculation, exact multi-day duration & live IST running-status engine.
// Optionally proxies real-time PNR / train status from RapidAPI IRCTC if RAPIDAPI_KEY is set.

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const TRAIN_CLASSES_CONFIG = {
    s2: { label: 'Second Sitting (2S)', short: '2S', minKm: 50, reservation: 15, sf: 15, gstRate: 0, baseRate: 0.42 },
    sleeper: { label: 'Sleeper (SL)', short: 'SL', minKm: 200, reservation: 20, sf: 30, gstRate: 0, baseRate: 0.62 },
    '3ac': { label: 'AC 3 Tier (3A)', short: '3A', minKm: 300, reservation: 40, sf: 45, gstRate: 0.05, baseRate: 1.48 },
    '2ac': { label: 'AC 2 Tier (2A)', short: '2A', minKm: 300, reservation: 50, sf: 45, gstRate: 0.05, baseRate: 2.12 },
    '1ac': { label: 'AC First Class (1A)', short: '1A', minKm: 300, reservation: 60, sf: 75, gstRate: 0.05, baseRate: 3.55 }
};

export const METRO_CLASSES_CONFIG = {
    standard: { label: 'Standard Token', short: 'STD', multiplier: 1 },
    ac_express: { label: 'AC Comfort', short: 'AC', multiplier: 1.5 },
    first_class: { label: 'First Class', short: 'FC', multiplier: 2 },
    s2: { label: 'Standard Token', short: 'STD', multiplier: 1 }
};

const CATEGORY_MULTIPLIER = {
    express: 1.0,
    superfast: 1.0,
    rajdhani: 1.32,
    vande_bharat: 1.58,
    shatabdi: 1.42
};

// Telescopic distance factor: longer Indian Railways journeys have slightly lower per-km rate
function telescopicDistanceFactor(km) {
    if (km <= 300) return 1.08;
    if (km <= 750) return 0.96;
    if (km <= 1400) return 0.87;
    return 0.79;
}

// Round up to nearest multiple of ₹5 per IRCA rules
export function roundToNearest5(value) {
    return Math.ceil(value / 5) * 5;
}

// Current IST clock breakdown (Asia/Kolkata = UTC + 5:30)
export function getNowIST() {
    const now = new Date();
    const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
    const istDate = new Date(istMs);
    const hours = istDate.getUTCHours();
    const minutes = istDate.getUTCMinutes();
    const dayOfWeek = istDate.getUTCDay();
    const isoDate = istDate.toISOString().slice(0, 10);
    return {
        isoDate,
        hours,
        minutes,
        dayOfWeek,
        dayName: WEEKDAY_NAMES[dayOfWeek],
        minutesOfDay: hours * 60 + minutes,
        timeLabel: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} IST`,
        timestamp: now.toISOString()
    };
}

export function timeToMinutes(hhmm) {
    if (!hhmm || typeof hhmm !== 'string') return null;
    const parts = hhmm.trim().split(':');
    if (parts.length < 2) return null;
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
}

// Exact multi-day duration in minutes using stop day numbers (Day 1, Day 2, Day 3...)
export function calcSegmentDurationMinutes(depTime, depDay = 1, arrTime, arrDay = 1) {
    const depMin = timeToMinutes(depTime);
    const arrMin = timeToMinutes(arrTime);
    if (depMin === null || arrMin === null) return null;

    const dDay = Math.max(1, Number(depDay) || 1);
    const aDay = Math.max(dDay, Number(arrDay) || dDay);

    let total = (aDay - dDay) * 1440 + (arrMin - depMin);
    if (total <= 0) total += 1440;
    return total;
}

export function formatDuration(minutes) {
    if (!minutes || minutes <= 0) return '—';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return `${m}m`;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function formatRunningDays(runningDays) {
    if (!Array.isArray(runningDays) || runningDays.length === 0 || runningDays.length === 7) {
        return 'Daily';
    }
    const missing = WEEKDAY_NAMES.filter((d) => !runningDays.includes(d));
    if (missing.length === 1) {
        return `Daily except ${missing[0]}`;
    }
    return runningDays.join(', ');
}

export function runsOnDate(runningDays, isoDateStr) {
    if (!Array.isArray(runningDays) || runningDays.length === 0 || runningDays.length === 7) {
        return true;
    }
    if (!isoDateStr) return true;
    const parsed = new Date(`${isoDateStr.slice(0, 10)}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) return true;
    const dayName = WEEKDAY_NAMES[parsed.getUTCDay()];
    return runningDays.includes(dayName);
}

// Compute IRCTC-style itemized fare breakdown with live MongoDB occupancy flexi-surge
export function calculateTrainFare({
    distanceKm,
    coachClass = 'sleeper',
    trainCategory = 'superfast',
    bookedRatio = 0,
    fallbackBasePrice = 500
}) {
    const cls = TRAIN_CLASSES_CONFIG[coachClass] || TRAIN_CLASSES_CONFIG.sleeper;
    const catKey = (trainCategory || 'superfast').toLowerCase();
    const catMult = CATEGORY_MULTIPLIER[catKey] || 1.0;

    // Chargeable distance respects IRCA minimum slabs (SL 200 km, AC 300 km, 2S 50 km)
    const rawKm = Number(distanceKm) > 0 ? Number(distanceKm) : 0;
    const chargeableKm = rawKm > 0 ? Math.max(cls.minKm, rawKm) : cls.minKm;

    let baseFare;
    if (rawKm > 0) {
        const effRate = cls.baseRate * telescopicDistanceFactor(chargeableKm) * catMult;
        baseFare = Math.round(chargeableKm * effRate);
    } else {
        // Fallback when an admin-created route has no km distances configured
        const fallbackMult = { s2: 1, sleeper: 1.6, '3ac': 3.2, '2ac': 4.5, '1ac': 7 }[coachClass] || 1.6;
        baseFare = Math.round((Number(fallbackBasePrice) || 500) * fallbackMult);
    }

    const reservationCharge = cls.reservation;
    const isSuperfast = ['superfast', 'rajdhani', 'vande_bharat', 'shatabdi'].includes(catKey);
    const superfastCharge = isSuperfast ? cls.sf : 0;

    // Real-time occupancy flexi-fare surge (computed from live confirmed bookings in MongoDB)
    let surgePercent = 0;
    if (bookedRatio >= 0.85) surgePercent = 30;
    else if (bookedRatio >= 0.65) surgePercent = 20;
    else if (bookedRatio >= 0.45) surgePercent = 10;

    const dynamicSurge = Math.round((baseFare * surgePercent) / 100);
    const subtotal = baseFare + reservationCharge + superfastCharge + dynamicSurge;
    const gst = Math.round(subtotal * cls.gstRate);
    const total = roundToNearest5(subtotal + gst);

    return {
        coachClass,
        label: cls.label,
        distanceKm: rawKm,
        chargeableKm,
        baseFare,
        reservationCharge,
        superfastCharge,
        surgePercent,
        dynamicSurge,
        gstRatePercent: Math.round(cls.gstRate * 100),
        gst,
        total
    };
}

// Compute live Metro fare breakdown (KM-slab pricing like Hyderabad/Bengaluru/Chennai Metro)
export function calculateMetroFare({ distanceKm, coachClass = 'standard', fallbackBasePrice = 20 }) {
    const cls = METRO_CLASSES_CONFIG[coachClass] || METRO_CLASSES_CONFIG.standard;
    const km = Number(distanceKm) > 0 ? Number(distanceKm) : 0;

    let baseFare;
    if (km <= 0) baseFare = Number(fallbackBasePrice) || 20;
    else if (km <= 2) baseFare = 10;
    else if (km <= 5) baseFare = 20;
    else if (km <= 10) baseFare = 30;
    else if (km <= 16) baseFare = 40;
    else if (km <= 24) baseFare = 50;
    else baseFare = 60;

    const total = Math.round(baseFare * cls.multiplier);
    return {
        coachClass,
        label: cls.label,
        distanceKm: km,
        chargeableKm: km,
        baseFare,
        reservationCharge: 0,
        superfastCharge: 0,
        surgePercent: 0,
        dynamicSurge: 0,
        gstRatePercent: 0,
        gst: 0,
        total
    };
}

// Compute live running status for a train at the current IST clock moment
export function computeLiveRunningStatus(service, stops, mode = 'train') {
    const ist = getNowIST();
    if (!Array.isArray(stops) || stops.length < 2) {
        return {
            state: 'scheduled',
            badge: 'Scheduled',
            message: `Departs ${service.departureTime} (${ist.timeLabel})`,
            istTime: ist.timeLabel,
            source: 'timetable_ist'
        };
    }

    const first = stops[0];
    const last = stops[stops.length - 1];
    const startMin = timeToMinutes(first.departureTime || service.departureTime);
    const endDayOffset = Math.max(0, (Number(last.day) || 1) - 1);
    const endMinClock = timeToMinutes(last.arrivalTime || service.arrivalTime);
    if (startMin === null || endMinClock === null) {
        return {
            state: 'scheduled',
            badge: 'Scheduled',
            message: `Runs ${formatRunningDays(service.runningDays)}`,
            istTime: ist.timeLabel,
            source: 'timetable_ist'
        };
    }

    const totalTripMin = endDayOffset * 1440 + endMinClock - startMin;
    // Check elapsed minutes since today's or yesterday's departure
    const candidateOffsets = mode === 'metro' ? [0] : [0, 1, 2];

    for (const daysAgo of candidateOffsets) {
        const elapsed = ist.minutesOfDay - startMin + daysAgo * 1440;
        if (elapsed >= 0 && elapsed <= totalTripMin) {
            // Find current stop/segment
            let currentStop = first;
            let nextStop = last;
            for (let i = 0; i < stops.length - 1; i++) {
                const s1 = stops[i];
                const s2 = stops[i + 1];
                const s1Dep = ((Number(s1.day) || 1) - 1) * 1440 + (timeToMinutes(s1.departureTime || s1.arrivalTime) ?? startMin) - startMin;
                const s1Arr = ((Number(s1.day) || 1) - 1) * 1440 + (timeToMinutes(s1.arrivalTime || s1.departureTime) ?? startMin) - startMin;
                const s2Arr = ((Number(s2.day) || 1) - 1) * 1440 + (timeToMinutes(s2.arrivalTime || s2.departureTime) ?? endMinClock) - startMin;

                if (elapsed >= s1Arr && elapsed <= s1Dep) {
                    return {
                        state: 'halting',
                        badge: 'At Station',
                        currentStation: s1.station,
                        message: `At ${s1.station} (departs ${s1.departureTime})`,
                        progressPct: Math.min(99, Math.round((elapsed / Math.max(1, totalTripMin)) * 100)),
                        istTime: ist.timeLabel,
                        source: 'timetable_ist'
                    };
                }
                if (elapsed >= s1Dep && elapsed <= s2Arr) {
                    currentStop = s1;
                    nextStop = s2;
                    break;
                }
            }

            const progressPct = Math.min(99, Math.max(2, Math.round((elapsed / Math.max(1, totalTripMin)) * 100)));
            return {
                state: 'running',
                badge: 'Live · Running',
                currentStation: currentStop.station,
                nextStation: nextStop.station,
                message: `Between ${currentStop.station} & ${nextStop.station}`,
                progressPct,
                istTime: ist.timeLabel,
                source: 'timetable_ist'
            };
        }
    }

    // Not currently active -> calculate countdown to next departure
    let minsUntil = startMin - ist.minutesOfDay;
    if (minsUntil < 0) minsUntil += 1440;
    const h = Math.floor(minsUntil / 60);
    const m = minsUntil % 60;
    const etaLabel = h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;

    return {
        state: 'upcoming',
        badge: minsUntil <= 120 ? 'Boarding Soon' : 'On Time',
        message: `Next departure ${first.departureTime || service.departureTime} (${etaLabel})`,
        progressPct: 0,
        istTime: ist.timeLabel,
        source: 'timetable_ist'
    };
}

// Optional live external IRCTC API lookup (when RAPIDAPI_KEY is configured in server/.env)
export async function fetchExternalLiveStatus(trainNumber) {
    const apiKey = process.env.RAPIDAPI_KEY;
    const apiHost = process.env.RAPIDAPI_IRCTC_HOST || 'irctc1.p.rapidapi.com';
    if (!apiKey || !trainNumber) return null;

    try {
        const url = `https://${apiHost}/api/v1/liveTrainStatus?trainNo=${encodeURIComponent(trainNumber)}&startDay=1`;
        const response = await fetch(url, {
            headers: {
                'x-rapidapi-key': apiKey,
                'x-rapidapi-host': apiHost
            },
            signal: AbortSignal.timeout(6000)
        });
        if (!response.ok) return null;
        const json = await response.json();
        if (json?.status && json?.data) {
            return {
                source: 'irctc_live_api',
                badge: json.data.train_state || 'Live IRCTC',
                message: json.data.current_station_name
                    ? `Currently at ${json.data.current_station_name}`
                    : json.data.title || 'Live tracking active',
                delayMinutes: Number(json.data.delay) || 0,
                raw: json.data
            };
        }
        return null;
    } catch {
        return null;
    }
}
