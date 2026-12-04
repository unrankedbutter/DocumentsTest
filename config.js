/*
 * Runtime configuration for Docs.
 *
 * Supabase provides email/password accounts and cross-device shared rooms/parties.
 * Create a free Supabase project, run supabase.sql in its SQL editor, then paste
 * the project URL and anon public key below. See README.md for setup steps.
 */
window.PAPERDOCS_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  pollMs: 1400,
  heartbeatMs: 9000,

  // Shown in the share dialog and account panel.
  appName: "Docs",
  supportEmail: ""
};
