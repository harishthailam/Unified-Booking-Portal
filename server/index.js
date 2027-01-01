import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { User, Train, Booking, Metro } from './schemas.js';
import {
    TRAIN_CLASSES_CONFIG,
    METRO_CLASSES_CONFIG,
    calcSegmentDurationMinutes,
    calculateMetroFare,
    calculateTrainFare,
    computeLiveRunningStatus,
    fetchExternalLiveStatus,
    formatDuration,
    formatRunningDays,
    getNowIST,
    runsOnDate
} from './railEngine.js';

import {
    getActiveTrackingProvider,
    getLiveTrackingPayload,
    searchTrackableTrains,
    trackByPNR,
    trackingRateLimiter
} from './trackingService.js';

const app = express();

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
app.use(cors());

const PORT = process.env.PORT || 6001;

const TRAIN_COACH_CODES = {
    s2: 'D',
    sleeper: 'S',
    '3ac': 'B',
    '2ac': 'A',
    '1ac': 'H'
};

const METRO_COACH_CODES = {
    standard: 'M',
    ac_express: 'AC',
    first_class: 'FC',
    s2: 'M'
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+]?[\d\s-]{7,15}$/;
const ALLOWED_PAYMENT_METHODS = ['upi', 'card', 'netbanking', 'wallet'];

function isValidObjectId(id) {
    return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}

function sanitizeUser(user) {
    if (!user) return null;
    const obj = typeof user.toObject === 'function' ? user.toObject() : user;
    const { password, __v, ...safe } = obj;
    return safe;
}

function generatePNR(mode) {
    const prefix = mode === 'metro' ? 'MT' : 'IR';
    const random = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `${prefix}${random}`;
}

function generatePaymentId() {
    const random = crypto.randomBytes(5).toString('hex').toUpperCase();
    return `PAY_${Date.now().toString(36).toUpperCase()}_${random}`;
}

function generateOrderId() {
    const random = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `ORD_${random}`;
}

function sanitizePaymentDetail(method, rawDetail) {
    if (typeof rawDetail !== 'string') return '';
    // Keep a short safe display hint only — never persist raw 12-19 digit card numbers or CVVs
    const cleaned = rawDetail.replace(/\s+/g, ' ').trim().slice(0, 48);
    if (/\d{12,19}/.test(cleaned.replace(/[\s-]/g, ''))) {
        const last4 = cleaned.replace(/\D/g, '').slice(-4);
        return last4 ? `Card •••• ${last4}` : 'Card';
    }
    return cleaned || method.toUpperCase();
}

// Normalize dynamic stops sent from Admin UI or API (preserving real coordinates, day offsets & usual platforms!)
function parseStops(stops) {
    if (!Array.isArray(stops)) return [];
    return stops
        .filter((s) => s && typeof s.station === 'string' && s.station.trim() !== '')
        .map((s) => ({
            station: s.station.trim(),
            stationCode: typeof s.stationCode === 'string' ? s.stationCode.trim().toUpperCase() : '',
            distanceFromOrigin: Math.max(0, Number(s.distanceFromOrigin) || 0),
            arrivalTime: typeof s.arrivalTime === 'string' ? s.arrivalTime.trim() : '',
            departureTime: typeof s.departureTime === 'string' ? s.departureTime.trim() : '',
            day: Math.max(1, Number(s.day) || 1),
            usualPlatform: typeof s.usualPlatform === 'string' ? s.usualPlatform.trim() : '',
            lat: typeof s.lat === 'number' && Number.isFinite(s.lat) ? s.lat : null,
            lng: typeof s.lng === 'number' && Number.isFinite(s.lng) ? s.lng : null
        }))
        .sort((a, b) => a.distanceFromOrigin - b.distanceFromOrigin);
}

// Ordered stops list falling back to [origin, destination]
function getNormalizedStops(item) {
    if (Array.isArray(item.stops) && item.stops.length > 0) {
        return item.stops
            .map((s) =>
                typeof s === 'string'
                    ? { station: s.trim(), stationCode: '', distanceFromOrigin: 0, arrivalTime: '', departureTime: '', day: 1 }
                    : {
                          station: (s?.station || '').trim(),
                          stationCode: (s?.stationCode || '').trim(),
                          distanceFromOrigin: Number(s?.distanceFromOrigin) || 0,
                          arrivalTime: s?.arrivalTime || '',
                          departureTime: s?.departureTime || '',
                          day: Math.max(1, Number(s?.day) || 1)
                      }
            )
            .filter((s) => s.station);
    }
    return [
        { station: item.origin, stationCode: '', distanceFromOrigin: 0, arrivalTime: '', departureTime: item.departureTime, day: 1 },
        { station: item.destination, stationCode: '', distanceFromOrigin: 0, arrivalTime: item.arrivalTime, departureTime: '', day: 1 }
    ];
}

