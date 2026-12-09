const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const config = require('./src/config/env');
const { initDatabase } = require('./src/db/database');
const { seedDatabase } = require('./src/db/seed');
const { startNoticeScheduler } = require('./src/services/noticeDispatcher');

const authRoutes = require('./src/routes/auth.routes');
const publicRoutes = require('./src/routes/public.routes');
const dashboardRoutes = require('./src/routes/dashboard.routes');
const parentsRoutes = require('./src/routes/parents.routes');
const templatesRoutes = require('./src/routes/templates.routes');
const noticesRoutes = require('./src/routes/notices.routes');
const whatsappRoutes = require('./src/routes/whatsapp.routes');
const enquiriesRoutes = require('./src/routes/enquiries.routes');
const studentsRoutes = require('./src/routes/students.routes');
const resultsAdminRoutes = require('./src/routes/resultsAdmin.routes');
const resultsPublicRoutes = require('./src/routes/resultsPublic.routes');

const app = express();

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        frameSrc: ["'self'", 'https://www.google.com', 'https://maps.google.com'],
        objectSrc: ["'self'"],
        connectSrc: ["'self'"],
      },
    },
  })
);
app.use(cors());
app.use(cookieParser());
app.use(
  express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true }));

// Static Frontend
app.use(express.static(path.resolve(__dirname, 'public')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/parents', parentsRoutes);
app.use('/api/templates', templatesRoutes);
app.use('/api/notices', noticesRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/enquiries', enquiriesRoutes);
app.use('/api/students', studentsRoutes);
app.use('/api/results-admin', resultsAdminRoutes);
app.use('/api/results', resultsPublicRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'Virat Children Academy Portal', timestamp: new Date().toISOString() });
});

// Clean routes for Admin Dashboard & Results Portal
app.get('/admin', (_req, res) => {
  res.sendFile(path.resolve(__dirname, 'public', 'admin.html'));
});

app.get('/results', (_req, res) => {
  res.sendFile(path.resolve(__dirname, 'public', 'results.html'));
});

// Fallback for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('[Server Error]', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error.' });
});

async function bootstrap() {
  await initDatabase();
  await seedDatabase();
  startNoticeScheduler();

  app.listen(config.port, () => {
    console.log(`Virat Children Academy Website & Admin System running at http://localhost:${config.port}`);
    console.log(`Public Website: http://localhost:${config.port}/`);
    console.log(`Admin Dashboard: http://localhost:${config.port}/admin`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
