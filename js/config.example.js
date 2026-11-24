/**
 * F1 Paddock — шаблон локальной конфигурации Supabase.
 *
 * Скопируйте файл в js/config.js и заполните значениями из
 * Supabase → Project Settings → API:
 *   url      — Project URL
 *   anonKey  — anon public key (НЕ service_role)
 *
 * js/config.js добавлен в .gitignore. Пока значения пустые или
 * enabled: false, приложение работает полностью локально.
 */
window.F1_SUPABASE = {
  url: '',
  anonKey: '',
  enabled: true
};
