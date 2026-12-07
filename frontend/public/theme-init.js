(function () {
  'use strict';

  var THEME_KEY = 'growpilot.theme';
  var LEGACY_KEY = 'app_settings';
  var LIGHT_COLOR = '#0F284E';
  var DARK_COLOR = '#0C1829';
  var DARK_MQ = '(prefers-color-scheme: dark)';

  function isThemePreference(value) {
    return value === 'light' || value === 'dark' || value === 'system';
  }

  var preference = 'system';
  try {
    var stored = localStorage.getItem(THEME_KEY);
    if (isThemePreference(stored)) {
      preference = stored;
    } else {
      var legacyRaw = localStorage.getItem(LEGACY_KEY);
      if (legacyRaw) {
        var parsed = JSON.parse(legacyRaw);
        if (parsed && isThemePreference(parsed.theme)) {
          preference = parsed.theme;
        }
      }
    }
  } catch (_err) {
    // Ignore storage access or malformed JSON errors in restricted environments.
  }

  var resolved =
    preference === 'light' || preference === 'dark'
      ? preference
      : window.matchMedia && window.matchMedia(DARK_MQ).matches
        ? 'dark'
        : 'light';

  if (document.documentElement) {
    document.documentElement.dataset.theme = resolved;
  }

  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.content = resolved === 'dark' ? DARK_COLOR : LIGHT_COLOR;
  }
})();
