// The /api/assistant function on Vercel. It uses GEMINI_API_KEY, SUPABASE_SECRET_KEY
// (for the daily limit), and ASSISTANT_UNLIMITED_USERS from the project's settings.
export { handleAssistantRequest as default } from "../assistantApi";
