/** This module belongs only to the isolated staging branch, never production. */
export function assertStagingSafety(env: NodeJS.ProcessEnv = process.env) {
  if (env.TIEGUI_STAGING_MODE !== 'true') throw new Error('Isolated staging configuration required');
  const development = env.TIEGUI_ENVIRONMENT === 'development';
  if (development && env.VERCEL === '1') throw new Error('Development must run locally, not in a hosted deployment');
  const expectedRole = development ? 'tiegui_development_app' : 'tiegui_staging_app';
  const expectedHost = env.TIEGUI_STAGING_DB_HOST;
  for (const key of ['DATABASE_URL', 'DIRECT_URL']) {
    const url = new URL(env[key] || 'https://invalid.invalid');
    if (url.protocol !== 'postgresql:' || !expectedHost || url.hostname !== expectedHost || url.username !== expectedRole || url.pathname !== '/neondb') {
      throw new Error('Refusing non-staging database configuration');
    }
  }
  if (env.VERCEL === '1' && !['tiegui-portal-staging.vercel.app', 'tiegui-portal-staging-tie-gui.vercel.app'].includes(env.VERCEL_PROJECT_PRODUCTION_URL || '') && !/^tiegui-portal-staging-[a-z0-9-]+\.vercel\.app$/.test(env.VERCEL_URL || '')) {
    throw new Error('Refusing deployment outside the isolated staging project');
  }
  for (const key of ['TWILIO_SEND_ENABLED','CONVERSATIONAL_SMS_LLM_ENABLED','ENDEAVOR_CALLBACK_SMS_ENABLED','ENDEAVOR_CALLBACK_VOICE_ENABLED','ENDEAVOR_INBOUND_SMS_ENABLED','TIEGUI_META_INBOX_ENABLED','ENDEAVOR_INVITATIONS_ENABLED','SMS_DEMO_ENABLED']) {
    if (env[key] !== 'false') throw new Error('Unsafe staging delivery flag: ' + key);
  }
  if (env.COLLECTIONS_CRON_DRY_RUN !== 'true') throw new Error('Staging collections must use dry-run');
  const prohibited = Object.keys(env).filter(k => Boolean(env[k]?.trim()) && /^(?:TWILIO_(?:ACCOUNT_SID|AUTH_TOKEN|TOKEN_ENCRYPTION_KEY)|RESEND_API_KEY|SMTP_(?:URL|HOST|USER|PASS)|EMAIL_SERVER|STRIPE_.*(?:KEY|SECRET)|OPENAI_API_KEY|AZURE_OPENAI_(?:KEY|API_KEY|ENDPOINT)|META_.*(?:TOKEN|SECRET)|TIEGUI_META_.*(?:TOKEN|SECRET)|WEB_PUSH_VAPID_KEYS|R2_.*(?:KEY|TOKEN)|AWS_.*(?:KEY|TOKEN)|GOOGLE_CLIENT_(?:ID|SECRET)|MICROSOFT_CLIENT_(?:ID|SECRET)|QBO_CLIENT_(?:ID|SECRET)|JOBBER_CLIENT_(?:ID|SECRET)|ENDEAVOR_SUPABASE_.*|UPSTASH_REDIS_REST_.*|KV_REST_API_.*|REDIS_URL|KV_URL|CRON_SECRET)$/.test(k));
  if (prohibited.length) throw new Error('Real service credentials are prohibited in staging: ' + prohibited.join(', '));
}
