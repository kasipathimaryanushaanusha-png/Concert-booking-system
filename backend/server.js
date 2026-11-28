const express = require("express");
const cors = require("cors");
require("dotenv").config();

const app = express();

const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(require("path").join(__dirname, "public")));

// Test route
app.get("/", (req, res) => {
  res.json({
    message: "Concert Booking System API is running!",
  });
});

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "OK",
    message: "Backend is working",
  });
});
const { router: authRouter } = require('./auth');
app.use('/api/auth', authRouter);
app.use('/api/events', require('./events'));
app.use('/api', require('./bookings'));
// Start server
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});