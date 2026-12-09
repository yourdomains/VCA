const express = require('express');
const rateLimit = require('express-rate-limit');
const { db } = require('../db/database');
const {
  COOKIE_NAME,
  verifyPassword,
  hashPassword,
  signToken,
  requireAuth,
  requireRole,
} = require('../middleware/auth');
const { logAudit } = require('../services/auditLogger');
const config = require('../config/env');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait 15 minutes and try again.' },
});

router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }
    const user = await db.findUserByUsername(String(username).trim());
    if (!user || !user.is_active || !verifyPassword(String(password), user.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const tokenPayload = {
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role,
    };
    const token = signToken(tokenPayload);
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.nodeEnv === 'production',
      maxAge: 12 * 60 * 60 * 1000,
    });

    req.user = tokenPayload;
    await logAudit(req, {
      action: 'ADMIN_LOGIN',
      entityType: 'user',
      entityId: user.id,
      details: `User ${user.username} (${user.role}) logged in`,
    });

    res.json({ user: tokenPayload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  await logAudit(req, {
    action: 'ADMIN_LOGOUT',
    entityType: 'user',
    entityId: req.user.id,
    details: `User ${req.user.username} logged out`,
  });
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  res.json({ user: req.user });
});

router.get('/users', requireAuth, requireRole(['super_admin', 'admin']), async (req, res) => {
  try {
    const users = await db.listUsers();
    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/users', requireAuth, requireRole(['super_admin']), async (req, res) => {
  try {
    const { username, fullName, password, role } = req.body || {};
    if (!username || !fullName || !password || String(password).length < 8) {
      return res.status(400).json({ error: 'Username, full name, and password (min 8 chars) are required.' });
    }
    const allowedRoles = ['super_admin', 'admin', 'staff'];
    const safeRole = allowedRoles.includes(role) ? role : 'staff';
    const existing = await db.findUserByUsername(String(username).trim());
    if (existing) {
      return res.status(409).json({ error: 'Username already exists.' });
    }
    const created = await db.createUser({
      username: String(username).trim(),
      full_name: String(fullName).trim(),
      role: safeRole,
      password_hash: hashPassword(String(password)),
    });
    await logAudit(req, {
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: created.id,
      details: `Created user ${created.username} with role ${created.role}`,
    });
    res.status(201).json({ user: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
