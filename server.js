// server.js
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const path = require('path');

const db = require('./src/db'); // also runs schema init / seed on require
const { login, rateLimitLogin } = require('./src/auth');
const publicRoutes = require('./src/routes/public');
const adminRoutes = require('./src/routes/admin');
const { adminLoginSchema, validate } = require('./src/validation');

const app = express();
const PORT = process.env.PORT || 4000;
const NODE_ENV = process.env.NODE_ENV || 'development';

app.set('trust proxy', 1); // needed for correct req.ip behind a reverse proxy in production

// ---------- Security headers ----------
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  },
  crossOriginResourcePolicy: { policy: 'same-site' }
}));

// ---------- CORS: only the configured frontend origin may call the API ----------
const allowedOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
app.use(cors({ origin: allowedOrigin, credentials: false }));

app.use(express.json({ limit: '1mb' }));

// ---------- Generous global rate limit + stricter one for booking creation ----------
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false }));
const bookingLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
app.use('/api/bookings', bookingLimiter);

// ---------- Static uploads (payment screenshots) — admin-only access enforced at the route layer ----------
// Note: files are served here by filename only; filenames are random and
// never derived from user-guessable data, and are only ever linked to an
// admin from within the authenticated dashboard.
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { dotfiles: 'deny', index: false }));

// ---------- Routes ----------
app.get('/api/health', (req, res) => res.json({ ok: true, env: NODE_ENV }));
app.post('/api/admin/login', rateLimitLogin, validate(adminLoginSchema), login);
app.use('/api', publicRoutes);
app.use('/api/admin', adminRoutes);

// ---------- Payment provider status (frontend uses this to enable/disable real checkout) ----------
app.get('/api/payment-status', (req, res) => {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'payment_provider'").get();
  const provider = row ? row.value : 'none';
  res.json({
    provider,
    configured: provider !== 'none',
    message: provider === 'none'
      ? 'بوابة الدفع الإلكتروني لم تُفعّل بعد — الدفع متاح حاليًا عبر تحويل محفظة إلكترونية مع مراجعة يدوية فقط.'
      : `مفعّلة: ${provider}`
  });
});

// ---------- 404 ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'المسار غير موجود' }));

// ---------- Central error handler — never leak stack traces or DB details ----------
app.use((err, req, res, next) => {
  if (NODE_ENV !== 'production') {
    console.error(err); // eslint-disable-line no-console
  }
  if (err && err.message === 'نوع الملف غير مدعوم') {
    return res.status(400).json({ error: err.message });
  }
  res.status(500).json({ error: 'حدث خطأ في الخادم، برجاء المحاولة لاحقًا' });
});

app.listen(PORT, () => {
  console.log(`KuroiHelp API listening on port ${PORT} [${NODE_ENV}]`); // eslint-disable-line no-console
});

module.exports = app;
