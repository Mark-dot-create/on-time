// The /api/send-reminders function on Vercel. Its secrets (SUPABASE_SECRET_KEY,
// VAPID_PRIVATE_KEY, CRON_SECRET) are in the project's settings.
export { handleSendRemindersRequest as default } from "../remindersApi";