// Segment details (distance, day-aware times, duration, stops) if `from` appears strictly before `to`
function getSegmentInfo(item, from, to) {
    const rawStops = getNormalizedStops(item);
    const fromLower = (from || '').trim().toLowerCase();
    const toLower = (to || '').trim().toLowerCase();

    const fromIdx = rawStops.findIndex(
        (s) =>
            s.station.toLowerCase() === fromLower ||
            (s.stationCode && s.stationCode.toLowerCase() === fromLower)
    );
    const toIdx = rawStops.findIndex(
        (s) =>
            s.station.toLowerCase() === toLower ||
            (s.stationCode && s.stationCode.toLowerCase() === toLower)
    );

    if (fromIdx === -1 || toIdx === -1 || fromIdx >= toIdx) {
        return null;
    }

    const fromStop = rawStops[fromIdx];
    const toStop = rawStops[toIdx];
    const distanceKm = Math.max(
        0,
        (Number(toStop.distanceFromOrigin) || 0) - (Number(fromStop.distanceFromOrigin) || 0)
    );
    const depTime = fromStop.departureTime || item.departureTime;
    const arrTime = toStop.arrivalTime || item.arrivalTime;
    const depDay = Number(fromStop.day) || 1;
    const arrDay = Number(toStop.day) || depDay;
    const durationMinutes = calcSegmentDurationMinutes(depTime, depDay, arrTime, arrDay);

    return {
        fromStation: fromStop.station,
        toStation: toStop.station,
        departureTime: depTime,
        arrivalTime: arrTime,
        depDay,
        arrDay,
        durationMinutes,
        durationLabel: formatDuration(durationMinutes),
        distanceKm,
        segmentStops: rawStops.slice(fromIdx, toIdx + 1)
    };
}

// Parse YYYY-MM-DD safely to UTC day range
function parseDateRange(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) {
        const parsed = new Date(dateStr);
        if (Number.isNaN(parsed.getTime())) return null;
        const start = new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
        const end = new Date(start.getTime() + 86400000);
        return { start, end, iso: start.toISOString().slice(0, 10) };
    }
    const start = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime())) return null;
    const end = new Date(start.getTime() + 86400000);
    return { start, end, iso: `${match[1]}-${match[2]}-${match[3]}` };
}

