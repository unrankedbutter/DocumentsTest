/*
 * Runtime configuration for Docs.
 *
 * Supabase provides display-name/password accounts and cross-device shared rooms/parties.
 * Create a free Supabase project, run supabase.sql in its SQL editor, then paste
 * the project URL and anon public key below. See README.md for setup steps.
 */
window.PAPERDOCS_CONFIG = {
  supabaseUrl: "https://bpgylrnsyozpnhfcajhe.supabase.co",
  supabaseAnonKey: "sb_publishable_sUmivEdroxDIgl8K_EEjuw__NCwWssp",
  pollMs: 1400,
  heartbeatMs: 9000,

  // Shown in the share dialog and account panel.
  appName: "Docs",
  supportEmail: "",
  linkgenBridgeUrl: "https://cozy-cottage-5959.here.now/?bridge=1&v=party-hosting-five-links-20261206"
};