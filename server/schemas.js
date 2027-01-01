import mongoose from "mongoose";

const stopSchema = new mongoose.Schema(
    {
        station: { type: String, required: true, trim: true },
        stationCode: { type: String, default: "", trim: true },
        distanceFromOrigin: { type: Number, required: true, min: 0 }, // km from origin
        arrivalTime: { type: String, default: "" },
        departureTime: { type: String, default: "" },
        day: { type: Number, default: 1, min: 1 }, // Day 1, Day 2, Day 3...
        usualPlatform: { type: String, default: "" },
        lat: { type: Number, default: null },
        lng: { type: Number, default: null }
    },
    { _id: false }
);

const userSchema = new mongoose.Schema({
    username: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    usertype: { type: String, required: true, enum: ["customer", "admin"] },
    password: { type: String, required: true }
});

const trainSchema = new mongoose.Schema({
    trainName: { type: String, required: true, trim: true },
    trainNumber: { type: String, required: true, trim: true },
    trainCategory: {
        type: String,
        enum: ["express", "superfast", "rajdhani", "vande_bharat", "shatabdi"],
        default: "superfast"
    },
    runningDays: {
        type: [String],
        default: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    },
    origin: { type: String, required: true, trim: true },
    destination: { type: String, required: true, trim: true },
    stops: { type: [stopSchema], default: [] },
    departureTime: { type: String, required: true },
    arrivalTime: { type: String, required: true },
    basePrice: { type: Number, required: true, min: 1 }, // fallback / headline SL or 2S fare
    pricePerKm: { type: Number, default: 0, min: 0 },
    totalSeats: { type: Number, required: true, min: 1 }
});

const MetroSchema = new mongoose.Schema({
    metroName: { type: String, required: true, trim: true },
    metroNumber: { type: String, required: true, trim: true },
    runningDays: {
        type: [String],
        default: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    },
    origin: { type: String, required: true, trim: true },
    destination: { type: String, required: true, trim: true },
    stops: { type: [stopSchema], default: [] },
    departureTime: { type: String, required: true },
    arrivalTime: { type: String, required: true },
    basePrice: { type: Number, required: true, min: 1 },
    pricePerKm: { type: Number, default: 0, min: 0 },
    totalSeats: { type: Number, required: true, min: 1 }
});

const bookingSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "users", required: true },
    train: { type: mongoose.Schema.Types.ObjectId, required: true },
    mode: { type: String, enum: ["train", "metro"], default: "train" },
    pnr: { type: String, default: "" },
    trainName: { type: String, required: true },
    trainNumber: { type: String, default: "" },
    StartStation: { type: String, required: true },
    destinationStation: { type: String, required: true },
    distanceKm: { type: Number, default: 0 },
    email: { type: String, required: true },
    mobile: { type: String, required: true },
    seats: { type: String, default: "" },
    passengers: [
        {
            name: { type: String, required: true, trim: true },
            age: { type: Number, required: true, min: 1, max: 120 }
        }
    ],
    totalPrice: { type: Number, required: true, min: 0 },
    bookingDate: { type: Date, default: Date.now },
    journeyDate: { type: Date, required: true },
    coachClass: { type: String, required: true },
    bookingStatus: { type: String, enum: ["confirmed", "cancelled"], default: "confirmed" },
    paymentId: { type: String, default: "" },
    paymentMethod: { type: String, enum: ["upi", "card", "netbanking", "wallet", "online"], default: "online" },
    paymentDetail: { type: String, default: "" },
    paymentStatus: { type: String, enum: ["paid", "pending", "refunded"], default: "paid" }
});

export const User = mongoose.model("users", userSchema);
export const Train = mongoose.model("Train", trainSchema);
export const Metro = mongoose.model("Metro", MetroSchema);
export const Booking = mongoose.model("Booking", bookingSchema);