function getTodayUTC() {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function extractSeatNumbers(seatString) {
    if (!seatString || typeof seatString !== 'string') return [];
    const parts = seatString.split('-');
    const numbersPart = parts.length > 1 ? parts.slice(1).join('-') : seatString;
    return numbersPart
        .split(',')
        .map((n) => parseInt(n.trim(), 10))
        .filter((n) => !Number.isNaN(n) && n > 0);
}

// Real booked seat counts (confirmed bookings only!)
async function getOccupancy(serviceId, dateRange, coachClass = null) {
    const query = {
        train: serviceId,
        bookingStatus: 'confirmed'
    };
    if (dateRange) {
        query.journeyDate = { $gte: dateRange.start, $lt: dateRange.end };
    }
    if (coachClass) {
        query.coachClass = coachClass;
    }

    const bookings = await Booking.find(query).select('passengers seats');
    const occupiedNumbers = new Set();
    let bookedSeats = 0;

    for (const b of bookings) {
        const count = Array.isArray(b.passengers) ? b.passengers.length : 0;
        bookedSeats += count;
        for (const num of extractSeatNumbers(b.seats)) {
            occupiedNumbers.add(num);
        }
    }

    return { bookedSeats, occupiedNumbers };
}

function allocateSeats(occupiedNumbers, totalSeats, count, coachClass, mode) {
    const assigned = [];
    for (let seat = 1; seat <= totalSeats && assigned.length < count; seat++) {
        if (!occupiedNumbers.has(seat)) {
            assigned.push(seat);
        }
    }
    if (assigned.length < count) {
        return null;
    }

    const codes = mode === 'metro' ? METRO_COACH_CODES : TRAIN_COACH_CODES;
    const prefix = codes[coachClass] || (mode === 'metro' ? 'M' : 'S');
    const coachNo = mode === 'metro' ? '' : Math.floor((assigned[0] - 1) / 72) + 1;
    return `${prefix}${coachNo} - ${assigned.join(', ')}`;
}

// Build complete classFares map using live occupancy & IRCTC telescopic slab pricing
function computeAllClassFares({ mode, distanceKm, trainCategory, bookedRatio, fallbackBasePrice }) {
    const fares = {};
    if (mode === 'metro') {
        for (const key of ['standard', 'ac_express', 'first_class']) {
            fares[key] = calculateMetroFare({ distanceKm, coachClass: key, fallbackBasePrice });
        }
    } else {
        for (const key of Object.keys(TRAIN_CLASSES_CONFIG)) {
            fares[key] = calculateTrainFare({
                distanceKm,
                coachClass: key,
                trainCategory,
                bookedRatio,
                fallbackBasePrice
            });
        }
    }
    return fares;
}

// Return allowed classes for a train category (Rajdhani/Vande Bharat are AC-only like real Indian Railways!)
function getAvailableClasses(mode, trainCategory) {
    if (mode === 'metro') {
        return ['standard', 'ac_express', 'first_class'];
    }
    const cat = (trainCategory || 'superfast').toLowerCase();
    if (cat === 'rajdhani') return ['3ac', '2ac', '1ac'];
    if (cat === 'vande_bharat' || cat === 'shatabdi') return ['3ac', '2ac', '1ac'];
    return ['s2', 'sleeper', '3ac', '2ac', '1ac'];
}

// Enrich a train/metro document with exact multi-day duration, live IST status, real occupancy & IRCTC pricing
async function formatRouteResponse(doc, { mode, from, to, dateRange }) {
    const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    const totalSeats = Number(obj.totalSeats) || 0;
    const normalizedStops = getNormalizedStops(obj);
    const totalDistanceKm =
        normalizedStops.length > 0
            ? Number(normalizedStops[normalizedStops.length - 1].distanceFromOrigin) || 0
            : 0;

    const firstStop = normalizedStops[0] || { day: 1, departureTime: obj.departureTime };
    const lastStop = normalizedStops[normalizedStops.length - 1] || { day: 1, arrivalTime: obj.arrivalTime };

    let distanceKm = totalDistanceKm;
    let depTime = obj.departureTime;
    let arrTime = obj.arrivalTime;
    let depDay = Number(firstStop.day) || 1;
    let arrDay = Number(lastStop.day) || depDay;
    let durationMinutes = calcSegmentDurationMinutes(depTime, depDay, arrTime, arrDay);
    let segmentStops = normalizedStops;
    let searchOrigin = obj.origin;
    let searchDestination = obj.destination;

    if (from && to) {
        const segment = getSegmentInfo(obj, from, to);
        if (!segment) return null;
        searchOrigin = segment.fromStation;
        searchDestination = segment.toStation;
        depTime = segment.departureTime;
        arrTime = segment.arrivalTime;
        depDay = segment.depDay;
        arrDay = segment.arrDay;
        durationMinutes = segment.durationMinutes;
        distanceKm = segment.distanceKm;
        segmentStops = segment.segmentStops;
    }

    let bookedSeats = 0;
    if (dateRange) {
        const occ = await getOccupancy(obj._id, dateRange);
        bookedSeats = occ.bookedSeats;
    }
    const availableSeats = Math.max(0, totalSeats - bookedSeats);
    const bookedRatio = totalSeats > 0 ? bookedSeats / totalSeats : 0;

    const trainCategory = mode === 'train' ? obj.trainCategory || 'superfast' : 'metro';
    const availableClasses = getAvailableClasses(mode, trainCategory);
    const classFares = computeAllClassFares({
        mode,
        distanceKm,
        trainCategory,
        bookedRatio,
        fallbackBasePrice: obj.basePrice
    });

    const headlineClass =
        mode === 'metro'
            ? 'standard'
            : availableClasses.includes('sleeper')
            ? 'sleeper'
            : availableClasses[0];
    const headlineFare = classFares[headlineClass]?.total || Number(obj.basePrice) || 0;

    const runsToday = dateRange ? runsOnDate(obj.runningDays, dateRange.iso) : true;
    const liveStatus = computeLiveRunningStatus(obj, normalizedStops, mode);

    // Check if the train has already departed today in IST when searching for today
    const ist = getNowIST();
    let departedToday = false;
    if (dateRange && dateRange.iso === ist.isoDate && depTime) {
        const [dh, dm] = depTime.split(':').map(Number);
        if (!Number.isNaN(dh) && !Number.isNaN(dm) && dh * 60 + dm < ist.minutesOfDay) {
            departedToday = true;
        }
    }

    return {
        ...obj,
        mode,
        trainCategory,
        runningDays: Array.isArray(obj.runningDays) && obj.runningDays.length > 0 ? obj.runningDays : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        runningDaysLabel: formatRunningDays(obj.runningDays),
        runsOnSelectedDate: runsToday,
        departedToday,
        stops: normalizedStops,
        segmentStops,
        searchOrigin,
        searchDestination,
        departureTime: depTime,
        arrivalTime: arrTime,
        depDay,
        arrDay,
        dayOffset: Math.max(0, arrDay - depDay),
        durationMinutes,
        durationLabel: formatDuration(durationMinutes),
        totalDistanceKm,
        distanceKm,
        availableClasses,
        classFares,
        headlineClass,
        segmentPrice: headlineFare,
        basePrice: headlineFare,
        bookedSeats,
        availableSeats,
        bookedRatio: Number(bookedRatio.toFixed(2)),
        liveStatus,
        pricingSource: mode === 'metro' ? 'km_slab_metro' : 'irctc_telescopic_slab'
    };
}

// Compute authoritative fare breakdown for a single class on the server
function getAuthoritativeFare({ service, mode, fromStation, toStation, coachClass, bookedRatio }) {
    const segment = getSegmentInfo(service, fromStation, toStation);
    const normalizedStops = getNormalizedStops(service);
    const fallbackKm = normalizedStops.length > 0 ? Number(normalizedStops[normalizedStops.length - 1].distanceFromOrigin) || 0 : 0;
    const distanceKm = segment ? segment.distanceKm : fallbackKm;

    const fareObj =
        mode === 'metro'
            ? calculateMetroFare({ distanceKm, coachClass, fallbackBasePrice: service.basePrice })
            : calculateTrainFare({
                  distanceKm,
                  coachClass,
                  trainCategory: service.trainCategory || 'superfast',
                  bookedRatio,
                  fallbackBasePrice: service.basePrice
              });

    return { segment, distanceKm, fareObj };
}

function validateServicePayload(body, mode) {
    const nameField = mode === 'metro' ? 'metroName' : 'trainName';
    const numField = mode === 'metro' ? 'metroNumber' : 'trainNumber';

    const name = (body[nameField] || '').trim();
    const number = (body[numField] || '').trim();
    const origin = (body.origin || '').trim();
    const destination = (body.destination || '').trim();
    const departureTime = (body.departureTime || '').trim();
    const arrivalTime = (body.arrivalTime || '').trim();
    const basePrice = Number(body.basePrice);
    const pricePerKm = Number(body.pricePerKm) || 0;
    const totalSeats = Number(body.totalSeats);
    const stops = parseStops(body.stops);

    if (!name || !number) {
        return { error: `${mode === 'metro' ? 'Metro' : 'Train'} name and number are required` };
    }
    if (!origin || !destination) {
        return { error: 'Origin and destination stations are required' };
    }
    if (origin.toLowerCase() === destination.toLowerCase()) {
        return { error: 'Origin and destination stations cannot be the same' };
    }
    if (!departureTime || !arrivalTime) {
        return { error: 'Departure and arrival times are required' };
    }
    if (!Number.isFinite(basePrice) || basePrice <= 0) {
        return { error: 'Base price must be greater than 0' };
    }
    if (!Number.isFinite(pricePerKm) || pricePerKm < 0) {
        return { error: 'Price per km cannot be negative' };
    }
    if (!Number.isInteger(totalSeats) || totalSeats <= 0) {
        return { error: 'Total seats must be a positive whole number' };
    }

    if (stops.length > 0) {
        if (stops.length < 2) {
            return { error: 'Please include at least 2 stops (origin and destination) or leave stops empty' };
        }
        const first = stops[0].station.toLowerCase();
        const last = stops[stops.length - 1].station.toLowerCase();
        if (first !== origin.toLowerCase() || last !== destination.toLowerCase()) {
            return {
                error: 'When specifying stops, the first stop should match the origin and the last stop should match the destination'
            };
        }
    }

    const extra = {};
    if (mode === 'train' && body.trainCategory) {
        const cat = String(body.trainCategory).toLowerCase();
        if (['express', 'superfast', 'rajdhani', 'vande_bharat', 'shatabdi'].includes(cat)) {
            extra.trainCategory = cat;
        }
    }
    if (Array.isArray(body.runningDays) && body.runningDays.length > 0) {
        extra.runningDays = body.runningDays;
    }

    return {
        data: {
            [nameField]: name,
            [numField]: number,
            origin,
            destination,
            stops,
            departureTime,
            arrivalTime,
            basePrice,
            pricePerKm,
            totalSeats,
            ...extra
        }
    };
}

// Health check
app.get('/health', (_req, res) => {
    res.json({
        status: 'ok',
        db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
        ist: getNowIST(),
        liveExternalApi: Boolean(process.env.RAPIDAPI_KEY)
    });
});

// Live IST clock & data-source metadata
app.get('/clock', (_req, res) => {
    res.json({
        ...getNowIST(),
        dataSource: process.env.RAPIDAPI_KEY ? 'irctc_live_api' : 'indian_railways_timetable_ist'
    });
});

// Dedicated Real-Time Train Tracking endpoints (with caching & per-IP rate limiting)
app.get('/tracking/provider', (_req, res) => {
    res.json({
        provider: getActiveTrackingProvider(),
        refreshIntervalSeconds: 25
    });
});

app.get('/tracking/search', trackingRateLimiter, async (req, res) => {
    try {
        const results = await searchTrackableTrains(req.query.q || '');
        res.json(results);
    } catch (err) {
        console.error('Tracking search error:', err);
        res.status(500).json({ message: 'Failed to search trains for tracking' });
    }
});

app.get('/tracking/train/:trainNumber', trackingRateLimiter, async (req, res) => {
    try {
        const payload = await getLiveTrackingPayload(req.params.trainNumber);
        res.json(payload);
    } catch (err) {
        const status = err.statusCode || 500;
        if (status >= 500) console.error('Live tracking error:', err);
        res.status(status).json({ message: err.message || 'Unable to fetch live train tracking data' });
    }
});

app.get('/tracking/pnr/:pnr', trackingRateLimiter, async (req, res) => {
    try {
        const result = await trackByPNR(req.params.pnr);
        res.json(result);
    } catch (err) {
        const status = err.statusCode || 500;
        if (status >= 500) console.error('PNR tracking error:', err);
        res.status(status).json({ message: err.message || 'Unable to look up PNR status' });
    }
});

// Optional real-time external IRCTC live status endpoint (falls back to IST schedule tracker)
app.get('/live-status/:trainNumber', async (req, res) => {
    try {
        const trainNumber = req.params.trainNumber.trim();
        const external = await fetchExternalLiveStatus(trainNumber);
        if (external) return res.json(external);

        const train = await Train.findOne({ trainNumber });
        if (!train) {
            return res.status(404).json({ message: 'Train not found' });
        }
        const stops = getNormalizedStops(train);
        res.json({
            trainNumber,
            trainName: train.trainName,
            ...computeLiveRunningStatus(train, stops, 'train')
        });
    } catch (err) {
        console.error('Live status error:', err);
        res.status(500).json({ message: 'Error fetching live train status' });
    }
});

// Register
app.post('/register', async (req, res) => {
    try {
        const username = (req.body.username || '').trim();
        const email = (req.body.email || '').trim().toLowerCase();
        const usertype = (req.body.usertype || '').trim().toLowerCase();
        const password = req.body.password || '';

        if (!username || username.length < 2) {
            return res.status(400).json({ message: 'Username must be at least 2 characters' });
        }
        if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({ message: 'Please enter a valid email address' });
        }
        if (password.length < 6) {
            return res.status(400).json({ message: 'Password must be at least 6 characters' });
        }
        if (!['customer', 'admin'].includes(usertype)) {
            return res.status(400).json({ message: 'Please select a valid account type (customer or admin)' });
        }

        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(409).json({ message: 'An account with this email already exists' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = new User({ username, email, usertype, password: hashedPassword });
        const userCreated = await newUser.save();
        return res.status(201).json(sanitizeUser(userCreated));
    } catch (error) {
        console.error('Register error:', error);
        if (error.code === 11000) {
            return res.status(409).json({ message: 'An account with this email already exists' });
        }
        return res.status(500).json({ message: 'Server error during registration' });
    }
});

// Login
app.post('/login', async (req, res) => {
    try {
        const email = (req.body.email || '').trim().toLowerCase();
        const password = req.body.password || '';

        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        const user = await User.findOne({ email });
        if (!user) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        return res.json(sanitizeUser(user));
    } catch (error) {
        console.error('Login error:', error);
        return res.status(500).json({ message: 'Server error during login' });
    }
});

// Fetch all users (never exposes password hashes)
app.get('/fetch-users', async (_req, res) => {
    try {
        const users = await User.find().select('-password').sort({ username: 1 });
        res.json(users);
    } catch (err) {
        console.error('Fetch users error:', err);
        res.status(500).json({ message: 'Error fetching users' });
    }
});

// Real-time Admin dashboard analytics
app.get('/admin-stats', async (_req, res) => {
    try {
        const [users, trainsCount, metrosCount, bookings] = await Promise.all([
            User.find().select('usertype'),
            Train.countDocuments(),
            Metro.countDocuments(),
            Booking.find().sort({ bookingDate: -1 })
        ]);

        const customerCount = users.filter((u) => u.usertype === 'customer').length;
        const adminCount = users.filter((u) => u.usertype === 'admin').length;

        let confirmedCount = 0;
        let cancelledCount = 0;
        let totalRevenue = 0;
        let totalPassengers = 0;
        let trainBookingsCount = 0;
        let metroBookingsCount = 0;
        const routeCounts = new Map();

        for (const b of bookings) {
            const mode = b.mode === 'metro' ? 'metro' : 'train';
            if (mode === 'metro') metroBookingsCount++;
            else trainBookingsCount++;

            if (b.bookingStatus === 'confirmed') {
                confirmedCount++;
                totalRevenue += Number(b.totalPrice) || 0;
                totalPassengers += Array.isArray(b.passengers) ? b.passengers.length : 0;

                const routeKey = `${b.StartStation || 'Unknown'} → ${b.destinationStation || 'Unknown'}`;
                const prev = routeCounts.get(routeKey) || { route: routeKey, count: 0, revenue: 0, mode };
                prev.count += 1;
                prev.revenue += Number(b.totalPrice) || 0;
                routeCounts.set(routeKey, prev);
            } else {
                cancelledCount++;
            }
        }

        const popularRoutes = Array.from(routeCounts.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);

        res.json({
            userCount: users.length,
            customerCount,
            adminCount,
            trainsCount,
            metrosCount,
            bookingCount: bookings.length,
            confirmedCount,
            cancelledCount,
            trainBookingsCount,
            metroBookingsCount,
            totalRevenue,
            totalPassengers,
            popularRoutes,
            recentBookings: bookings.slice(0, 5)
        });
    } catch (err) {
        console.error('Admin stats error:', err);
        res.status(500).json({ message: 'Error fetching dashboard analytics' });
    }
});

// Add train / metro
app.post('/add-train', async (req, res) => {
    try {
        const { error, data } = validateServicePayload(req.body, 'train');
        if (error) return res.status(400).json({ message: error });
        const existing = await Train.findOne({ trainNumber: data.trainNumber });
        if (existing) {
            return res.status(409).json({ message: `Train number ${data.trainNumber} already exists` });
        }
        const train = new Train(data);
        await train.save();
        res.status(201).json({ message: 'Train added successfully', train });
    } catch (err) {
        console.error('Add train error:', err);
        res.status(500).json({ message: 'Error adding train' });
    }
});

app.post('/add-metro', async (req, res) => {
    try {
        const { error, data } = validateServicePayload(req.body, 'metro');
        if (error) return res.status(400).json({ message: error });
        const existing = await Metro.findOne({ metroNumber: data.metroNumber });
        if (existing) {
            return res.status(409).json({ message: `Metro number ${data.metroNumber} already exists` });
        }
        const metro = new Metro(data);
        await metro.save();
        res.status(201).json({ message: 'Metro added successfully', metro });
    } catch (err) {
        console.error('Add metro error:', err);
        res.status(500).json({ message: 'Error adding metro' });
    }
});

// Update train / metro
app.put('/update-train', async (req, res) => {
    try {
        const { trainId } = req.body;
        if (!isValidObjectId(trainId)) return res.status(400).json({ message: 'Invalid train ID' });
        const train = await Train.findById(trainId);
        if (!train) return res.status(404).json({ message: 'Train not found' });

        const { error, data } = validateServicePayload(req.body, 'train');
        if (error) return res.status(400).json({ message: error });

        const duplicate = await Train.findOne({ trainNumber: data.trainNumber, _id: { $ne: trainId } });
        if (duplicate) return res.status(409).json({ message: `Train number ${data.trainNumber} is already used by another train` });

        if (req.body.stops === undefined) delete data.stops;
        Object.assign(train, data);
        await train.save();
        res.json({ message: 'Train updated successfully', train });
    } catch (err) {
        console.error('Update train error:', err);
        res.status(500).json({ message: 'Error updating train' });
    }
});

app.put('/update-metro', async (req, res) => {
    try {
        const { metroId } = req.body;
        if (!isValidObjectId(metroId)) return res.status(400).json({ message: 'Invalid metro ID' });
        const metro = await Metro.findById(metroId);
        if (!metro) return res.status(404).json({ message: 'Metro not found' });

        const { error, data } = validateServicePayload(req.body, 'metro');
        if (error) return res.status(400).json({ message: error });

        const duplicate = await Metro.findOne({ metroNumber: data.metroNumber, _id: { $ne: metroId } });
        if (duplicate) return res.status(409).json({ message: `Metro number ${data.metroNumber} is already used by another metro` });

        if (req.body.stops === undefined) delete data.stops;
        Object.assign(metro, data);
        await metro.save();
        res.json({ message: 'Metro updated successfully', metro });
    } catch (err) {
        console.error('Update metro error:', err);
        res.status(500).json({ message: 'Error updating metro' });
    }
});

// Delete train / metro
app.delete('/delete-train/:id', async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid train ID' });
        const deleted = await Train.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ message: 'Train not found' });
        res.json({ message: 'Train deleted successfully', deletedId: req.params.id });
    } catch (err) {
        console.error('Delete train error:', err);
        res.status(500).json({ message: 'Error deleting train' });
    }
});

