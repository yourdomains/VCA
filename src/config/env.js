const path = require('path');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });

const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  sessionSecret: process.env.SESSION_SECRET || 'vca-dev-secret-change-in-production-32bytes',
  adminBootstrap: {
    username: process.env.ADMIN_USERNAME || 'admin',
    password: process.env.ADMIN_PASSWORD || 'ChangeMe@VCA2026',
    fullName: process.env.ADMIN_FULL_NAME || 'School Administrator',
  },
  db: {
    client: (process.env.DB_CLIENT || 'sqlite').toLowerCase(),
    sqlitePath: path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || './data/vca_school.sqlite'),
    mysql: {
      host: process.env.MYSQL_HOST || '127.0.0.1',
      port: parseInt(process.env.MYSQL_PORT || '3306', 10),
      user: process.env.MYSQL_USER || 'root',
      password: process.env.MYSQL_PASSWORD || '',
      database: process.env.MYSQL_DATABASE || 'virat_children_academy',
    },
    supabase: {
      url: process.env.SUPABASE_URL || '',
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    },
  },
  whatsapp: {
    graphVersion: process.env.WA_GRAPH_VERSION || 'v21.0',
    phoneNumberId: process.env.WA_PHONE_NUMBER_ID || '',
    businessAccountId: process.env.WA_BUSINESS_ACCOUNT_ID || '',
    accessToken: process.env.WA_ACCESS_TOKEN || '',
    webhookVerifyToken: process.env.WA_WEBHOOK_VERIFY_TOKEN || 'vca_webhook_verify_2026',
    appSecret: process.env.WA_APP_SECRET || '',
  },
};

module.exports = config;
