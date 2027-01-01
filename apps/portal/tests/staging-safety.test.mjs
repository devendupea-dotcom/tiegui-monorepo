import test from 'node:test';
import assert from 'node:assert/strict';
import { assertStagingSafety } from '../lib/staging-safety.ts';
const env={TIEGUI_STAGING_MODE:'true',TIEGUI_STAGING_DB_HOST:'test.example.invalid',DATABASE_URL:'postgresql://tiegui_staging_app:fake@test.example.invalid/neondb',DIRECT_URL:'postgresql://tiegui_staging_app:fake@test.example.invalid/neondb',VERCEL:'1',VERCEL_PROJECT_PRODUCTION_URL:'tiegui-portal-staging.vercel.app',COLLECTIONS_CRON_DRY_RUN:'true', ...Object.fromEntries(['TWILIO_SEND_ENABLED','CONVERSATIONAL_SMS_LLM_ENABLED','ENDEAVOR_CALLBACK_SMS_ENABLED','ENDEAVOR_CALLBACK_VOICE_ENABLED','ENDEAVOR_INBOUND_SMS_ENABLED','TIEGUI_META_INBOX_ENABLED','ENDEAVOR_INVITATIONS_ENABLED','SMS_DEMO_ENABLED'].map(k=>[k,'false']))};
test('isolated staging allows only its own database and no delivery',()=>assert.doesNotThrow(()=>assertStagingSafety(env)));
for (const [key,value] of [['TIEGUI_STAGING_MODE','false'],['DATABASE_URL','postgresql://tiegui_staging_app:fake@wrong.example.invalid/neondb'],['DIRECT_URL','postgresql://neondb_owner:fake@test.example.invalid/neondb'],['VERCEL_PROJECT_PRODUCTION_URL','app.tieguisolutions.com'],['TWILIO_SEND_ENABLED','true'],['COLLECTIONS_CRON_DRY_RUN','false'],['STRIPE_SECRET_KEY','token'],['RESEND_API_KEY','token'],['GOOGLE_CLIENT_ID','token'],['UPSTASH_REDIS_REST_URL','https://example.invalid'],['ENDEAVOR_SUPABASE_SERVICE_ROLE_KEY','token']]) test(`reject ${key}`,()=>assert.throws(()=>assertStagingSafety({...env,[key]:value})));

const dev={...env, VERCEL:undefined, TIEGUI_ENVIRONMENT:"development",DATABASE_URL:"postgresql://tiegui_development_app:fake@test.example.invalid/neondb",DIRECT_URL:"postgresql://tiegui_development_app:fake@test.example.invalid/neondb"};
test("isolated local development",()=>assert.doesNotThrow(()=>assertStagingSafety(dev)));
test("development role cannot be hosted",()=>assert.throws(()=>assertStagingSafety({...dev,VERCEL:"1"})));
test("development cannot reuse the staging role",()=>assert.throws(()=>assertStagingSafety({...dev,DATABASE_URL:env.DATABASE_URL})));