app.delete('/delete-metro/:id', async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid metro ID' });
        const deleted = await Metro.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ message: 'Metro not found' });
        res.json({ message: 'Metro deleted successfully', deletedId: req.params.id });
    } catch (err) {
        console.error('Delete metro error:', err);
        res.status(500).json({ message: 'Error deleting metro' });
    }
});

// Fetch trains & metros
app.get('/fetch-trains', async (req, res) => {
    try {
        const { from, to, date } = req.query;
        const dateRange = date ? parseDateRange(date) : null;
        const trains = await Train.find().sort({ trainNumber: 1 });
        const formatted = await Promise.all(
            trains.map((t) => formatRouteResponse(t, { mode: 'train', from, to, dateRange }))
        );
        res.json(formatted.filter(Boolean));
    } catch (err) {
        console.error('Fetch trains error:', err);
        res.status(500).json({ message: 'Error fetching trains' });
    }
});

app.get('/fetch-metro', async (req, res) => {
    try {
        const { from, to, date } = req.query;
        const dateRange = date ? parseDateRange(date) : null;
        const metros = await Metro.find().sort({ metroNumber: 1 });
        const formatted = await Promise.all(
            metros.map((m) => formatRouteResponse(m, { mode: 'metro', from, to, dateRange }))
        );
        res.json(formatted.filter(Boolean));
    } catch (err) {
        console.error('Fetch metro error:', err);
        res.status(500).json({ message: 'Error fetching metros' });
    }
});

// Unique dynamic stations from MongoDB
app.get('/fetch-stations', async (req, res) => {
    try {
        const mode = req.query.mode;
        let items = [];
        if (mode === 'metro') items = await Metro.find();
        else if (mode === 'train') items = await Train.find();
        else {
            const [trains, metros] = await Promise.all([Train.find(), Metro.find()]);
            items = [...trains, ...metros];
        }

        const stationMap = new Map();
        const addStation = (name) => {
            if (!name || typeof name !== 'string') return;
            const trimmed = name.trim();
            if (!trimmed) return;
            const key = trimmed.toLowerCase();
            if (!stationMap.has(key)) stationMap.set(key, trimmed);
        };

        items.forEach((item) => {
            addStation(item.origin);
            addStation(item.destination);
            if (Array.isArray(item.stops)) {
                item.stops.forEach((s) => addStation(typeof s === 'string' ? s : s?.station));
            }
        });

        res.json(Array.from(stationMap.values()).sort((a, b) => a.localeCompare(b)));
    } catch (err) {
        console.error('Fetch stations error:', err);
        res.status(500).json({ message: 'Error fetching stations' });
    }
});

// Single train / metro
app.get('/fetch-train/:id', async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid train ID' });
        const train = await Train.findById(req.params.id);
        if (!train) return res.status(404).json({ message: 'Train not found' });
        const { from, to, date } = req.query;
        const dateRange = date ? parseDateRange(date) : null;
        const payload =
            (await formatRouteResponse(train, { mode: 'train', from, to, dateRange })) ||
            (await formatRouteResponse(train, { mode: 'train', dateRange }));
        res.json(payload);
    } catch (err) {
        console.error('Fetch train error:', err);
        res.status(500).json({ message: 'Error fetching train' });
    }
});

app.get('/fetch-metro/:id', async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid metro ID' });
        const metro = await Metro.findById(req.params.id);
        if (!metro) return res.status(404).json({ message: 'Metro not found' });
        const { from, to, date } = req.query;
        const dateRange = date ? parseDateRange(date) : null;
        const payload =
            (await formatRouteResponse(metro, { mode: 'metro', from, to, dateRange })) ||
            (await formatRouteResponse(metro, { mode: 'metro', dateRange }));
        res.json(payload);
    } catch (err) {
        console.error('Fetch metro error:', err);
        res.status(500).json({ message: 'Error fetching metro' });
    }
});

// Fetch bookings
app.get('/fetch-bookings', async (req, res) => {
    try {
        const { userId, status } = req.query;
        const query = {};
        if (userId) {
            if (!isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user ID' });
            query.user = userId;
        }
        if (status && ['confirmed', 'cancelled'].includes(status)) {
            query.bookingStatus = status;
        }
        const bookings = await Booking.find(query).sort({ bookingDate: -1 });
        res.json(bookings);
    } catch (err) {
        console.error('Fetch bookings error:', err);
        res.status(500).json({ message: 'Error fetching bookings' });
    }
});

// Create server-verified payment order with live IRCTC itemized breakdown
app.post('/create-payment-order', async (req, res) => {
    try {
        const {
            train: serviceId,
            mode: requestedMode,
            StartStation,
            destinationStation,
            journeyDate,
            coachClass,
            passengerCount
        } = req.body;

        if (!isValidObjectId(serviceId)) return res.status(400).json({ message: 'Invalid train or metro ID' });
        const count = Number(passengerCount);
        if (!Number.isInteger(count) || count < 1 || count > 10) {
            return res.status(400).json({ message: 'Passenger count must be between 1 and 10' });
        }

        const dateRange = parseDateRange(journeyDate);
        if (!dateRange || dateRange.start < getTodayUTC()) {
            return res.status(400).json({ message: 'Please select a valid upcoming journey date' });
        }

        let mode = requestedMode === 'metro' ? 'metro' : 'train';
        let service = mode === 'metro' ? await Metro.findById(serviceId) : await Train.findById(serviceId);
        if (!service && !requestedMode) {
            service = await Metro.findById(serviceId);
            if (service) mode = 'metro';
        }
        if (!service) return res.status(404).json({ message: `${mode === 'metro' ? 'Metro' : 'Train'} route not found` });

        if (!runsOnDate(service.runningDays, dateRange.iso)) {
            return res.status(400).json({
                message: `This ${mode} does not operate on ${new Date(dateRange.start).toUTCString().slice(0, 3)}. Runs: ${formatRunningDays(service.runningDays)}.`
            });
        }

        const selectedClass = (coachClass || '').trim().toLowerCase();
        const allowed = getAvailableClasses(mode, service.trainCategory);
        if (!allowed.includes(selectedClass) && !(mode === 'metro' && selectedClass === 's2')) {
            return res.status(400).json({ message: `Selected class (${selectedClass}) is not offered on this service` });
        }

        const totalSeats = Number(service.totalSeats) || 0;
        const { bookedSeats } = await getOccupancy(service._id, dateRange);
        const availableSeats = Math.max(0, totalSeats - bookedSeats);
        if (count > availableSeats) {
            return res.status(409).json({
                message: `Only ${availableSeats} seat${availableSeats === 1 ? '' : 's'} available on this date`
            });
        }

        const bookedRatio = totalSeats > 0 ? bookedSeats / totalSeats : 0;
        const { segment, fareObj } = getAuthoritativeFare({
            service,
            mode,
            fromStation: (StartStation || service.origin).trim(),
            toStation: (destinationStation || service.destination).trim(),
            coachClass: selectedClass,
            bookedRatio
        });

        const amount = fareObj.total * count;

        res.json({
            orderId: generateOrderId(),
            amount,
            currency: 'INR',
            perPassengerFare: fareObj.total,
            fareBreakdown: fareObj,
            baseFare: fareObj.total,
            multiplier: 1,
            passengerCount: count,
            availableSeats,
            serviceName: service.trainName || service.metroName,
            serviceNumber: service.trainNumber || service.metroNumber,
            fromStation: segment ? segment.fromStation : service.origin,
            toStation: segment ? segment.toStation : service.destination
        });
    } catch (err) {
        console.error('Create payment order error:', err);
        res.status(500).json({ message: 'Failed to initialize payment order' });
    }
});

// Book ticket (authoritative IRCTC pricing + occupancy + seat allocation)
app.post('/book-ticket', async (req, res) => {
    try {
        const {
            user: userId,
            train: serviceId,
            StartStation,
            destinationStation,
            email,
            mobile,
            passengers,
            journeyDate,
            coachClass,
            mode: requestedMode,
            paymentMethod: rawPaymentMethod,
            paymentDetail: rawPaymentDetail
        } = req.body;

        if (!isValidObjectId(userId)) {
            return res.status(400).json({ message: 'Valid user session is required. Please log in again.' });
        }
        if (!isValidObjectId(serviceId)) return res.status(400).json({ message: 'Invalid train or metro ID' });

        const userDoc = await User.findById(userId);
        if (!userDoc) return res.status(404).json({ message: 'User account not found' });

        let mode = requestedMode === 'metro' ? 'metro' : 'train';
        let service = mode === 'metro' ? await Metro.findById(serviceId) : await Train.findById(serviceId);
        if (!service && !requestedMode) {
            service = await Metro.findById(serviceId);
            if (service) mode = 'metro';
        }
        if (!service) return res.status(404).json({ message: `${mode === 'metro' ? 'Metro' : 'Train'} route not found` });

        const cleanEmail = (email || '').trim().toLowerCase();
        if (!EMAIL_REGEX.test(cleanEmail)) return res.status(400).json({ message: 'Please enter a valid contact email' });

        const cleanMobile = (mobile || '').trim();
        if (!PHONE_REGEX.test(cleanMobile)) return res.status(400).json({ message: 'Please enter a valid mobile number (7–15 digits)' });

        const dateRange = parseDateRange(journeyDate);
        if (!dateRange) return res.status(400).json({ message: 'Please select a valid journey date' });
        if (dateRange.start < getTodayUTC()) return res.status(400).json({ message: 'Journey date cannot be in the past' });

        if (!runsOnDate(service.runningDays, dateRange.iso)) {
            return res.status(400).json({
                message: `This ${mode} does not run on the selected day. Schedule: ${formatRunningDays(service.runningDays)}.`
            });
        }

        if (!Array.isArray(passengers) || passengers.length === 0) {
            return res.status(400).json({ message: 'Please add at least one passenger' });
        }
        if (passengers.length > 10) return res.status(400).json({ message: 'Maximum 10 passengers allowed per booking' });

        const cleanPassengers = [];
        for (let i = 0; i < passengers.length; i++) {
            const p = passengers[i];
            const pName = (p?.name || '').trim();
            const pAge = Number(p?.age);
            if (!pName || pName.length < 2) {
                return res.status(400).json({ message: `Please enter a valid name for passenger ${i + 1}` });
            }
            if (!Number.isInteger(pAge) || pAge < 1 || pAge > 120) {
                return res.status(400).json({ message: `Please enter a valid age (1–120) for passenger ${i + 1}` });
            }
            cleanPassengers.push({ name: pName, age: pAge });
        }

        const selectedClass = (coachClass || '').trim().toLowerCase();
        const allowed = getAvailableClasses(mode, service.trainCategory);
        if (!allowed.includes(selectedClass) && !(mode === 'metro' && selectedClass === 's2')) {
            return res.status(400).json({ message: `Invalid ${mode === 'metro' ? 'travel pass' : 'coach class'} selected` });
        }

        const totalSeats = Number(service.totalSeats) || 0;
        const { bookedSeats, occupiedNumbers } = await getOccupancy(service._id, dateRange);
        const availableSeats = Math.max(0, totalSeats - bookedSeats);
        if (cleanPassengers.length > availableSeats) {
            return res.status(409).json({
                message: `Only ${availableSeats} seat${availableSeats === 1 ? '' : 's'} available on this date`
            });
        }

        const bookedRatio = totalSeats > 0 ? bookedSeats / totalSeats : 0;
        const fromStation = (StartStation || service.origin).trim();
        const toStation = (destinationStation || service.destination).trim();
        const { segment, distanceKm, fareObj } = getAuthoritativeFare({
            service,
            mode,
            fromStation,
            toStation,
            coachClass: selectedClass,
            bookedRatio
        });

        const resolvedOrigin = segment ? segment.fromStation : service.origin;
        const resolvedDest = segment ? segment.toStation : service.destination;
        if (resolvedOrigin.toLowerCase() === resolvedDest.toLowerCase()) {
            return res.status(400).json({ message: 'Boarding and destination stations cannot be the same' });
        }

        const computedTotalPrice = fareObj.total * cleanPassengers.length;

        const { occupiedNumbers: classOccupied } = await getOccupancy(
            service._id,
            dateRange,
            mode === 'train' ? selectedClass : null
        );
        const seats = allocateSeats(
            mode === 'train' ? classOccupied : occupiedNumbers,
            totalSeats,
            cleanPassengers.length,
            selectedClass,
            mode
        );
        if (!seats) return res.status(409).json({ message: 'Unable to allocate seats for the selected date' });

        const cleanPaymentMethod = ALLOWED_PAYMENT_METHODS.includes((rawPaymentMethod || '').toLowerCase())
            ? rawPaymentMethod.toLowerCase()
            : 'online';
        const paymentDetail = sanitizePaymentDetail(cleanPaymentMethod, rawPaymentDetail);
        const paymentId = generatePaymentId();

        const booking = new Booking({
            user: userDoc._id,
            train: service._id,
            mode,
            pnr: generatePNR(mode),
            trainName: service.trainName || service.metroName,
            trainNumber: service.trainNumber || service.metroNumber,
            StartStation: resolvedOrigin,
            destinationStation: resolvedDest,
            distanceKm,
            email: cleanEmail,
            mobile: cleanMobile,
            passengers: cleanPassengers,
            totalPrice: computedTotalPrice,
            journeyDate: dateRange.start,
            coachClass: selectedClass,
            seats,
            bookingStatus: 'confirmed',
            paymentId,
            paymentMethod: cleanPaymentMethod,
            paymentDetail,
            paymentStatus: 'paid'
        });

        await booking.save();
        res.status(201).json({
            message: 'Booking confirmed successfully!',
            booking,
            fareBreakdown: fareObj
        });
    } catch (err) {
        console.error('Book ticket error:', err);
        res.status(500).json({ message: 'Error booking ticket' });
    }
});

// Cancel ticket
app.put('/cancel-ticket/:id', async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid booking ID' });
        const booking = await Booking.findById(req.params.id);
        if (!booking) return res.status(404).json({ message: 'Booking not found' });
        if (booking.bookingStatus === 'cancelled') return res.status(400).json({ message: 'Booking is already cancelled' });

        booking.bookingStatus = 'cancelled';
        if (booking.paymentStatus === 'paid') {
            booking.paymentStatus = 'refunded';
        }
        await booking.save();
        res.json({ message: 'Booking cancelled and refund initiated', booking });
    } catch (err) {
        console.error('Cancel ticket error:', err);
        res.status(500).json({ message: 'Error cancelling booking' });
    }
});

app.use((_req, res) => res.status(404).json({ message: 'API endpoint not found' }));
app.use((err, _req, res, _next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ message: 'Internal server error' });
});

if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is missing in server/.env');
    process.exit(1);
}

mongoose
    .connect(process.env.MONGO_URI)
    .then(() => {
        console.log('Connected to MongoDB');
        app.listen(PORT, () => {
            console.log(`Server running @ http://localhost:${PORT}`);
        });
    })
    .catch((e) => {
        console.error('Error in db connection:', e.message);
        process.exit(1);
    });
